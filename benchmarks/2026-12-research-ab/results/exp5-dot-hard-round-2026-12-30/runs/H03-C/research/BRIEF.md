# Brief - CPython 3.13 SQLite transaction control and deferred foreign keys

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 4.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **corroboration/single-source** (U-01): U-01 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/one-voice** (U-02): U-02 cites 2 rows and all are sqlite.org - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-03): U-03 cites 2 rows and all are sqlite.org - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/single-source** (U-04): U-04 rests on E-01 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Build a CPython 3.13 batch importer for the supplied on-disk schema, processing records in order, enforcing foreign keys and preserving text, committing only complete valid batches, rolling back streaming or database failures without masking the original error.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Connection.autocommit: start with True for setup, assign False before work to open a transaction; use commit and rollback in False mode. Closing rolls back pending changes. SQLite and Python types maps str to TEXT; placeholders bind values. [quote: Changing `autocommit` to `False` will open a new transaction,] | E-01 `docs.python.org` (U-01, U-04, U-05) | P |
| Sections 2 and 4.2: enable FK per connection outside a transaction; deferred constraints allow temporary violations within an explicit transaction; a failed commit for unsatisfied FK leaves the transaction open and must be rolled back. [quote: transaction remains open.] | E-02 `sqlite.org` (U-02, U-03, U-05) | P |
| PRAGMA foreign_keys: query, enable or disable connection enforcement, but cannot enable within an open transaction; verify setting before switching to PEP 249 mode. [quote: This pragma is a no-op within a transaction; foreign key constraint] | E-03 `sqlite.org` (U-02) | P |
| Response To Errors Within A Transaction: individual statement rollback need not undo earlier writes, so the application should explicitly roll back the whole batch after an error. [quote: same transaction intact and continue with the transaction.] | E-04 `sqlite.org` (U-03, U-05) | P |

## Contradictions and how they were resolved

No observed contradiction. CPython's PEP 249 mode differs from SQLite's own autocommit mode; enable and verify per-connection foreign key enforcement in the latter, then enter the former. SQLite deferred constraints and the Python rollback documentation complement each other. Python API facts rely on CPython documentation and FK facts on SQLite documentation (not independently corroborated for those single-owner claims). Offline tests will verify these interactions in CPython 3.13.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Build batch_import with a private connection, autocommit=True initially, PRAGMA foreign_keys=ON and query for 1, then autocommit=False. Use parameterized INSERT for the appropriate table in record order, count each success, commit inside the protected region. Catch BaseException (iterator may raise), roll back if in PEP 249 mode, close, preserve primary error. After success close the newly opened empty transaction and return the count. No schema changes, network, external dependencies or alternate integrity mode.

## Next steps

1. Review the **TODO** sections above (Contradictions, Decision) before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=30ae26ea2c929a87 inputs=1e407709699906ff gate=pass -->
