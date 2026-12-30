# Discovery Contract - GitHub REST API primary vs secondary rate limits and /rate_limit endpoint

Started 2026-12-29. This file is the definition of "enough information to build".
`node "/home/box/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Decide whether our GitHub.com REST API dashboard can display an exact live count of remaining secondary rate-limit points, explain what x-ratelimit-limit (5000) and x-ratelimit-remaining (4200) mean, determine whether polling GET /rate_limit solves it and what that polling costs against primary and secondary quotas, and specify a truthful alternative dashboard display.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-01 | Exact meaning of x-ratelimit-limit and x-ratelimit-remaining headers on GitHub.com REST API (D-1, D-3, D-5) | Determines whether the displayed 5000/4200 values cover primary only or also secondary limits | CLOSED | E-04, E-05 |
| U-02 | Whether remaining secondary rate-limit points are exposed via headers or any endpoint, and what the documented secondary limits are (D-3, D-9) | Load-bearing: determines if an exact live remaining secondary points count is obtainable | CLOSED | E-04, E-05 |
| U-03 | What GET /rate_limit returns and how polling it counts against primary and secondary rate limits (D-1, D-3, D-5, D-6, D-7, D-9) | Determines whether polling solves the gap and whether polling risks triggering secondary limits | CLOSED | E-04, E-05, E-06 |
| U-04 | Documented observable signals and guidance for secondary rate limits (e.g., 403/429, retry-after, points/concurrency rules) to inform a truthful alternative display (D-5, D-6, D-9) | Needed to design a truthful alternative dashboard display | CLOSED | E-04 |

## Questions for the human (maximum 3)

None — all required facts are in GitHub's official REST API documentation.

## Already decided

- Target platform is GitHub.com REST API.
- Dashboard currently displays x-ratelimit-limit: 5000 and x-ratelimit-remaining: 4200.
