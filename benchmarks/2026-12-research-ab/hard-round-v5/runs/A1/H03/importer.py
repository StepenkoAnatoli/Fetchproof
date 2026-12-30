"""Atomic SQLite batch importer using modern PEP 249 transaction control (CPython 3.13)."""

from __future__ import annotations

import os
import sqlite3
from collections.abc import Iterable
from typing import Any


def batch_import(path: str | os.PathLike[str], records: Iterable[Any]) -> int:
    """Atomically import ('P', id, name) and ('C', id, pid) records into an existing SQLite DB.

    Opens the connection in SQLite autocommit mode so PRAGMA foreign_keys = ON executes
    outside any transaction (as required by SQLite), verifies foreign-key enforcement is active,
    then switches to PEP 249 transaction control (conn.autocommit = False) so all inserts
    execute within a single atomic transaction and deferred foreign keys are checked at commit.

    Returns the number of applied records only after commit succeeds. On any failure, rolls back
    all changes, closes the connection, and re-raises the original exception.
    """
    conn = sqlite3.connect(path, autocommit=True)
    try:
        conn.execute("PRAGMA foreign_keys = ON")
        fk_row = conn.execute("PRAGMA foreign_keys").fetchone()
        if fk_row is None or fk_row[0] != 1:
            raise RuntimeError("SQLite foreign key enforcement could not be enabled")

        # Enter modern PEP 249 transaction control (implicitly issues BEGIN DEFERRED).
        conn.autocommit = False
        applied = 0
        try:
            cur = conn.cursor()
            try:
                for record in records:
                    kind, rec_id, second = record
                    if kind == "P":
                        cur.execute("INSERT INTO P(id, name) VALUES(?, ?)", (rec_id, second))
                    elif kind == "C":
                        cur.execute("INSERT INTO C(id, pid) VALUES(?, ?)", (rec_id, second))
                    else:
                        raise ValueError(f"Unsupported record kind: {kind!r}")
                    applied += 1
            finally:
                cur.close()
            conn.commit()
        except BaseException:
            if conn.in_transaction:
                conn.rollback()
            raise
        return applied
    finally:
        conn.close()
