# Discovery Contract - Kubernetes v1.24 v1.25 v1.36 PodDisruptionBudget migration and eviction semantics

Started 2026-12-29. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Produce an offline, version-specific answer to the Kubernetes migration and eviction question, with official sections for each factual assertion and no live cluster actions.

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
| U-01 | Which pods are selected by empty and omitted selectors in freshly applied policy/v1beta1 and policy/v1 PDBs? (D-5 D-6 D-9 D-10) | Changes namespace blast radius | CLOSED | E-03 E-04 E-05 E-06 E-07 |
| U-02 | Is policy/v1beta1 PDB served in v1.25? (D-5 D-6 D-8 D-9 D-11) | Determines compatibility | CLOSED | E-03 E-06 |
| U-03 | Can maxUnavailable 30% allow eviction of the only healthy replica? (D-5 D-8 D-9 D-12) | Determines allowable outage | CLOSED | E-01 E-04 E-05 E-08 E-09 |
| U-04 | Under omitted vs AlwaysAllow unhealthy eviction policy, what happens to Running NotReady with currentHealthy below desiredHealthy in v1.36? (D-5 D-6 D-8 D-9 D-13) | Determines eviction eligibility | CLOSED | E-01 |
| U-05 | Can PDBs block involuntary disruption or Deployment controller rolling updates? (D-8 D-9 D-14) | Prevents misleading operational guarantees | CLOSED | E-01 E-02 |

## Questions for the human (maximum 3)

Intent questions only - things no document can answer. Facts never go here; they go in
the table above. If a question's answer is in public documentation, it is a research
task, not a question.

## Already decided

Locked decisions for this project. Do not revisit these without the human.
