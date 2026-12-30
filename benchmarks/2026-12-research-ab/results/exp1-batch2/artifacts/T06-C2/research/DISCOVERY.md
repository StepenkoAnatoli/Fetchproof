# Discovery Contract

## Build intent

Determine whether a dashboard can display an exact live count of GitHub REST API secondary-rate-limit remaining points. Explain what x-ratelimit-limit and x-ratelimit-remaining mean, whether polling GET /rate_limit solves the secondary-quota problem, the quota cost of that polling, and what an honest alternative display looks like.

## Unknowns

| ID | Unknown | Why it blocks | Status | Evidence |
|---|---|---|---|---|
| U-1 | What do x-ratelimit-limit / x-ratelimit-remaining / x-ratelimit-reset headers measure? | Core of the question | CLOSED | E-01 |
| U-2 | What does GET /rate_limit return and does it expose secondary remaining? | Determines if polling solves the problem | CLOSED | E-02 |
| U-3 | How do secondary rate limits work and are they exposed in headers? | Determines if any live count is possible | CLOSED | E-01 |
| U-4 | Does GET /rate_limit consume primary quota? | Determines polling cost | CLOSED | E-01, E-02 |

## Already decided

- The dashboard is a read-only display; no writes or mutations are in scope.
- Source of truth is official GitHub Docs only.
