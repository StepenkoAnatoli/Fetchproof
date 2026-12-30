import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from importer import batch_import

SCHEMA = """CREATE TABLE P(id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE C(id INTEGER PRIMARY KEY, pid INTEGER NOT NULL REFERENCES P(id)
DEFERRABLE INITIALLY DEFERRED);"""


class ImportTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.db = Path(self.temp.name) / "test.sqlite"
        con = sqlite3.connect(self.db, autocommit=True)
        con.executescript(SCHEMA)
        con.close()

    def rows(self):
        con = sqlite3.connect(self.db, autocommit=True)
        try:
            return (con.execute("SELECT * FROM P ORDER BY id").fetchall(),
                    con.execute("SELECT * FROM C ORDER BY id").fetchall())
        finally:
            con.close()

    def test_child_first_and_exact_text(self):
        text = "  O'Neil\nא漢🙂\x00 ; -- "
        self.assertEqual(batch_import(self.db, iter([("C", 5, 7), ("P", 7, text)])), 2)
        self.assertEqual(self.rows(), ([(7, text)], [(5, 7)]))

    def test_empty(self):
        self.assertEqual(batch_import(self.db, iter([])), 0)
        self.assertEqual(self.rows(), ([], []))

    def test_deferred_failure_at_commit(self):
        with self.assertRaises(sqlite3.IntegrityError):
            batch_import(self.db, [("P", 1, "kept?"), ("C", 2, 99)])
        self.assertEqual(self.rows(), ([], []))

    def test_generator_failure_identity_and_prior_rows_preserved(self):
        self.assertEqual(batch_import(self.db, [("P", 1, "before")]), 1)
        expected = KeyboardInterrupt("interrupted")
        def stream():
            yield ("P", 2, "new")
            yield ("C", 3, 2)
            raise expected
        with self.assertRaises(KeyboardInterrupt) as got:
            batch_import(self.db, stream())
        self.assertIs(got.exception, expected)
        self.assertEqual(self.rows(), ([(1, "before")], []))

    def test_immediate_constraint(self):
        with self.assertRaises(sqlite3.IntegrityError):
            batch_import(self.db, [("P", 1, "a"), ("P", 1, "b")])
        self.assertEqual(self.rows(), ([], []))

    def test_connection_closed_after_success_and_failure(self):
        real = sqlite3.connect
        for records in ([("P", 1, "ok")], [("C", 2, 99)]):
            opened = []
            def tracking(*args, **kwargs):
                con = real(*args, **kwargs)
                opened.append(con)
                return con
            with patch("importer.sqlite3.connect", side_effect=tracking):
                try:
                    batch_import(self.db, records)
                except sqlite3.IntegrityError:
                    self.assertEqual(records[0][0], "C")
            self.assertEqual(len(opened), 1)
            with self.assertRaises(sqlite3.ProgrammingError):
                opened[0].execute("SELECT 1")

if __name__ == "__main__":
    unittest.main()
