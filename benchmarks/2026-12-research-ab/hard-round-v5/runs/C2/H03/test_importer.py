"""Offline unit tests for importer.batch_import (run under python3.13 -W error)."""

import os
import sqlite3
import tempfile
import unittest
from importer import batch_import


SCHEMA_SQL = """
CREATE TABLE P(id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE C(id INTEGER PRIMARY KEY, pid INTEGER NOT NULL REFERENCES P(id) DEFERRABLE INITIALLY DEFERRED);
"""


class TestBatchImport(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self.tmpdir.name, "test.db")
        conn = sqlite3.connect(self.db_path, autocommit=True)
        try:
            conn.executescript(SCHEMA_SQL)
        finally:
            conn.close()

    def tearDown(self):
        self.tmpdir.cleanup()

    def _dump(self):
        conn = sqlite3.connect(self.db_path, autocommit=True)
        try:
            p_rows = conn.execute("SELECT id, name FROM P ORDER BY id").fetchall()
            c_rows = conn.execute("SELECT id, pid FROM C ORDER BY id").fetchall()
            return p_rows, c_rows
        finally:
            conn.close()

    def test_child_before_parent_and_exact_text(self):
        exact_text = "  O'Brien\nLine2\t\"quoted\"\u200b—日本語  "
        records = [
            ("C", 100, 1),
            ("P", 1, exact_text),
            ("C", 101, 1),
        ]
        count = batch_import(self.db_path, records)
        self.assertEqual(count, 3)
        p_rows, c_rows = self._dump()
        self.assertEqual(p_rows, [(1, exact_text)])
        self.assertEqual(c_rows, [(100, 1), (101, 1)])

    def test_missing_parent_fails_at_commit_and_rolls_back(self):
        records = [
            ("P", 1, "valid"),
            ("C", 100, 999),  # missing parent -> deferred FK failure at COMMIT
        ]
        with self.assertRaises(sqlite3.IntegrityError):
            batch_import(self.db_path, records)
        self.assertEqual(self._dump(), ([], []))

    def test_generator_raising_midstream_rolls_back_and_reraises(self):
        class BoomError(RuntimeError):
            pass

        def gen():
            yield ("P", 1, "alpha")
            yield ("C", 10, 1)
            raise BoomError("stream failed")

        with self.assertRaises(BoomError):
            batch_import(self.db_path, gen())
        self.assertEqual(self._dump(), ([], []))

    def test_empty_batch(self):
        self.assertEqual(batch_import(self.db_path, []), 0)
        self.assertEqual(self._dump(), ([], []))

    def test_duplicate_pk_rolls_back_all(self):
        records = [
            ("P", 1, "first"),
            ("P", 1, "dup"),
        ]
        with self.assertRaises(sqlite3.IntegrityError):
            batch_import(self.db_path, records)
        self.assertEqual(self._dump(), ([], []))

    def test_invalid_record_tag_rolls_back_all(self):
        records = [
            ("P", 1, "first"),
            ("X", 2, "bad"),
        ]
        with self.assertRaises(ValueError):
            batch_import(self.db_path, records)
        self.assertEqual(self._dump(), ([], []))


if __name__ == "__main__":
    unittest.main()
