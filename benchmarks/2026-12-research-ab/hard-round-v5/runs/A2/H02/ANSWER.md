# H02: Azure Functions Flex Consumption Analysis

## 1. App A Scaling Groups, Theoretical Ceiling, Quota-Limited Ceiling & Shortfall

- **Independently scaling groups for App A**: **3 groups**.
  - Under Flex Consumption per-function scaling, all HTTP-triggered functions share a single `http` scale group, while Queue Storage triggers scale individually as `function:<NAME>`:
    1. `http` (both HTTP-triggered functions together)
    2. `function:Q1` (Queue Storage function Q1)
    3. `function:Q2` (Queue Storage function Q2)
  - Source: [Azure Functions Flex Consumption plan hosting — Per-function scaling](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#per-function-scaling).

- **Theoretical simultaneous ceiling from configuration**: **186 instances** (186 cores / 380,928 MB).
  - The configured `maximumInstanceCount` (60) applies **to each independently scaling function group**, not across the app as a whole, and limits **on-demand instances only** — always-ready instances do **not** count toward `maximumInstanceCount` and run in addition to it.
  - Per group: `60` on-demand + `2` always-ready = `62` instances.
  - Across 3 groups: `3 × 60 = 180` on-demand + `3 × 2 = 6` always-ready = **186 simultaneous 2,048 MB instances**.
  - Source: [Azure Functions Flex Consumption plan hosting — Maximum instance count (the ceiling) & Always ready instances](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#maximum-instance-count-the-ceiling).

- **Quota-limited ceiling for App A (with App B fixed) & shortfall**:
  - **Standard unmodified regional Flex Consumption quota** (paid PAYG subscription): **250 cores** (equivalent to **512,000 MB**), where `2,048 MB = 1 core` and `4,096 MB = 2 cores`. Always-ready instances **do** count against the regional quota.
    - Source: [Azure Functions Flex Consumption plan hosting — Regional subscription memory quotas (Default quota & Important notes)](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#regional-subscription-memory-quotas).
  - **App B consumption**: `40 × 4,096 MB` = `40 × 2 cores` = **80 cores** (163,840 MB).
  - **Remaining regional quota for App A**: `250 - 80` = **170 cores** (348,160 MB).
  - **Quota-limited ceiling for App A**: **170 simultaneous 2,048 MB instances** (its **6 active always-ready instances** + at most **164 on-demand instances**).
  - **Shortfall**: `186 - 170` = **16 instances** (16 cores / 32,768 MB below App A's configured theoretical ceiling).

## 2. Changing HTTP Always-Ready to 1 with Zone Redundancy Enabled

- **No.** While zone redundancy is enabled, Flex Consumption requires **no fewer than 2** always-ready instances per function or function group, so HTTP always-ready cannot be reduced to 1.
  - Source: [Azure Functions Flex Consumption plan hosting — Always ready instances](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#always-ready-instances).

## 3. Monthly On-Demand Billing After Free Grants & Always-Ready Grant Eligibility

- **Flex Consumption monthly free grants** (paid PAYG subscription, shared across all Flex Consumption apps in the subscription, on-demand meters only):
  - **100,000 GB-s** of On-Demand Execution Time
  - **250,000 executions** of On-Demand Total Executions
  - Source: [Azure Functions Pricing — Flex Consumption](https://azure.microsoft.com/en-us/pricing/details/functions/).
- **Combined usage (A + B)**:
  - On-demand GB-s: `80,000 + 40,000 = 120,000 GB-s`
  - On-demand executions: `200,000 + 100,000 = 300,000 executions`
- **Combined billable on-demand quantities after grants**:
  - **20,000 GB-s** (`120,000 - 100,000`)
  - **50,000 executions** (`300,000 - 250,000`)
- **Does always-ready receive free grants?**: **No.** Always-ready billing (baseline GB-s, execution-time GB-s, and executions) receives **no free grants**; free grants apply only to on-demand meters on paid subscriptions.
  - Source: [Azure Functions Flex Consumption plan hosting — Billing](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#billing); [Azure Functions Pricing — Flex Consumption](https://azure.microsoft.com/en-us/pricing/details/functions/).

## 4. Combined GB-s for Two Non-Overlapping On-Demand Executions (150 ms & 1,010 ms on 2,048 MB)

- **Billing rules**: Minimum billable execution period is **1,000 ms** (1.0 s); durations above 1,000 ms **round up to the nearest 100 ms**. Instance size `2,048 MB = 2 GB`.
  - Source: [Azure Functions Flex Consumption plan hosting — Billing](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#billing).
- **Calculation**:
  - Execution 1 (`150 ms`): billed at minimum `1,000 ms = 1.0 s` → `2 GB × 1.0 s = 2.0 GB-s`
  - Execution 2 (`1,010 ms`): rounds up to `1,100 ms = 1.1 s` → `2 GB × 1.1 s = 2.2 GB-s`
  - **Combined GB-s**: `2.0 + 2.2` = **4.2 GB-s**.

## 5. Material Unknowns

- None for the documented quota, scaling, zone-redundancy, grant, and execution-rounding rules. Real-world transient scale-out rates and regional capacity constraints could temporarily throttle scaling below the 170-instance quota ceiling.
