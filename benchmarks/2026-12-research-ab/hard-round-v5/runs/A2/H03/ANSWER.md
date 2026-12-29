# H03: Atomic SQLite Importer (`importer.py`)

Implemented in `importer.py` (exporting `batch_import(path, records)`) using Python 3.13's standard library `sqlite3` module only, with offline unit tests in `test_importer.py` (6/6 tests pass under `python3.13 -W error::ResourceWarning -m unittest`).

## 1. Why the Connection Setup Is Correct

- **Enabling `PRAGMA foreign_keys = ON` before entering a transaction**:
  - SQLite foreign-key enforcement is disabled by default per connection and **cannot be changed inside a multi-statement transaction** (when SQLite is not in autocommit mode); attempting to run `PRAGMA foreign_keys = ON` inside an active transaction **silently has no effect**.
    - Source: [SQLite Foreign Key Support — Section 2 (Enabling Foreign Key Support)](https://www.sqlite.org/foreignkeys.html#fk_enable).
  - In Python 3.13, opening `sqlite3.connect(path, autocommit=False)` immediately begins a `BEGIN DEFERRED` transaction on connect, which would silently neutralize a subsequent `PRAGMA foreign_keys = ON`.
    - Source: [Python 3.13 `sqlite3` — Transaction control via the `autocommit` attribute](https://docs.python.org/3.13/library/sqlite3.html#sqlite3-transaction-control-autocommit).
  - Therefore, `batch_import` opens the connection with `sqlite3.connect(path, autocommit=True)`, executes `PRAGMA foreign_keys = ON` outside any transaction, verifies `PRAGMA foreign_keys` returns `(1,)`, and **then** sets `conn.autocommit = False` to enter modern PEP 249 transaction control.

## 2. Why Transaction Control, Ordering, and Text Preservation Are Correct

- **Explicit modern PEP 249 transaction control**: Setting `conn.autocommit = False` enables PEP 249-compliant transaction handling (recommended over the legacy `isolation_level` mechanism) and opens a `BEGIN DEFERRED` transaction. All `INSERT` statements execute inside this single transaction in the exact order yielded by `records`.
  - Source: [Python 3.13 `sqlite3` — Transaction control via the `autocommit` attribute](https://docs.python.org/3.13/library/sqlite3.html#sqlite3-transaction-control-autocommit).
- **Child-before-parent within the same batch**: Because `C.pid` is declared `REFERENCES P(id) DEFERRABLE INITIALLY DEFERRED`, SQLite defers foreign-key validation until `conn.commit()`. A child inserted before its parent in the same batch succeeds at commit, while an orphaned child fails at `conn.commit()` with `sqlite3.IntegrityError`.
  - Source: [SQLite Foreign Key Support — Section 4.2 (Deferred Foreign Key Constraints)](https://www.sqlite.org/foreignkeys.html#fk_deferred).
- **Exact text preservation**: Parameterized queries (`INSERT INTO P(id, name) VALUES (?, ?)` and `INSERT INTO C(id, pid) VALUES (?, ?)`) bind Python `str` values directly as SQLite `TEXT` parameters without SQL string interpolation, preserving quotes, whitespace, newlines, leading zeros, Unicode, and SQL metacharacters verbatim.
- **Return value**: `applied` is returned **only after `conn.commit()` succeeds**.

## 3. Why Failure Handling and Cleanup Are Correct

- **Atomic rollback on any failure**: The batch loop and `conn.commit()` are wrapped in `except BaseException:` so midstream generator exceptions, validation errors, duplicate-PK `IntegrityError`, or commit-time deferred-FK `IntegrityError` all trigger `if conn.in_transaction: conn.rollback()` before re-raising the original exception unchanged. (In SQLite, a `COMMIT` that fails due to a deferred FK violation leaves the transaction open, so explicit `rollback()` is required.)
  - Source: [SQLite Foreign Key Support — Section 4.2](https://www.sqlite.org/foreignkeys.html#fk_deferred).
- **Guaranteed connection closure**: `sqlite3.Connection`'s context manager (`with conn:`) commits or rolls back transactions but does **not** close the connection, and Python 3.13 emits a `ResourceWarning` if an unclosed connection is garbage-collected. Wrapping the connection lifetime in `try: ... finally: conn.close()` (and closing the cursor in a nested `finally:`) guarantees the connection is closed on both success and failure.
  - Source: [Python 3.13 `sqlite3` — `Connection.close()`](https://docs.python.org/3.13/library/sqlite3.html#sqlite3.Connection.close).

## 4. Verification & Material Unknowns

- **Local test**: `python3.13 -W error::ResourceWarning -m unittest discover -s /workspace/fp-v5-runs/A2/H03 -v` — 6/6 tests passed (0.011s), covering child-before-parent, exact text preservation, orphan-child commit-time FK rollback, midstream generator exception rollback, duplicate PK rollback, empty batch, and invalid record rollback, with zero `ResourceWarning`s.
- **Material unknowns**: None within the stated assumptions (normal SQLite build with foreign-key support, no competing connections or infrastructure I/O failure).
