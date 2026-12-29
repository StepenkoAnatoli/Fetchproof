# Discovery Contract - Cloudflare R2 pricing Standard vs Infrequent Access December 2026 schedule February 2027

Started 2026-12-29. This file is the definition of "enough information to build".
`node "/home/box/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Determine whether Cloudflare R2 Standard or Infrequent Access is cheaper in February 2027 for a pay-as-you-go workload (1,010 GB-month storage, 1,000,001 Class A ops, 11,000,000 Class B ops, 500 GB retrieved data, 500 GB direct Internet egress) under the December 2026 rate schedule, both for a subscription active since 1 December 2026 and for a new subscription starting 1 February 2027, with independently reproducible USD totals.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-01 | Published R2 Standard vs Infrequent Access unit rates for storage, Class A ops, Class B ops, data retrieval, and egress, plus free tier allowances (D-1, D-3, D-5, D-7, D-9) | Determines every line item of the USD bill for both storage classes | CLOSED | E-01, E-02, E-04 |
| U-02 | Exact terms and effective dates of the December 2026 R2 pricing update, including whether existing subscribers (since 1 Dec 2026) and new subscribers (starting 1 Feb 2027) pay different rates in February 2027 (D-1, D-6, D-7, D-9) | Determines which rate schedule applies in February 2027 under each subscription start date | CLOSED | E-01, E-02 |
| U-03 | Billing rounding/granularity rules (e.g. whether 1,000,001 Class A ops is billed per exact op or rounded up to next million, and whether free tier applies to Infrequent Access) (D-3, D-5, D-7, D-9) | Determines exact USD totals for 1,000,001 Class A ops, 11,000,000 Class B ops, and 1,010 GB-month | CLOSED | E-01, E-03 |

## Questions for the human (maximum 3)

None — all pricing rates and effective dates are in Cloudflare's official documentation.

## Already decided

- Workload: 1,010 GB-month storage, 1,000,001 Class A ops, 11,000,000 Class B ops, 500 GB retrieved data, 500 GB direct Internet egress.
- All objects meet minimum retention; one bucket; no other usage, add-ons, discounts, or taxes.
