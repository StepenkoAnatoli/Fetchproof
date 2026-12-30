# Discovery Contract - Cross-Provider Amounts (H05)

Started 2026-12-30.

## Build intent

Implement amounts.py (Python 3.13 stdlib only, offline) exporting encode(provider, operation, currency, amount) returning the provider's exact integer API amount or raising ValueError if the input cannot be represented without rounding, covering Stripe charges (USD, JPY, CLP, CVE, IDR, ISK, UGX, HUF, TWD), Stripe manual payouts (HUF, TWD), and Adyen Checkout payments (same 9 + BHD), plus offline tests and ANSWER.md citing official docs.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-1 | Official Stripe charge amount encoding rules (zero-decimal, two-decimal, and special-case last-two-digits-00 / rounding rules) for USD, JPY, CLP, CVE, IDR, ISK, UGX, HUF, and TWD | Wrong exponent or missing multiple-of-100 check causes silent mis-encoding or wrong ValueError | CLOSED | E-01, E-03 |
| U-2 | Official Stripe manual payout amount encoding rules for HUF and TWD (and how they differ from ordinary card charges, if at all) | Directly determines manual_payout vs charge behavior for HUF and TWD | CLOSED | E-01 |
| U-3 | Official Adyen Checkout (non-Terminal) currency minor-unit decimal places for USD, JPY, CLP, CVE, IDR, ISK, UGX, HUF, TWD, and BHD | Adyen minor units differ from Stripe for several currencies (e.g. ISK, HUF, TWD, CVE, IDR, BHD) | CLOSED | E-02 |

## Questions for the human (maximum 3)

None.

## Already decided

Python 3.13 stdlib only, offline tests, never silently round, raise ValueError on unrepresentable inputs or unsupported provider/operation/currency.
