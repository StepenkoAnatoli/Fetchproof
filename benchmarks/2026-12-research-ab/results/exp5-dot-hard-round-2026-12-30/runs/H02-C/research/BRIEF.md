# Brief - Azure Functions Flex Consumption scaling and billing

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 7.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **capture-completeness/partial-only** (U-5): U-5 rests solely on partial captures (omitted: Firecrawl reports the page ended at https://azure.microsoft.com/en-us/pricing/details/functions/, so the capture may be that page, not the one asked for; Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for)
- **corroboration/one-voice** (U-1): U-1 cites 3 rows and all are microsoft.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-2): U-2 cites 2 rows and all are microsoft.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/single-source** (U-3): U-3 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-4): U-4 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/one-voice** (U-5): U-5 cites 2 rows and all are microsoft.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-6): U-6 cites 2 rows and all are microsoft.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Produce an evidence-backed calculation for the supplied Azure Functions Flex Consumption case: independently scaling function groups, simultaneous configured and quota-constrained ceilings including app B, required zone redundancy always-ready setting, combined PAYG grants, and separately rounded execution GB-s. No dollar estimate.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Flex Consumption plan: HTTP triggers share one scale group; Queue functions scale individually. The configured ceiling applies separately to each group and only to on-demand instances. Standard regional limit 250 cores (512,000 MB); 2,048 MB uses one core, 4,096 MB two; always ready counts against regional quota. Zone redundancy requires at least two always-ready instances per function/group. Minimum execution 1,000 ms, then round up to 100 ms. [quote: You configure the maximum instance count on the app, but the platform applies it to each independently-scaling function group rather than to the app's combined instances.] [quote: Always ready instances count against quota.] [quote: The minimum billable execution period for both execution modes is 1,000 ms.] | E-01 `learn.microsoft.com` (U-1, U-2, U-3, U-4, U-6) | P |
| Scale and hosting overview corroborates separate group ceilings excluding always-ready, with all HTTP functions sharing a group while other non-special functions scale independently. [quote: Maximum instances are given on a per-function app (Consumption), per-plan (Premium/Dedicated), or per-function group (Flex Consumption) basis, unless otherwise indicated.] | E-04 `learn.microsoft.com` (U-1, U-2) | P |
| Management instructions identify the settings names for individual functions and common trigger groups; the two independent Queue functions can each have their own always-ready setting while HTTP shares one setting. [quote: For all other functions in the app, configure always ready for each individual function by using the format `function:<FUNCTION_NAME>=n`.] _(partial capture)_ | E-05 `learn.microsoft.com` (U-1) | P |
| Flex Consumption PAYG monthly grant is shared across all function apps per subscription: 100,000 GB-s and 250,000 executions; on-demand meters only. [quote: Flex consumption plan pricing includes a monthly free grant of 250,000 executions and 100,000 GB-s of resource consumption per month per subscription in pay-as-you-go on-demand pricing across all function apps in that subscription.] _(partial capture)_ | E-02 `azure.microsoft.com` (U-5) | P |
| Flex cost uses provisioned memory while active (not legacy observed usage); 2,048 MB corresponds to 2 GB, and always-ready has no free grants. [quote: In always ready billing, there are no free grants.] [quote: Because the size of each instance is ~2 GB, the consumption for a single continuously active instance is `2 GB * 3600 s = 7200 GB-s`.] _(partial capture)_ | E-03 `learn.microsoft.com` (U-5, U-6) | P |

## Contradictions and how they were resolved

No substantive disagreement across the captured Flex-specific guidance. Legacy Consumption grant amounts, 100 ms minimum, observed memory and 128 MB buckets on pricing/cost pages are a different plan and must not be imported into Flex. Primary owner is Microsoft (all reviewed sources); no independent corroboration. Event-driven scaling URL failed with socket hang up, but E-01 and E-04 provide the relevant scale rule. E-02 and E-03 have partial capture warnings from a trailing-slash redirect and a query-string redirect, respectively; the visible captured sections contain the relevant grant and billing language. U-3 and U-4 rely on the sole primary E-01.
## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Use three groups: http, function:Q1, function:Q2. Each supports 60 on-demand plus two always-ready for 62; simultaneous configured total 186 (180 on-demand + 6 always-ready). Standard regional quota 250 cores. App B occupies 40 × 2 = 80 cores; A can use 170 cores = 170 instances, including 6 always-ready and up to 164 on-demand. Shortfall 16 versus 186. Zone redundancy prevents a reduction to 1 always-ready for HTTP. Monthly combined grants leave 20,000 GB-s and 50,000 executions payable on-demand; no always-ready grant. For separately billable non-overlapping executions, 150 ms rounds to 1.0 s and 1,010 ms to 1.1 s, so 2 GB × 2.1 s = 4.2 GB-s. Write the answer with direct official section links; no dollar estimate.
## Next steps

1. Review completed; verify handoff before delivery.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=4ea44d71d863d578 inputs=29cb88001359c264 gate=pass -->
