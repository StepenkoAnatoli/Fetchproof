# Discovery Contract - We're pinned to Node.js v22.12.0 and want fs.globSync with an array of exclude patterns. Is that supported in exactly that version? What's its stability, and what does exclude accept there?

Started 2026-12-29. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Determine whether the exact pinned Node.js v22.12.0 built-in fs.globSync accepts an array of exclude patterns, what its exclude option accepts, and its stability; distinguish later-version changes to avoid relying on newer docs.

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
| U-1 | Is fs.globSync available in exactly v22.12.0? (D-1,D-6,D-8,D-9) | Determines if the caller can use the built-in function. | CLOSED | E-01 |
| U-2 | What is the stability label for fs.globSync at exactly v22.12.0? (D-5,D-6,D-9) | Stability governs production compatibility expectations. | CLOSED | E-01 |
| U-3 | Does exclude accept a pattern array or function at v22.12.0? (D-5,D-6,D-8,D-9) | Determines the option form that can be used. | CLOSED | E-01 |
| U-4 | When did the version history first document array support and stable globSync? (D-6,D-9) | Prevents newer docs being wrongly applied to the pinned runtime. | KNOWN-UNKNOWN | Day one: retrieve the later versioned Node docs (v22.17.0 fs.globSync section) and read the History table for exact later changes; Firecrawl twice failed to fetch this page (socket hang up). The exact pinned-version answer is established independently by E-01. |

## Questions for the human (maximum 3)

Intent questions only - things no document can answer. Facts never go here; they go in
the table above. If a question's answer is in public documentation, it is a research
task, not a question.

## Already decided

Locked decisions for this project. Do not revisit these without the human.
