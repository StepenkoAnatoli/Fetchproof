# Brief - CPython 3.13 sqlite3 autocommit PEP 249 transaction control, PRAGMA foreign_keys outside transaction, DEFERRABLE INITIALLY DEFERRED, and connection closing

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 2.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **corroboration/single-source** (U-2): U-2 rests on E-02 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-3): U-3 rests on E-01 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Implement importer.py (Python 3.13 stdlib sqlite3 only) exporting batch_import(path, records) that uses modern PEP 249 transaction control (autocommit), reliably enables PRAGMA foreign_keys = ON outside any transaction, supports child-before-parent inserts via DEFERRABLE INITIALLY DEFERRED within one atomic transaction, preserves exact text, returns applied count only after commit, and on any failure (including midstream generator exception or deferred FK commit failure) rolls back, closes the connection, and re-raises the original error.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Official Python 3.13 sqlite3 docs: modern PEP 249 transaction control uses `Connection.autocommit = False` (recommended over legacy `isolation_level`), which ensures a transaction is always open (connect, commit, and rollback each implicitly open a `BEGIN DEFERRED` transaction); `autocommit = True` enables SQLite autocommit mode (no open transaction); `with con:` commits or rolls back on exit but does NOT close the connection, and Python 3.13 emits a ResourceWarning if `close()` is not called [quote: The recommended way of controlling transaction behaviour is through the `Connection.autocommit` attribute] [quote: The context manager neither implicitly opens a new transaction nor closes the connection.] | E-01 `docs.python.org` (U-1, U-3) | P |
| Official SQLite Foreign Key Support docs: foreign keys are disabled by default and enabled per connection with `PRAGMA foreign_keys = ON;`; changing `PRAGMA foreign_keys` inside a multi-statement transaction (when not in autocommit mode) silently does nothing [quote: It is not possible to enable or disable foreign key constraints in the middle of a] [quote: Attempting to do so does not return an error; it simply has no effect.]; `DEFERRABLE INITIALLY DEFERRED` defers foreign key enforcement until transaction COMMIT. | E-02 `sqlite.org` (U-1, U-2) | P |

## Contradictions and how they were resolved

No contradictions were found between Python 3.13 sqlite3 docs and SQLite foreignkeys.html; together they expose a critical interaction: sqlite3.connect(..., autocommit=False) opens a transaction immediately, while SQLite silently ignores PRAGMA foreign_keys = ON inside a transaction. Opening with autocommit=True, enabling and verifying PRAGMA foreign_keys = ON, and then switching conn.autocommit = False cleanly resolves this.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Implement importer.py exporting batch_import(path, records) using autocommit=True -> PRAGMA foreign_keys = ON -> conn.autocommit = False -> atomic inserts -> commit() with explicit rollback and close(), verify with offline python3.13 unittest under -W error, and write ANSWER.md.

## Next steps

1. Review the **TODO** sections above (Contradictions, Decision) before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=5ac008216d69d52d inputs=ba3fc013d9e8bf83 gate=pass -->
