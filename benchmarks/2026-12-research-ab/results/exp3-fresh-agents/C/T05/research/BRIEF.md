# Brief - GitHub REST API pagination Link header cursor URLs and rate limit retry guidance

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 3.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **corroboration/single-source** (U-01): U-01 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-02): U-02 rests on E-02 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/one-voice** (U-03): U-03 cites 2 rows and all are github.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Build a dependency-free Node 22 ESM module `pagination.mjs` exporting `async function fetchAll(firstUrl, fetchImpl, sleep, now)` that fetches all items from a paginated GitHub REST endpoint returning JSON arrays, preserves order, follows GitHub's `Link` header navigation (including opaque cursor URLs), and handles primary and secondary rate-limit retries according to GitHub's official guidance and the local contract, while explaining documented GitHub behavior vs. local policy choices.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Paginated GitHub REST responses include a `link` header containing comma-separated entries of the form `<url>; rel="next"` (alongside optional `prev`, `last`, `first`). If all results fit on one page or pagination is unsupported, the `link` header is omitted; `last` may also be omitted when it cannot be calculated. Link URLs use endpoint-specific query parameters (`page`, `before`/`after` cursors, or `since`) and preserve `per_page`, so clients follow the `rel="next"` URL verbatim until no `rel="next"` link remains. | E-01 `docs.github.com` (U-01, U-03) | P |
| Primary rate limit exhaustion returns HTTP `403` or `429` with `x-ratelimit-remaining: 0` and `x-ratelimit-reset` (UTC epoch seconds); do not retry until after `x-ratelimit-reset`. Secondary rate limit exhaustion returns HTTP `403` or `429` with an error message indicating a secondary rate limit: if `retry-after` is present, wait that many seconds; else if `x-ratelimit-remaining` is `0`, wait until `x-ratelimit-reset` (UTC epoch seconds); otherwise wait at least one minute, then use exponential backoff and throw after a specific number of retries. Continuing requests while rate limited may result in banning. | E-02 `docs.github.com` (U-02, U-03) | P |

## Contradictions and how they were resolved

No contradictions between GitHub's official REST pagination and rate-limits documentation. Local contract choices (decimal-only `Retry-After`, exact 60s/120s message-only delays, max 2 retries per page, past-reset clamping at 0) refine GitHub's general guidance and are explicitly distinguished in the final answer.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Proceed to Phase 2 and implement `pagination.mjs` as a dependency-free Node 22 ESM module exporting `async function fetchAll(firstUrl, fetchImpl, sleep, now)`. Follow `Link` header `rel="next"` URLs verbatim (preserving opaque `page` / `before` / `after` / `since` query parameters without rewriting URLs) until no `rel="next"` link is present, concatenating JSON array pages in order. On HTTP `403`/`429`, apply the documented GitHub precedence—(1) decimal `Retry-After` seconds, (2) `x-ratelimit-remaining === "0"` with valid `x-ratelimit-reset` UTC epoch seconds clamped at `>= 0`, (3) JSON `message` matching `/secondary rate limit/i` waiting 60,000 ms then 120,000 ms—with at most 2 retries per page, rejecting all other HTTP errors or exhausted retries.

## Next steps

1. Write `pagination.mjs` with strict Link header parsing (handling quoted/unquoted rel, multiple rel values, case-insensitive header lookup for both Headers instances and plain objects), strict rate-limit retry precedence, and clean error rejection.
2. Run a local mock test suite (never contacting a live API) verifying pagination order, cursor URLs, all three retry paths, precedence, past-reset clamping, max-2-retries exhaustion, and non-retryable 403/404/500 rejection.
