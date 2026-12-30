"""Atomic SQLite batch importer for tables P and C using CPython 3.13 sqlite3.

Standard library only; uses modern PEP 249 transaction control (Connection.autocommit).
"""

from __future__ import annotations

import os
import sqlite3
from typing import Iterable, Tuple, Union

Record = Union[Tuple[str, int, str], Tuple[str, int, int]]


def batch_import(path: Union[str, os.PathLike[str]], records: Iterable[Record]) -> int:
    """Import P and C records atomically into an existing SQLite database.

    Connects in autocommit=True mode first so PRAGMA foreign_keys = ON executes
    outside any transaction (SQLite silently ignores PRAGMA foreign_keys inside
    a transaction), verifies enforcement is active, then switches to modern
    PEP 249 transaction control (conn.autocommit = False) to execute the entire
    batch in a single transaction.

    Returns the number of applied records only after COMMIT succeeds.
    On any failure, rolls back all changes, closes the connection, and re-raises
    the original exception.
    """
    conn = sqlite3.connect(path, autocommit=True)
    try:
        conn.execute("PRAGMA foreign_keys = ON")
        row = conn.execute("PRAGMA foreign_keys").fetchone()
        if row != (1,):
            raise sqlite3.OperationalError("SQLite foreign key enforcement is not enabled")

        # Enter modern PEP 249 transaction control: sqlite3 opens a BEGIN DEFERRED
        # transaction immediately, keeping the whole batch atomic so DEFERRABLE
        # INITIALLY DEFERRED foreign keys are validated at COMMIT.
        conn.autocommit = False

        applied = 0
        for record in records:
            if not isinstance(record, tuple) or len(record) != 3:
                raise ValueError(f"Expected 3-tuple record, got: {record!r}")
            kind, first, second = record
            if kind == "P":
                if not isinstance(second, str):
                    raise ValueError(f"Parent name must be str, got: {type(second).__name__}")
                conn.execute("INSERT INTO P(id, name) VALUES (?, ?)", (first, second))
            elif kind == "C":
                conn.execute("INSERT INTO C(id, pid) VALUES (?, ?)", (first, second))
            else:
                raise ValueError(f"Unknown record type: {kind!r}")
            applied += 1

        conn.commit()
        return applied
    except BaseException:
        if not conn.autocommit and conn.in_transaction:
            conn.rollback()
        raise
    finally:
        conn.close()
