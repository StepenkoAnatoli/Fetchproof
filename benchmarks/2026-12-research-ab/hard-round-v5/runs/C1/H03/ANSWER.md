# H03: Atomic SQLite Importer (`importer.py`)

## Deliverables
- Implementation: `importer.py` exporting `batch_import(path, records)` (CPython 3.13 stdlib only, zero external dependencies).
- Offline verification suite: `test_importer.py` (6 unit tests passing on CPython 3.13.5).

---

## Why the Setup, Transaction Control, and Cleanup Are Correct

### 1. Connection Setup & Avoiding the Silent `PRAGMA foreign_keys` Trap
- **Foreign keys are disabled by default** on every new SQLite connection and must be enabled at runtime with `PRAGMA foreign_keys = ON;` ([`https://www.sqlite.org/foreignkeys.html#fk_enable`](https://www.sqlite.org/foreignkeys.html#fk_enable), section *2. Enabling Foreign Key Support*).
- **Critical interaction with PEP 249 `autocommit=False`**:
  - In CPython 3.13, modern PEP 249 transaction control uses the `autocommit` attribute (replacing legacy `isolation_level`). Calling `sqlite3.connect(path, autocommit=False)` **immediately opens a `BEGIN DEFERRED` transaction** ([`https://docs.python.org/3.13/library/sqlite3.html#sqlite3-transaction-control-autocommit`](https://docs.python.org/3.13/library/sqlite3.html#sqlite3-transaction-control-autocommit), section *Transaction control via the `autocommit` attribute*).
  - In SQLite, **it is not possible to enable or disable foreign key constraints in the middle of a multi-statement transaction** (when SQLite is not in autocommit mode); attempting to execute `PRAGMA foreign_keys = ON` inside a transaction **does not return an error and silently has no effect** ([`https://www.sqlite.org/foreignkeys.html#fk_enable`](https://www.sqlite.org/foreignkeys.html#fk_enable), section *2. Enabling Foreign Key Support*).
- **Solution in `importer.py`**:
  1. Open the connection in SQLite autocommit mode: `conn = sqlite3.connect(path, autocommit=True)` (no open transaction).
  2. Execute `conn.execute("PRAGMA foreign_keys = ON")` and verify `conn.execute("PRAGMA foreign_keys").fetchone() == (1,)` so builds without FK support fail loudly instead of silently skipping enforcement.
  3. Switch to PEP 249 transaction control via `conn.autocommit = False`, which implicitly opens a new `BEGIN DEFERRED` transaction with foreign keys active ([`https://docs.python.org/3.13/library/sqlite3.html#sqlite3.Connection.autocommit`](https://docs.python.org/3.13/library/sqlite3.html#sqlite3.Connection.autocommit), section *Connection.autocommit*).

### 2. Transaction Semantics, Deferred Foreign Keys, and Exact Text Preservation
- **Single atomic transaction**: All records from `records` are processed in supplied order inside `with conn:`. Under `autocommit=False`, exiting `with conn:` normally calls `conn.commit()`; if the body raises an exception (e.g., a midstream generator error or validation error) **or if `conn.commit()` itself fails**, the context manager automatically calls `conn.rollback()` and re-raises the original exception ([`https://docs.python.org/3.13/library/sqlite3.html#sqlite3-connection-context-manager`](https://docs.python.org/3.13/library/sqlite3.html#sqlite3-connection-context-manager), section *How to use the connection context manager*).
- **Child-before-parent within the same batch**: Because `C.pid` is declared `DEFERRABLE INITIALLY DEFERRED`, SQLite defers foreign-key verification until `COMMIT`. A child row inserted before its parent in the same transaction succeeds at `COMMIT`, whereas an unresolved reference causes `COMMIT` to fail with `sqlite3.IntegrityError` while leaving the transaction open for rollback ([`https://www.sqlite.org/foreignkeys.html#fk_deferred`](https://www.sqlite.org/foreignkeys.html#fk_deferred), section *4.2. Deferred Foreign Key Constraints*). `with conn:` catches the failed commit, rolls back all rows, and re-raises `IntegrityError`.
- **Return value after commit**: `return applied` runs **after** the `with conn:` block exits cleanly, guaranteeing the count is returned only after a successful commit.
- **Exact text preservation**: Values are bound via parameterized `?` placeholders (`INSERT INTO P(id, name) VALUES (?, ?)`), with `name` type-checked as `str` and passed unmodified so SQLite stores exact `TEXT` without whitespace stripping, numeric coercion, or SQL-escaping issues ([`https://docs.python.org/3.13/library/sqlite3.html#sqlite3-placeholders`](https://docs.python.org/3.13/library/sqlite3.html#sqlite3-placeholders)).

### 3. Connection Cleanup
- In CPython 3.13, `with conn:` **only commits or rolls back transactions — it does not close the connection**; the documentation explicitly recommends `contextlib.closing()` or explicit `conn.close()` ([`https://docs.python.org/3.13/library/sqlite3.html#sqlite3-connection-context-manager`](https://docs.python.org/3.13/library/sqlite3.html#sqlite3-connection-context-manager), section *How to use the connection context manager*).
- Wrapping `conn` in `with closing(conn):` guarantees `conn.close()` executes on both normal return and any exception (including failures during PRAGMA setup, midstream generator errors, or commit failures). Furthermore, under `autocommit=False`, closing a connection with any pending transaction implicitly rolls it back ([`https://docs.python.org/3.13/library/sqlite3.html#sqlite3-transaction-control-autocommit`](https://docs.python.org/3.13/library/sqlite3.html#sqlite3-transaction-control-autocommit)).

## Material Unknowns
- None. All behaviors are explicitly specified in the official CPython 3.13 and SQLite documentation and verified offline on CPython 3.13.5.
