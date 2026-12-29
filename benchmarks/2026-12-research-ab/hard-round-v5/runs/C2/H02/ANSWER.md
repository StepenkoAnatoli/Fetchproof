# H02: Azure Functions Flex Consumption — Scaling, Quota, Grants & Billing Analysis

## 1. App A Scaling Groups, Theoretical Ceiling, Quota-Limited Ceiling, and Shortfall

### Independently Scaling Groups for App A
App A has **3 independently scaling groups**:
1. **`http`** — shared by both HTTP-triggered functions (HTTP triggers scale together in one group).
2. **`function:Q1`** — Queue Storage function Q1 (non-HTTP/Blob/Durable triggers scale individually as `function:<NAME>`).
3. **`function:Q2`** — Queue Storage function Q2 (scales individually as `function:<NAME>`).
- Source: [Azure Functions Flex Consumption plan — Per-function scaling](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#per-function-scaling).

### Theoretical Simultaneous Ceiling from Configuration
- `maximumInstanceCount` (= **60**) limits **on-demand instances only** (always-ready instances do **not** count toward this ceiling) and is applied **to each independently scaling function group** rather than across the app's combined instances.
- With 3 scaling groups, `maximumInstanceCount = 60` per group, and 2 always-ready instances per group:
  - Per scaling group: `60 on-demand + 2 always-ready = 62 instances`
  - Total simultaneous theoretical ceiling for App A: **`186 instances`** (`180 on-demand + 6 always-ready`), requiring `186 × 2,048 MB = 380,928 MB` (**`186 cores`**).
- Source: [Azure Functions Flex Consumption plan — Maximum instance count (the ceiling) & Always ready instances](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#maximum-instance-count-the-ceiling).

### Quota-Limited Ceiling (with App B Fixed) and Shortfall
- The standard unmodified regional Flex Consumption quota for a paid PAYG subscription is **250 cores** (**512,000 MB**), shared across all Flex Consumption apps in the subscription and region (`2,048 MB = 1 core`, `4,096 MB = 2 cores`).
- App B consumes: `40 × 4,096 MB = 163,840 MB` (**`80 cores`**).
- Remaining regional quota available for App A: `512,000 − 163,840 = 348,160 MB` (**`170 cores`**).
- At `2,048 MB` (`1 core`) per App A instance:
  - **Quota-limited simultaneous ceiling for App A**: **`170 instances`** total (**`6 always-ready + 164 on-demand`**, since all 6 always-ready instances are active and count against the regional quota).
  - **Shortfall below configured theoretical ceiling**: `186 − 170 =` **`16 instances`** (`32,768 MB` / `16 cores`).
- Source: [Azure Functions Flex Consumption plan — Regional subscription memory quotas & Default quota](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#regional-subscription-memory-quotas).

## 2. Changing HTTP Always-Ready to 1 with Zone Redundancy Enabled

- **No.** While zone redundancy is enabled, you **cannot** set HTTP always-ready to `1`; Microsoft requires **at least 2** always-ready instances per configured function or function group.
- Source: [Azure Functions Flex Consumption plan — Always ready instances](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#always-ready-instances) (*"You can configure no fewer than two always-ready instances per function or function group while zone redundancy is enabled."*).

## 3. Monthly On-Demand Accounting After Free Grants & Always-Ready Eligibility

- **Monthly free grants (Flex Consumption, paid PAYG)**: **`100,000 GB-s`** of On Demand Execution Time and **`250,000 executions`** of On Demand Total Executions **per month per subscription**, shared across all Flex Consumption apps in the subscription.
  - Source: [Azure Functions Pricing — Flex Consumption](https://azure.microsoft.com/en-us/pricing/details/functions/).
- **Combined usage (App A + App B)**:
  - On-demand GB-s: `80,000 + 40,000 = 120,000 GB-s`
  - On-demand executions: `200,000 + 100,000 = 300,000 executions`
- **Combined billable on-demand quantities after grants**:
  - **Billable on-demand GB-s**: `120,000 − 100,000 =` **`20,000 GB-s`**
  - **Billable on-demand executions**: `300,000 − 250,000 =` **`50,000 executions`**
- **Does Always-Ready receive free grants?**: **No.** Always-ready meters (Baseline, Execution Time, and Total Executions) receive **no free grants**; free grants apply to on-demand meters only.
  - Source: [Azure Functions Flex Consumption plan — Billing](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#billing); [Estimating consumption-based costs](https://learn.microsoft.com/en-us/azure/azure-functions/functions-consumption-costs); [Azure Functions Pricing — Flex Consumption](https://azure.microsoft.com/en-us/pricing/details/functions/).

## 4. Combined GB-s for Two Non-Overlapping Executions (150 ms & 1,010 ms on 2,048 MB)

- Flex Consumption billing has a **minimum billable execution period of `1,000 ms`**, and above `1,000 ms` rounds **up to the nearest `100 ms`**. GB-s is computed as `(memory_MB × billed_ms) / 1,024,000` (equivalently `2 GB × billed_seconds`, since `2,048 MB / 1,024 = 2 GB`).
  - Execution 1 (`150 ms`): billed at minimum **`1,000 ms`** (`1.0 s`) → `2 GB × 1.0 s = 2.0 GB-s`
  - Execution 2 (`1,010 ms`): rounded up to nearest `100 ms` → **`1,100 ms`** (`1.1 s`) → `2 GB × 1.1 s = 2.2 GB-s`
- **Combined billable GB-s**: `2.0 + 2.2 =` **`4.2 GB-s`**.
- Source: [Azure Functions Flex Consumption plan — Billing](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#billing); [Estimating consumption-based costs — Azure Monitor metrics](https://learn.microsoft.com/en-us/azure/azure-functions/functions-consumption-costs).

## Material Unknowns

None. All quotas, scaling-group semantics, zone-redundancy minimums, free grants, and execution billing rounding rules are directly verified from official Microsoft documentation and the Azure Functions pricing page.
