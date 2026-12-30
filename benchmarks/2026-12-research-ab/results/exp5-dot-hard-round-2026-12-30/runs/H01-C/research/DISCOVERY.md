# Discovery Contract - Google Cloud Pub/Sub throughput pricing, retention storage billing, project attribution and quota request sizing

Started 2026-12-29. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Prepare a documented answer to the frozen Pub/Sub accounting scenario, separating ordinary and BigQuery metered throughput, filtered message fees, data transfer, retention storage and cross-project billing from quota allocation and request rounding. Done means all calculations and rules are tied to official captures, excluding storage and transfer dollar costs and identifying genuine uncertainty.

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
| U-01 | D-7: What are Basic and BigQuery throughput tiers, monthly free allowance and meter units? | Required to calculate the two fees. | CLOSED | E-01 |
| U-02 | D-5 D-10: How are filtered messages sized and charged, including minimum and data transfer? | Required to calculate additional 5 GiB and transfer treatment. | CLOSED | E-01 E-03 |
| U-03 | D-8 D-11: How do topic retention and subscription unacknowledged retention interact, and who pays for retained bytes? | Required to allocate first six days without double charging. | CLOSED | E-01 |
| U-04 | D-2 D-3 D-11: Which project is charged for publish and unary pull, and which receives quota contention absent override? | Required to distinguish bill ownership and authenticated request quota. | CLOSED | E-01 E-02 |
| U-05 | D-5 D-12: What quota unit and request rounding apply to batch versus individual PublishRequest messages? | Required for numeric quota comparison. | CLOSED | E-02 |

## Questions for the human (maximum 3)

Intent questions only - things no document can answer. Facts never go here; they go in
the table above. If a question's answer is in public documentation, it is a research
task, not a question.

## Already decided

Locked decisions for this project. Do not revisit these without the human.
