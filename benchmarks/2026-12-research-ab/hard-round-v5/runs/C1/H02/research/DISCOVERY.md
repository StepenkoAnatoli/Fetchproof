# Discovery Contract - Azure Functions Flex Consumption scaling groups, regional quota, zone redundancy, free grants, and execution rounding

Started 2026-12-30. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Produce an exact, fully cited engineering analysis for Azure Functions Flex Consumption covering: (1) app A's independently scaling groups, theoretical simultaneous instance ceiling from configuration, quota-limited ceiling while app B holds 40 x 4,096 MB instances in the same region, and shortfall, (2) whether HTTP always-ready can be set to 1 with zone redundancy enabled, (3) combined billable on-demand GB-s and executions after free grants for apps A and B and whether always-ready receives grants, and (4) combined GB-s for two non-overlapping 150 ms and 1,010 ms executions on a 2,048 MB on-demand instance.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-01 | How Flex Consumption groups HTTP-triggered functions vs Queue Storage functions into independently scaling groups, and whether maximumInstanceCount applies per app or per scaling group | Needed to identify A's scaling groups and theoretical simultaneous instance ceiling | CLOSED | E-01 |
| U-02 | Standard unmodified regional memory quota (in MB/GB) for Flex Consumption in a paid PAYG subscription | Needed to compute A's quota-limited ceiling alongside B's 40 x 4,096 MB instances and the shortfall | CLOSED | E-01 |
| U-03 | Minimum always-ready instance count required when zone redundancy is enabled on Flex Consumption | Needed to answer whether HTTP always-ready can be changed to 1 with zone redundancy enabled | CLOSED | E-01 |
| U-04 | Flex Consumption monthly free grant (GB-s and executions, per subscription vs per app) for on-demand usage, and whether always-ready instances receive free grants | Needed to compute combined billable on-demand quantities for A and B after grants | CLOSED | E-01, E-07 |
| U-05 | Flex Consumption on-demand execution duration rounding / minimum billable duration and memory unit (GB vs GiB) for GB-s calculation | Needed to compute combined GB-s for 150 ms and 1,010 ms executions on a 2,048 MB instance | CLOSED | E-01, E-06 |

## Questions for the human (maximum 3)

None — all required facts are in public Microsoft Learn documentation.

## Already decided

Paid PAYG subscription, standard unmodified regional quota, no regional dollar estimate.
