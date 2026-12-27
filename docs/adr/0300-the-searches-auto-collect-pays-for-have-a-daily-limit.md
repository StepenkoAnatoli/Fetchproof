# ADR-0300 — The searches auto-collect pays for have a daily limit of their own

- **Date:** 2026-12-24 (amended 2026-12-26, below)
- **Status:** accepted
- **Area:** `lib/requests.mjs` (the meter, `dailySearches`), `lib/auto-collect.mjs`, `lib/search-session.mjs`
  (`searchesAsked`), `lib/runtime.mjs` (`sendAccounting`, `FREE_SEARCH_PROVIDERS`), `lib/transport.mjs`
  (`paidSearchers`), `bin/research.mjs`, `bin/decompose.mjs`, the panel
- **Amends:** ADR-0148 (its daily cap), ADR-0149 (a field more in the private packet, and a second child that sends one),
  ADR-0152 (what is charged before the child starts) and ADR-0237 (a second count in the meter)
- **Prompted by:** Fable's review, 2026-12-24, F-12

A setting, a count in the meter, a field of the packet and a refusal are new. The freeze (ADR-0117) is lifted for them
by the owner's instruction of 2026-11-06 to do every fix the audits and the reviews found
(`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08 (D4) and
2026-12-24 (a daily limit of 30 on the paid searches of builders' requests, without a pause), both in
`fetchproof-audit-rest-owner-decisions.md`.

## Context

The daily cap counts pages. A request can ask five searches, each a paid call on Firecrawl or SerpAPI, and one that
finds nothing costs no page. Eight such requests asked 40 searches in one check. The meter stood at 0 and nothing
paused. A request the builder changes is asked again whole. The map of a new topic asks up to six more, which nothing
counted.

## Decision

1. **`dailySearches` stands beside `dailyPages`**: 30 unless the panel saves another, 0 to 1000. The meter counts
   `spent.searches` beside the pages, in the same writes under the same lock (ADR-0237).
2. **A search counts where its provider may charge for it.** `http-keyless` and `searxng` do not; a provider the kit does
   not know does. Each provider asked counts, two for a merge of two. A search that timed out counts, as it may have been
   charged. One refused for its text was not sent, and one refused for want of credits cost nothing: neither counts.
3. **The most a request can ask is reserved before its child starts**: its queries, and a new topic's map, each on every
   such provider this machine chooses. No program is started to tell: a Firecrawl CLI that is there counts as logged in.
4. **It is settled at what was asked**, by the ways a request ends:

   | how it ends | searches charged |
   |---|---|
   | it waits, or is refused before it is admitted | none |
   | the topic's folder cannot be made | none |
   | the map fails, or its contract row cannot be written | those the map asked |
   | the run ends, stops for want of credits, refuses, or is interrupted with its report sent | those the map and the run asked |
   | the run's report is missing or malformed | those the map asked, and all the run could have |
   | a child does not say how many | all that child could have asked |
   | the collector is killed | all that were reserved, with its pause (ADR-0152) |
   | the meter refuses the settlement | all that were reserved, until a later check settles it (ADR-0237) |
   | the day has changed | those asked, to the day it ends |

   More than were reserved are charged as they were asked. Searches alone never pause the queue.
5. **Over the day's limit a request waits for the next day**, and its line gives the numbers. A request that needs none
   goes on. One that needs more than the whole limit is refused, and its result says so: it would wait for ever.
6. **The count travels in the private packet** as `searches` (ADR-0149), from `research.mjs` and from `decompose.mjs`. A
   child sends it only where the collector's `FETCHPROOF_ACCOUNTS_SEARCHES=1` says it is read. A panel left running while
   the kit under it is updated refuses a packet with a field it does not know, and would fail the request. That panel
   serves the new page too, which leaves the setting out for it.
7. **An older kit reads the meter** and works by its pages. Its next write drops the setting and the count, and this kit
   then reads the default limit and 0 searches.

Pinned in `test/auto-reservation.test.mjs`, `test/auto-accounting.test.mjs`, `test/requests.test.mjs`,
`test/search-session.test.mjs`, `test/transport.test.mjs` and `test/panel.test.mjs`.

## Rejected alternatives

- **Count a search as a page of the daily cap.** A request's four pages would shrink by its searches.
- **Pause at the limit.** The owner wants the kit more automatic, and the page cap waits too.
- **Let the child ask the meter before each search.** The meter is changed in one step by one process, and its lock is
  held across nothing (ADR-0237).
- **Refuse a report of more searches than were reserved, as one of more pages is.** Settings changed between the two
  would fail a run that worked.
- **Ask the CLI whether it is logged in.** Each check would hold the panel for seconds. One that is not logged in
  reserves searches it does not pay for, and they are given back. A limit set under what a request can ask refuses it
  there too, though its searches would have been free.
- **A limit in credits.** What a search costs depends on the operator's plan, which the kit does not know.

## Trigger to revisit

An owner whose requests wait at the limit most days. Or a provider that reports the price of each search.

## Amendment, 2026-12-26 - an account that ran dry, and an empty field

- Decision 2 says that a search refused for want of credits does not count. That held for the transport that fetches, in
  `research.mjs`, and for no other provider, and phase 0 counted each. It holds for every provider now: the one that was asked
  says so (ADR-0129, amended the same day; the phase-2 review of the collection, 2026-12-26, F15).
- **An empty number field of the settings form keeps its default**, which the field shows. "Paid searches a day" saved empty was
  0, so the next check refused every queued request that searches, for good (F13). 0 is typed to mean 0.
