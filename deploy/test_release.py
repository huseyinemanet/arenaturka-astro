from contextlib import closing
import importlib.util
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch, MagicMock

spec = importlib.util.spec_from_file_location('release', Path(__file__).with_name('release.py'))
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)


class ReleaseSafetyTests(unittest.TestCase):
    def test_openai_secret_is_mounted_not_in_container_environment_and_is_recoverable(self):
        root = Path(__file__).resolve().parent.parent
        compose = (root / 'compose.yaml').read_text()
        self.assertIn('    secrets:\n      - openai_api_key', compose)
        self.assertIn('  openai_api_key:\n    file: .openai.env', compose)
        self.assertNotIn('path: .openai.env', compose)
        export = (root / 'deploy/astro-export.py').read_text()
        self.assertIn("'.openai.env'", export)
        self.assertIn("'.igdb.env'", export)

    def test_request_reuses_verified_tls_context_without_reloading_trust_roots(self):
        reply = MagicMock(status=200, headers={})
        reply.__enter__.return_value = reply
        reply.read.return_value = b'ok'
        build = release.urllib.request.build_opener
        with patch.object(release.ssl, 'create_default_context',
                          side_effect=AssertionError('Trust roots reloaded inside request')), \
                patch.object(release.urllib.request, 'build_opener', wraps=build) as opener, \
                patch.object(release.urllib.request.OpenerDirector, 'open', return_value=reply):
            for _ in range(40):
                self.assertEqual(release.request('http://127.0.0.1:12345', '/giris')[0], 200)
        self.assertTrue(release.HTTP_TLS_CONTEXT.check_hostname)
        self.assertEqual(release.HTTP_TLS_CONTEXT.verify_mode, release.ssl.CERT_REQUIRED)
        for call in opener.call_args_list:
            self.assertIs(call.args[1]._context, release.HTTP_TLS_CONTEXT)

    def test_reused_tls_context_does_not_share_cookies_or_request_headers(self):
        reply = MagicMock(status=200, headers={})
        reply.__enter__.return_value = reply
        reply.read.return_value = b'ok'
        with patch.object(release.urllib.request.OpenerDirector, 'open', return_value=reply) as opened:
            release.request('https://arenaturka.com', '/admin', cookie='arena_admin=first')
            release.request('https://arenaturka.com', '/admin', cookie='arena_admin=second')
            release.request('https://arenaturka.com', '/')
        self.assertEqual([call.args[0].get_header('Cookie') for call in opened.call_args_list],
                         ['arena_admin=first', 'arena_admin=second', None])

    def test_cleanup_protects_current_previous_and_other_repositories(self):
        def image(identity, tags, labels=None):
            return {'Id': identity, 'RepoTags': tags, 'Config': {'Labels': labels}}
        images = [image('current', ['arenaturka-astro-web:current']),
                  image('previous', ['arenaturka-astro-web:previous']),
                  image('old', ['arenaturka-astro-web:old', 'other:keep']),
                  image('other', ['database:latest']), image('unknown', []),
                  image('owned', [], {'ai.arenaturka.application': 'astro'})]
        self.assertEqual(release.cleanup_plan(images, {'current', 'previous'}),
                         ['arenaturka-astro-web:old', 'owned'])

    def test_cleanup_refuses_changed_running_image_before_deleting_anything(self):
        with patch.object(release, 'inspect', return_value={'Image': 'concurrent'}), \
                patch.object(release.subprocess, 'run') as run:
            with self.assertRaises(RuntimeError):
                release.cleanup('expected', 'previous')
            run.assert_not_called()

    def test_failed_verification_restores_immutable_previous_image_without_data_changes(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            compose = 'services:\n  web:\n    image: arenaturka-astro-web:previous\n'
            (root / 'compose.yaml').write_text(compose)
            (root / 'deploy').mkdir()
            release.write_runtime_image(root, 'arenaturka-astro-web:previous')
            (root / 'data').mkdir()
            database = root / 'data/arena.sqlite'
            database.write_bytes(b'current live database placeholder')
            transitions = []
            def up(path):
                transitions.append(release.runtime_image(path))
            with patch.object(release, 'compose_up', side_effect=up), \
                    patch.object(release, 'ready'), \
                    patch.object(release, 'inspect', side_effect=[{'Image': 'new-id'}, {'Image': 'sha256:old'}]):
                with self.assertRaisesRegex(RuntimeError, 'smoke failed'):
                    release.switch(root, compose, 'arenaturka-astro-web:new', 'new-id', 'sha256:old',
                                   lambda: (_ for _ in ()).throw(RuntimeError('smoke failed')))
            self.assertEqual(len(transitions), 2)
            self.assertEqual(transitions[-1], 'sha256:old')
            self.assertEqual((root / 'compose.yaml').read_text(), compose)
            self.assertEqual(database.read_bytes(), b'current live database placeholder')

    def test_seo_cutover_rolls_back_layout_before_combined_worker_returns(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'deploy').mkdir()
            (root / 'compose.yaml').write_text('unchanged')
            release.write_runtime_image(root, 'previous')
            actions = []
            def compose(path, *args):
                actions.append((release.runtime_config(path), args[0], args[-1]))
            with patch.object(release, 'compose_command', side_effect=compose), \
                    patch.object(release, 'ready'), patch.object(release, 'ready_runtime'), \
                    patch.object(release, 'inspect', return_value={'Image':'old', 'Id':'new'}), \
                    patch.object(release, 'verify_seo', side_effect=RuntimeError('SEO failure')):
                with self.assertRaisesRegex(RuntimeError, 'SEO failure'):
                    release.switch(root, 'unchanged', 'candidate', 'new', 'old', lambda: None, 'seo')
            self.assertEqual(actions, [
                (('candidate','seo'),'up','web'), (('candidate','seo'),'up','seo'),
                (('candidate','seo'),'stop','seo'), (('candidate','seo'),'rm','seo'),
                (('old','all'),'up','web')])
            self.assertEqual(release.runtime_config(root), ('old','all'))

    def test_progressive_split_stops_and_rolls_back_on_second_failure(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'deploy').mkdir()
            (root / 'compose.yaml').write_text('unchanged')
            release.write_runtime_image(root, 'current', 'seo')
            transitions = []
            def up(path):
                transitions.append(release.runtime_config(path))
            def verify():
                if release.runtime_config(root)[1] == 'mail':
                    raise RuntimeError('mail failed')
            with patch.object(release, 'compose_up', side_effect=up), \
                    patch.object(release, 'stop_separate_workers'), patch.object(release, 'ready'), \
                    patch.object(release, 'inspect', side_effect=[{'Image':'new'}, {'Image':'new'}, {'Image':'old'}]):
                with self.assertRaisesRegex(RuntimeError, 'mail failed'):
                    release.switch(root, 'unchanged', 'candidate', 'new', 'old', verify, 'payment')
            self.assertEqual(transitions, [('candidate','background'), ('candidate','mail'), ('old','seo')])
            self.assertEqual(release.runtime_config(root), ('old','seo'))

    def test_stages_preserve_budget_and_do_not_repeat_completed_steps(self):
        self.assertEqual(release.stages('seo','payment'), ['background','mail','payment'])
        self.assertEqual(release.stages('payment','payment'), ['payment'])
        for stage in ('background','mail','payment'):
            limits = [release.WEB_LIMIT[stage]] + [release.WORKERS[k][0] for k in release.standalone(stage)]
            self.assertEqual(sum(int(limit[:-1]) for limit in limits), 1792)

    def test_isolation_gate_refuses_production_and_invalid_memory(self):
        with self.assertRaises(RuntimeError):
            release.isolated_worker_gate('candidate', Path('/opt/arenaturka-astro/data'))
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'deploy').mkdir()
            release.write_runtime_image(root, 'candidate', 'seo')
            path = root / 'deploy/runtime.env'
            path.write_text(path.read_text().replace('1376m','1536m'))
            with self.assertRaises(RuntimeError):
                release.runtime_config(root)

    def test_source_fingerprint_detects_modified_added_and_removed_files(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / 'src').mkdir()
            (root / 'src/example.ts').write_text('initial')
            initial = release.fingerprint(root)
            (root / 'src/example.ts').write_text('concurrent edit')
            self.assertNotEqual(initial, release.fingerprint(root))
            (root / 'src/example.ts').write_text('initial')
            (root / 'src/new.ts').write_text('new')
            self.assertNotEqual(initial, release.fingerprint(root))
            (root / 'src/new.ts').unlink()
            self.assertEqual(initial, release.fingerprint(root))
            (root / 'src/example.ts').unlink()
            self.assertNotEqual(initial, release.fingerprint(root))

    def test_audit_details_require_matching_image_and_only_export_package_fields(self):
        import json
        with tempfile.TemporaryDirectory() as temporary:
            report = Path(temporary) / 'scan.json'
            report.write_text(json.dumps({'Metadata': {'ImageID':'image'}, 'Results': [
                {'Class':'os-pkgs','Vulnerabilities': [
                    {'Severity':'HIGH','PkgName':'gzip','Description':'private'},
                    {'Severity':'LOW'}]}]}))
            with patch.object(release, 'command', return_value='{"source":false}') as call:
                with self.assertRaises(RuntimeError):
                    release.audit_details('changed', report)
                call.assert_not_called()
                review = release.audit_details('image', report)['osReview']
                self.assertEqual(len(review['findings']), 1)
                self.assertEqual(review['findings'][0]['PkgName'], 'gzip')
                self.assertNotIn('Description', review['findings'][0])
                self.assertIn('--network=none', call.call_args.args)
                self.assertIn('--read-only', call.call_args.args)

    def test_os_scan_blocks_fixable_high_risk_and_failure(self):
        import json
        with tempfile.TemporaryDirectory() as temporary:
            report = Path(temporary) / 'scan.json'
            report.write_text(json.dumps({'Results': [{'Vulnerabilities': [
                {'Severity': 'HIGH', 'FixedVersion': 'patched'}]}]}))
            with patch.object(release, 'command'):
                with self.assertRaisesRegex(RuntimeError, 'Fixable'):
                    release.scan_os_packages('candidate', report)
            with patch.object(release, 'command', side_effect=RuntimeError('scanner unavailable')):
                with self.assertRaisesRegex(RuntimeError, 'scanner unavailable'):
                    release.scan_os_packages('candidate', report)

    def test_os_scan_reports_unfixed_and_lower_severity(self):
        import json
        with tempfile.TemporaryDirectory() as temporary:
            report = Path(temporary) / 'scan.json'
            report.write_text(json.dumps({'Results': [{'Vulnerabilities': [
                {'Severity': 'HIGH'}, {'Severity': 'LOW', 'FixedVersion': 'patched'}]}]}))
            with patch.object(release, 'command'):
                summary = release.scan_os_packages('candidate', report)
            self.assertEqual(summary['HIGH'], 1)
            self.assertEqual(summary['LOW'], 1)

    def test_admin_elevation_gate_cannot_target_live_hosts(self):
        with self.assertRaisesRegex(RuntimeError, 'isolated candidate'):
            release.verify_admin_elevation('https://arenaturka.com', Path('/unused'))

    def test_previous_release_base_is_rejected(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            for name in ('Dockerfile', 'Dockerfile.release'):
                (root / name).write_text('FROM arenaturka-astro-web:previous\n')
            with self.assertRaises(RuntimeError):
                release.validate_dockerfiles(root)


    def test_git_gate_rejects_dirty_untracked_and_unpushed_source(self):
        with tempfile.TemporaryDirectory() as temporary:
            base = Path(temporary)
            remote, root = base / 'origin.git', base / 'app'
            def git(*args):
                return subprocess.run(['git', '-C', str(root), *args], check=True,
                                      stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True).stdout.strip()
            subprocess.run(['git', 'init', '--bare', str(remote)], check=True,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            root.mkdir()
            git('init', '-b', 'main')
            git('config', 'user.name', 'Release test')
            git('config', 'user.email', 'release@example.invalid')
            (root / 'package.json').write_text('{}')
            git('add', '.')
            git('commit', '-m', 'initial')
            git('remote', 'add', 'origin', str(remote))
            git('push', '-u', 'origin', 'main')
            expected = git('rev-parse', 'HEAD')
            self.assertEqual(release.reviewed_commit(root), expected)
            with self.assertRaisesRegex(RuntimeError, 'explicitly requested'):
                release.reviewed_commit(root, '0' * 40)
            (root / 'package.json').write_text('{"changed":true}')
            with self.assertRaisesRegex(RuntimeError, 'Uncommitted'):
                release.reviewed_commit(root)
            git('add', '.')
            git('commit', '-m', 'unpushed')
            with self.assertRaisesRegex(RuntimeError, 'canonical'):
                release.reviewed_commit(root)
            git('push')
            (root / 'unexpected.ts').write_text('new source')
            with self.assertRaisesRegex(RuntimeError, 'Uncommitted'):
                release.reviewed_commit(root)

    def test_build_without_full_release_gates_is_rejected(self):
        root = Path(__file__).resolve().parent.parent
        with tempfile.TemporaryDirectory() as temporary:
            copy = Path(temporary)
            gate = 'ARG RUN_RELEASE_GATES=1\nRUN if [ "$RUN_RELEASE_GATES" = "1" ]; then npm run verify:release; \\\n    else DATA_DIR="$(mktemp -d)" npm run build:production; fi\n'
            text = (root / 'Dockerfile').read_text()
            self.assertIn(gate, text)
            old = text.replace(gate, 'RUN npm run build:production\n')
            for name in ('Dockerfile', 'Dockerfile.release'):
                (copy / name).write_text(old)
            with self.assertRaisesRegex(RuntimeError, 'full release gates'):
                release.validate_dockerfiles(copy)

    def attested_repo(self, temporary, mutate=None, key_name='key'):
        import subprocess, json, hashlib
        root = Path(temporary) / 'repo'; root.mkdir()
        git = lambda *a: subprocess.run(['git', '-C', str(root), *a], check=True, text=True, capture_output=True).stdout.strip()
        git('init', '-q'); git('config', 'user.email', 't@example.invalid'); git('config', 'user.name', 't')
        (root / 'a.txt').write_text('x'); git('add', '.'); git('commit', '-qm', 'c')
        commit = git('rev-parse', 'HEAD')
        keydir = Path(temporary)
        for name in ('key', 'other'):
            subprocess.run(['ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-f', str(keydir / name)], check=True)
        fingerprint = {'a.txt': 'h'}
        info = {'version': 1, 'commit': commit, 'node': 'v26.15.1', 'gates': release.ATTEST_GATES,
                'source_sha256': hashlib.sha256(json.dumps(fingerprint, sort_keys=True, separators=(',', ':')).encode()).hexdigest()}
        if mutate: mutate(info)
        payload = json.dumps(info, sort_keys=True, separators=(',', ':'))
        message = keydir / 'payload.json'; message.write_text(payload)
        subprocess.run(['ssh-keygen', '-Y', 'sign', '-q', '-f', str(keydir / key_name), '-n', release.ATTEST_NAMESPACE, str(message)], check=True)
        git('notes', '--ref', release.ATTEST_NOTES, 'add', '-m', json.dumps({'payload': payload, 'signature': (keydir / 'payload.json.sig').read_text()}), commit)
        signers = keydir / 'signers'
        signers.write_text('%s namespaces="%s" %s' % (release.ATTEST_PRINCIPAL, release.ATTEST_NAMESPACE, (keydir / 'key.pub').read_text()))
        signers.chmod(0o644)
        return root, commit, fingerprint, signers

    def test_attestation_accepts_only_a_trusted_signature_for_the_exact_source(self):
        import shutil, os
        if not shutil.which('ssh-keygen'):
            self.skipTest('ssh-keygen required')
        check = lambda r, c, f, s: release.verify_attestation(r, c, f, s, owner_uid=os.getuid())
        with tempfile.TemporaryDirectory() as temporary:
            root, commit, fingerprint, signers = self.attested_repo(temporary)
            self.assertIsNone(check(root, commit, fingerprint, signers))
            self.assertRegex(check(root, commit, {'a.txt': 'changed'}, signers), 'source differs')
            self.assertRegex(check(root, commit, fingerprint, Path(temporary) / 'missing'), 'no signer file')
            signers.chmod(0o666)
            self.assertRegex(check(root, commit, fingerprint, signers), 'writable')
        with tempfile.TemporaryDirectory() as temporary:
            root, commit, fingerprint, signers = self.attested_repo(temporary, key_name='other')
            self.assertRegex(check(root, commit, fingerprint, signers), 'not trusted')
        for field, value, text in (('node', 'v26.0.0', 'Node.js'), ('gates', ['test'], 'every required gate'),
                                   ('commit', 'f' * 40, 'another commit')):
            with tempfile.TemporaryDirectory() as temporary:
                root, commit, fingerprint, signers = self.attested_repo(temporary, mutate=lambda i: i.update({field: value}))
                self.assertRegex(check(root, commit, fingerprint, signers), text)

    def test_runtime_image_rejects_extra_environment_or_shell_content(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / 'deploy').mkdir()
            for image in ('image;echo bad', 'image\nOTHER=value', '$(whoami)'):
                with self.assertRaises(RuntimeError):
                    release.write_runtime_image(root, image)
            release.write_runtime_image(root, 'sha256:abc123')
            self.assertEqual(release.runtime_image(root), 'sha256:abc123')

    def test_upgrade_rejects_content_loss_before_runtime_checks(self):
        with tempfile.TemporaryDirectory() as temporary:
            data = Path(temporary)
            with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                db.execute('CREATE TABLE content(id INTEGER PRIMARY KEY,body TEXT)')
                db.execute("INSERT INTO content VALUES(1,'preserved')")
            def migrate(*args, **kwargs):
                with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                    db.execute('DELETE FROM content')
                return '{"version":1}'
            with patch.object(release, 'command', side_effect=migrate):
                with self.assertRaisesRegex(RuntimeError, 'modified existing records'):
                    release.verify_upgrade('candidate', data)

    def test_upgrade_runs_manifest_check_and_preserves_data(self):
        with tempfile.TemporaryDirectory() as temporary:
            data = Path(temporary)
            with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                db.execute('CREATE TABLE content(id INTEGER PRIMARY KEY,body BLOB)')
                db.execute('INSERT INTO content VALUES(1,?)', (b'preserved',))
            with patch.object(release, 'command', return_value='{"version":6,"applied":6}') as command:
                self.assertEqual(release.verify_upgrade('candidate', data)['version'], 6)
                self.assertEqual(command.call_count, 2)
                self.assertIn('--check', command.call_args.args)

    def test_game_flag_addition_preserves_all_existing_settings(self):
        for existing, change, allowed in [
            (None, 'default', True), (None, 'enabled', False),
            (None, 'other-setting', False), (None, 'extra-row', False),
            ('1', 'default', False), ('1', 'unchanged', True),
        ]:
            with self.subTest(existing=existing, change=change), tempfile.TemporaryDirectory() as temporary:
                data = Path(temporary)
                with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                    db.executescript("CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT); PRAGMA user_version=20; INSERT INTO settings VALUES('site_name','ArenaTurka');")
                    if existing is not None:
                        db.execute("INSERT INTO settings VALUES('game_cards_visible',?)", (existing,))
                def migrate(*args, **kwargs):
                    if '--check' not in args:
                        with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                            if change != 'unchanged':
                                db.execute("INSERT OR REPLACE INTO settings VALUES('game_cards_visible',?)", ('1' if change == 'enabled' else '0',))
                            if change == 'other-setting':
                                db.execute("UPDATE settings SET value='changed' WHERE key='site_name'")
                            if change == 'extra-row':
                                db.execute("INSERT INTO settings VALUES('unexpected','1')")
                    return '{"version":21,"applied":1}'
                with patch.object(release, 'command', side_effect=migrate):
                    if allowed:
                        self.assertEqual(release.verify_upgrade('candidate', data)['version'], 21)
                    else:
                        with self.assertRaises(RuntimeError):
                            release.verify_upgrade('candidate', data)

    def test_expired_request_gate_distinguishes_autonomous_games_from_recount(self):
        with closing(release.sqlite3.connect(':memory:')) as db:
            db.execute('CREATE TABLE background_jobs(id INTEGER PRIMARY KEY,operation TEXT,status TEXT)')
            db.execute("INSERT INTO background_jobs VALUES(1,'recount','succeeded')")
            db.execute("INSERT INTO background_jobs VALUES(2,'game-cycle','succeeded')")
            release.assert_no_new_recount_job(db, 1)
            db.execute("DELETE FROM background_jobs WHERE operation='game-cycle'")
            release.assert_no_new_recount_job(db, 1)
            db.execute("INSERT INTO background_jobs VALUES(3,'recount','succeeded')")
            with self.assertRaisesRegex(RuntimeError, 'enqueued background work'):
                release.assert_no_new_recount_job(db, 1)

    def test_capacity_unit_failure_prevents_starting_candidate_runtime(self):
        with patch.object(release, 'command', side_effect=RuntimeError('capacity failed')), \
                patch.object(release, 'start_isolated_container') as start, \
                patch.object(release, 'isolated_session') as session:
            with self.assertRaisesRegex(RuntimeError, 'capacity failed'):
                release.isolated_runtime('candidate', Path('/isolated'))
            start.assert_not_called()
            session.assert_not_called()

    def test_capacity_unit_gates_use_candidate_without_production_mounts(self):
        with patch.object(release, 'command') as command:
            release.isolated_capacity_tests('candidate')
        self.assertEqual(len(command.call_args_list), 2)
        for call in command.call_args_list:
            self.assertIn('candidate', call.args)
            self.assertNotIn('-v', call.args)
            self.assertIn('--rm', call.args)
        self.assertEqual([call.args[-1] for call in command.call_args_list],
                         ['scripts/password-capacity.test.mjs', 'scripts/database-admission.test.mjs'])

    def test_previous_image_uses_the_same_upgraded_copy_and_must_pass(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / 'data').mkdir()
            (root / 'deploy').mkdir()
            (root / 'deploy/enable-incremental-vacuum.py').write_text(Path(__file__).with_name('enable-incremental-vacuum.py').read_text())
            with closing(release.sqlite3.connect(root / 'data/arena.sqlite')) as db, db:
                db.execute('CREATE TABLE example(id INTEGER)')
            events = []
            def upgrade(image, data):
                events.append('upgrade')
                with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                    db.execute('CREATE TABLE migration_marker(version INTEGER)')
                return {'version': 6}
            def runtime(image, data, **kwargs):
                with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                    db.execute('SELECT * FROM migration_marker')
                    self.assertEqual(db.execute('PRAGMA auto_vacuum').fetchone()[0], 2)
                events.append(image)
                if image == 'previous':
                    raise RuntimeError('incompatible previous image')
            def media(image, data, previous=False):
                with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                    db.execute('SELECT * FROM migration_marker')  # same upgraded database
                    self.assertEqual(db.execute('PRAGMA auto_vacuum').fetchone()[0], 2)
                events.append(('media', image, previous))
            temp_directory = tempfile.TemporaryDirectory
            with patch.object(release.tempfile, 'TemporaryDirectory', side_effect=lambda **kwargs: temp_directory()), \
                    patch.object(release.os, 'chown'), patch.object(release, 'verify_upgrade', side_effect=upgrade), \
                    patch.object(release, 'isolated_runtime', side_effect=runtime) as runtime_mock, \
                    patch.object(release, 'isolated_media_gate', side_effect=media), patch.object(release, 'command') as command:
                with self.assertRaisesRegex(RuntimeError, 'incompatible previous image'):
                    release.isolated_verify('candidate', 'previous', root)
                command.assert_not_called()
            self.assertEqual(events, ['upgrade', ('media', 'candidate', False),
                                      ('media', 'previous', True), 'candidate', 'previous'])
            self.assertTrue(all(call.kwargs['skip_media'] for call in runtime_mock.call_args_list))

    def test_media_gate_failure_stops_isolated_verification_before_the_general_runtime(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / 'data').mkdir()
            (root / 'deploy').mkdir()
            (root / 'deploy/enable-incremental-vacuum.py').write_text(Path(__file__).with_name('enable-incremental-vacuum.py').read_text())
            with closing(release.sqlite3.connect(root / 'data/arena.sqlite')) as db, db:
                db.execute('CREATE TABLE example(id INTEGER)')
            def media(image, data, previous=False):
                raise RuntimeError('media gate failed')
            temp_directory = tempfile.TemporaryDirectory
            with patch.object(release.tempfile, 'TemporaryDirectory', side_effect=lambda **kwargs: temp_directory()), \
                    patch.object(release.os, 'chown'), patch.object(release, 'verify_upgrade', return_value={'version': 6}), \
                    patch.object(release, 'isolated_runtime') as runtime, \
                    patch.object(release, 'isolated_media_gate', side_effect=media), patch.object(release, 'command'):
                with self.assertRaisesRegex(RuntimeError, 'media gate failed'):
                    release.isolated_verify('candidate', 'previous', root)
                runtime.assert_not_called()

    def test_unit_test_failure_stops_isolated_verification_before_the_timing_sensitive_gates(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / 'data').mkdir()
            (root / 'deploy').mkdir()
            (root / 'deploy/enable-incremental-vacuum.py').write_text(Path(__file__).with_name('enable-incremental-vacuum.py').read_text())
            with closing(release.sqlite3.connect(root / 'data/arena.sqlite')) as db, db:
                db.execute('CREATE TABLE example(id INTEGER)')
            def unit_tests():
                raise RuntimeError('release unit tests failed')
            temp_directory = tempfile.TemporaryDirectory
            with patch.object(release.tempfile, 'TemporaryDirectory', side_effect=lambda **kwargs: temp_directory()), \
                    patch.object(release.os, 'chown'), patch.object(release, 'verify_upgrade', return_value={'version': 6}), \
                    patch.object(release, 'isolated_runtime') as runtime, \
                    patch.object(release, 'isolated_media_gate') as media, patch.object(release, 'command'):
                with self.assertRaisesRegex(RuntimeError, 'release unit tests failed'):
                    release.isolated_verify('candidate', 'previous', root, wait_for_unit_tests=unit_tests)
                runtime.assert_not_called()
                media.assert_not_called()

    def test_cache_invalidation_gate_refuses_live_hosts(self):
        with self.assertRaisesRegex(RuntimeError, 'isolated loopback'):
            release.verify_cache_invalidation('https://arenaturka.com', Path('/data'), '', '')

    def test_album_gate_refuses_live_hosts(self):
        with self.assertRaisesRegex(RuntimeError, 'isolated loopback'):
            release.verify_albums('https://arenaturka.com', Path('/data'), '', '', [])

    def test_previous_album_gate_requires_reference_after_old_http_save(self):
        with tempfile.TemporaryDirectory() as temporary:
            data = Path(temporary)
            with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                db.execute('CREATE TABLE posts(id INTEGER PRIMARY KEY,content TEXT)')
                db.execute('CREATE TABLE media_album_usage(album_id TEXT,kind TEXT,entity_id INTEGER)')
                db.execute("INSERT INTO posts VALUES(1,'<p>lost reference</p>')")
            with self.assertRaisesRegex(RuntimeError, 'stripped the album reference'):
                release.verify_previous_album_writes('http://candidate', data, '', [{'album_id':'a'*32,'id':1}])

    def test_content_conflict_gate_fails_closed_when_fixture_save_fails(self):
        with tempfile.TemporaryDirectory() as temporary:
            data = Path(temporary)
            with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                db.execute('CREATE TABLE members(id INTEGER PRIMARY KEY,login TEXT,display_name TEXT,registered_at INTEGER)')
                db.execute('CREATE TABLE categories(id INTEGER PRIMARY KEY,name TEXT,slug TEXT)')
            with patch.object(release, 'request', return_value=(500, {}, b'failed')):
                with self.assertRaisesRegex(RuntimeError, 'could not create post'):
                    release.verify_editor_conflicts('http://candidate', data, 'test-cookie', 'csrf')

    def test_newsroom_gate_fails_closed_when_retry_is_not_idempotent(self):
        with tempfile.TemporaryDirectory() as temporary:
            data = Path(temporary)
            with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                db.execute('CREATE TABLE members(id INTEGER PRIMARY KEY,login TEXT,display_name TEXT,registered_at INTEGER)')
                db.execute('CREATE TABLE categories(id INTEGER PRIMARY KEY,name TEXT,slug TEXT)')
                db.execute('CREATE TABLE games(id INTEGER PRIMARY KEY,igdb_id INTEGER,name TEXT,url TEXT)')
                db.execute('CREATE TABLE posts(id INTEGER PRIMARY KEY,title TEXT)')
            responses = iter([(400, {'code': 'required_field'}), (201, {'id': 1, 'version': 1, 'status': 'draft'}), (201, {'id': 2, 'version': 1, 'status': 'draft'})])
            with patch.object(release, 'request', return_value=(200, {}, release.json.dumps({'csrf': 'csrf'}).encode())), \
                    patch.object(release, 'newsroom_draft_request', side_effect=lambda *args, **kwargs: next(responses)):
                with self.assertRaisesRegex(RuntimeError, 'retry by event key'):
                    release.verify_newsroom_drafts('http://candidate', data, 'cookie', 'csrf')

    def test_newsroom_gate_rejects_endpoint_that_accepts_publication(self):
        with tempfile.TemporaryDirectory() as temporary:
            data = Path(temporary)
            with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                db.execute('CREATE TABLE members(id INTEGER PRIMARY KEY,login TEXT,display_name TEXT,registered_at INTEGER)')
                db.execute('CREATE TABLE categories(id INTEGER PRIMARY KEY,name TEXT,slug TEXT)')
                db.execute('CREATE TABLE games(id INTEGER PRIMARY KEY,igdb_id INTEGER,name TEXT,url TEXT)')
                db.execute('CREATE TABLE posts(id INTEGER PRIMARY KEY,title TEXT)')
            def respond(base, cookie, fields, origin='https://arenaturka.com'):
                if fields.get('status') == 'scheduled':
                    return 201, {'id': 3, 'version': 1, 'status': 'scheduled'}
                if 'game_id' not in fields:
                    return 400, {'code': 'required_field'}
                if 'id' not in fields:
                    if not respond.created:
                        respond.created = True
                        with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                            db.execute('INSERT INTO posts VALUES(1,?)', (fields['title'],))
                        return 201, {'id': 1, 'version': 1, 'status': 'draft'}
                    return 200, {'id': 1, 'version': 1, 'status': 'draft', 'replayed': True}
                if fields['content'] == '<p>Stale newsroom overwrite</p>':
                    return 409, {'code': 'conflict'}
                return 200, {'id': 1, 'version': 2, 'status': 'draft'}
            respond.created = False
            with patch.object(release, 'request', return_value=(200, {}, release.json.dumps({'csrf': 'csrf'}).encode())), \
                    patch.object(release, 'newsroom_draft_request', side_effect=respond):
                with self.assertRaisesRegex(RuntimeError, 'accepted a scheduling request'):
                    release.verify_newsroom_drafts('http://candidate', data, 'cookie', 'csrf')

    def test_newsroom_media_gate_fails_when_a_private_target_is_accepted(self):
        with tempfile.TemporaryDirectory() as temporary:
            data = Path(temporary)
            with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                db.execute('CREATE TABLE media(id INTEGER PRIMARY KEY)')
            with patch.object(release, 'newsroom_media_request', return_value=(201, {'ok': True})):
                with self.assertRaisesRegex(RuntimeError, 'private or non-HTTPS'):
                    release.verify_newsroom_media('http://candidate', data, 'cookie', 'csrf')
            def respond(base, cookie, fields, origin='https://arenaturka.com'):
                if fields['csrf'] != 'csrf' or origin != 'https://arenaturka.com':
                    return 403, {}
                if 'status' in fields:
                    return 400, {'code': 'invalid'}
                return 400, {'code': 'invalid_url' if fields['source_url'].startswith('http:') else 'blocked_address'}
            with patch.object(release, 'newsroom_media_request', side_effect=respond):
                release.verify_newsroom_media('http://candidate', data, 'cookie', 'csrf')

    def test_newsroom_token_gate_fails_when_a_revoked_token_still_works(self):
        with tempfile.TemporaryDirectory() as temporary:
            data = Path(temporary)
            with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                db.execute('CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT)')
            token = 'arn_' + 'a' * 64
            created = release.json.dumps({'ok': True, 'token': token}).encode()
            def fake_request(base, path, fields=None, origin=None, cookie='', extra_headers=None):
                return 201, {}, created
            def always_ok(base, tok, path, fields=None, origin='https://arenaturka.com'):
                if path.startswith('/api/newsroom/drafts?'):
                    return 200, {'csrf': 'c'}
                return 200, {}
            with patch.object(release, 'request', side_effect=fake_request), patch.object(release, 'token_request', side_effect=always_ok):
                with self.assertRaisesRegex(RuntimeError, 'outside its allow list'):
                    release.verify_newsroom_token('http://candidate', data, 'cookie', 'csrf')
            with patch.object(release, 'request', return_value=(403, {}, b'{}')):
                with self.assertRaisesRegex(RuntimeError, 'could not be created'):
                    release.verify_newsroom_token('http://candidate', data, 'cookie', 'csrf')

    def test_previous_content_write_supplies_captured_version_to_newer_previous_images(self):
        with tempfile.TemporaryDirectory() as temporary:
            data = Path(temporary)
            with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                db.execute('CREATE TABLE html_invalidation(id INTEGER PRIMARY KEY,epoch TEXT,generation INTEGER)')
                db.execute("INSERT INTO html_invalidation VALUES(1,?,1)", ('a'*32,))
                db.execute('CREATE TABLE content_versions(kind TEXT,entity_id INTEGER,version INTEGER)')
                db.execute('CREATE TABLE content_revisions(kind TEXT,entity_id INTEGER,version INTEGER,snapshot TEXT)')
                db.execute("INSERT INTO content_versions VALUES('post',1,7)")
            def submit(base, path, fields, origin, cookie):
                self.assertEqual(fields['version'], 7)
                with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                    db.execute('UPDATE content_versions SET version=8')
                    db.execute('UPDATE html_invalidation SET generation=generation+1')
                    db.execute("INSERT INTO content_revisions VALUES('post',1,8,?)", (release.json.dumps({'title':fields['title']}),))
                return 303, {}, b''
            with patch.object(release, 'request', side_effect=submit):
                release.verify_previous_content_writes('http://candidate', data, 'cookie', 'csrf',
                    [{'kind':'post','id':1,'fields':{'action':'save-post'}}])

    def test_html_invalidation_gate_rejects_missing_or_unchanged_state(self):
        with tempfile.TemporaryDirectory() as temporary:
            data = Path(temporary)
            with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                db.execute('CREATE TABLE html_invalidation(id INTEGER PRIMARY KEY,epoch TEXT,generation INTEGER)')
            with self.assertRaisesRegex(RuntimeError, 'Invalid HTML'):
                release.html_generation(data)
            with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                db.execute('INSERT INTO html_invalidation VALUES(1,?,1)', ('a'*32,))
            before = release.html_generation(data)
            with self.assertRaisesRegex(RuntimeError, 'did not advance'):
                release.require_html_invalidation(data, before)
            with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                db.execute('UPDATE html_invalidation SET generation=2')
            release.require_html_invalidation(data, before)

    def test_media_gate_fails_closed_without_rendered_editor_version(self):
        with patch.object(release, 'request', return_value=(200, {}, b'<form></form>')):
            with self.assertRaisesRegex(RuntimeError, 'version token'):
                release.media_editor_version('http://candidate', 1, 'cookie')

    def test_media_gate_does_not_accept_failed_background_undo(self):
        with tempfile.TemporaryDirectory() as temporary:
            data = Path(temporary)
            with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                db.execute('CREATE TABLE background_jobs(id INTEGER,kind TEXT,resource_id INTEGER,status TEXT,result TEXT)')
                db.execute("INSERT INTO background_jobs VALUES(1,'media',7,'failed','{}')")
            with self.assertRaisesRegex(RuntimeError, 'worker failed'):
                release.wait_media_job(data, 7)

    def test_mail_status_gate_rejects_missing_dashboard(self):
        with patch.object(release, 'request', return_value=(500, {}, b'failed')):
            with self.assertRaisesRegex(RuntimeError, 'Mail queue status UI'):
                release.verify_mail_status('http://candidate', 'cookie', 'csrf')

    def test_mail_status_gate_rejects_bypassed_retry_csrf(self):
        with patch.object(release, 'request', side_effect=[(200, {}, 'Üyelik e-postaları'.encode()), (400, {}, b''), (200, {}, b'')]):
            with self.assertRaisesRegex(RuntimeError, 'CSRF gate'):
                release.verify_mail_status('http://candidate', 'cookie', 'csrf')

    def test_member_editor_gate_rejects_missing_captured_version(self):
        with patch.object(release, 'request', return_value=(200, {}, b'<form></form>')):
            with self.assertRaisesRegex(RuntimeError, 'captured identity version'):
                release.member_editor_version('http://candidate', 1, 'cookie')

    def test_member_editor_gate_reads_only_requested_identity(self):
        with patch.object(release, 'request', return_value=(200, {}, b'<section data-member-id="2" data-member-version="7"></section>')):
            with self.assertRaisesRegex(RuntimeError, 'captured identity version'):
                release.member_editor_version('http://candidate', 1, 'cookie')

    def test_member_conflict_gate_stops_if_stale_save_is_accepted(self):
        with tempfile.TemporaryDirectory() as temporary:
            data = Path(temporary)
            with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                db.execute('CREATE TABLE members(id INTEGER PRIMARY KEY,login TEXT,display_name TEXT,email TEXT,registered_at INTEGER,source_active INTEGER)')
            with patch.object(release, 'member_editor_version', return_value=1), patch.object(release, 'request', return_value=(303, {}, b'')):
                with self.assertRaisesRegex(RuntimeError, 'Stale/missing member version'):
                    release.verify_member_conflicts('http://candidate', data, 'cookie', 'csrf')

    def test_password_gate_requires_authenticated_status(self):
        with patch.object(release, 'request', return_value=(500, {}, b'')):
            with self.assertRaisesRegex(RuntimeError, 'authenticated status'):
                release.password_capacity_status('http://candidate', 'cookie')

    def test_password_gate_rejects_excess_capacity(self):
        state={'limits':{'active':1,'waiting':8,'timeoutMs':2500},'active':2,'waiting':9}
        with patch.object(release, 'request', return_value=(200, {}, release.json.dumps(state).encode())):
            with self.assertRaisesRegex(RuntimeError, 'shared limits'):
                release.password_capacity_status('http://candidate', 'cookie')

    def test_password_load_gate_cannot_target_a_live_container(self):
        with self.assertRaisesRegex(RuntimeError, 'disposable candidate'):
            release.verify_password_capacity('http://live', Path('/data'), 'cookie', 'arenaturka-astro-web-1')

    def test_runtime_readiness_waits_for_workers_after_http_is_ready(self):
        results=[subprocess.CompletedProcess([],1,'','not ready'),subprocess.CompletedProcess([],0,'PASS health','')]
        with patch.object(release.subprocess,'run',side_effect=results) as run, patch.object(release.time,'sleep'):
            release.ready_runtime('candidate')
            self.assertEqual(run.call_count,2)

    def test_runtime_readiness_never_bypasses_a_persistently_unhealthy_worker(self):
        with patch.object(release.subprocess,'run',return_value=subprocess.CompletedProcess([],1,'','not ready')) as run, patch.object(release.time,'sleep'):
            with self.assertRaisesRegex(RuntimeError,'did not become healthy'):
                release.ready_runtime('candidate')
            self.assertEqual(run.call_count,40)

    def test_runtime_readiness_handles_a_timed_out_health_probe(self):
        results=[subprocess.TimeoutExpired('health',6),subprocess.CompletedProcess([],0,'PASS health','')]
        with patch.object(release.subprocess,'run',side_effect=results), patch.object(release.time,'sleep'):
            release.ready_runtime('candidate')

    def test_catalog_completion_requires_real_progress_without_mutating_work(self):
        with tempfile.TemporaryDirectory() as directory:
            data = Path(directory)
            with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                db.executescript('''CREATE TABLE game_runtime(id,catalog_epoch,applied_epoch,backfill_after,backfill_max);
                    INSERT INTO game_runtime VALUES(1,2,1,0,1);
                    CREATE TABLE game_match_state(status,next_at);
                    INSERT INTO game_match_state VALUES('pending',0);
                    CREATE TABLE background_jobs(operation,status);''')
            def worker_progress(_):
                with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                    self.assertEqual(db.execute('SELECT applied_epoch,backfill_after FROM game_runtime').fetchone(), (1, 0))
                    self.assertEqual(db.execute('SELECT status FROM game_match_state').fetchone()[0], 'pending')
                    db.execute('UPDATE game_runtime SET applied_epoch=2,backfill_after=1')
                    db.execute("UPDATE game_match_state SET status='matched'")
            with patch.object(release.time, 'sleep', side_effect=worker_progress) as sleep:
                release.wait_isolated_catalog_completion(data)
            self.assertEqual(sleep.call_count, 1)
            with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                db.execute("INSERT INTO background_jobs VALUES('game-cycle','failed')")
            with self.assertRaisesRegex(RuntimeError, 'catalog worker failed'):
                release.wait_isolated_catalog_completion(data)

    def test_catalog_completion_times_out_without_rescheduling_or_skipping_pending_work(self):
        with tempfile.TemporaryDirectory() as directory:
            data = Path(directory)
            with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db, db:
                db.executescript('''CREATE TABLE game_runtime(id,catalog_epoch,applied_epoch,backfill_after,backfill_max);
                    INSERT INTO game_runtime VALUES(1,2,2,1,1);
                    CREATE TABLE game_match_state(status,next_at);
                    INSERT INTO game_match_state VALUES('pending',0);
                    CREATE TABLE background_jobs(operation,status);''')
            with patch.object(release.time, 'monotonic', side_effect=[0, 0, 2]), patch.object(release.time, 'sleep'):
                with self.assertRaisesRegex(RuntimeError, 'did not finish copied catalog'):
                    release.wait_isolated_catalog_completion(data, timeout=1)
            with closing(release.sqlite3.connect(data / 'arena.sqlite')) as db:
                self.assertEqual(db.execute('SELECT status,next_at FROM game_match_state').fetchone(), ('pending', 0))

    def test_database_gate_cannot_target_live_container(self):
        with self.assertRaisesRegex(RuntimeError, 'disposable candidate'):
            release.verify_database_contention('http://live', Path('/data'), 'cookie', 'csrf', 'arenaturka-astro-web-1')

    def test_database_status_rejects_synchronous_lock_wait(self):
        state={'busyTimeoutMs':5000}
        with patch.object(release, 'request', return_value=(200, {'Cache-Control':'private, no-store'}, release.json.dumps(state).encode())):
            with self.assertRaisesRegex(RuntimeError, 'never wait synchronously'):
                release.database_capacity_status('http://candidate', 'cookie')

    def test_database_status_rejects_unbounded_admission(self):
        state={'busyTimeoutMs':0,'writes':{'limits':{'capacity':33,'timeoutMs':1000,'maxAttempts':12},'active':0,'waiting':0}}
        with patch.object(release, 'request', return_value=(200, {'Cache-Control':'private, no-store'}, release.json.dumps(state).encode())):
            with self.assertRaisesRegex(RuntimeError, 'bounded capacity'):
                release.database_capacity_status('http://candidate', 'cookie')

    def test_actual_dockerfiles_are_independent_and_equivalent(self):
        release.validate_dockerfiles(Path(__file__).resolve().parent.parent)


if __name__ == '__main__':
    unittest.main()
