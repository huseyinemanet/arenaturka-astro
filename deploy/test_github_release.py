import copy
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch


def module(name, filename):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(filename))
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


gateway = module('github_release', 'github-release.py')
release = module('release_for_gateway', 'release.py')
backup = module('drive_backup_for_gateway', 'drive-backup.py')


class GatewayAuthorizationTests(unittest.TestCase):
    def setUp(self):
        self.request = {'sha': 'a' * 40, 'run_id': 123, 'attempt': 2, 'token': 'synthetic-test-token'}
        self.run = {'id': 123, 'run_attempt': 2, 'event': 'workflow_dispatch',
                    'head_branch': 'main', 'head_sha': 'a' * 40, 'path': gateway.WORKFLOW,
                    'status': 'in_progress', 'repository': {'id': gateway.REPO_ID, 'full_name': gateway.REPO}}
        self.jobs = {'total_count': 3, 'jobs': [
            {'name': 'Verify', 'conclusion': 'success', 'status': 'completed'},
            {'name': 'Recovery', 'conclusion': 'success', 'status': 'completed'},
            {'name': 'Publish', 'status': 'in_progress'}]}

    def test_current_manual_run_with_passed_tests_is_accepted(self):
        gateway.request_fields(self.request)
        gateway.verify_run(self.request, self.run, self.jobs)

    def test_wrong_repository_event_revision_branch_workflow_or_replayed_run_is_rejected(self):
        for key, value in [('id', 124), ('run_attempt', 1), ('event', 'push'),
                           ('head_branch', 'feature'), ('head_sha', 'b' * 40),
                           ('path', '.github/workflows/other.yml'), ('status', 'completed'),
                           ('repository', {'id': 1, 'full_name': gateway.REPO}),
                           ('repository', {'id': gateway.REPO_ID, 'full_name': 'other/repo'})]:
            with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                gateway.verify_run(self.request, dict(self.run, **{key: value}), self.jobs)

    def test_skipped_failed_missing_or_duplicate_verification_is_rejected(self):
        for index in (0, 1):
            for conclusion in ('failure', 'skipped', 'cancelled', 'timed_out', None):
                jobs = copy.deepcopy(self.jobs)
                jobs['jobs'][index]['conclusion'] = conclusion
                with self.subTest(job=index, conclusion=conclusion), self.assertRaises(ValueError):
                    gateway.verify_run(self.request, self.run, jobs)
            for status in ('queued', 'in_progress'):
                jobs = copy.deepcopy(self.jobs)
                jobs['jobs'][index]['status'] = status
                with self.subTest(job=index, status=status), self.assertRaises(ValueError):
                    gateway.verify_run(self.request, self.run, jobs)
            for entries in (
                    [job for position, job in enumerate(self.jobs['jobs']) if position != index],
                    self.jobs['jobs'] + [self.jobs['jobs'][index]]):
                with self.subTest(job=index, entries=entries), self.assertRaises(ValueError):
                    gateway.verify_run(self.request, self.run, {'total_count': len(entries), 'jobs': entries})
        for jobs in ([], self.jobs['jobs'] * 2, [self.jobs['jobs'][0]]):
            with self.assertRaises(ValueError):
                gateway.verify_run(self.request, self.run, {'total_count': len(jobs), 'jobs': jobs})

    def test_command_injection_and_unexpected_fields_are_rejected(self):
        for key, value in [('sha', 'main;touch /tmp/unwanted'), ('run_id', '../other'),
                           ('attempt', True), ('token', 'invalid\nheader'), ('token', '')]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                gateway.request_fields(dict(self.request, **{key: value}))
        with self.assertRaises(ValueError):
            gateway.request_fields(dict(self.request, command='anything'))

    def test_untrusted_origin_dirty_source_and_new_main_stop_before_merge(self):
        cases = [[('wrong-origin')], [gateway.SOURCE, 'main', ' M source'],
                 [gateway.SOURCE, 'main', '', 'b' * 40 + ' refs/heads/main']]
        for responses in cases:
            with patch.object(gateway, 'git', side_effect=responses) as git:
                with self.assertRaises(RuntimeError):
                    gateway.prepare_checkout('a' * 40)
                self.assertFalse(any(call.args[0] == 'merge' for call in git.call_args_list))

    def test_inherited_lock_is_real_and_excludes_a_separate_process(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'release.lock'
            with release.release_lock(path=str(path)) as owner:
                with release.release_lock(owner.fileno(), path=str(path)):
                    check = subprocess.run(['python3', '-c',
                        'import fcntl,sys; f=open(sys.argv[1],"a"); fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)', str(path)],
                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                    self.assertNotEqual(check.returncode, 0)
                with (Path(directory) / 'other.lock').open('a') as unrelated:
                    with self.assertRaisesRegex(RuntimeError, 'not the deployment lock'):
                        release.release_lock(unrelated.fileno(), path=str(path))

    def test_expected_revision_rejects_before_any_release_work(self):
        with patch.object(release, 'release_lock'), patch.object(release, 'reviewed_commit', side_effect=RuntimeError('wrong revision')), patch.object(release, 'inspect') as inspect:
            with self.assertRaises(RuntimeError):
                release.deploy(Path('/unused'), Path('/unused-secret'), 'a' * 40)
            inspect.assert_not_called()

    def test_recovery_source_rejects_a_bundle_missing_the_deployed_commit(self):
        with patch.object(backup, 'run', side_effect=[b'a'*40+b'\n', backup.BackupError('missing')]):
            with self.assertRaises(backup.BackupError):
                backup.verify_recovery_source()


if __name__ == '__main__':
    unittest.main()
