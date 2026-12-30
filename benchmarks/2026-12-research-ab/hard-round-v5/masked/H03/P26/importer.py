"""Atomic SQLite batch importer for CPython 3.13 using modern PEP 249 transaction control."""

from __future__ import annotations

from collections.abc import Iterable
from contextlib import closing
import os
import sqlite3
from typing import Any


def batch_import(path: str | os.PathLike[str], records: Iterable[tuple[Any, ...]]) -> int:
    """Atomically import ('P', id, name) and ('C', id, pid) records into an existing SQLite DB.

    Opens the connection in SQLite autocommit mode (autocommit=True) first so that
    `PRAGMA foreign_keys = ON` executes outside any transaction (SQLite silently
    ignores it inside an active transaction). After verifying foreign keys are enabled,
    switches `conn.autocommit = False` to enter modern PEP 249 transaction control
    (opening a BEGIN DEFERRED transaction), processes all records in supplied order,
    commits atomically (enforcing DEFERRABLE INITIALLY DEFERRED foreign keys at COMMIT),
    and returns the count of applied records only after commit succeeds.

    On any error (including midstream generator exceptions or deferred FK failures at
    commit), the transaction is rolled back, the connection is closed, and the original
    exception is re-raised.
    """
    conn = sqlite3.connect(path, autocommit=True)
    with closing(conn):
        conn.execute("PRAGMA foreign_keys = ON")
        fk_row = conn.execute("PRAGMA foreign_keys").fetchone()
        if fk_row != (1,):
            raise sqlite3.OperationalError("SQLite foreign key enforcement could not be enabled")

        # Switching autocommit to False enters PEP 249 mode and opens a BEGIN DEFERRED transaction.
        conn.autocommit = False

        applied = 0
        with conn:
            cur = conn.cursor()
            for record in records:
                if not isinstance(record, tuple) or len(record) != 3:
                    raise ValueError(f"Expected a 3-tuple record, got: {record!r}")
                kind = record[0]
                if kind == "P":
                    _, pid, name = record
                    if not isinstance(name, str):
                        raise TypeError(f"Parent name must be str, got {type(name).__name__}")
                    cur.execute("INSERT INTO P(id, name) VALUES (?, ?)", (pid, name))
                    applied += 1
                elif kind == "C":
                    _, cid, pid = record
                    cur.execute("INSERT INTO C(id, pid) VALUES (?, ?)", (cid, pid))
                    applied += 1
                else:
                    raise ValueError(f"Unknown record kind: {kind!r}")
        # Reaching this point means `with conn:` committed successfully (including deferred FKs).
        return applied
