# MAP - topic decomposition

## Topic

CPython 3.13 sqlite3 PEP 249 autocommit transaction control and SQLite deferred foreign keys

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design | DISMISSED | Official Python 3.13 and SQLite documentation pages are public and require no auth. |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them | DISMISSED | Local on-disk SQLite database requires no network credentials or authentication. |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself | DISMISSED | Local SQLite file operations have no API rate limits or remote quotas. |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project | DISMISSED | Standard library CPython 3.13 sqlite3 module only; no third-party licensing constraints. |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking | COVERED | U-03, U-04 |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it | COVERED | U-01 |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability | DISMISSED | Zero-cost local stdlib execution with no external paid services. |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid | COVERED | U-01, U-02, U-03, U-04 |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 | COVERED | U-01, U-02, U-03, U-04 |

## Coverage notes (per dimension)

- **D-1**: Dismissed because docs.python.org and sqlite.org are public.
- **D-2**: Dismissed because local SQLite needs no credentials.
- **D-3**: Dismissed because local SQLite has no remote rate limits.
- **D-4**: Dismissed because only CPython 3.13 stdlib is used.
- **D-5**: Covered by U-03 and U-04 (fixed P/C schema with DEFERRABLE INITIALLY DEFERRED FK and exact TEXT preservation).
- **D-6**: Covered by U-01 (CPython 3.13 modern PEP 249 autocommit attribute introduced in 3.12+).
- **D-7**: Dismissed because local execution has no usage billing.
- **D-8**: Covered by U-01..U-04 (CPython 3.13 sqlite3 transaction semantics, PRAGMA foreign_keys no-op inside transaction, deferred FK validation at COMMIT, connection closing).
- **D-9**: Covered by U-01..U-04; all official Python 3.13 and SQLite specifications are obtainable.

## Candidate material

Gathered 2026-12-30.
