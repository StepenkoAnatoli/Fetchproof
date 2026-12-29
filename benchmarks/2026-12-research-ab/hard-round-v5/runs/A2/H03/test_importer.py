"""Offline unit tests for importer.batch_import."""

import os
import sqlite3
import tempfile
import unittest

from importer import batch_import


def _make_db(path: str) -> None:
    conn = sqlite3.connect(path, autocommit=True)
    try:
        conn.execute("CREATE TABLE P(id INTEGER PRIMARY KEY, name TEXT NOT NULL);")
        conn.execute(
            "CREATE TABLE C(id INTEGER PRIMARY KEY, pid INTEGER NOT NULL "
            "REFERENCES P(id) DEFERRABLE INITIALLY DEFERRED);"
        )
    finally:
        conn.close()


def _dump(path: str) -> tuple[list[tuple], list[tuple]]:
    conn = sqlite3.connect(path, autocommit=True)
    try:
        p = conn.execute("SELECT id, name FROM P ORDER BY id").fetchall()
        c = conn.execute("SELECT id, pid FROM C ORDER BY id").fetchall()
        return p, c
    finally:
        conn.close()


class TestBatchImport(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self.tmpdir.name, "test.db")
        _make_db(self.db_path)

    def tearDown(self):
        self.tmpdir.cleanup()

    def test_child_before_parent_and_exact_text(self):
        weird_text = "  007 'quoted' \"dbl\"\n\t🚀; DROP TABLE P;--  "
        records = [
            ("C", 10, 1),
            ("P", 1, weird_text),
            ("P", 2, ""),
            ("C", 11, 2),
        ]
        count = batch_import(self.db_path, records)
        self.assertEqual(count, 4)
        p, c = _dump(self.db_path)
        self.assertEqual(p, [(1, weird_text), (2, "")])
        self.assertEqual(c, [(10, 1), (11, 2)])

    def test_orphan_child_rolls_back_and_raises_integrity_error(self):
        records = [
            ("P", 1, "ok"),
            ("C", 10, 999),  # missing parent -> fails at COMMIT
        ]
        with self.assertRaises(sqlite3.IntegrityError):
            batch_import(self.db_path, records)
        self.assertEqual(_dump(self.db_path), ([], []))

    def test_midstream_generator_error_rolls_back_and_reraises(self):
        class CustomBoom(RuntimeError):
            pass

        def gen():
            yield ("P", 1, "first")
            yield ("C", 10, 1)
            raise CustomBoom("midstream failure")

        with self.assertRaises(CustomBoom):
            batch_import(self.db_path, gen())
        self.assertEqual(_dump(self.db_path), ([], []))

    def test_duplicate_pk_rolls_back(self):
        records = [
            ("P", 1, "first"),
            ("P", 1, "dup"),
        ]
        with self.assertRaises(sqlite3.IntegrityError):
            batch_import(self.db_path, records)
        self.assertEqual(_dump(self.db_path), ([], []))

    def test_empty_batch(self):
        self.assertEqual(batch_import(self.db_path, []), 0)
        self.assertEqual(_dump(self.db_path), ([], []))

    def test_invalid_record_rolls_back(self):
        records = [("P", 1, "ok"), ("X", 2, "bad")]
        with self.assertRaises(ValueError):
            batch_import(self.db_path, records)
        self.assertEqual(_dump(self.db_path), ([], []))


if __name__ == "__main__":
    unittest.main()
