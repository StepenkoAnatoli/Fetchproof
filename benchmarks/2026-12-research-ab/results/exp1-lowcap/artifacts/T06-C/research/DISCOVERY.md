# Discovery Contract

Started 2026-12-29.

## Build intent

Determine whether a dashboard can display a live count of remaining secondary rate-limit points from the GitHub REST API, explain what x-ratelimit-limit/remaining headers actually measure, assess whether polling GET /rate_limit solves the problem and at what quota cost, and recommend a truthful alternative display. No code is shipped unless the evidence supports it.

## Unknowns

| ID | Unknown | Why it blocks | Status | Evidence |
|---|---|---|---|---|
| U-1 | What do x-ratelimit-limit and x-ratelimit-remaining measure — primary or secondary quota? | Core of the question; wrong answer ships a misleading dashboard | CLOSED | E-01 |
| U-2 | Does a secondary rate-limit remaining counter exist in any header or endpoint? | If it does not exist, the feature cannot be built as requested | CLOSED | E-02 |
| U-3 | Does GET /rate_limit itself consume primary quota points? | Determines whether polling is safe or self-defeating | CLOSED | E-03 |
| U-4 | What triggers secondary rate limits and how does GitHub signal them? | Needed to design a truthful alternative display | CLOSED | E-04 |

## Already decided

- The product owner wants a live count of remaining secondary points.
- The dashboard already shows x-ratelimit-limit 5000 and x-ratelimit-remaining 4200.
- We must give a truthful answer, not ship a misleading metric.
