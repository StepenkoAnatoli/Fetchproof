# H03: Atomic SQLite Importer (CPython 3.13)

## Deliverables
- `importer.py`: exports `batch_import(path, records)` using only the CPython 3.13 standard library (`sqlite3`).
- `test_importer.py`: offline `unittest` suite (8 tests, all passing under `python3.13`).

---

## Why the Setup, Transaction Control, and Cleanup Are Correct

### 1. Enabling Foreign Keys Before Starting the PEP 249 Transaction
- In SQLite, foreign key enforcement is **off by default** per connection and must be enabled via `PRAGMA foreign_keys = ON` ([SQLite Foreign Key Support — Section 2. Enabling Foreign Key Support](https://sqlite.org/foreignkeys.html#fk_enable)).
- Crucially, SQLite specifies that `PRAGMA foreign_keys` **cannot be changed inside a multi-statement transaction** (when not in autocommit mode); executing it inside a transaction is a **silent no-op** that returns no error ([SQLite Foreign Key Support — Section 2](https://sqlite.org/foreignkeys.html#fk_enable)).
- In CPython 3.13's modern PEP 249 mode, calling `sqlite3.connect(path, autocommit=False)` **immediately opens a transaction** (`BEGIN DEFERRED`) ([Python 3.13 `sqlite3` — Transaction control via the `autocommit` attribute](https://docs.python.org/3.13/library/sqlite3.html#sqlite3-transaction-control-autocommit)). Therefore, running `PRAGMA foreign_keys = ON` directly after `connect(..., autocommit=False)` would silently fail to enable foreign keys.
- **Correct sequence in `importer.py`:**
  1. Open the connection with `sqlite3.connect(path, autocommit=True)` so SQLite is in autocommit mode (`conn.in_transaction is False`).
  2. Execute `PRAGMA foreign_keys = ON` outside any transaction, and verify `PRAGMA foreign_keys` returns `(1,)`.
  3. Switch to modern PEP 249 transaction control by setting `conn.autocommit = False`, which immediately starts a `BEGIN DEFERRED` transaction with foreign keys active.

### 2. Deferred Foreign Keys & Exact-Order Atomic Transaction
- Because `C.pid` is declared `REFERENCES P(id) DEFERRABLE INITIALLY DEFERRED`, SQLite defers foreign-key verification until `COMMIT` as long as the statements run inside an open transaction ([SQLite Foreign Key Support — Section 4.2. Deferred Foreign Key Constraints](https://sqlite.org/foreignkeys.html#fk_deferred)).
- With `conn.autocommit = False`, all inserts from `records` run in supplied order inside a single open transaction. A child row `('C', id, pid)` inserted before its parent `('P', pid, name)` is temporarily allowed and succeeds when the parent arrives before `conn.commit()`.
- If a child's parent is never inserted, `conn.commit()` raises `sqlite3.IntegrityError`. Per [SQLite Foreign Key Support — Section 4.2](https://sqlite.org/foreignkeys.html#fk_deferred), a failed `COMMIT` leaves the transaction open, so the `except BaseException:` handler explicitly calls `conn.rollback()` whenever `conn.in_transaction` is true before re-raising.
- Parameterized `?` placeholders (`INSERT INTO P(id, name) VALUES(?, ?)`) bind Python `str` values directly without escaping or trimming, preserving exact text and preventing SQL injection.
- `return applied` executes strictly **after** `conn.commit()` returns without error.

### 3. Midstream Generator Failure & Connection Cleanup
- If `records` is a generator that raises midstream—or if any SQL constraint or record validation fails—control jumps to `except BaseException:`, rolls back the open transaction so the on-disk database remains unchanged, and re-raises the original exception.
- Python's `sqlite3.Connection` context manager (`with conn:`) only commits/rolls back and **does not close the connection** ([Python 3.13 `sqlite3` — How to use the connection context manager](https://docs.python.org/3.13/library/sqlite3.html#sqlite3-connection-context-manager)). `importer.py` therefore uses explicit `try ... finally: conn.close()` (and closes the cursor in an inner `finally:`), guaranteeing the connection is always closed on both success and failure.

---

## Verification & Material Unknowns
- Executed `python3.13 -m unittest discover -s /workspace/fp-v5-runs/A1/H03 -v`: 8/8 tests passed (covering child-before-parent, missing parent deferred FK rollback, midstream generator exception rollback & re-raise, exact text preservation, empty input, invalid kind, duplicate PK rollback, and connection closure).
- Material assumption: As specified, the on-disk SQLite build has foreign-key support compiled in (without `SQLITE_OMIT_FOREIGN_KEY`/`SQLITE_OMIT_TRIGGER`), the tables `P` and `C` already exist with the given schema, and there are no competing connections or I/O failures.
