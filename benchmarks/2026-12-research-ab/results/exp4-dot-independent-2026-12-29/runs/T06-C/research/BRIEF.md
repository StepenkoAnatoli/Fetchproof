# Brief - Our GitHub REST dashboard shows x-ratelimit-remaining: 4200. Management wants the exact remaining secondary rate-limit points live. What can we actually show, and why?

_Auto-drafted 2026-12-29 by bin/brief.mjs from the corpus, then reviewed and authored._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 8.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **capture-completeness/partial-only** (U-1): U-1 rests solely on partial captures (omitted: Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for; Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for)
- **capture-completeness/partial-only** (U-2): U-2 rests solely on partial captures (omitted: Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for; Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for)
- **capture-completeness/partial-only** (U-3): U-3 rests solely on partial captures (omitted: Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for)
- **capture-completeness/partial-only** (U-4): U-4 rests solely on partial captures (omitted: Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for; Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for)
- **corroboration/one-voice** (U-1): U-1 cites 2 rows and all are github.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-2): U-2 cites 2 rows and all are github.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/single-source** (U-3): U-3 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/one-voice** (U-4): U-4 cites 2 rows and all are github.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Explain to dashboard management which rate-limit observables are documented, whether an exact live secondary remaining-point balance is available, and what the dashboard can responsibly label and report instead.

## What we verified

| Claim | Source | Type |
|---|---|---|
| U-1: response headers report primary remaining requests, used, limit, resource, reset. U-2: [quote: There is not a way to check the status of your secondary rate limit.] U-3: 900 REST points/minute per endpoint; most reads cost 1, most writes 5, some prices undisclosed; concurrency, time, compute, content limits also apply, and limits may change. U-4: 403/429 with secondary-limit message; respect Retry-After, otherwise primary reset when remaining is zero, otherwise wait at least a minute and back off exponentially. Prefer headers to rate-limit polling, which may count toward secondary limits. Regional counters can vary. _(partial capture)_ | E-01 `docs.github.com` (U-1, U-2, U-3, U-4) | P |
| U-1/U-2/U-4: GET /rate_limit groups primary buckets under resources, such as core and search; response headers outrank discrepancies: [quote: These headers reflect the counters that govern enforcement for the request you just made and are the authoritative source for the remaining allowance in the current window.] _(partial capture)_ | E-02 `docs.github.com` (U-1, U-2, U-4) | P |

## Contradictions and how they were resolved

E-02 says the rate-limit endpoint does not count against the REST API rate limit; E-01 clarifies that the exemption concerns the primary quota, and the request may consume secondary allowance. E-01 explicitly rules out a secondary-status lookup. There is no substantive contradiction when the two are read together. Both sources are from GitHub, not independent corroboration. Firecrawl returned the requested documentation pages with an API-version query and marked the captures partial; the relevant sections are present and were reviewed.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Report the last observed primary remaining requests (4200), its resource, limit, used, reset and observation time; do not relabel this as secondary. Periodic GET /rate_limit may summarize primary categories; favor normal response headers. Secondary remaining is unavailable. Optional first-party request telemetry and an explicitly approximate local endpoint-specific usage estimate can describe our observed traffic, not GitHub's balance; no exact subtraction from 900. Report observed secondary-limit events (403/429 alongside the secondary-limit message), timing and Retry-After if given, following documented backoff. No implementation or account-specific live testing in this task.

## Next steps

No additional research is required for the documentation-backed answer. Map the dashboard's current header values and resource if implementation is commissioned; no authentication identity or unseen traffic was verified.

<!-- fetchproof:brief-draft body=657eabf0694e4230 inputs=3e5f762f453caf9a gate=pass -->
