# MAP - topic decomposition

## Topic

Stripe and Adyen currency minor-unit amount encoding rules for USD, JPY, CLP, CVE, IDR, ISK, UGX, HUF, TWD, and BHD across charges, manual payouts, and Checkout payments

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public official Stripe and Adyen API docs | DISMISSED | Offline library task using public docs |
| D-2 | Auth and credentials | No API keys or network calls in offline module | DISMISSED | Offline pure-Python stdlib implementation |
| D-3 | Rate limits and quotas | API rate limits | DISMISSED | Offline encoding function only |
| D-4 | ToS, licensing, legality of the intended use | Public developer docs | DISMISSED | Standard API specification compliance |
| D-5 | Data schema and its stability | Exact integer minor-unit rules, zero-decimal, three-decimal, and special two-decimal/multiple-of-100 rules for Stripe and Adyen | COVERED | U-1, U-2, U-3 |
| D-6 | Freshness and staleness | Provider-specific exceptions (e.g. ISK, UGX, HUF, TWD, CVE, IDR) that differ from ISO 4217 or between charges and payouts | COVERED | U-1, U-2, U-3 |
| D-7 | Cost at expected volume | Usage economics | DISMISSED | Offline code only |
| D-8 | Runtime and platform limits | Python 3.13 stdlib Decimal exactness without silent rounding | COVERED | U-1, U-2, U-3 |
| D-9 | Output obtainability | Official docs for both Stripe currencies and Adyen currency codes | COVERED | U-1, U-2, U-3 |

## Coverage notes (per dimension)

- D-5, D-6, D-8, D-9: Covered by U-1 through U-3.
- D-1..D-4, D-7: Dismissed for offline Python stdlib implementation.
