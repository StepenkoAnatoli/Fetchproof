# Discovery Contract - Stripe charge and manual payout currency units, Adyen Checkout payment currency units

Started 2026-12-29. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Build a pure Python standard-library encode(provider, operation, currency, amount) function returning an exact positive integer wire amount or ValueError if not representable, for the specified Stripe charges, Stripe manual HUF/TWD payouts, and Adyen Checkout payments. Accept bounded positive decimal strings with no exponent. No network, balances, minimum/maximum limits, FX, taxes or credentials. Test both precise and nonrepresentable inputs locally.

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
| U-01 | What integer wire scale and any divisibility exceptions apply to Stripe ordinary online card charges for USD JPY CLP CVE IDR ISK UGX HUF TWD? | D-5 D-9 D-10: exact conversion and rejection depend on this. | CLOSED | E-01 |
| U-02 | What integer wire representation and divisibility apply to Stripe manual payouts of HUF and TWD? | D-5 D-9 D-11: charge rules may differ. | CLOSED | E-01 E-03 |
| U-03 | What integer amount scale does Adyen non-Terminal Checkout require for USD JPY CLP CVE IDR ISK UGX HUF TWD BHD? | D-5 D-9 D-12: cannot assume ISO currency units. | CLOSED | E-02 E-04 |

## Questions for the human (maximum 3)

Intent questions only - things no document can answer. Facts never go here; they go in
the table above. If a question's answer is in public documentation, it is a research
task, not a question.

## Already decided

Locked decisions for this project. Do not revisit these without the human.
