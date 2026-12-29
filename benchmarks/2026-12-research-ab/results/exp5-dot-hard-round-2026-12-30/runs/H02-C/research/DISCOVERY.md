# Discovery Contract - Azure Functions Flex Consumption scaling and billing

Started 2026-12-29. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Produce an evidence-backed calculation for the supplied Azure Functions Flex Consumption case: independently scaling function groups, simultaneous configured and quota-constrained ceilings including app B, required zone redundancy always-ready setting, combined PAYG grants, and separately rounded execution GB-s. No dollar estimate.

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
| U-1 | Which functions scale independently and which are grouped? (D-8,D-10) | Determines count of units and always-ready allocation | CLOSED | E-01, E-04, E-05 |
| U-2 | Does configured maximum apply to app total or each group? (D-3,D-8) | Determines theoretical ceiling | CLOSED | E-01, E-04 |
| U-3 | What is standard regional memory quota, how is it charged and does always-ready count? (D-3,D-8) | Determines feasible ceiling and shortfall | CLOSED | E-01 |
| U-4 | What always-ready minimum applies to zone-redundant Flex apps? (D-10) | Determines acceptability of setting 1 | CLOSED | E-01 |
| U-5 | What on-demand grant sizes, scope, and always-ready applicability apply to paid PAYG Flex? (D-7,D-11) | Determines combined billable quantities | CLOSED | E-02, E-03 |
| U-6 | What execution minimum/rounding and GB-s memory rules apply to on-demand Flex? (D-7,D-11) | Determines two-execution billing amount | CLOSED | E-01, E-03 |

## Questions for the human (maximum 3)

Intent questions only - things no document can answer. Facts never go here; they go in
the table above. If a question's answer is in public documentation, it is a research
task, not a question.

## Already decided

Locked decisions for this project. Do not revisit these without the human.
