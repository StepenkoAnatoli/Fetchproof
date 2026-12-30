# MAP - topic decomposition

## Topic

Cloudflare R2 pricing Standard vs Infrequent Access December 2026 schedule February 2027

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public Cloudflare R2 pricing documentation and December 2026 changelog | COVERED | U-01, U-02 |
| D-2 | Auth and credentials | No authentication needed for pricing comparison | DISMISSED | Pure billing calculation from public pricing docs; no auth required |
| D-3 | Rate limits and quotas | Free tier allowances and billing increments (per million, per GB, etc.) | COVERED | U-01, U-03 |
| D-4 | ToS, licensing, legality of the intended use | No ToS/licensing ambiguity for comparing published storage classes | DISMISSED | Standard pay-as-you-go pricing comparison; no ToS question asked |
| D-5 | Data schema and its stability | How R2 meters storage, Class A/B operations, data retrieval, and egress | COVERED | U-01, U-03 |
| D-6 | Freshness and staleness | Effective dates of the December 2026 pricing update for existing (Dec 1, 2026) vs new (Feb 1, 2027) subscribers | COVERED | U-02 |
| D-7 | Cost at expected volume | Exact unit rates, free tier eligibility, and rounding/billing rules for Standard vs Infrequent Access | COVERED | U-01, U-02, U-03 |
| D-8 | Runtime and platform limits | Minimum retention / object requirements already stated as met | DISMISSED | Prompt states all objects meet minimum retention and one bucket with no add-ons |
| D-9 | Output obtainability | Whether all unit prices, effective dates, and billing rules are published to compute exact USD totals | COVERED | U-01, U-02, U-03 |

## Coverage notes (per dimension)

- D-1: Covered by U-01, U-02 (official Cloudflare R2 pricing docs and Dec 2026 changelog).
- D-2: Dismissed (public pricing docs, no credentials needed).
- D-3: Covered by U-01, U-03 (free tier allowances for Standard vs Infrequent Access and rounding rules).
- D-4: Dismissed (no ToS or licensing question).
- D-5: Covered by U-01, U-03 (how each usage dimension is metered and billed).
- D-6: Covered by U-02 (effective dates for existing Dec 1, 2026 vs new Feb 1, 2027 subscribers).
- D-7: Covered by U-01, U-02, U-03 (all rates and free tier allowances for exact USD totals).
- D-8: Dismissed (prompt specifies all objects meet minimum retention, one bucket, no add-ons).
- D-9: Covered by U-01, U-02, U-03 (exact reproducible USD calculation).
