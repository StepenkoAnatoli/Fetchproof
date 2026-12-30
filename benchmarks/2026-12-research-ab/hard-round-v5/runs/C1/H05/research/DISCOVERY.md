# Discovery Contract - Stripe and Adyen API currency minor-unit encoding rules for charges, manual payouts, and Checkout payments

Started 2026-12-30. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Implement `amounts.py` exporting `encode(provider, operation, currency, amount)` (Python 3.13 stdlib only, offline) returning the exact integer API amount or raising `ValueError` without silent rounding for: Stripe `charge` (USD, JPY, CLP, CVE, IDR, ISK, UGX, HUF, TWD), Stripe `manual_payout` (HUF, TWD), and Adyen Checkout `payment` (USD, JPY, CLP, CVE, IDR, ISK, UGX, HUF, TWD, BHD), with local offline tests and a fully cited `ANSWER.md`.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-01 | Stripe minor-unit scaling and special-case rules for ordinary online card charges in USD, JPY, CLP, CVE, IDR, ISK, UGX, HUF, and TWD (zero-decimal vs two-decimal vs divisible-by-100 / whole-unit rules) | Determines exact multiplier and fractional/rounding rejection rules for Stripe `charge` | CLOSED | E-01 |
| U-02 | Stripe minor-unit rules for manual payouts (`manual_payout`) in HUF and TWD (whether fractional units are allowed or must be multiples of 100 / whole units) | Stripe special-case currencies like HUF and TWD differ between charges and payouts | CLOSED | E-01 |
| U-03 | Adyen Checkout (non-Terminal) minor-unit decimal counts for USD, JPY, CLP, CVE, IDR, ISK, UGX, HUF, TWD, and BHD | Determines exact multiplier (10^0, 10^2, 10^3) and fractional rejection rules for Adyen `payment` | CLOSED | E-02 |

## Questions for the human (maximum 3)

None — all required rules are in official Stripe and Adyen currency documentation.

## Already decided

Python 3.13 stdlib only, offline-only tests, no silent rounding, ignore min/max transaction amounts, FX, balances, and taxes.
