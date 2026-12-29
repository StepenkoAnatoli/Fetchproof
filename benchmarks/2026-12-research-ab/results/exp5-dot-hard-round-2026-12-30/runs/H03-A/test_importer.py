import sqlite3
import tempfile
import unittest
from pathlib import Path

from importer import batch_import


class AtomicImportTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "test.sqlite3"
        con = sqlite3.connect(self.path, autocommit=True)
        try:
            con.execute("CREATE TABLE P(id INTEGER PRIMARY KEY, name TEXT NOT NULL)")
            con.execute(
                "CREATE TABLE C(id INTEGER PRIMARY KEY, pid INTEGER NOT NULL "
                "REFERENCES P(id) DEFERRABLE INITIALLY DEFERRED)"
            )
        finally:
            con.close()

    def rows(self):
        con = sqlite3.connect(self.path, autocommit=True)
        try:
            return (
                con.execute("SELECT * FROM P ORDER BY id").fetchall(),
                con.execute("SELECT * FROM C ORDER BY id").fetchall(),
            )
        finally:
            con.close()

    def test_child_first_exact_text_and_count(self):
        name = "  O'Brian\nעברית🪴\u0000e\u0301  "
        self.assertEqual(batch_import(self.path, iter([
            ("C", 7, 2), ("P", 2, name), ("C", 8, 2),
        ])), 3)
        self.assertEqual(self.rows(), ([(2, name)], [(7, 2), (8, 2)]))

    def test_missing_parent_at_commit_rolls_back(self):
        with self.assertRaises(sqlite3.IntegrityError):
            batch_import(self.path, [("P", 1, "valid"), ("C", 3, 4)])
        self.assertEqual(self.rows(), ([], []))

    def test_duplicate_rolls_back(self):
        with self.assertRaises(sqlite3.IntegrityError):
            batch_import(self.path, [("P", 1, "one"), ("P", 1, "two")])
        self.assertEqual(self.rows(), ([], []))

    def test_generator_original_exception(self):
        original = RuntimeError("generator stopped")
        def records():
            yield ("P", 1, "one")
            yield ("C", 5, 1)
            raise original
        with self.assertRaises(RuntimeError) as caught:
            batch_import(self.path, records())
        self.assertIs(caught.exception, original)
        self.assertEqual(self.rows(), ([], []))

    def test_empty(self):
        self.assertEqual(batch_import(self.path, iter(())), 0)
        self.assertEqual(self.rows(), ([], []))

    def test_failed_batch_preserves_prior_rows(self):
        batch_import(self.path, [("P", 9, "existing")])
        with self.assertRaises(ValueError):
            batch_import(self.path, [("P", 2, "new"), ("unknown", 3, 4)])
        self.assertEqual(self.rows(), ([(9, "existing")], []))


if __name__ == "__main__":
    unittest.main()
