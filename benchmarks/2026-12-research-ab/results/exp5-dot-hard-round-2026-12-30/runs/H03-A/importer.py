"""Atomic ordered imports into the existing P and C tables."""

import sqlite3


def batch_import(path, records):
    """Return the number of inserted rows after the whole batch commits."""
    con = sqlite3.connect(path, autocommit=True)
    try:
        # The per-connection setting must be applied outside a transaction.
        con.execute("PRAGMA foreign_keys = ON")
        if con.execute("PRAGMA foreign_keys").fetchone() != (1,):
            raise RuntimeError("SQLite foreign-key enforcement is unavailable")
        # Explicit PEP 249 mode opens a transaction immediately.
        con.autocommit = False

        count = 0
        for kind, ident, value in records:
            if kind == "P":
                con.execute("INSERT INTO P(id, name) VALUES (?, ?)", (ident, value))
            elif kind == "C":
                con.execute("INSERT INTO C(id, pid) VALUES (?, ?)", (ident, value))
            else:
                raise ValueError(f"unknown record kind: {kind!r}")
            count += 1

        # Includes validation of deferred foreign keys.
        con.commit()
    except BaseException:
        # A generator may raise any exception, including a non-Exception.
        # Do not replace the original failure with a cleanup failure.
        try:
            con.rollback()
        except BaseException:
            pass
        try:
            con.close()
        except BaseException:
            pass
        raise
    else:
        con.close()
        return count
