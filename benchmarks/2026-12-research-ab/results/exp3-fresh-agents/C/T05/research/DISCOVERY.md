# Discovery Contract - GitHub REST API pagination Link header cursor URLs and rate limit retry guidance

Started 2026-12-29. This file is the definition of "enough information to build".
`node "/home/box/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Build a dependency-free Node 22 ESM module `pagination.mjs` exporting `async function fetchAll(firstUrl, fetchImpl, sleep, now)` that fetches all items from a paginated GitHub REST endpoint returning JSON arrays, preserves order, follows GitHub's `Link` header navigation (including opaque cursor URLs), and handles primary and secondary rate-limit retries according to GitHub's official guidance and the local contract, while explaining documented GitHub behavior vs. local policy choices.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-01 | Official GitHub REST API pagination mechanism: Link header syntax, rel="next", why clients must follow Link URLs verbatim instead of constructing page/cursor URLs, and termination condition (D-1, D-5, D-6, D-9) | Determines exact Link header parsing and cursor URL handling | CLOSED | E-01 |
| U-02 | Official GitHub REST API guidance for exceeding primary vs secondary rate limits: status codes (403/429), retry-after, x-ratelimit-remaining=0 + x-ratelimit-reset (UTC epoch seconds), >=1 min + exponential backoff, and banning risk (D-1, D-3, D-4, D-9) | Determines exact retry detection, precedence, and wait calculation | CLOSED | E-02 |
| U-03 | Boundaries between GitHub's official documented guidance and our local contract choices (decimal Retry-After, exact precedence, 60s/120s backoff, past-reset clamping at 0, max 2 retries per page, case-insensitive 'secondary rate limit' match) (D-3, D-8, D-9) | Required to implement the contract accurately and explain documented vs local policy choices | CLOSED | E-01, E-02 |

## Questions for the human (maximum 3)

None — all GitHub API behaviors are in GitHub's official docs and local policy rules are given in the task contract.

## Already decided

- Dependency-free Node 22 ESM module `pagination.mjs` exporting `async function fetchAll(firstUrl, fetchImpl, sleep, now)`.
- Never contact a live API.
- Local retry contract: only retry HTTP 403/429 with decimal Retry-After, remaining=0 + reset, or JSON message containing 'secondary rate limit' (case-insensitive); precedence in that order; 60s then 120s for message-only; clamp past reset at 0; max 2 retries per page; reject all other HTTP errors and exhausted retries.
