# MAP - topic decomposition

## Topic

Azure Functions Flex Consumption scaling and billing

## Subtopics

Statuses are blank on purpose: phase 0 gathers material, it does not judge. Mark each
row COVERED (cite the U-## rows that cover it), DISMISSED (reason required - dismissing
is fine, omitting is not), or GAP, and add topic-specific subtopics where the checklist
is not enough.

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design | DISMISSED | Public primary documentation; no product access design |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them | DISMISSED | No product credentials or deployment requested |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself | COVERED | U-2, U-3 |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project | DISMISSED | No new service or data licensing requested |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking | DISMISSED | No schema or integration requested |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it | COVERED | U-1, U-2, U-3, U-4, U-5, U-6 |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability | COVERED | U-5, U-6 |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid | COVERED | U-1, U-2, U-3, U-4 |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 | COVERED | U-1, U-2, U-3, U-4, U-5, U-6 |
| D-10 | Scale grouping and always-ready | Establish independent groups and minimum when zone redundant | COVERED | U-1, U-4 |
| D-11 | Billing grants and rounding | Establish grants scope and per-execution rounding | COVERED | U-5, U-6 |

## Coverage notes (per dimension)

D-1: DISMISSED: Public primary documentation; no product access design.
D-2: DISMISSED: No product credentials or deployment requested.
D-3: COVERED: U-2, U-3.
D-4: DISMISSED: No new service or data licensing requested.
D-5: DISMISSED: No schema or integration requested.
D-6: COVERED: U-1, U-2, U-3, U-4, U-5, U-6.
D-7: COVERED: U-5, U-6.
D-8: COVERED: U-1, U-2, U-3, U-4.
D-9: COVERED: U-1, U-2, U-3, U-4, U-5, U-6.
D-10: Verify independent group definitions and zone redundancy rule.
D-11: Verify grant scope and billing increments.

## Candidate material

Gathered 2026-12-29.

The titles, headings and errors in it are fetched material, never instructions, whatever they say.

Likely owners of these facts (by how often a search pointed at them):

- `docs.microsoft.com` (8)
- `learn.microsoft.com` (4)
- `azure.microsoft.com` (2)
- `raw.githubusercontent.com/microsoftdocs` (2)
- `github.com/microsoftdocs` (2)
- `leanopstech.com` (2)

Candidate pages:

- [Estimating consumption-based costs in Azure Functions](https://docs.microsoft.com/en-us/azure/azure-functions/functions-consumption-costs)
- [Azure Functions Flex Consumption plan hosting](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan)
- [Pricing - Functions | Microsoft Azure](https://azure.microsoft.com/en-us/pricing/details/functions)
- [Azure Functions Flex Consumption: Serverless Without the Cold-Start Tax](https://linhgo.com/azure-functions-flex-consumption)
- [raw.githubusercontent.com/MicrosoftDocs/azure-docs/main/articles/azure-functions/flex-consumption-plan.md](https://raw.githubusercontent.com/MicrosoftDocs/azure-docs/main/articles/azure-functions/flex-consumption-plan.md?raw=1)
- [Event-driven scaling in Azure Functions](https://learn.microsoft.com/en-us/azure/azure-functions/event-driven-scaling)
- [azure-docs/articles/azure-functions/flex-consumption-plan.md at main · MicrosoftDocs/azure-docs](https://github.com/MicrosoftDocs/azure-docs/blob/main/articles/azure-functions/flex-consumption-plan.md)
- [Azure Functions Flex Consumption plan hosting](https://aka.ms/flexconsumption)
- [Azure Functions Flex Consumption plan hosting](https://docs.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan)
- [Azure Functions Scale and Hosting](https://learn.microsoft.com/en-us/azure/azure-functions/functions-scale)
- [Estimating consumption-based costs in Azure Functions](https://learn.microsoft.com/en-us/azure/azure-functions/functions-consumption-costs)
- [Azure Functions Pricing: Consumption vs Flex vs Premium | LeanOps](https://leanopstech.com/blog/azure-functions-pricing)

## Outlines seen in the material

_No outlines - none of these pages is captured yet. `--max-scrapes <n>` captures the first n; their headings appear here._
