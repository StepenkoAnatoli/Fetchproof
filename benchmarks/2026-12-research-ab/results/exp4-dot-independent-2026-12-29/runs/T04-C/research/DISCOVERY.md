# Discovery Contract - We'll redistribute a modified Apache-2.0 library in source and binary form; upstream ships a NOTICE file. What exactly must we do, and can we use the project's trademarks in marketing?

Started 2026-12-29. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

A release checklist for redistributing a modified Apache-2.0 library in both source and binary form with its upstream NOTICE, and a separate decision on use of project marks in marketing. Done means the obligations and boundaries are sourced from authoritative license text, with project-specific unknowns explicitly identified.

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
| U-1 | D-4/D-10: What distribution conditions apply to modified source and binaries, including license copies, notices on changed files, retained notices, license of modifications, and source disclosure? | Wrong conditions could produce noncompliant distributions. | CLOSED | E-01, E-02 |
| U-2 | D-4/D-10/D-11: What exactly must be preserved from upstream NOTICE, where can it appear, and what may we add? | Wrong attribution or location could violate the license. | CLOSED | E-01, E-02 |
| U-3 | D-4/D-12: Does the license permit use of names/marks in marketing, and what are the stated exceptions? | Marketing may imply permission the license does not grant. | CLOSED | E-01, E-03 (conditional on ASF ownership) |
| U-4 | D-4/D-6/D-9/D-12: What project-specific facts must be verified for packaging and marketing, including whether it is an ASF project and the applicable mark policy? | Actual project and distribution contents are unspecified. | KNOWN-UNKNOWN | Before release, identify exact upstream and trademark owner; inspect the actual source and binary contents, all third-party license/NOTICE files, current mark policy and proposed marketing copy; obtain permission for any use beyond applicable rights. |

## Questions for the human (maximum 3)

Intent questions only - things no document can answer. Facts never go here; they go in
the table above. If a question's answer is in public documentation, it is a research
task, not a question.

## Already decided

Modified library, Apache-2.0, source and binary redistribution, upstream NOTICE, marketing question; project name unspecified.
