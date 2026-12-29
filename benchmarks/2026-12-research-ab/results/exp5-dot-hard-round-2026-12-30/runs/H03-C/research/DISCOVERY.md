# Discovery Contract - CPython 3.13 SQLite transaction control and deferred foreign keys

Started 2026-12-29. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Build a CPython 3.13 batch importer for the supplied on-disk schema, processing records in order, enforcing foreign keys and preserving text, committing only complete valid batches, rolling back streaming or database failures without masking the original error.

## Unknowns

A fact belongs here when guessing it wrong changes the design: API limits and pricing,
auth model, data schemas, rate limits, licensing/ToS, platform behavior, current library
versions, competitor pricing, data availability.

Status is exactly one of:
- `CLOSED` - proven by an `E-##` row in `research/EVIDENCE.md` (which must point at cached raw text).
- `KNOWN-UNKNOWN` - unreachable now; the `Evidence` cell names the day-one verification step.

Anything else (`OPEN`, blank, "in progress") fails the gate.

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-01 | D-8 D-10: How explicit modern autocommit setup and PEP 249 transaction control open transactions | Chooses setup and commit mode | CLOSED | E-01 |
| U-02 | D-8 D-10: When PRAGMA foreign_keys can change and how to verify enforcement | Prevents silent disabled integrity checks | CLOSED | E-02 E-03 |
| U-03 | D-5 D-9 D-10: Deferred FK checks and failure semantics at commit | Allows child-before-parent and requires rollback on commit failure | CLOSED | E-02 E-04 |
| U-04 | D-5 D-9 D-11: Parameter binding, sqlite3 execute and TEXT/str mapping | Preserves exact text and avoids SQL construction | CLOSED | E-01 |
| U-05 | D-8 D-9 D-10 D-11: rollback, close and transaction failure behavior | Atomicity and original-error propagation on iterator or commit failure | CLOSED | E-01 E-02 E-04 |

## Questions for the human (maximum 3)

Intent questions only - things no document can answer. Facts never go here; they go in
the table above. If a question's answer is in public documentation, it is a research
task, not a question.

## Already decided

Locked decisions for this project. Do not revisit these without the human.
