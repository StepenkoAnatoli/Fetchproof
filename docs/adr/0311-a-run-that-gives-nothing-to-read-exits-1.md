# ADR-0311 — A run that gives nothing to read, and failed at something, exits 1

- **Date:** 2026-12-28
- **Status:** accepted
- **Area:** `fetchproof/bin/research.mjs`, `fetchproof/lib/research-run.mjs` (`cameToNothing`, `held`)
- **Extends:** ADR-0129 (exit 2 for a run that stopped)
- **Prompted by:** the owner's decision of 2026-12-28. A changed exit code, released with 0.10.0

## Context

`research.mjs` ended with 0 whatever its pages and searches gave. With one page in the plan and nothing answering at its address it
printed `collected 0`, `failed 1`, and exited 0. A script with `set -e`, and an agent that reads the code alone, went on as if there
were pages to read.

## Decision

| What came of the run | Exit |
|---|---|
| A page collected, or one captured before (the plan names it, or a search found it) | 0 |
| Some pages or searches failed beside one | 0 |
| Every search was answered, and nothing was found to fetch | 0 |
| A dry run | 0 |
| Nothing to read, and a page or a search failed | 1 |
| Refused, or stopped as an account ran dry | 2 |

1. **A page that is not asked for again counts as failed**, where its last fetch failed for good (ADR-0100, ADR-0174). The same plan
   run twice would otherwise say 1 and then 0. So does a search that cannot be asked as written.
2. **The run says so in its last line**, with how many of each.
3. **Two callers still get 0, and the line: auto-collect, and the collector on GitHub.** Both read what a run's fetches came to
   from its own records. auto-collect takes a failed exit for a refusal that the next request would meet too, and pauses the queue:
   one request with a dead address would hold up all the others. `collect.yml` packs a run whose every page failed as
   `COLLECTION_FAILED`, with the reasons, for whoever sent for it; a step that failed there would lose the package. To both, a failed
   exit goes on meaning a refusal or a crash. The live test (`live-collection.yml`) gets 1.

## Rejected alternatives

- **1 where any page failed.** Some page of most plans fails, and what was collected is there to read.
- **1 where nothing new was collected.** A run that finds every page captured did what was asked.
- **1 to auto-collect too, and a field in its report that tells the two apart.** A panel that was started before the kit was updated
  refuses a report with a field it does not know, charges the request in full and pauses.
- **A code of its own, such as 3.** 3 is the kit's word for a Node it cannot run on.

## Consequences

A script that ran `research.mjs` under `set -e` stops now where nothing came of the run. One that wants to go on has to say so.

Pinned in `cli.test.mjs`; that auto-collect gets 0, in `auto-accounting.test.mjs`.

## Trigger to revisit

A caller that has to tell a dead address from a dead network by the code alone, or another one that reads the run's records.
