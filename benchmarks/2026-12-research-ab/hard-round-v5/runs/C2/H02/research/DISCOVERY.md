# Discovery Contract - Azure Functions Flex Consumption (H02)

Started 2026-12-30.

## Build intent

Answer all four parts of H02 with exact official Microsoft Learn Azure Functions Flex Consumption documentation: (1) scaling groups for app A (2 HTTP + Q1 + Q2), theoretical simultaneous ceiling from maximumInstanceCount=60, regional memory quota-limited ceiling with app B fixed at 40 x 4,096 MB, and shortfall; (2) whether HTTP always-ready can be set to 1 with zone redundancy enabled; (3) combined billable on-demand GB-s and executions for A+B after monthly free grants and whether always-ready receives grants; and (4) combined GB-s for two non-overlapping executions of 150 ms and 1,010 ms on a 2,048 MB on-demand instance.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-1 | Flex Consumption per-function scaling groups (HTTP shared vs per-queue), how maximumInstanceCount applies (app-wide vs per-group), and standard unmodified regional memory quota per subscription per region | Determines exact scaling groups, theoretical ceiling, quota-limited ceiling, and shortfall | CLOSED | E-01, E-02 |
| U-2 | Minimum always-ready instance count when zone redundancy is enabled on Flex Consumption (can HTTP always-ready be set to 1?) | Directly answers zone redundancy constraint | CLOSED | E-01 |
| U-3 | Flex Consumption monthly free grant amounts (on-demand GB-s and executions), whether grants are per-subscription, and whether always-ready instances receive free grants | Directly determines billable quantities for A+B | CLOSED | E-05, E-06 |
| U-4 | Flex Consumption on-demand execution billing rounding increment and minimum billed duration (for 150 ms and 1,010 ms on 2,048 MB) | Directly determines combined GB-s calculation | CLOSED | E-01, E-05 |

## Questions for the human (maximum 3)

None.

## Already decided

No regional dollar estimate; cite official Microsoft Learn documentation.
