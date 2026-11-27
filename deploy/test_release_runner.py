import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import timedelta
from pathlib import Path

spec = importlib.util.spec_from_file_location('release_runner', Path(__file__).with_name('release-runner.py'))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

GIT = ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid']


def git(cwd, *args):
    return subprocess.run(['git', *GIT, '-C', str(cwd), *args], check=True, text=True,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout.strip()


class RunnerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.origin, self.dev, self.app = root / 'origin.git', root / 'dev', root / 'app'
        subprocess.run(['git', 'init', '--bare', '-b', 'main', '-q', str(self.origin)], check=True)
        subprocess.run(['git', 'clone', '-q', str(self.origin), str(self.dev)], check=True, stderr=subprocess.DEVNULL)
        git(self.dev, 'checkout', '-q', '-b', 'main')
        self.commit('one')
        git(self.dev, 'push', '-q', 'origin', 'main')
        subprocess.run(['git', 'clone', '-q', str(self.origin), str(self.app)], check=True)
        self.data = self.app / 'data'
        self.data.mkdir()
        (self.app / '.git/info/exclude').write_text('data/\n')
        self.lock = str(root / 'lock')
        self.logs = root / 'logs'
        self.first = git(self.app, 'rev-parse', 'HEAD')

    def commit(self, name):
        (self.dev / name).write_text(name)
        git(self.dev, 'add', name)
        git(self.dev, 'commit', '-q', '-m', 'Add ' + name)
        return git(self.dev, 'rev-parse', 'HEAD')

    def publish_new(self, name='two'):
        sha = self.commit(name)
        git(self.dev, 'push', '-q', 'origin', 'main')
        return sha

    def request(self, commit, **overrides):
        body = {'id': 'a' * 32, 'commit': commit, 'actor': 'member:7', 'requested_at': m.iso(m.utc_now())}
        body.update(overrides)
        (self.data / m.REQUEST_NAME).write_text(json.dumps(body))

    def apply(self, command=None):
        command = command or [sys.executable, '-c', 'print("TIMING build 1.0s"); print("TIMING verify 2.0s")']
        return m.apply(self.app, self.data, command, lock_path=self.lock, log_dir=self.logs, owner_uid=None, busy_wait=0)

    def status(self):
        return json.loads((self.data / m.STATUS_NAME).read_text())

    # request validation
    def test_validation_rejects_unexpected_shapes(self):
        now = m.utc_now()
        good = {'id': 'a' * 32, 'commit': 'b' * 40, 'actor': 'member:1', 'requested_at': m.iso(now)}
        self.assertIsNone(m.validate_request(good, now)[1])
        for bad in ({**good, 'command': 'rm -rf /'}, {**good, 'commit': 'main'}, {**good, 'id': 'x'},
                    {**good, 'actor': 'a b; reboot'}, {**good, 'commit': 'B' * 40}, {**good, 'actor': 5},
                    {**good, 'requested_at': m.iso(now - timedelta(minutes=11))},
                    {**good, 'requested_at': m.iso(now + timedelta(minutes=5))},
                    {**good, 'requested_at': '2026-01-01T00:00:00'}, []):
            self.assertIsNone(m.validate_request(bad, now)[0], bad)

    def test_symlink_oversize_and_foreign_owner_are_consumed_and_rejected(self):
        target = self.data / 'secret.txt'
        target.write_text('x')
        path = self.data / m.REQUEST_NAME
        os.symlink(target, path)
        self.assertIsNone(m.consume_request(self.data, owner_uid=None)[0])
        self.assertFalse(os.path.lexists(path))
        self.assertTrue(target.exists())
        path.write_text('{' + ' ' * 5000 + '}')
        self.assertEqual(m.consume_request(self.data, owner_uid=None)[1], 'Request is too large')
        self.assertFalse(path.exists())
        path.write_text('{}')
        self.assertIn('owner', m.consume_request(self.data, owner_uid=os.getuid() + 1)[1])
        self.assertFalse(path.exists())

    # status
    def test_check_lists_pending_commits_without_touching_checkout(self):
        sha = self.publish_new()
        self.assertEqual(m.check(self.app, self.data, self.lock), 0)
        status = self.status()
        self.assertEqual((status['current'], status['available'], status['state']), (self.first, sha, 'idle'))
        self.assertEqual(status['pending'], [{'commit': sha, 'subject': 'Add two'}])
        self.assertEqual(git(self.app, 'rev-parse', 'HEAD'), self.first)

    def test_status_write_replaces_planted_symlink(self):
        victim = Path(self.temp.name) / 'victim'
        victim.write_text('keep')
        os.symlink(victim, self.data / m.STATUS_NAME)
        m.check(self.app, self.data, self.lock)
        self.assertEqual(victim.read_text(), 'keep')
        self.assertFalse((self.data / m.STATUS_NAME).is_symlink())

    def test_check_does_not_overwrite_a_running_release(self):
        lock = m.try_lock(self.lock)
        self.addCleanup(lock.close)
        self.assertEqual(m.check(self.app, self.data, self.lock), 0)
        self.assertFalse((self.data / m.STATUS_NAME).exists())

    # apply
    def test_successful_request_fast_forwards_and_runs_release(self):
        sha = self.publish_new()
        self.request(sha)
        self.assertEqual(self.apply(), 0)
        self.assertEqual(git(self.app, 'rev-parse', 'HEAD'), sha)
        run = self.status()['run']
        self.assertEqual((run['result'], run['actor'], run['commit']), ('succeeded', 'member:7', sha))
        self.assertFalse((self.data / m.REQUEST_NAME).exists())
        self.assertIn('TIMING verify', (self.logs / 'last-release.log').read_text())

    def test_release_receives_only_the_fixed_command(self):
        sha = self.publish_new()
        self.request(sha)
        marker = Path(self.temp.name) / 'argv'
        command = [sys.executable, '-c', 'import sys,pathlib;pathlib.Path(%r).write_text(repr(sys.argv))' % str(marker), 'fixed']
        self.assertEqual(self.apply(command), 0)
        self.assertEqual(eval(marker.read_text()), ['-c', 'fixed'])

    def test_failed_release_is_reported_with_its_stage(self):
        sha = self.publish_new()
        self.request(sha)
        code = self.apply([sys.executable, '-c', 'print("TIMING isolated-gates 1s"); raise SystemExit(3)'])
        self.assertEqual(code, 1)
        run = self.status()['run']
        self.assertEqual((run['result'], run['stage']), ('failed', 'isolated-gates'))
        self.assertIn('exit 3', run['message'])

    def test_request_for_stale_commit_never_releases(self):
        old = self.publish_new('two')
        newest = self.publish_new('three')
        self.request(old)
        self.assertEqual(self.apply([sys.executable, '-c', 'raise SystemExit("must not run")']), 1)
        self.assertEqual(git(self.app, 'rev-parse', 'HEAD'), self.first)
        self.assertIn('moved', self.status()['run']['message'])
        self.assertEqual(self.status()['available'], newest)

    def test_dirty_checkout_is_never_overwritten(self):
        sha = self.publish_new()
        (self.app / 'local-edit').write_text('uncommitted')
        self.request(sha)
        self.assertEqual(self.apply([sys.executable, '-c', 'raise SystemExit("must not run")']), 1)
        self.assertEqual((self.app / 'local-edit').read_text(), 'uncommitted')
        self.assertEqual(git(self.app, 'rev-parse', 'HEAD'), self.first)

    def test_already_running_commit_is_refused(self):
        self.request(self.first)
        self.assertEqual(self.apply([sys.executable, '-c', 'raise SystemExit("must not run")']), 1)
        self.assertIn('already running', self.status()['run']['message'])

    def test_expired_and_malformed_requests_do_not_release(self):
        sha = self.publish_new()
        old = m.iso(m.utc_now() - timedelta(minutes=30))
        self.request(sha, requested_at=old)
        self.assertEqual(self.apply([sys.executable, '-c', 'raise SystemExit("must not run")']), 1)
        self.assertEqual(git(self.app, 'rev-parse', 'HEAD'), self.first)
        self.assertFalse((self.data / m.REQUEST_NAME).exists())

    def test_busy_runner_leaves_the_request_for_later(self):
        sha = self.publish_new()
        self.request(sha)
        lock = m.try_lock(self.lock)
        self.addCleanup(lock.close)
        self.assertEqual(self.apply(), 75)
        self.assertTrue((self.data / m.REQUEST_NAME).exists())

    def test_no_request_is_a_noop(self):
        self.assertEqual(self.apply(), 0)
        self.assertFalse((self.data / m.STATUS_NAME).exists())

    def test_running_commit_prefers_the_verified_release_state(self):
        self.publish_new()
        (self.app / 'deploy').mkdir()
        (self.app / 'deploy/release-state.json').write_text(json.dumps({'source_commit': 'c' * 40}))
        self.assertEqual(m.running_commit(self.app), 'c' * 40)


class InstallerTests(unittest.TestCase):
    def test_units_run_only_the_installed_runner(self):
        spec = importlib.util.spec_from_file_location('installer', Path(__file__).with_name('install-release-runner.py'))
        installer = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(installer)
        units = installer.units()
        self.assertEqual(sorted(units), ['arenaturka-release-apply.path', 'arenaturka-release-apply.service',
                                         'arenaturka-release-check.service', 'arenaturka-release-check.timer'])
        self.assertIn('PathExists=/opt/arenaturka-astro/data/release-request.json', units['arenaturka-release-apply.path'])
        self.assertIn('PrivateTmp=false', units['arenaturka-release-apply.service'])
        for name in ('arenaturka-release-apply.service', 'arenaturka-release-check.service'):
            execs = [line for line in units[name].splitlines() if line.startswith('ExecStart=')]
            self.assertEqual(len(execs), 1)
            self.assertRegex(execs[0], r'^ExecStart=/usr/bin/python3 /usr/local/sbin/arenaturka-release-runner (apply|check)$')


if __name__ == '__main__':
    unittest.main()
