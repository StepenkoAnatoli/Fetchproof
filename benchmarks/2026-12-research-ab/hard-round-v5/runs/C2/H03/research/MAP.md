# MAP - topic decomposition

## Topic

CPython 3.13 sqlite3 autocommit PEP 249 transaction control, PRAGMA foreign_keys outside transaction, DEFERRABLE INITIALLY DEFERRED, and connection closing

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public official Python 3.13 and SQLite documentation | DISMISSED | Offline Python stdlib sqlite3 implementation |
| D-2 | Auth and credentials | None | DISMISSED | Local on-disk SQLite database |
| D-3 | Rate limits and quotas | None | DISMISSED | Offline local code |
| D-4 | ToS, licensing, legality of the intended use | PSF / SQLite public domain | DISMISSED | Standard library usage |
| D-5 | Data schema and its stability | Preexisting P and C schema with DEFERRABLE INITIALLY DEFERRED foreign key | COVERED | U-2 |
| D-6 | Freshness and staleness | Python 3.13 modern PEP 249 autocommit attribute vs legacy isolation_level | COVERED | U-1 |
| D-7 | Cost at expected volume | None | DISMISSED | Offline local code |
| D-8 | Runtime and platform limits | PRAGMA foreign_keys no-op inside active transaction; connection context manager does not close; rollback on failed deferred FK commit | COVERED | U-1, U-2, U-3 |
| D-9 | Output obtainability | Official docs.python.org/3.13/library/sqlite3.html and sqlite.org/foreignkeys.html | COVERED | U-1, U-2, U-3 |

## Coverage notes (per dimension)

- D-5, D-6, D-8, D-9: Covered by U-1 through U-3.
- D-1..D-4, D-7: Dismissed for offline stdlib SQLite importer task.
