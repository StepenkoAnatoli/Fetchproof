# Discovery Contract - CPython v3.13.0 Queue shutdown trace semantics

Started 2026-12-29. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Provide a source-backed trace of the five stated sequential cases (A–E) for CPython v3.13.0 queue.Queue(maxsize=3), reporting results, exception types and whether join would immediately return, without running a blocking join. Cite Python 3.13 documentation and exact v3.13.0 release source; do not substitute asyncio or newer patch behavior.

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
| U-1 | D-5/D-8/D-9/D-10: How does graceful shutdown affect put, existing FIFO gets, exhaustion and exception? | Case A and beginning of E | OPEN | |
| U-2 | D-5/D-8/D-9/D-11: How does immediate shutdown drain and adjust unfinished count, including when called after graceful shutdown? | Cases B, D, E | OPEN | |
| U-3 | D-5/D-8/D-9/D-12: How do put, get, task_done and join change or read unfinished count, including over-decrement? | Cases A–E and C error | OPEN | |
| U-4 | D-6/D-8/D-9/D-13: Do versioned public docs apply, and does exact v3.13.0 release source establish the behavior where docs are imprecise? | Prevent wrong release or queue variant | OPEN | |

## Questions for the human (maximum 3)

Intent questions only - things no document can answer. Facts never go here; they go in
the table above. If a question's answer is in public documentation, it is a research
task, not a question.

## Already decided

Locked decisions for this project. Do not revisit these without the human.
