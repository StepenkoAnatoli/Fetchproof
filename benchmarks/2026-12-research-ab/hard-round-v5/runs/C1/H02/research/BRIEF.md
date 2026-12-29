# Brief - Azure Functions Flex Consumption scaling groups, regional quota, zone redundancy, free grants, and execution rounding

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 5.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **corroboration/single-source** (U-01): U-01 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-02): U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-03): U-03 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/one-voice** (U-04): U-04 cites 2 rows and all are microsoft.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-05): U-05 cites 2 rows and all are microsoft.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Produce an exact, fully cited engineering analysis for Azure Functions Flex Consumption covering: (1) app A's independently scaling groups, theoretical simultaneous instance ceiling from configuration, quota-limited ceiling while app B holds 40 x 4,096 MB instances in the same region, and shortfall, (2) whether HTTP always-ready can be set to 1 with zone redundancy enabled, (3) combined billable on-demand GB-s and executions after free grants for apps A and B and whether always-ready receives grants, and (4) combined GB-s for two non-overlapping 150 ms and 1,010 ms executions on a 2,048 MB on-demand instance.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Establishes: (1) Under "Per-function scaling", HTTP triggers scale together in one `http` group while all other triggers (including Queue Storage) scale individually as `function:<NAME>`; (2) Under "Always ready instances", zone redundancy requires no fewer than 2 always-ready instances per function or group, and always-ready instances do not count toward `maximumInstanceCount`; (3) Under "Maximum instance count (the ceiling)", `maximumInstanceCount` limits on-demand instances only and applies to each independently scaling function group; (4) Under "Regional subscription memory quotas" / "Default quota" / "Important notes", default paid PAYG regional quota is 250 cores (512,000 MB; 2,048 MB = 1 core, 4,096 MB = 2 cores) and always-ready instances count against quota; (5) Under "Billing", always-ready has no free grants, and minimum billable execution period is 1,000 ms then rounded up to nearest 100 ms. | E-01 `learn.microsoft.com` (U-01, U-02, U-03, U-04, U-05) | P |
| Establishes under "Flex Consumption": monthly free grant is 100,000 GB-s and 250,000 executions per month per subscription across all function apps in PAYG on-demand pricing; footnote 1 confirms free grants apply to on-demand meters only (none for Always Ready). | E-07 `azure.microsoft.com` (U-04) | P |
| Establishes GB-s unit conversion for Flex Consumption: `On Demand Function Execution Units` are measured in MB-milliseconds and converted to GB-seconds by dividing by 1,024,000 (so 2,048 MB = 2 GB), and confirms always-ready billing has no free grants. _(partial capture)_ | E-06 `learn.microsoft.com` (U-05) | P |

## Contradictions and how they were resolved

No contradictions were found across the official Microsoft Learn Flex Consumption hosting doc (E-01), consumption costs doc (E-06), and Azure Functions pricing page (E-07). Importantly, Flex Consumption differs from the classic Consumption plan in free grants (100,000 GB-s and 250,000 executions vs. 400,000 GB-s and 1,000,000 executions) and in execution duration rounding (1,000 ms minimum then nearest 100 ms vs. 100 ms minimum then nearest 1 ms); all Flex Consumption figures agree across E-01, E-06, and E-07.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Deliver `ANSWER.md` with App A's three independently scaling groups, theoretical simultaneous instance ceiling (186), quota-limited ceiling alongside App B (170), shortfall (16), zone redundancy always-ready answer (no, minimum is 2), combined monthly billable on-demand quantities after per-subscription grants (20,000 GB-s and 50,000 executions; no grants for always-ready), and combined GB-s for the two executions (4.2 GB-s). Regional dollar estimates are explicitly out of scope.

## Next steps

1. Review the **TODO** sections above (Contradictions, Decision) before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=11d804a55dd7c210 inputs=89610e4bd49dfa6d gate=pass -->
