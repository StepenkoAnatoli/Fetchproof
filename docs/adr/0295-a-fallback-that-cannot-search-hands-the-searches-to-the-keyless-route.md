# ADR-0295 — A fallback that cannot search hands the searches to the route a run on it searches with

- **Date:** 2026-12-23
- **Status:** accepted
- **Area:** `lib/credits.mjs` (`askInstead`, `fellBack.searches`), `lib/transport.mjs` (`searcherFor`),
  `lib/research-run.mjs` (`fallbackSearcher`), `bin/research.mjs` (what it prints of `--fallback`)
- **Amends:** ADR-0086 (every later search "goes to the fallback instead"), ADR-0088 (the browser is the
  preferred fallback) and ADR-0129 (`--fallback`)
- **Prompted by:** the phase-2 review of the docs, round 2, 2026-12-23, findings 3 and 5

A bug fix under ADR-0117, done under the owner's instruction of 2026-11-06 and decisions of 2026-11-08: no
flag, key, check or file format is added.

## Context

With `--fallback`, a run whose Firecrawl credits run out goes on through a free transport: the browser
where one is installed, else `http-keyless`. The browser fetches and does not search. A run that chooses
it by name has its searches answered by the keyless route (ADR-0088). A run that fell back to it did not:
the refused search was recorded as failed, and so was every search after it.

So the switch covered only pages a search had already found or the plan names. The GitHub collector passes
`--fallback`, and dispatched to search with no credits left it found no page and made no package. A stopped
local run prints "run it with `--fallback`"; run so on a machine with a browser - on Windows, Edge is one -
it asked the empty account again, collected none of the pages the first run had found, and exited 0.

## Decision

1. **One rule says who searches for a run that fetches with a transport**: `searcherFor` in
   `lib/transport.mjs` answers the transport itself, or `http-keyless` for one that cannot search.
   `selectSearch` picks a run's search side by it, and the credits policy picks who searches after a switch.
2. **After a switch, the exhausted adapter's searches go there**: the refused one, every later one, and its
   share of a merged search. A search provider that is not the exhausted adapter is asked as before - SerpAPI
   beside it, or another one the operator chose.
3. **It is said as the switch is.** A log line and `fellBack.searches` name who answers, from the first
   search that goes there, and the summary's `fell back` line prints it. A search that fails there is recorded
   as that provider's. The `credits-exhausted` row of the failure log is as it was, and a page's ledger
   entry names its transport and who found it, as before.
4. **The stopped run's remedy says what the switch does**: when the account refuses again, searches go to
   `http-keyless` and pages to the browser or `http-keyless`, and a search asked again may find other pages.

Pinned in `test/collect.test.mjs` and `test/cli.test.mjs`.

## Consequences

- With `--fallback`, a query Firecrawl refuses is sent to DuckDuckGo, which the keyless route searches. The
  lines above say so, and a machine without a Firecrawl key searches there by default.
- DuckDuckGo can refuse, or find nothing. Then the run ends as it did before, and the failure names
  `http-keyless`.
- A stopped run keeps no list of the pages it had found and not fetched, so the run after it searches again.
- No verdict moves: the gates read the captures, and these are recorded as before.

## Rejected alternatives

- **Correct the words alone**: say that the switch covers pages and not searches. The collector passes
  `--fallback` so that a run nobody watches ends with something to read (ADR-0129), and with no credits left
  it would still end with nothing.
- **Fall back to `http-keyless` for pages too while searches remain.** The pages would lose the browser, which
  ADR-0088 prefers because it reads pages the keyless route cannot.
- **Keep the found URLs of a stopped run for the next one.** A new record, which the freeze holds; and a search
  asked again is what every run does for an unknown that is not `CLOSED` (ADR-0127).

## Trigger to revisit

Another transport that fetches and does not search, with a better place to search than the keyless route; or
DuckDuckGo refusing the kit's searches as a rule.
