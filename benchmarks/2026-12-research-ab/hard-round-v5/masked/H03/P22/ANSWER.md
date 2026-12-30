# H03: Atomic SQLite Importer (`importer.py`)

## Deliverables & Verification

- **Module**: `importer.py` exporting `batch_import(path, records) -> int` (Python 3.13 standard library only, no schema changes).
- **Offline tests**: `test_importer.py` verified with `python3.13 -W error -m unittest -v test_importer.py` (strict `-W error` also confirms zero `ResourceWarning`s from unclosed connections).

## Why the Setup, Transaction Control, and Cleanup Are Correct

### 1. Connection Setup & Foreign-Key Enforcement
- SQLite disables foreign-key enforcement by default on every new connection and requires `PRAGMA foreign_keys = ON`. Critically, SQLite **silently ignores** `PRAGMA foreign_keys = ON` if executed inside an active multi-statement transaction (when not in autocommit mode).
  - Source: [SQLite Foreign Key Support — Section 2 (Enabling Foreign Key Support)](https://www.sqlite.org/foreignkeys.html) (*"It is not possible to enable or disable foreign key constraints in the middle of a multi-statement transaction (when SQLite is not in autocommit mode). Attempting to do so does not return an error; it simply has no effect."*).
- In CPython 3.13, opening `sqlite3.connect(path, autocommit=False)` **immediately opens a `BEGIN DEFERRED` transaction**, so running `PRAGMA foreign_keys = ON` afterward would be a silent no-op!
  - Source: [Python 3.13 `sqlite3` — Transaction control via the `autocommit` attribute](https://docs.python.org/3.13/library/sqlite3.html#sqlite3-transaction-control-autocommit).
- Therefore, `batch_import` opens the connection with `autocommit=True` (outside any transaction), executes `PRAGMA foreign_keys = ON`, verifies `PRAGMA foreign_keys` returns `(1,)`, and **then** sets `conn.autocommit = False` to enter modern PEP 249 transaction control and open a single `BEGIN DEFERRED` transaction for the entire batch.

### 2. Modern PEP 249 Transaction Control, Deferred FKs & Exact Text
- Using `Connection.autocommit = False` (introduced in Python 3.12 and recommended over legacy `isolation_level`) keeps all inserts in one atomic transaction until `conn.commit()` is explicitly called.
  - Source: [Python 3.13 `sqlite3` — Transaction control via the `autocommit` attribute](https://docs.python.org/3.13/library/sqlite3.html#sqlite3-transaction-control-autocommit).
- Because `C.pid` is declared `REFERENCES P(id) DEFERRABLE INITIALLY DEFERRED`, inserting a child `('C', id, pid)` before its parent `('P', pid, name)` within the same transaction succeeds during `INSERT`, and SQLite enforces the foreign key at `conn.commit()`. If any referenced parent is missing at commit time, `conn.commit()` raises `sqlite3.IntegrityError`.
  - Source: [SQLite Foreign Key Support — Section 4.2 (Deferred Foreign Key Constraints)](https://www.sqlite.org/foreignkeys.html).
- Parameterized queries (`VALUES (?, ?)`) preserve exact `TEXT` values (leading/trailing whitespace, quotes, newlines, Unicode) without escaping or SQL injection, and records are processed strictly in supplied iterator order.
- The applied record count is returned only **after** `conn.commit()` succeeds.

### 3. Failure Rollback & Connection Cleanup
- Python's `with conn:` context manager commits/rolls back transactions but **does not close the connection**, and CPython 3.13 emits a `ResourceWarning` if `close()` is not called before a `Connection` is garbage-collected.
  - Source: [Python 3.13 `sqlite3` — Connection objects & How to use the connection context manager](https://docs.python.org/3.13/library/sqlite3.html#sqlite3-connection-context-manager).
- Wrapping the body in `try / except BaseException / finally` ensures that on **any** failure (midstream generator exception, SQLite `IntegrityError` on insert or deferred-FK `COMMIT`, or invalid record `ValueError`), `conn.rollback()` is called if a transaction is open, `conn.close()` always runs in `finally`, the database is left completely unchanged, and the original exception is re-raised.

## Material Unknowns

None. All SQLite and CPython 3.13 `sqlite3` behaviors are verified from official docs and confirmed by offline tests under `python3.13 -W error`.
