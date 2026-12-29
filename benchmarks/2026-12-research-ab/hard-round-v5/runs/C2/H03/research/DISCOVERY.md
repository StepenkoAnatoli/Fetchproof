# Discovery Contract - Atomic SQLite Importer (H03)

Started 2026-12-30.

## Build intent

Implement importer.py (Python 3.13 stdlib sqlite3 only) exporting batch_import(path, records) that uses modern PEP 249 transaction control (autocommit), reliably enables PRAGMA foreign_keys = ON outside any transaction, supports child-before-parent inserts via DEFERRABLE INITIALLY DEFERRED within one atomic transaction, preserves exact text, returns applied count only after commit, and on any failure (including midstream generator exception or deferred FK commit failure) rolls back, closes the connection, and re-raises the original error.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-1 | In Python 3.13 sqlite3, how does modern PEP 249 transaction control (autocommit=False vs autocommit=True) open/manage transactions, and why does autocommit=False immediately open a transaction that interacts with PRAGMA foreign_keys? | Directly determines connection setup order so PRAGMA foreign_keys = ON actually takes effect | CLOSED | E-01, E-02 |
| U-2 | Official SQLite rules for PRAGMA foreign_keys = ON (disabled by default, no-op inside a transaction) and DEFERRABLE INITIALLY DEFERRED foreign key enforcement at COMMIT time | Determines why PRAGMA must run outside a transaction and how child-before-parent and missing-parent errors behave | CLOSED | E-02 |
| U-3 | In Python 3.13 sqlite3, does `with conn:` close the connection, and what cleanup is required on commit/rollback failure? | Ensures connection is always closed and database left unchanged on any exception | CLOSED | E-01 |

## Questions for the human (maximum 3)

None.

## Already decided

CPython 3.13 stdlib only, no schema changes, offline tests.
