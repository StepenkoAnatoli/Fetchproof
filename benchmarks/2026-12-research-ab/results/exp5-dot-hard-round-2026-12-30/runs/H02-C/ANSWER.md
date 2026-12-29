# H02 — Azure Functions Flex Consumption

## Scaling and capacity

A has three independently scaling groups:

- `http`: both HTTP-triggered functions share instances and scale together.
- `function:Q1`: the first Queue Storage function scales independently.
- `function:Q2`: the second Queue Storage function scales independently.

Source: Microsoft Learn, [Flex Consumption plan hosting — Per-function scaling](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#per-function-scaling); [Create and manage Flex Consumption apps — Set always ready instance counts](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to#set-always-ready-instance-counts).

The configured maximum of 60 is per independently scaling group, and applies only to on-demand instances. The two always-ready instances per group are additional. Therefore the configuration's simultaneous theoretical ceiling is:

- On-demand: 3 × 60 = 180 instances.
- Always-ready: 3 × 2 = 6 instances.
- Total: **186 instances**.

Source: [Flex Consumption plan hosting — Maximum instance count (the ceiling)](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#maximum-instance-count-the-ceiling); [Azure Functions scale and hosting — Scale](https://learn.microsoft.com/en-us/azure/azure-functions/functions-scale#scale).

For standard paid subscriptions the shared regional Flex quota is 250 cores (512,000 MB). A 2,048 MB instance uses one core and a 4,096 MB instance uses two. Always-ready instances consume quota too.

- B uses 40 × 2 = 80 cores (163,840 MB).
- A can use at most 250 − 80 = 170 cores (348,160 MB), or 170 instances in total.
- Six always-ready instances leave **164 on-demand** instances for A.
- A's **quota-limited total ceiling is 170**, with **16 instances short** of the configured total (186 − 170; equivalently 180 − 164 on-demand). For example, the on-demand groups could be 60, 60 and 44; the exact allocation depends on demand.

Sources: [Flex Consumption plan hosting — Regional subscription memory quotas / Default quota](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#default-quota); [Important notes](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#important-notes).

**No**, with zone redundancy enabled HTTP always-ready cannot be changed to one; the minimum configured count is two per function or function group.

Source: [Flex Consumption plan hosting — Always ready instances](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#always-ready-instances).

## Separate monthly accounting example

The paid PAYG Flex on-demand grant is 100,000 GB-s and 250,000 executions monthly, shared across all apps in the subscription, not one grant per app. Always-ready baseline, active execution time and execution count do not receive these grants.

| On-demand meter | Combined consumption | Shared monthly grant | Billable |
|---|---:|---:|---:|
| GB-s | 80,000 + 40,000 = 120,000 | 100,000 | **20,000 GB-s** |
| Executions | 200,000 + 100,000 = 300,000 | 250,000 | **50,000 executions** |

Sources: [Azure Functions pricing — Flex Consumption](https://azure.microsoft.com/en-us/pricing/details/functions/#flex-consumption); [Flex Consumption plan hosting — Billing](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#billing).

## Separately billable execution time

Flex uses provisioned memory while actively executing. The minimum billable execution period is 1,000 ms; longer periods round up to the next 100 ms. A 2,048 MB instance is 2 GB for billing calculations.

- 150 ms → 1,000 ms = 1.0 s: 2 GB × 1.0 s = 2.0 GB-s.
- 1,010 ms → 1,100 ms = 1.1 s: 2 GB × 1.1 s = 2.2 GB-s.

Combined: **4.2 GB-s** before applying any subscription-level grant.

Sources: [Flex Consumption plan hosting — Billing](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#billing); [Estimating consumption-based costs — Flex Consumption plan cost examples / View usage metrics](https://learn.microsoft.com/en-us/azure/azure-functions/functions-consumption-costs).

Research limitations: all sources are Microsoft primary documentation, collected 2026-12-29. The pricing and estimating pages carry partial-capture warnings due to URL redirects; the Flex sections containing the cited facts are present. One planned event-driven scaling fetch failed but the scaling rules are explicitly addressed in the captured plan and scale documentation. No real Azure subscription configuration or live usage was inspected. No regional dollar estimate is supplied.
