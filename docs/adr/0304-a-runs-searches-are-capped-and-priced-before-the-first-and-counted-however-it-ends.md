# ADR-0304 — A run's searches are capped and priced before the first, and counted however the run ends

- **Date:** 2026-12-25 (amended the same day and 2026-12-26, below)
- **Status:** accepted
- **Area:** `lib/research-run.mjs` (`maxSearches`, `MOST_RESULTS`, `searchesAhead`, `withUsage`), `lib/decompose.mjs`,
  `bin/research.mjs`, `bin/decompose.mjs`, the scaffold's `research/plan.json`
- **Prompted by:** Fable's review, 2026-12-24, F-37 and F-71

A plan key, a refusal and a field of the usage row are new. The freeze (ADR-0117) is lifted for them by the owner's
instruction of 2026-11-06 to do every fix the audits and the reviews found
(`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08 (D4) and
2026-12-24 (everything the review found is fixed), both in `fetchproof-audit-rest-owner-decisions.md`.

## Context

Depth and `maxScrapes` bound the pages of a run. Nothing bounded its searches. Every question of the plan was asked, at
any depth, each for as many results as `limit` said, and nothing was said before the first. A cloned project brings its
own plan: one of 3,000 questions at `limit` 100 would ask for up to 60,000 Firecrawl credits.

And a run's row of the usage log was written at its end alone. A run that a refusal ended - a table another program
holds, a full disk - left none, so `--status` counted none of the searches it had paid for.

## Decision

1. **`maxSearches` in the plan caps the questions a run asks**: 20 where the plan has none, 1 to 50. A question goes to
   every provider the run searches, so the cap holds on each meter. One the plan lists twice is asked once and counts
   once. One that failed counts. One refused for its text was not sent, and does not.
   The GitHub collector sets 50 in the plan it writes, so every line of a dispatch up to that is asked.
2. **A question over the cap is left as a page over the budget is**: named in the log, counted in the summary, and in the
   plan the run prints for what it left. A dry run is held to it too. The pages already found are still fetched.
3. **`limit` above 100 is refused by name**, in a plan and as `decompose --limit`: 100 is the most a Firecrawl search
   gives, by its CLI reference (`docs/decisions/2026-10-02-firecrawl-cli-1-25`).
4. **The most searches it will ask, the meter, and the price on Firecrawl stand before the first**, in a research run and
   in phase 0, which asks six at most.
5. **One row of the usage log is written however a run ends**, of either coordinator. Ended by a refusal or a crash, it
   says `interrupted` with the error's code, and counts the page that was paid for just before. Where the log cannot be
   written then, the refusal is still the one that is read. A killed run leaves no row.
6. **The day's limit on builders' requests (ADR-0300) is untouched.** It counts what a provider may charge for, from the
   run's private report, never from this row, so no run is counted twice. A request holds five questions at most, and the
   plan made for it takes no `maxSearches` from the project's.

Of the 49 plans of this repository none asks more than four questions, or for more than 24 results.

Pinned in `test/collect.test.mjs`, `test/search-seam.test.mjs` and `test/cli.test.mjs`.

## Rejected alternatives

- **A cap by depth.** Depth says how many pages are read. Two pages can take several questions to find.
- **Counting each provider asked, as ADR-0300 does.** A machine with two providers would ask half of the same plan, and a
  dry run on another machine would say otherwise.
- **No most for `maxSearches`.** The plan a clone brings would set it. 50 is an hour of SerpAPI's free plan (ADR-0040),
  and at `limit` 100 a month of Firecrawl's.
- **A row for each search as it is asked.** Auto-collect reads the row of its run, and only where the run wrote one alone.

## Consequences

- A plan with more than 20 open questions takes a second run, or a `maxSearches` of its own. The entries of builders'
  requests stay in `plan.json`, and those whose unknown is still open are asked by the operator's own run.
- A dispatch of the GitHub collector with more than 50 lines of queries asks 50, and its log names the rest.

## Trigger to revisit

A project whose plans need more than 50 questions a run. Or a search provider that gives more than 100 results.

## Amendment, 2026-12-25 - an exit of 0 without an answer is a failure, whichever command asked

ADR-0005, which is archived and stays as it was written, says "Failure classification happens once, here". It held for
`scrape` alone. A search or a map that exited 0 and said it had failed, printed nothing, or printed no JSON was an empty
result: nothing found, two credits counted, the vendor's reason dropped (Fable's review, 2026-12-24, F-131).

The three checks `scrape` had are one helper for the three commands (`answerOf`). A failed answer of a search or a map says
"whether it was charged is not known", except where the account had run out of credits. A failed scrape says nothing of it: a
scrape without a document is free (`docs/decisions/2026-09-28-collection-cost-model`). An empty list is still an empty result. A
search counts as asked however it ends, as ADR-0300 and this record count it. A SerpAPI search that ran out of time says that it
may have been run and counted.

## Amendment, 2026-12-26 - the CLI's own sentence for nothing found is an empty result

The amendment above takes a search that printed no JSON for a failed one. For a search that finds nothing the Firecrawl CLI prints
`No results found.` in its place: v1.23.3 for each, v1.25.3 where the answer carries no `data.tools`, as a self-hosted server's
does not (firecrawl/cli, `src/commands/search.ts`, read 2026-12-26). A quiet topic was a failed search, to be asked again (the
phase-2 review of the collection, 2026-12-26, F9). That sentence alone, with exit 0, is an empty result and counts as one search.
In this record's Consequences, 50 lines of queries now stand where it said 20 (F19).
