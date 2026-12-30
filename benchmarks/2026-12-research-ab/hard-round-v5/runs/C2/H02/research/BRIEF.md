# Brief - Azure Functions Flex Consumption scaling groups, regional memory quota, zone redundancy always-ready minimum, monthly free grants, and on-demand GB-s billing rounding

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 4.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **corroboration/one-voice** (U-1): U-1 cites 2 rows and all are microsoft.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/single-source** (U-2): U-2 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/one-voice** (U-3): U-3 cites 2 rows and all are microsoft.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-4): U-4 cites 2 rows and all are microsoft.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Answer all four parts of H02 with exact official Microsoft Learn Azure Functions Flex Consumption documentation: (1) scaling groups for app A (2 HTTP + Q1 + Q2), theoretical simultaneous ceiling from maximumInstanceCount=60, regional memory quota-limited ceiling with app B fixed at 40 x 4,096 MB, and shortfall; (2) whether HTTP always-ready can be set to 1 with zone redundancy enabled; (3) combined billable on-demand GB-s and executions for A+B after monthly free grants and whether always-ready receives grants; and (4) combined GB-s for two non-overlapping executions of 150 ms and 1,010 ms on a 2,048 MB on-demand instance.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Official Flex Consumption docs: HTTP triggers share one `http` scale group while non-grouped triggers (such as Queue Storage) each scale individually as `function:<NAME>`; `maximumInstanceCount` limits on-demand instances only, applies to each independently-scaling function group, and always-ready instances do not count toward it [quote: The maximum instance count limits on-demand instances only.]; zone redundancy requires at least two always-ready instances per function/group [quote: You can configure no fewer than two always-ready instances per function or function group while]; default regional quota for paid subscriptions is 250 cores (512,000 MB; 2,048 MB = 1 core, 4,096 MB = 2 cores) [quote: The default regional quota for all Flex Consumption app instances combined is **250 cores** (equivalent to **512,000 MB**).]; minimum billable execution period is 1,000 ms, then rounds up to nearest 100 ms [quote: The minimum billable execution period for both execution modes is 1,000 ms. After that point, the billing rounds up to the nearest 100 ms.]; always-ready has no free grants. | E-01 `learn.microsoft.com` (U-1, U-2, U-4) | P |
| Official Flex Consumption how-to guide for configuring instance memory size, always-ready instance counts, and maximum instance count. _(partial capture)_ | E-02 `learn.microsoft.com` (U-1) | P |
| Official Azure Functions consumption-based costs doc confirming `OnDemandFunctionExecutionUnits / 1,024,000` converts MB-milliseconds to GB-seconds and confirming always-ready billing has no free grants [quote: In always ready billing, there are no free grants.] _(partial capture)_ | E-05 `learn.microsoft.com` (U-3, U-4) | P |
| Official Azure Functions pricing page confirming Flex Consumption includes a monthly free grant of 250,000 executions and 100,000 GB-s per month per subscription in PAYG on-demand pricing across all function apps in that subscription, and no free grants for Always Ready meters [quote: Flex consumption plan pricing includes a monthly free grant of 250,000 executions and 100,000 GB-s of resource consumption per month per subscription in pay-as-you-go on-demand pricing across all function apps in that subscription.] | E-06 `azure.microsoft.com` (U-3) | P |

## Contradictions and how they were resolved

No contradictions were found across the Microsoft Learn Flex Consumption plan doc, Consumption-based costs doc, and the Azure Functions pricing page. All figures (3 scaling groups, per-group maximumInstanceCount excluding always-ready, 250-core / 512,000 MB regional quota, >=2 always-ready under zone redundancy, 100,000 GB-s & 250,000 executions monthly subscription free grants for on-demand only, and 1,000 ms minimum / 100 ms rounding) are mutually consistent.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Deliver ANSWER.md with all four Flex Consumption calculations and exact Microsoft Learn / Azure pricing citations. No regional dollar estimate.

## Next steps

1. Review the **TODO** sections above (Contradictions, Decision) before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=c36256abd1fbb4c1 inputs=a505669a40209250 gate=pass -->
