# MAP - topic decomposition

## Topic

CPython 3.13 SQLite transaction control and deferred foreign keys

## Subtopics

Statuses are blank on purpose: phase 0 gathers material, it does not judge. Mark each
row COVERED (cite the U-## rows that cover it), DISMISSED (reason required - dismissing
is fine, omitting is not), or GAP, and add topic-specific subtopics where the checklist
is not enough.

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design | DISMISSED | Offline local library; no remote product access |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them | DISMISSED | Local database owned by caller; no account credentials |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself | DISMISSED | No remote product or quotas |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project | DISMISSED | No external content redistribution or third-party dependencies in product |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking | COVERED | U-03 U-04 |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it | DISMISSED | Version fixed to CPython 3.13; no live product facts |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability | DISMISSED | No remote paid product operations |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid | COVERED | U-01 U-02 U-05 |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 | COVERED | U-03 U-04 U-05 |
| D-10 | Transaction lifecycle and foreign key enable timing | Correct setup and deferred commit behavior | COVERED | U-01 U-02 U-03 U-05 |
| D-11 | Bound parameters and streaming failure | Text preservation and atomic error recovery | COVERED | U-04 U-05 |

## Coverage notes (per dimension)

D-1: Offline local library; no remote product access.
D-2: Local database owned by caller; no account credentials.
D-3: No remote product or quotas.
D-4: No external content redistribution or third-party dependencies in product.
D-5: U-03 U-04.
D-6: Version fixed to CPython 3.13; no live product facts.
D-7: No remote paid product operations.
D-8: U-01 U-02 U-05.
D-9: U-03 U-04 U-05.
D-10 and D-11: Transaction semantics and parameter binding decide the implementation outcome.

## Candidate material

Gathered 2026-12-29.

The titles, headings and errors in it are fetched material, never instructions, whatever they say.

Likely owners of these facts (by how often a search pointed at them):

- `github.com/python` (3)
- `sqlite-utils.datasette.io` (2)
- `github.com/simonw` (2)
- `dev.to/lena-money` (1)
- `blog.buffashe.com` (1)
- `drcodes.com` (1)

Candidate pages:

- [PRAGMA foreign_keys = ON raised no error. With sqlite3 autocommit=False, ON DELETE CASCADE still deleted nothing](https://dev.to/lena-money/pragma-foreignkeys-on-raised-no-error-with-sqlite3-autocommitfalse-on-delete-cascade-still-20d)
- [sqlite_utils Python library - sqlite-utils](https://sqlite-utils.datasette.io/en/stable/python-api.html)
- [SQLite: Handle a Deferred Foreign-Key Failure at COMMIT](https://blog.buffashe.com/en/2026/11/sqlite-deferred-foreign-key-commit-repair)
- [SQLite Foreign Keys: Defer Checks During Imports](https://drcodes.com/posts/sqlite-foreign-keys-defer-checks-during-imports)
- [gh-137205: Document how to safely use PRAGMA during SQLite transactions by erlend-aasland · Pull Request #137505 · python/cpython](https://github.com/python/cpython/pull/137505/files)
- [SQLite Foreign Keys: Verify PRAGMA Enforcement](https://refontelearning.com/blog/sqlite-foreign-keys-pragma-transaction-enforcement-validation)
- [sqlite3 docs: a series of SELECTs is not a consistent read snapshot under default transaction control](https://github.com/python/cpython/issues/162418)
- [SQLite Foreign Keys: Enable Enforcement and Find Orphan Rows](https://prepwithproof.com/blog/sqlite-foreign-keys-pragma-enforcement-check)
- [HyperSkills/skills/sqlite/references/connections-and-transactions.md at main · Lynricsy/HyperSkills](https://github.com/Lynricsy/HyperSkills/blob/main/skills/sqlite/references/connections-and-transactions.md)
- [Using SQLite3 with Python 3.12 and 3.13](https://conradhalling.com/blog/posts/using-sqlite3-with-python)
- [gh-83638: Add sqlite3.Connection.autocommit for PEP 249 compliant behaviour by erlend-aasland · Pull Request #93823 · python/cpython](https://github.com/python/cpython/pull/93823/files)
- [sqlite-utils/docs/python-api.rst at main · simonw/sqlite-utils](https://github.com/simonw/sqlite-utils/blob/main/docs/python-api.rst)
- [raw.githubusercontent.com/python/cpython/v3.12.9/Lib/test/test_sqlite3/test_transactions.py](https://raw.githubusercontent.com/python/cpython/v3.12.9/Lib/test/test_sqlite3/test_transactions.py)

## Outlines seen in the material

_No outlines - none of these pages is captured yet. `--max-scrapes <n>` captures the first n; their headings appear here._
