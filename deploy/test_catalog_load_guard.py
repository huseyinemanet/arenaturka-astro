import importlib.util
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('catalog_guard', Path(__file__).with_name('catalog-load-guard.py'))
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)

class CatalogGuardTests(unittest.TestCase):
    def test_roundtrip_preserves_security_configuration(self):
        original = 'proxy_pass http://127.0.0.1:14321;\n# CSP and HSTS unchanged\n'
        enabled = guard.snippet(original, True)
        self.assertEqual(guard.snippet(enabled, True), enabled)
        self.assertEqual(guard.snippet(enabled, False), original)
        self.assertIn('limit_conn arena_catalog_guard 1;', enabled)
        with self.assertRaises(RuntimeError):
            guard.snippet(original + guard.BEGIN, False)

    def test_failed_validation_restores_files_without_reload(self):
        with tempfile.TemporaryDirectory() as root:
            root = Path(root)
            (root / 'snippets').mkdir(); (root / 'conf.d').mkdir()
            extra = root / 'snippets/arenaturka-extra.conf'
            extra.write_text('existing configuration\n')
            with patch.object(guard.subprocess, 'run', side_effect=[subprocess.CalledProcessError(1, 'nginx'), None]) as run:
                with self.assertRaises(subprocess.CalledProcessError):
                    guard.install(True, root)
            self.assertEqual(extra.read_text(), 'existing configuration\n')
            self.assertFalse((root / 'conf.d/arenaturka-catalog-guard.conf').exists())
            self.assertTrue(all(c.args[0] == ['nginx', '-t'] for c in run.call_args_list))

    def test_enable_disable_validates_then_reloads(self):
        with tempfile.TemporaryDirectory() as root:
            root = Path(root)
            (root / 'snippets').mkdir(); (root / 'conf.d').mkdir()
            extra = root / 'snippets/arenaturka-extra.conf'; extra.write_text('original\n')
            with patch.object(guard.subprocess, 'run') as run:
                guard.install(True, root)
                self.assertTrue((root / 'conf.d/arenaturka-catalog-guard.conf').exists())
                guard.install(False, root)
            self.assertEqual(extra.read_text(), 'original\n')
            self.assertEqual([c.args[0] for c in run.call_args_list], [['nginx','-t'],['systemctl','reload','nginx']] * 2)
