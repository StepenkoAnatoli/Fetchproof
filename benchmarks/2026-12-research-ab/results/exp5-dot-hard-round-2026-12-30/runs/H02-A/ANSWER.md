# H02 — Azure Functions Flex Consumption

## Scaling and quota

- A has **three independently scaling groups**: both HTTP functions together (`http`), Q1 alone (`function:Q1`), and Q2 alone (`function:Q2`). Queue Storage triggers are not one of the special shared groups. [Microsoft Learn, Flex Consumption plan, Per-function scaling](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#per-function-scaling).
- A's configured theoretical simultaneous ceiling is **186 instances**: the configured 60 applies to on-demand instances in each independent group, not across the whole app, and excludes the two always-ready instances in each group. Thus 3 × 60 = 180 on-demand plus 3 × 2 = 6 always-ready, or 62 per group. [Microsoft Learn, Maximum instance count (the ceiling)](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#maximum-instance-count-the-ceiling), [Always ready instances](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#always-ready-instances).
- The standard paid regional subscription quota is 250 cores (512,000 MB), shared across Flex Consumption apps. A 2,048 MB instance counts as one core and a 4,096 MB instance as two. B consumes 40 × 2 = 80 cores (163,840 MB). A therefore has 170 cores (348,160 MB) remaining. All six always-ready instances count, leaving **164 on-demand instances and six always-ready instances, or 170 total**, as A's quota-limited simultaneous ceiling. That is feasible within the configured per-group limits (for example, 60 + 60 + 44 on-demand). The shortfall is **16 instances** (186 − 170; equivalently 180 − 164 on-demand). [Microsoft Learn, Regional subscription memory quotas, Default quota, Quota examples and Important notes](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#regional-subscription-memory-quotas).
- **No**, HTTP always-ready cannot be changed to one while zone redundancy is enabled; the minimum is two in each function or group. [Microsoft Learn, Always ready instances](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#always-ready-instances).

These are ceilings under the stated quota, demand and configuration assumptions, not a guarantee of actual instantaneous scale-out or allocation across groups. Scale-out is separately rate-limited and may be throttled. [Microsoft Learn, Maximum instance count (the ceiling), Throttling responses](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#throttling-responses).

## Monthly accounting (separate example)

The paid PAYG Flex Consumption monthly grants are per subscription across all apps, not per app: 100,000 on-demand GB-s and 250,000 on-demand executions. [Azure Functions pricing, Flex Consumption, Free Grant (Per Month) table and footnote 1](https://azure.microsoft.com/en-us/pricing/details/functions).

- On-demand GB-s: 80,000 + 40,000 − 100,000 = **20,000 billable GB-s**.
- On-demand executions: 200,000 + 100,000 − 250,000 = **50,000 billable executions**.
- Always-ready receives **no free grants**, whether for baseline memory, active execution memory or number of executions. [Microsoft Learn, Billing](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#billing); [Azure Functions pricing, Flex Consumption](https://azure.microsoft.com/en-us/pricing/details/functions).

## Two separately billed executions

Flex Consumption has a 1,000 ms minimum billable execution period, followed by rounding up in 100 ms increments. The configured memory size is billed, not the extra platform buffer. [Microsoft Learn, Billing](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#billing), [Instance sizes](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#instance-sizes).

At 2,048 MB = 2 GB:

- 150 ms bills as 1,000 ms: 2 GB × 1.0 s = 2 GB-s.
- 1,010 ms bills as 1,100 ms: 2 GB × 1.1 s = 2.2 GB-s.
- **Combined = 4.2 GB-s** (before grants). Since the executions are separately billable and do not overlap, each is rounded separately.

No regional price estimate or live subscription measurement is inferred. The documentation establishes the rules; the values here are calculated only from the scenario assumptions.
