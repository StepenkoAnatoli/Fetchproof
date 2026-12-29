# Brief - CPython 3.13 sqlite3 PEP 249 autocommit transaction control and SQLite deferred foreign keys

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 3.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **corroboration/single-source** (U-01): U-01 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-03): U-03 rests on E-02 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-04): U-04 rests on E-01 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Implement `importer.py` exporting `batch_import(path, records)` for CPython 3.13 using modern PEP 249 `sqlite3` transaction control, enforcing SQLite foreign keys (including `DEFERRABLE INITIALLY DEFERRED` child-before-parent inserts within one batch), preserving exact text, returning the count of applied records only after successful commit, and on any error (including a midstream generator exception or FK violation at commit) rolling back all changes, closing the connection, and re-raising the original exception, with offline tests and a fully cited explanation in `ANSWER.md`.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Establishes: (1) Under "Transaction control via the autocommit attribute", setting `autocommit=False` provides modern PEP 249 transaction control where `connect()`, `commit()`, and `rollback()` immediately open a `BEGIN DEFERRED` transaction; setting `autocommit=True` puts SQLite in autocommit mode (no open transaction); (2) Under "How to use the connection context manager", `with con:` commits on normal exit and rolls back on exception or commit failure (re-raising the exception), but does NOT close the connection — `contextlib.closing()` or explicit `con.close()` is required; (3) Parameterized `?` placeholders bind Python `str` directly as SQLite `TEXT`. | E-01 `docs.python.org` (U-01, U-02, U-04) | P |
| Establishes: (1) Under "2. Enabling Foreign Key Support", foreign key constraints are disabled by default per connection and must be enabled with `PRAGMA foreign_keys = ON;`, AND it is NOT possible to enable/disable foreign keys inside a multi-statement transaction (when not in autocommit mode) — attempting to do so silently has no effect (no error); (2) Under "4.2. Deferred Foreign Key Constraints", `DEFERRABLE INITIALLY DEFERRED` foreign keys are checked at `COMMIT`, allowing a child row to precede its parent in the same transaction and failing `COMMIT` if unresolved while leaving the transaction open for rollback. | E-02 `sqlite.org` (U-02, U-03) | P |

## Contradictions and how they were resolved

No contradictions exist between the CPython 3.13 `sqlite3` documentation (E-01) and the SQLite foreign-key documentation (E-02); rather, their interaction creates a critical hazard: `sqlite3.connect(path, autocommit=False)` immediately opens a `BEGIN DEFERRED` transaction (E-01), and SQLite silently treats `PRAGMA foreign_keys = ON` as a no-op inside an open transaction (E-02). Opening with `autocommit=True`, enabling and verifying `PRAGMA foreign_keys = ON`, and then setting `conn.autocommit = False` resolves this interaction cleanly. Both sources are independent authoritative first-party references (Python Software Foundation and SQLite).

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Implement `importer.py` exporting `batch_import(path, records)` using `sqlite3.connect(path, autocommit=True)` -> `PRAGMA foreign_keys = ON` (verified) -> `conn.autocommit = False`, wrapped in `contextlib.closing(conn)` and `with conn:`, with parameterized `INSERT` statements and strict record validation. Verify with offline `python3.13` unit tests in `test_importer.py`, then write `ANSWER.md`. Schema changes and external dependencies are out of scope.

## Next steps

1. Review the **TODO** sections above (Contradictions, Decision) before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=81b0a6e981b1df2c inputs=6eb831eac1a64db6 gate=pass -->
