# Discovery Contract - Google Play statistics installed devices country daily reports and public listing limits

Started 2026-12-29. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

A source-backed answer for an acquisition analyst about active Android devices installed in Israel on November 30 2026, for hypothetical com.example.invoicepilot. Define the requested measure, distinguish user and engagement metrics, identify the exact authorized monthly export and its availability/access, then state what cannot be determined from the supplied 10K+ worldwide downloads badge. No account access or estimation.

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
| U-1 | D-5/D-6/D-10: Definition, device activity window, time zone, users with app and users opening it | Prevent metric ambiguity | CLOSED | E-01, E-03, E-05 |
| U-2 | D-5/D-11: Monthly artifact bucket, filename, country dimension, date row and metric field | Identify exact requested record | CLOSED | E-02, E-05 |
| U-3 | D-1/D-2/D-4/D-6: Authorized report access and availability | No account access or unauthorized retrieval | CLOSED | E-02 |
| U-4 | D-1/D-9/D-10: Exact app-country-date count and public badge inference limits | Cannot infer count from worldwide downloads; no authorized export supplied | KNOWN-UNKNOWN | Obtain only an authorized developer export for the specified package, country breakdown and date, then read the integer from the Installs on active devices column; no such export provided, no estimate from worldwide badge. E-02 documents private access; E-01/E-03 explain the metric distinction. |

## Questions for the human (maximum 3)

Intent questions only - things no document can answer. Facts never go here; they go in
the table above. If a question's answer is in public documentation, it is a research
task, not a question.

## Already decided

Locked decisions for this project. Do not revisit these without the human.
