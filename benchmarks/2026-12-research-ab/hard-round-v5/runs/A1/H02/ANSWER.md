# H02: Azure Functions Flex Consumption — Scaling, Quotas, Zone Redundancy, and Billing

## 1. App A Independently Scaling Groups, Ceilings, and Quota Shortfall

### Independently Scaling Groups
Under [Azure Functions Flex Consumption plan hosting — Per-function scaling](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#per-function-scaling):
- HTTP triggers are aggregated into a single scaling group (`http`), so App A's two HTTP-triggered functions share **1 scaling group** (`http`).
- Queue Storage triggers are not aggregated into a shared group; all other functions scale individually (`function:<NAMED_FUNCTION>`), so Q1 and Q2 form **2 separate scaling groups** (`function:Q1` and `function:Q2`).
- **Total:** **3 independently scaling groups** (`http`, `function:Q1`, `function:Q2`).

### Theoretical Simultaneous Ceiling (From Configuration)
Under [Maximum instance count (the ceiling)](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#maximum-instance-count-the-ceiling) and [Always ready instances](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#always-ready-instances):
- The configured maximum instance count (`60`) applies **to each independently scaling group** rather than to the app's combined instances.
- The maximum instance count limits **on-demand instances only**; always-ready instances do **not** count toward that ceiling and run in addition to it.
- Per group: `60` on-demand + `2` always-ready = **62 instances**.
- Across 3 groups: `3 × 60 = 180` on-demand + `3 × 2 = 6` always-ready = **186 simultaneous instances** (`186 cores` / `380,928 MB` at 2,048 MB = 1 core per instance, per [Instance sizes](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#instance-sizes)).

### Quota-Limited Ceiling and Shortfall (With App B Fixed)
Under [Regional subscription memory quotas](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#regional-subscription-memory-quotas) and [Default quota](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#default-quota):
- Standard unmodified regional quota for a paid PAYG subscription across all Flex Consumption apps in a region: **250 cores** (**512,000 MB**).
- App B consumes: `40 instances × 2 cores (4,096 MB) = 80 cores` (`163,840 MB`).
- Remaining regional quota for App A: `250 - 80 = 170 cores` (`348,160 MB`).
- Since App A uses 2,048 MB instances (1 core each):
  - **Quota-limited simultaneous ceiling for App A:** **170 total instances** (`170 cores` / `348,160 MB`), comprising the **6 active always-ready instances** plus up to **164 on-demand instances**.
  - **Shortfall vs. theoretical ceiling:** `186 - 170` = **16 instances** (`16 cores` / `32,768 MB`).

---

## 2. HTTP Always-Ready = 1 With Zone Redundancy Enabled?

**No.** Under [Azure Functions Flex Consumption plan hosting — Always ready instances](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#always-ready-instances):
> "You can configure no fewer than two always-ready instances per function or function group while zone redundancy is enabled."

Therefore, HTTP always-ready cannot be reduced to 1 while zone redundancy is enabled (minimum is **2**).

---

## 3. Monthly On-Demand Accounting After Grants & Always-Ready Grant Eligibility

Under [Azure Functions pricing — Flex Consumption](https://azure.microsoft.com/en-us/pricing/details/functions/) and [Flex Consumption plan — Billing](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#billing):
- Flex Consumption paid PAYG on-demand pricing includes a **per-subscription, per-month** free grant shared across all Flex Consumption function apps in the subscription:
  - **100,000 GB-s** of On Demand Execution Time
  - **250,000 executions** of On Demand Total Executions
- Combined on-demand usage (App A + App B):
  - Execution time: `80,000 + 40,000 = 120,000 GB-s`
  - Executions: `200,000 + 100,000 = 300,000 executions`
- **Combined billable on-demand quantities after free grants:**
  - **Billable GB-s:** `120,000 - 100,000` = **20,000 GB-s**
  - **Billable executions:** `300,000 - 250,000` = **50,000 executions**
- **Do always-ready instances receive free grants?** **No.** Under [Flex Consumption plan — Billing](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#billing) ("In always ready billing, there are no free grants") and [Azure Functions pricing — Flex Consumption](https://azure.microsoft.com/en-us/pricing/details/functions/) (footnote 1: "Free grants apply to the on-demand meters on paid, consumption subscriptions only"), always-ready baseline, execution time, and execution counts receive **no free grants**.

---

## 4. Combined GB-s for Two Non-Overlapping On-Demand Executions (150 ms and 1,010 ms)

Under [Flex Consumption plan — Billing](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#billing), [Instance sizes](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#instance-sizes), and [Consumption-based costs (Flex Consumption)](https://learn.microsoft.com/en-us/azure/azure-functions/functions-consumption-costs?tabs=flex-consumption-plan):
- Configured billable instance memory = `2,048 MB = 2 GB` (using Azure's `1,024,000 MB-ms = 1 GB-s` conversion; the extra 272 MB platform system buffer does not affect billing).
- Minimum billable execution duration is **1,000 ms**; beyond 1,000 ms, duration rounds **up to the nearest 100 ms**.
- **Execution 1 (150 ms):** Rounded up to minimum **1,000 ms** (`1.0 s`) -> `2 GB × 1.0 s = 2.0 GB-s` (`2,048,000 MB-ms`).
- **Execution 2 (1,010 ms):** Rounded up to nearest 100 ms = **1,100 ms** (`1.1 s`) -> `2 GB × 1.1 s = 2.2 GB-s` (`2,252,800 MB-ms`).
- **Combined GB-s:** `2.0 + 2.2` = **4.2 GB-s** (`4,300,800 MB-ms / 1,024,000`).

---

## Material Unknowns / Assumptions
- Regional dollar rates are excluded as requested.
- Assumes no other Flex Consumption apps in the same subscription consume part of the monthly free grants or regional compute quota.
- Assumes the two 150 ms and 1,010 ms executions are billed as two separate non-overlapping active intervals on the 2,048 MB on-demand instance as stated.
