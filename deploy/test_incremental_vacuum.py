import importlib.util
from pathlib import Path
import sqlite3
import unittest
import tempfile
spec=importlib.util.spec_from_file_location('incremental',Path(__file__).with_name('enable-incremental-vacuum.py'))
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
class IncrementalConversionTests(unittest.TestCase):
    def test_preserves_schema_values_blobs_sequences_and_source(self):
        with sqlite3.connect(':memory:') as source, sqlite3.connect(':memory:') as target:
            source.executescript("CREATE TABLE records(id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT, data BLOB); CREATE INDEX body_idx ON records(body); INSERT INTO records(body,data) VALUES('Türkçe',x'0012'); INSERT INTO records(body) VALUES('deleted'); DELETE FROM records WHERE id=2; PRAGMA user_version=25;")
            before=module.fingerprint(source)
            result=module.convert(source,target)
            self.assertTrue(result['allValuesAndSchemaPreserved'])
            self.assertEqual(module.fingerprint(source),before)
            self.assertEqual(module.fingerprint(target),before)
            self.assertEqual(target.execute('PRAGMA auto_vacuum').fetchone()[0],2)
    def test_refuses_broken_foreign_keys(self):
        with sqlite3.connect(':memory:') as source, sqlite3.connect(':memory:') as target:
            source.executescript('CREATE TABLE parent(id PRIMARY KEY); CREATE TABLE child(id REFERENCES parent(id)); INSERT INTO child VALUES(42);')
            with self.assertRaises(RuntimeError):module.convert(source,target)

    def test_wal_install_preserves_inode_values_and_mode(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/'live.sqlite'
            with sqlite3.connect(path) as live, sqlite3.connect(':memory:') as target:
                live.execute('PRAGMA journal_mode=WAL')
                live.executescript("CREATE TABLE sample(id INTEGER PRIMARY KEY, value); INSERT INTO sample VALUES(4,'preserved');")
                before=module.fingerprint(live);inode=path.stat().st_ino
                module.convert(live,target)
                target.backup(live)
                module.validate(live)
                self.assertEqual(module.fingerprint(live),before)
                self.assertEqual(path.stat().st_ino,inode)
                self.assertEqual(live.execute('PRAGMA auto_vacuum').fetchone()[0],2)
                self.assertEqual(live.execute('PRAGMA journal_mode').fetchone()[0],'wal')
