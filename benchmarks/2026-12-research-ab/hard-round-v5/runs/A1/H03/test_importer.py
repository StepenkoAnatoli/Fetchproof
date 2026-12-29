"""Offline unit tests for importer.batch_import (CPython 3.13)."""

from __future__ import annotations

import os
import sqlite3
import tempfile
import unittest
from pathlib import Path

from importer import batch_import

SCHEMA_SQL = """
CREATE TABLE P(id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE C(id INTEGER PRIMARY KEY, pid INTEGER NOT NULL REFERENCES P(id) DEFERRABLE INITIALLY DEFERRED);
"""


def make_db(tmpdir: str) -> Path:
    db_path = Path(tmpdir) / "test.db"
    conn = sqlite3.connect(db_path, autocommit=True)
    try:
        conn.executescript(SCHEMA_SQL)
    finally:
        conn.close()
    return db_path


def fetch_all(db_path: Path) -> tuple[list[tuple], list[tuple]]:
    conn = sqlite3.connect(db_path, autocommit=True)
    try:
        p_rows = conn.execute("SELECT id, name FROM P ORDER BY id").fetchall()
        c_rows = conn.execute("SELECT id, pid FROM C ORDER BY id").fetchall()
        return p_rows, c_rows
    finally:
        conn.close()


class TestBatchImport(unittest.TestCase):
    def test_child_before_parent_deferred_fk_succeeds(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = make_db(tmp)
            records = [
                ("C", 10, 1),
                ("P", 1, "parent-one"),
                ("C", 11, 2),
                ("P", 2, "parent-two"),
            ]
            count = batch_import(db, records)
            self.assertEqual(count, 4)
            self.assertEqual(fetch_all(db), ([(1, "parent-one"), (2, "parent-two")], [(10, 1), (11, 2)]))

    def test_missing_parent_fails_at_commit_and_rolls_back(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = make_db(tmp)
            records = [
                ("P", 1, "ok"),
                ("C", 10, 999),
            ]
            with self.assertRaises(sqlite3.IntegrityError):
                batch_import(db, records)
            self.assertEqual(fetch_all(db), ([], []))

    def test_generator_raises_midstream_rolls_back_and_reraises(self) -> None:
        class MidstreamBoom(RuntimeError):
            pass

        def gen():
            yield ("P", 1, "first")
            yield ("C", 10, 1)
            raise MidstreamBoom("network dropped")

        with tempfile.TemporaryDirectory() as tmp:
            db = make_db(tmp)
            with self.assertRaises(MidstreamBoom):
                batch_import(db, gen())
            self.assertEqual(fetch_all(db), ([], []))

    def test_preserves_exact_text(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = make_db(tmp)
            tricky = [
                "  leading and trailing  ",
                "line1\nline2\r\n\ttab",
                "O'Reilly; DROP TABLE P;--",
                "00123",
                "שלום 🌍 日本語",
                "",
            ]
            records = [("P", i + 1, s) for i, s in enumerate(tricky)]
            count = batch_import(db, records)
            self.assertEqual(count, len(tricky))
            p_rows, _ = fetch_all(db)
            self.assertEqual([r[1] for r in p_rows], tricky)

    def test_empty_records_returns_zero(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = make_db(tmp)
            self.assertEqual(batch_import(db, iter(())), 0)
            self.assertEqual(fetch_all(db), ([], []))

    def test_invalid_record_kind_rolls_back(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = make_db(tmp)
            with self.assertRaises(ValueError):
                batch_import(db, [("P", 1, "ok"), ("X", 2, "bad")])
            self.assertEqual(fetch_all(db), ([], []))

    def test_duplicate_pk_rolls_back_earlier_rows(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = make_db(tmp)
            with self.assertRaises(sqlite3.IntegrityError):
                batch_import(db, [("P", 1, "a"), ("P", 1, "dup")])
            self.assertEqual(fetch_all(db), ([], []))

    def test_connection_closed_on_success_and_failure(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = make_db(tmp)
            batch_import(db, [("P", 1, "ok")])
            os.remove(db)
            self.assertFalse(db.exists())

            db2 = make_db(tmp)
            with self.assertRaises(sqlite3.IntegrityError):
                batch_import(db2, [("C", 1, 42)])
            os.remove(db2)
            self.assertFalse(db2.exists())


if __name__ == "__main__":
    unittest.main()
