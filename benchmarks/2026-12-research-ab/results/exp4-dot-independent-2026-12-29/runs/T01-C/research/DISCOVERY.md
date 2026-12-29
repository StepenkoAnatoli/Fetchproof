# Discovery Contract - We use the public OpenStreetMap Nominatim service (nominatim.openstreetmap.org) in a mobile app for 8,000 daily users. Clients use a stock HTTP library User-Agent, no Referer, and want address autocomplete. Is this allowed under the usage policy? What exactly must change?

Started 2026-12-29. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Determine whether the described mobile app can use the OSMF public Nominatim endpoint and identify mandatory policy changes and practical architecture. No implementation or capacity test; distinguish verifiable policy from app load that daily-user count cannot establish.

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
| U-1 | Access and identification requirements (D-1, D-2) | A stock library agent and no Referer may violate the app identity requirement | CLOSED | E-01 |
| U-2 | Request volume and aggregation for apps (D-3, D-7) | Daily users do not establish peak requests; need policy ceiling and app-level restrictions | CLOSED | E-01 |
| U-3 | Allowed use, licence and attribution, and prohibited autocomplete (D-4, D-9) | Determines whether intended feature can use public endpoint | CLOSED | E-01 |
| U-4 | Caching, switching endpoints, and service availability (D-6, D-8) | Determines compliant mobile architecture and operational obligations | CLOSED | E-01 |
| U-5 | Real app peak requests, caching and usage shape for 8,000 users (D-3, D-7) | Actual traffic cannot be established by policy or DAU | KNOWN-UNKNOWN | Before any production use, measure aggregate peak and sustained requests, cache misses, periodic jobs and total workload in an internal test; confirm the number is moderate with OSMF if in doubt. Do not test by loading the public endpoint. |

## Questions for the human (maximum 3)

Intent questions only - things no document can answer. Facts never go here; they go in
the table above. If a question's answer is in public documentation, it is a research
task, not a question.

## Already decided

Locked decisions for this project. Do not revisit these without the human.
