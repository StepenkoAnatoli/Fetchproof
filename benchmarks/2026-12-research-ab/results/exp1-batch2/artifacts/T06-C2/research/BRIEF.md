# Brief - GitHub REST API rate-limit headers: primary vs secondary quotas, polling cost, display alternatives

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: _agent - the agent that classified the map, rewrote the findings and answered the **TODO** sections replaces this line with `Reviewed by: agent`_

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 8.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **capture-completeness/partial-only** (U-1): U-1 rests solely on partial captures (omitted: Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for)
- **capture-completeness/partial-only** (U-2): U-2 rests solely on partial captures (omitted: Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for)
- **capture-completeness/partial-only** (U-3): U-3 rests solely on partial captures (omitted: Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for)
- **capture-completeness/partial-only** (U-4): U-4 rests solely on partial captures (omitted: Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for; Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for)
- **corroboration/single-source** (U-1): U-1 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-2): U-2 rests on E-02 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-3): U-3 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/one-voice** (U-4): U-4 cites 2 rows and all are github.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Determine whether a dashboard can display an exact live count of GitHub REST API secondary-rate-limit remaining points. Explain what x-ratelimit-limit and x-ratelimit-remaining mean, whether polling GET /rate_limit solves the secondary-quota problem, the quota cost of that polling, and what an honest alternative display looks like.

## What we verified

| Claim | Source | Type |
|---|---|---|
| **x-ratelimit-* headers track primary quota only.** The docs define: `x-ratelimit-limit` = "The maximum number of requests that you can make per hour"; `x-ratelimit-remaining` = "The number of requests remaining in the current rate limit window"; `x-ratelimit-reset` = "The time at which the current rate limit window resets, in UTC epoch seconds". The authenticated personal-account primary limit is 5,000 req/hr. Secondary rate limits are a separate enforcement layer covering: concurrent requests (max 100), per-minute points (max 900 for REST GET/HEAD/OPTIONS = 1 pt, POST/PATCH/PUT/DELETE = 5 pts), CPU time (90 s per 60 s real time), content-creation rate, and OAuth token requests. The docs state explicitly: **"There is not a way to check the status of your secondary rate limit."** Calling GET /rate_limit "does not count against your primary rate limit, but it can count against your secondary rate limit." The docs also warn: "avoid logic that depends on an exact remaining count" for primary headers, because multi-region processing means x-ratelimit-remaining can be higher on a later response than an earlier one. _(partial capture)_ | E-01 `docs.github.com` (U-1, U-3, U-4) | P |
| **GET /rate_limit is free against primary quota but exposes no secondary remaining.** The endpoint note states: "Accessing this endpoint does not count against your REST API rate limit." The response body groups primary quota by resource family (core, search, graphql, integration_manifest, code_scanning_upload, actions_runner_registration, scim, dependency_snapshots, audit_log, audit_log_streaming, code_search) — none of these fields represent secondary-rate-limit remaining points. _(partial capture)_ | E-02 `docs.github.com` (U-2, U-4) | P |

## Contradictions and how they were resolved

**TODO** - review the primary sources above for disagreements (pricing pages vs
billing docs, docs vs issue trackers, version-dependent behaviour). Record both
sides and state which you trust and why. State whether independent corroboration
was obtained; a single source does not establish agreement.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

**TODO** - what to build first, and what is explicitly out of scope. State the
first build step concretely enough that the builder can start from this file
alone.

## Next steps

1. Review the **TODO** sections above (Contradictions, Decision) before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=cb32d670bb82f94c inputs=65131e22aa4d006d gate=pass -->
