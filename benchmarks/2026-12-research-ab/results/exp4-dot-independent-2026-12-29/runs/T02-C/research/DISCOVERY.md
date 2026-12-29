# Discovery Contract - Estimate our February 2027 Cloudflare R2 Standard bill in USD using official pricing as published on December 29, 2026. Pay-as-you-go subscription began December 1, 2026. Usage: 210 GB-month storage, 1,000,001 Class A ops, 11,000,000 Class B ops, 500 GB internet egress. Show calculation.

Started 2026-12-29. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Calculate an estimated February 2027 USD R2 Standard usage subtotal at the official pricing published on the research date, accounting for applicable free monthly allowances and operation rounding. The provided usage and start date are fixed inputs; note whether taxes, discounts, future price changes or other services are outside the estimate.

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
| U-1 | Standard storage, Class A and Class B rates and unit sizes (D-1, D-7) | Defines arithmetic | CLOSED | E-01 E-02 |
| U-2 | Free tier quantities and eligibility in February, including whether it renews monthly rather than being introductory (D-7, D-10) | Determines chargeable usage | CLOSED | E-01 |
| U-3 | Billing increments and rounding of each usage dimension, and egress rate (D-7, D-11) | Determines marginal charges | CLOSED | E-01 E-02 |
| U-4 | Official pricing available on December 29 and limitations on actual future invoice amount (D-6, D-9) | Distinguishes estimate from future guarantee | CLOSED | E-01 E-02 E-03 |

## Questions for the human (maximum 3)

Intent questions only - things no document can answer. Facts never go here; they go in
the table above. If a question's answer is in public documentation, it is a research
task, not a question.

## Already decided

Locked decisions for this project. Do not revisit these without the human.
