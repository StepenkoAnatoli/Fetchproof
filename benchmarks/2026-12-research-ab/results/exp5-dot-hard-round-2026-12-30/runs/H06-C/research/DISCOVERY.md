# Discovery Contract - Android 14 target SDK 34 exact one-time reminder permission and process death

Started 2026-12-29. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Recommend an Android 14 target SDK 34 Google Play productivity-app reminder architecture for one optional time-critical 14:03 reminder surviving process death (device stays on; no force-stop; no exemptions), plus delay-tolerant housekeeping. Account for fresh install, restore, upgrade and permission changes; assess direct callbacks and communicate system limitations.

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
| U-1 | Which exact-alarm permission is allowed and what initial grants apply to fresh install, Android 13 backup restore and upgrade? (D-1, D-2, D-4, D-6, D-8, D-10) | Wrong permission or default breaks delivery or Play eligibility | CLOSED | E-01, E-02, E-04 |
| U-2 | How to check, request, handle revocation and reschedule on grant/next launch? (D-2, D-6, D-8, D-10) | Revocation and late grant require durable recovery | CLOSED | E-01, E-02, E-06 |
| U-3 | Which exact alarm API survives process death and idle, and what delivery limits apply? (D-3, D-8, D-9, D-11) | Select appropriate one-time alarm without impossible promises | CLOSED | E-02, E-06, E-07 |
| U-4 | Which mechanism should perform housekeeping tolerating delay? (D-3, D-8, D-9, D-12) | Avoid costly exact scheduling for deferrable work | CLOSED | E-02, E-03, E-05 |
| U-5 | Does the direct callback permission exception survive app process death? (D-8, D-9, D-11) | Avoid conflating permission exemption with callback lifetime | CLOSED | E-02, E-06 |

## Questions for the human (maximum 3)

Intent questions only - things no document can answer. Facts never go here; they go in
the table above. If a question's answer is in public documentation, it is a research
task, not a question.

## Already decided

Locked decisions for this project. Do not revisit these without the human.
