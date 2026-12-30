# Brief - GitHub REST API primary vs secondary rate limits and /rate_limit endpoint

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

- **corroboration/one-voice** (U-01): U-01 cites 2 rows and all are github.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-02): U-02 cites 2 rows and all are github.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-03): U-03 cites 3 rows and all are github.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/single-source** (U-04): U-04 rests on E-04 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Decide whether our GitHub.com REST API dashboard can display an exact live count of remaining secondary rate-limit points, explain what x-ratelimit-limit (5000) and x-ratelimit-remaining (4200) mean, determine whether polling GET /rate_limit solves it and what that polling costs against primary and secondary quotas, and specify a truthful alternative dashboard display.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Primary headers x-ratelimit-limit (max/hr) and x-ratelimit-remaining (remaining in window) reflect primary rate limits only and may vary across regions. Secondary limits (<=100 concurrent, <=900 pts/min REST with 1 pt GET/HEAD/OPTIONS and 5 pts POST/PATCH/PUT/DELETE, <=90s CPU/60s, <=80/min & <=500/hr content-generating) have undisclosed per-endpoint costs and undisclosed triggers; docs explicitly state "There is not a way to check the status of your secondary rate limit." Calling GET /rate_limit "does not count against your primary rate limit, but it can count against your secondary rate limit." Exceeding triggers 403/429 with retry-after or reset or >=1 min backoff. | E-04 `docs.github.com` (U-01, U-02, U-03, U-04) | P |
| GET /rate_limit returns primary rate limit categories under resources (core, search, code_search, graphql, integration_manifest, dependency_snapshots, code_scanning_upload, actions_runner_registration) with no secondary-limit fields; docs state x-ratelimit-* headers are authoritative over GET /rate_limit if they disagree, and accessing GET /rate_limit does not count against your primary REST API rate limit. | E-05 `docs.github.com` (U-01, U-02, U-03) | P |
| GitHub Changelog (Oct 18, 2023): "Requests to the endpoint will not consume the primary rate limit quotas for the authenticated user. However, making a very high number of requests to the endpoint in a short period of time will trigger the secondary rate limits." | E-06 `blog.github.com` (U-03) | P |

## Contradictions and how they were resolved

Minor apparent tension between `GET /rate_limit` docs ("Accessing this endpoint does not count against your REST API rate limit") and the GitHub Changelog / main rate-limits page ("does not count against your primary rate limit, but it can count against your secondary rate limit"). Resolved by primary docs: zero cost against primary rate limits, non-zero risk of triggering secondary rate limits under high polling rates. Also resolved multi-region header vs `/rate_limit` disagreement: response headers are authoritative.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Do NOT ship an exact live count of remaining secondary rate-limit points. GitHub explicitly documents that there is no way to check secondary rate-limit status, some endpoints have undisclosed point costs, and secondary limits can change or trigger for undisclosed reasons. Do NOT poll `GET /rate_limit` to solve this—it only reports primary quotas and high-frequency polling can itself trigger secondary rate limits. Instead, display primary quota from `x-ratelimit-*` response headers alongside clearly labeled client-side secondary-limit estimates and reactive `403`/`429`/`retry-after` throttle state.

## Next steps

1. Keep primary quota display sourced from authoritative `x-ratelimit-limit`, `x-ratelimit-remaining`, `x-ratelimit-used`, `x-ratelimit-reset`, and `x-ratelimit-resource` response headers (with a note about multi-region variance).
2. Add client-side estimated secondary telemetry: active concurrent requests (vs. 100), rolling 1-minute estimated points (vs. 900 pts/min per REST endpoint, noting undisclosed endpoint costs), rolling 1-minute response-time proxy (vs. 90s CPU/60s), and content-creation rates (vs. 80/min, 500/hr).
3. Surface reactive secondary throttle state whenever HTTP 403/429 secondary-limit responses occur, displaying active `retry-after` or backoff countdowns.
