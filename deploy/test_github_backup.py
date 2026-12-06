"""Exercise real Git transfer, conflict refusal and concurrent-source detection."""
import importlib.util
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('github_backup', Path(__file__).with_name('github-backup.py'))
copy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(copy)


class GitHubBackupTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.work = self.root / 'work'
        self.source = self.root / 'source.git'
        self.target = self.root / 'target.git'
        self.run_git('init', '-b', 'main', str(self.work))
        self.run_git('-C', str(self.work), 'config', 'user.name', 'Copy test')
        self.run_git('-C', str(self.work), 'config', 'user.email', 'copy@example.invalid')
        self.commit('first')
        self.run_git('-C', str(self.work), 'branch', 'baseline/original')
        self.run_git('-C', str(self.work), 'tag', 'verified-example')
        self.run_git('-C', str(self.work), 'notes', '--ref=release-attestations', 'add', '-m', 'synthetic')
        self.run_git('clone', '--mirror', str(self.work), str(self.source))
        self.run_git('init', '--bare', str(self.target))

    def refs(self, repository):
        output = self.run_git('--git-dir=' + str(repository), 'for-each-ref', '--format=%(objectname) %(refname)')
        return {ref: sha for sha, ref in (line.split() for line in output.splitlines())}

    def run_git(self, *args):
        return subprocess.check_output(['git', *args], stderr=subprocess.DEVNULL, text=True).strip()

    def commit(self, text):
        (self.work / 'source.txt').write_text(text)
        self.run_git('-C', str(self.work), 'add', 'source.txt')
        self.run_git('-C', str(self.work), 'commit', '-m', text)

    def test_all_public_git_namespaces_copy_and_repeat_without_source_mutation(self):
        initial = self.refs(self.source)
        result = copy.synchronize(self.target, str(self.source))
        self.assertEqual(initial, result)
        self.assertEqual(initial, self.refs(self.target))
        self.assertIn('refs/notes/release-attestations', result)
        self.assertIn('refs/heads/baseline/original', result)
        self.assertIn('refs/tags/verified-example', result)
        self.assertEqual(result, copy.synchronize(self.target, str(self.source)))
        self.assertEqual(initial, self.refs(self.source))

    def test_divergent_target_refuses_atomically_and_keeps_target_only_refs(self):
        original = copy.synchronize(self.target, str(self.source))
        self.commit('target-only change')
        self.run_git('-C', str(self.work), 'push', str(self.target), 'main', 'main:refs/heads/target-only')
        target_before = self.refs(self.target)
        self.run_git('-C', str(self.work), 'reset', '--hard', original['refs/heads/main'])
        self.commit('canonical change')
        self.run_git('-C', str(self.work), 'push', str(self.source), 'main', 'main:refs/heads/new-canonical')
        with self.assertRaises(RuntimeError):
            copy.synchronize(self.target, str(self.source))
        self.assertEqual(target_before, self.refs(self.target))
        self.assertNotIn('refs/heads/new-canonical', self.refs(self.target))

    def test_changed_source_is_not_reported_as_success(self):
        actual = self.refs(self.source)
        changed = dict(actual, **{'refs/heads/new': actual['refs/heads/main']})
        with patch.object(copy, 'remote_refs', side_effect=[actual, changed]):
            with self.assertRaisesRegex(RuntimeError, 'changed during copying'):
                copy.synchronize(self.target, str(self.source))

    def test_missing_main_and_unreachable_target_fail_without_source_changes(self):
        before = self.refs(self.source)
        with self.assertRaises(RuntimeError):
            copy.synchronize(self.target, str(self.root / 'nonexistent.git'))
        self.assertEqual(before, self.refs(self.source))
        self.run_git('--git-dir=' + str(self.source), 'update-ref', '-d', 'refs/heads/main')
        with self.assertRaisesRegex(RuntimeError, 'main is missing'):
            copy.synchronize(self.target, str(self.source))


if __name__ == '__main__':
    unittest.main()
