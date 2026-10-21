import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec=importlib.util.spec_from_file_location('host_security',Path(__file__).with_name('install-host-security.py'))
host=importlib.util.module_from_spec(spec);spec.loader.exec_module(host)

class HostSecurityTests(unittest.TestCase):
    def test_failed_validation_restores_both_existing_and_absent_configs_before_reload(self):
        with tempfile.TemporaryDirectory() as directory:
            old,new=Path(directory)/'old.conf',Path(directory)/'new.conf'
            old.write_text('original')
            with patch.object(host,'run',side_effect=[RuntimeError('invalid config'),'valid original']) as run:
                with self.assertRaisesRegex(RuntimeError,'invalid config'):
                    host.install({old:'changed',new:'new'},['validate'],['reload'])
                self.assertEqual([call.args for call in run.call_args_list],[('validate',),('validate',)])
            self.assertEqual(old.read_text(),'original');self.assertFalse(new.exists())

    def test_validated_config_is_installed_before_reload(self):
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'config'
            with patch.object(host,'run') as run:
                host.install({path:'reviewed'},['validate'],['reload'])
                self.assertEqual([call.args for call in run.call_args_list],[('validate',),('reload',)])
            self.assertEqual(path.read_text(),'reviewed')

if __name__=='__main__':unittest.main()
