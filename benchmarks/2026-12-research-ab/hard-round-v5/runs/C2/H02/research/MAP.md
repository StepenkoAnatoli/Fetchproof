# MAP - topic decomposition

## Topic

Azure Functions Flex Consumption scaling groups, regional memory quota, zone redundancy always-ready minimum, monthly free grants, and on-demand GB-s billing rounding

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public Microsoft Learn Azure Functions documentation | DISMISSED | Documentation-based calculation and architecture task |
| D-2 | Auth and credentials | None | DISMISSED | Analysis-only task |
| D-3 | Rate limits and quotas | Standard unmodified regional memory quota per subscription/region and maximumInstanceCount ceiling | COVERED | U-1 |
| D-4 | ToS, licensing, legality of the intended use | Public Microsoft docs | DISMISSED | Analysis-only task |
| D-5 | Data schema and its stability | Scaling group rules (HTTP vs Queue Storage triggers) and always-ready configuration rules | COVERED | U-1, U-2 |
| D-6 | Freshness and staleness | Current Flex Consumption GA limits, quotas, and billing grant numbers | COVERED | U-1, U-2, U-3, U-4 |
| D-7 | Cost at expected volume | On-demand monthly free grants (GB-s and executions), always-ready grant eligibility, and per-execution duration rounding/minimums | COVERED | U-3, U-4 |
| D-8 | Runtime and platform limits | Zone redundancy minimum always-ready instance count; 2,048 MB and 4,096 MB instance sizes | COVERED | U-1, U-2, U-4 |
| D-9 | Output obtainability | Official learn.microsoft.com Flex Consumption docs | COVERED | U-1, U-2, U-3, U-4 |

## Coverage notes (per dimension)

- D-3, D-5..D-9: Covered by U-1 through U-4.
- D-1, D-2, D-4: Dismissed for documentation-based analysis.
