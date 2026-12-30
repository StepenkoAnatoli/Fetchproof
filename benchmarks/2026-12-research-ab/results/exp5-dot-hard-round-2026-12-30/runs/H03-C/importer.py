"""Atomic import of ordered P/C records into the supplied SQLite schema."""
import sqlite3


def batch_import(path, records):
    con = sqlite3.connect(path, autocommit=True)
    count = 0
    try:
        con.execute("PRAGMA foreign_keys = ON")
        if con.execute("PRAGMA foreign_keys").fetchone() != (1,):
            raise RuntimeError("foreign-key enforcement unavailable")
        con.autocommit = False
        for kind, identifier, value in records:
            if kind == "P":
                con.execute("INSERT INTO P (id, name) VALUES (?, ?)", (identifier, value))
            elif kind == "C":
                con.execute("INSERT INTO C (id, pid) VALUES (?, ?)", (identifier, value))
            else:
                raise ValueError(f"Unknown record type: {kind!r}")
            count += 1
        con.commit()
    except BaseException:
        # Preserve the primary failure even if cleanup itself raises.
        try:
            if con.autocommit is False:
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
