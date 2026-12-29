# Brief - Node dependency-free pagination.mjs exporting async fetchAll(firstUrl, fetchImpl), collects every item from paginated GitHub REST endpoint following documented pagination

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked for review
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While an unresolved placeholder remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 8.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **capture-completeness/partial-only** (U-1): U-1 rests solely on partial captures (omitted: Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for)
- **capture-completeness/partial-only** (U-2): U-2 rests solely on partial captures (omitted: Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for; Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for)
- **capture-completeness/partial-only** (U-3): U-3 rests solely on partial captures (omitted: Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for)
- **capture-completeness/partial-only** (U-4): U-4 rests solely on partial captures (omitted: Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for; Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for)
- **corroboration/single-source** (U-1): U-1 rests on E-02 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/one-voice** (U-2): U-2 cites 2 rows and all are github.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/single-source** (U-3): U-3 rests on E-03 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/one-voice** (U-4): U-4 cites 2 rows and all are github.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Build a dependency-free Node ES module exporting async fetchAll(firstUrl, fetchImpl) that returns all accessible items in order by following the REST API response continuation, rejects on errors instead of returning partial success, supports documented common response shapes, and tests using injected mock Fetch responses only. Authentication, headers and API version are caller responsibility.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Authentication and request headers can depend on endpoint; recommend caller configure fetchImpl, including media type and API version. [quote: Many endpoints require authentication or return additional information if you are authenticated.] _(partial capture)_ | E-02 `docs.github.com` (U-1) | P |
| Pagination follows the URL marked next in the Link header until no next link remains. Parameters may be page, before/after, or since; endpoint-supported per_page is preserved. The scripting section demonstrates root arrays, object-wrapped arrays and 204 with no data. [quote: The URL for the next page is followed by `rel="next"`.] _(partial capture)_ | E-01 `docs.github.com` (U-2, U-4) | P |
| Search endpoints expose a capped result set (up to 1,000 per search) and may return incomplete_results true. Traversal is not proof that every matching object is available. [quote: the GitHub REST API provides **up to 1,000 results for each search**.] _(partial capture)_ | E-04 `docs.github.com` (U-2, U-4) | P |
| Rate limits can yield 403/429; retry only after retry-after or x-ratelimit-reset guidance. This module rejects non-success rather than returning partial data or automatically retrying. [quote: Continuing to make requests while you are rate limited may result in the banning of your integration.] _(partial capture)_ | E-03 `docs.github.com` (U-3) | P |

## Contradictions and how they were resolved

No disagreement was found within the four GitHub-owned documents. There is no independent corroboration. Each capture is flagged partial due to a query redirect to the API-version-selected page; reviewed its actual headings and content, so use the versioned documentation and do not generalize to undocumented shapes. Search result limits qualify the general claim of collecting every returned item.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Implement pagination.mjs first: GET via injected Fetch-compatible callable; preserve supplied URLs, interpret Link next relation and stop only when it disappears. Check status before JSON, treat 204 as empty, append plain arrays or a unique item-array object ignoring metadata. Reject ambiguous schemas and repeated continuation URLs. No implicit retries, auth, network calls, URL mutation, data snapshot promise, or guarantee of uncapped search matches. Test mock arrays, wrapped arrays, 204, failures, arbitrary next URLs and stopping.
 
## Next steps

Run mock-only Node tests and record limitations in ANSWER.md.
 
<!-- fetchproof:brief-draft body=23cd46abf891919d inputs=7b66d2898222f4a1 gate=pass -->
