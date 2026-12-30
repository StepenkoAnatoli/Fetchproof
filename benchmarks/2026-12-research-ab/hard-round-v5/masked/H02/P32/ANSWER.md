# H02: Azure Functions Flex Consumption

## 1. App A Scaling Groups, Theoretical Ceiling, Quota-Limited Ceiling, and Shortfall

### Independently Scaling Groups in App A
Under Flex Consumption **per-function scaling**, HTTP triggers scale together as a single group (`http`), whereas all triggers outside HTTP, Event Grid Blob Storage, and Durable Functions scale individually on their own instances as `function:<NAMED_FUNCTION>` ([`https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#per-function-scaling`](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#per-function-scaling), section *Per-function scaling*).
Therefore, App A has **3 independently scaling groups**:
1. **`http`** — both HTTP-triggered functions combined.
2. **`function:Q1`** — Queue Storage function Q1.
3. **`function:Q2`** — Queue Storage function Q2.

### Theoretical Simultaneous Instance Ceiling from Configuration
- `maximumInstanceCount` (**60**) limits **on-demand instances only** — **always-ready instances do not count toward this ceiling** and run in addition to the maximum on-demand instances ([`https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#always-ready-instances`](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#always-ready-instances), section *Always ready instances*; and [`https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#maximum-instance-count-the-ceiling`](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#maximum-instance-count-the-ceiling), section *Maximum instance count (the ceiling)*).
- Although configured on the app, **the platform applies `maximumInstanceCount` to each independently scaling function group** rather than to the app's combined instances ([`https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#maximum-instance-count-the-ceiling`](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#maximum-instance-count-the-ceiling), section *Maximum instance count (the ceiling)*).
- Per scaling group: `60 on-demand + 2 always-ready = 62 instances`.
- Across all 3 groups: `3 × 62 = 186 simultaneous instances` (**180 on-demand + 6 always-ready**), equivalent to **186 cores / 380,928 MB**.

### Quota-Limited Ceiling (with App B Fixed) and Shortfall
- **Standard unmodified regional quota** (paid PAYG subscription): **250 cores** (equivalent to **512,000 MB**) shared across all Flex Consumption apps in the subscription and region, where a **2,048 MB instance = 1 core** and a **4,096 MB instance = 2 cores** ([`https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#default-quota`](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#default-quota), section *Regional subscription memory quotas → Default quota*).
- **Always-ready instances count against regional quota** ([`https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#important-notes`](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#important-notes), section *Regional subscription memory quotas → Important notes*).
- **App B consumption**: `40 × 4,096 MB = 163,840 MB` (**80 cores**).
- **Remaining regional quota for App A**: `512,000 - 163,840 = 348,160 MB` (**`250 - 80 = 170 cores`**).
- **App A quota-limited ceiling**: **170 simultaneous 2,048 MB instances** (all **6 always-ready** active + at most **164 on-demand** instances across its 3 groups).
- **Shortfall**: `186 - 170 = 16 instances` (**16 cores / 32,768 MB** short of its 186-instance configured ceiling).

---

## 2. Changing HTTP Always-Ready to 1 with Zone Redundancy Enabled

**No.** With zone redundancy enabled on Flex Consumption, **you can configure no fewer than 2 always-ready instances per function or function group** ([`https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#always-ready-instances`](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#always-ready-instances), section *Always ready instances*). Therefore, the `http` group's always-ready count cannot be reduced from 2 to 1 while zone redundancy is enabled.

---

## 3. Monthly On-Demand Billable Quantities After Free Grants & Always-Ready Eligibility

- **Flex Consumption monthly free grant**: **100,000 GB-s** of resource consumption and **250,000 executions** per month **per subscription** in PAYG on-demand pricing, shared across all Flex Consumption function apps in that subscription ([`https://azure.microsoft.com/en-us/pricing/details/functions/`](https://azure.microsoft.com/en-us/pricing/details/functions/), section *Flex Consumption*).
- **Combined usage (Apps A + B)**:
  - On-demand GB-s: `80,000 + 40,000 = 120,000 GB-s` → minus `100,000 GB-s` grant = **20,000 billable GB-s**.
  - On-demand executions: `200,000 + 100,000 = 300,000 executions` → minus `250,000` grant = **50,000 billable executions**.
- **Does Always Ready receive free grants?** **No.** Always-ready billing receives **no free grants**; free grants apply only to the on-demand meters on paid consumption subscriptions ([`https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#billing`](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#billing), section *Billing*; and [`https://azure.microsoft.com/en-us/pricing/details/functions/`](https://azure.microsoft.com/en-us/pricing/details/functions/), section *Flex Consumption*, footnote 1).

---

## 4. Combined GB-s for Two Non-Overlapping On-Demand Executions (150 ms and 1,010 ms on 2,048 MB)

- **Duration rounding rule**: On Flex Consumption, **the minimum billable execution period is 1,000 ms; after that point, billing rounds up to the nearest 100 ms** ([`https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#billing`](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#billing), section *Billing*).
- **Memory unit conversion**: `On Demand Function Execution Units` are measured in MB-milliseconds and converted to GB-seconds by dividing by `1,024,000`, meaning **2,048 MB = 2 GB** ([`https://learn.microsoft.com/en-us/azure/azure-functions/functions-consumption-costs`](https://learn.microsoft.com/en-us/azure/azure-functions/functions-consumption-costs), section *Viewing and estimating costs from metrics*).
- **Calculation** (non-overlapping, separately billable):
  - Execution 1 (150 ms) → minimum **1,000 ms (1.0 s)** → `2 GB × 1.0 s = 2.0 GB-s`.
  - Execution 2 (1,010 ms) → rounds up to nearest 100 ms = **1,100 ms (1.1 s)** → `2 GB × 1.1 s = 2.2 GB-s`.
  - **Combined billable resource consumption** = `2.0 + 2.2` = **4.2 GB-s** (`2,048 MB × (1,000 + 1,100) ms / 1,024,000 = 4.2 GB-s`).

## Material Unknowns

- None. All scaling, quota, zone-redundancy, free-grant, and rounding rules are explicitly stated in official Microsoft documentation. Regional dollar pricing is excluded per the prompt.
