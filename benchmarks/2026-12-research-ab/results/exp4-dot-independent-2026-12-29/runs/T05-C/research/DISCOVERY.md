# Discovery Contract - Node dependency-free pagination.mjs exporting async fetchAll(firstUrl, fetchImpl), collects every item from paginated GitHub REST endpoint following documented pagination

Started 2026-12-29. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Build a dependency-free Node ES module exporting async fetchAll(firstUrl, fetchImpl) that returns all accessible items in order by following the REST API response continuation, rejects on errors instead of returning partial success, supports documented common response shapes, and tests using injected mock Fetch responses only. Authentication, headers and API version are caller responsibility.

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
| U-1 | D-1 D-2: what request/auth/header contract belongs to caller? | Prevent hardcoding credentials or endpoint-specific auth | CLOSED | E-02 |
| U-2 | D-5 D-9: which documented paginated bodies hold items and what result scope is obtainable? | Need extract arrays correctly and disclose endpoint-specific limits | CLOSED | E-01 E-04 |
| U-3 | D-3: what response errors/rate limits prevent completion? | Must reject rather than silently accept partial items | CLOSED | E-03 |
| U-4 | D-6 D-9 D-10: how is continuation indicated, what ends iteration, which parameters apply? | Prevent lost or repeated pages and invented URLs; snapshot not guaranteed | CLOSED | E-01 E-04 |

## Questions for the human (maximum 3)

Intent questions only - things no document can answer. Facts never go here; they go in
the table above. If a question's answer is in public documentation, it is a research
task, not a question.

## Already decided

Locked decisions: dependency-free Node ESM, caller-injected Fetch implementation, no live GitHub calls, sequential traversal, mock tests and cited explanation.
