"""Atomic SQLite batch importer with PEP 249 transaction control and deferred FK enforcement."""

from __future__ import annotations

from collections.abc import Iterable
import os
import sqlite3
from typing import Any


def batch_import(path: str | os.PathLike[str], records: Iterable[tuple[Any, ...]]) -> int:
    """Import ('P', id, name) and ('C', id, pid) records atomically in supplied order.

    Enforces SQLite foreign keys (supporting child-before-parent within the same batch
    via the schema's DEFERRABLE INITIALLY DEFERRED constraint), preserves exact TEXT
    values, commits only if all records succeed, rolls back on any error, closes its
    own connection, and re-raises the original exception.
    """
    # Open in autocommit=True first so SQLite is NOT inside a transaction when
    # running PRAGMA foreign_keys = ON (SQLite silently ignores that PRAGMA
    # inside an active transaction).
    conn = sqlite3.connect(path, autocommit=True)
    try:
        conn.execute("PRAGMA foreign_keys = ON")
        fk_row = conn.execute("PRAGMA foreign_keys").fetchone()
        if fk_row != (1,):
            raise RuntimeError("SQLite foreign_keys enforcement could not be enabled")

        # Switch to explicit modern PEP 249 transaction control (starts a transaction).
        conn.autocommit = False

        applied = 0
        try:
            cur = conn.cursor()
            try:
                for rec in records:
                    if isinstance(rec, (str, bytes)) or len(rec) != 3:
                        raise ValueError(f"Expected 3-element record, got {rec!r}")
                    tag, rec_id, val = rec
                    if tag == "P":
                        cur.execute("INSERT INTO P(id, name) VALUES (?, ?)", (rec_id, val))
                    elif tag == "C":
                        cur.execute("INSERT INTO C(id, pid) VALUES (?, ?)", (rec_id, val))
                    else:
                        raise ValueError(f"Unknown record tag: {tag!r}")
                    applied += 1
            finally:
                cur.close()

            conn.commit()
            return applied
        except BaseException:
            if conn.in_transaction:
                conn.rollback()
            raise
    finally:
        conn.close()
