# Discovery Contract - CPython 3.13 sqlite3 PEP 249 autocommit transaction control and SQLite deferred foreign keys

Started 2026-12-30. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Implement `importer.py` exporting `batch_import(path, records)` for CPython 3.13 using modern PEP 249 `sqlite3` transaction control, enforcing SQLite foreign keys (including `DEFERRABLE INITIALLY DEFERRED` child-before-parent inserts within one batch), preserving exact text, returning the count of applied records only after successful commit, and on any error (including a midstream generator exception or FK violation at commit) rolling back all changes, closing the connection, and re-raising the original exception, with offline tests and a fully cited explanation in `ANSWER.md`.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-01 | CPython 3.13 sqlite3 modern PEP 249 transaction control (autocommit=False vs autocommit=True, when BEGIN is implicitly opened, commit/rollback semantics, and context manager behavior) | Determines exact connection setup and transaction lifecycle so no implicit transaction interferes with PRAGMAs or rollback | CLOSED | E-01 |
| U-02 | SQLite PRAGMA foreign_keys default state and whether PRAGMA foreign_keys = ON is a no-op when executed inside an active transaction | Executing PRAGMA foreign_keys = ON inside an open transaction silently fails to enable foreign-key enforcement | CLOSED | E-01, E-02 |
| U-03 | SQLite DEFERRABLE INITIALLY DEFERRED foreign key enforcement timing (at COMMIT) and rollback behavior on constraint failure | Required to allow child-before-parent records in the same batch while rejecting unresolved references atomically | CLOSED | E-02 |
| U-04 | CPython 3.13 sqlite3 Connection context manager cleanup (does not close connection) and parameterized TEXT binding semantics | Ensures the connection is always closed on both success and failure and exact text values are preserved without conversion | CLOSED | E-01 |

## Questions for the human (maximum 3)

None — all required facts are in official CPython 3.13 and SQLite documentation.

## Already decided

CPython 3.13 stdlib sqlite3 only, no external dependencies, no schema modifications, offline-only tests.
