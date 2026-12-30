"""Offline unit tests for importer.batch_import on CPython 3.13."""

from __future__ import annotations

import os
import sqlite3
import tempfile
import unittest

from importer import batch_import

SCHEMA = """
CREATE TABLE P(id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE C(id INTEGER PRIMARY KEY, pid INTEGER NOT NULL REFERENCES P(id) DEFERRABLE INITIALLY DEFERRED);
"""


def make_db(tmpdir: str) -> str:
    path = os.path.join(tmpdir, "test.db")
    conn = sqlite3.connect(path, autocommit=True)
    try:
        conn.executescript(SCHEMA)
    finally:
        conn.close()
    return path


def read_all(path: str) -> tuple[list[tuple], list[tuple]]:
    conn = sqlite3.connect(path, autocommit=True)
    try:
        p = conn.execute("SELECT id, name FROM P ORDER BY id").fetchall()
        c = conn.execute("SELECT id, pid FROM C ORDER BY id").fetchall()
        return p, c
    finally:
        conn.close()


class TestBatchImport(unittest.TestCase):
    def test_parent_and_child_and_exact_text(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            db = make_db(td)
            records = [
                ("P", 1, "  00123  "),
                ("P", 2, "O'Brien\nline2 — café"),
                ("P", 3, ""),
                ("C", 10, 1),
                ("C", 11, 2),
            ]
            count = batch_import(db, records)
            self.assertEqual(count, 5)
            p, c = read_all(db)
            self.assertEqual(p, [(1, "  00123  "), (2, "O'Brien\nline2 — café"), (3, "")])
            self.assertEqual(c, [(10, 1), (11, 2)])

    def test_child_before_parent_deferred_fk_succeeds(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            db = make_db(td)
            records = [
                ("C", 100, 7),
                ("P", 7, "late-parent"),
            ]
            count = batch_import(db, records)
            self.assertEqual(count, 2)
            p, c = read_all(db)
            self.assertEqual(p, [(7, "late-parent")])
            self.assertEqual(c, [(100, 7)])

    def test_unresolved_fk_rolls_back_and_raises(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            db = make_db(td)
            records = [
                ("P", 1, "ok-parent"),
                ("C", 99, 999),  # missing parent 999
            ]
            with self.assertRaises(sqlite3.IntegrityError):
                batch_import(db, records)
            p, c = read_all(db)
            self.assertEqual(p, [])
            self.assertEqual(c, [])

    def test_midstream_generator_error_rolls_back_and_reraises_original(self) -> None:
        class CustomBoom(RuntimeError):
            pass

        def gen():
            yield ("P", 1, "first")
            yield ("C", 10, 1)
            raise CustomBoom("midstream failure")

        with tempfile.TemporaryDirectory() as td:
            db = make_db(td)
            with self.assertRaises(CustomBoom) as ctx:
                batch_import(db, gen())
            self.assertEqual(str(ctx.exception), "midstream failure")
            p, c = read_all(db)
            self.assertEqual(p, [])
            self.assertEqual(c, [])

    def test_invalid_record_rolls_back_and_raises(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            db = make_db(td)
            with self.assertRaises(ValueError):
                batch_import(db, [("P", 1, "first"), ("X", 2, "bad")])
            p, c = read_all(db)
            self.assertEqual(p, [])
            self.assertEqual(c, [])

    def test_empty_batch(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            db = make_db(td)
            self.assertEqual(batch_import(db, ()), 0)
            p, c = read_all(db)
            self.assertEqual(p, [])
            self.assertEqual(c, [])


if __name__ == "__main__":
    unittest.main()
