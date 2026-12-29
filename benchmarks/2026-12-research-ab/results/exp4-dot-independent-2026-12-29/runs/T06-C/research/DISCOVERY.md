# Discovery Contract - Our GitHub REST dashboard shows x-ratelimit-remaining: 4200. Management wants the exact remaining secondary rate-limit points live. What can we actually show, and why?

Started 2026-12-29. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Explain to dashboard management which rate-limit observables are documented, whether an exact live secondary remaining-point balance is available, and what the dashboard can responsibly label and report instead.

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
| U-1 | What does x-ratelimit-remaining represent, and what primary quota context is available? | Prevents mislabeling the value 4200. | CLOSED | E-01, E-02 |
| U-2 | Is a live secondary remaining quota exposed by GitHub through headers or a rate-limit endpoint? | Determines whether the requested output is obtainable. | CLOSED | E-01, E-02 |
| U-3 | What documented secondary limits, point accounting and uncertainties prevent treating an estimate as exact? | Prevents inventing an authoritative remaining-points calculation. | CLOSED | E-01 |
| U-4 | What rate-limit signals and polling guidance are available for a dashboard and client? | Determines useful alternatives and responsible monitoring. | CLOSED | E-01, E-02 |

## Questions for the human (maximum 3)

Intent questions only - things no document can answer. Facts never go here; they go in
the table above. If a question's answer is in public documentation, it is a research
task, not a question.

## Already decided

Locked decisions for this project. Do not revisit these without the human.
