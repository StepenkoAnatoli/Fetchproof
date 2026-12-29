# MAP - topic decomposition

## Topic

GitHub REST API primary vs secondary rate limits and /rate_limit endpoint

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public GitHub REST API docs and authenticated REST endpoints | COVERED | U-01, U-03 |
| D-2 | Auth and credentials | Authenticated user/token gets 5,000 primary requests/hr; dashboard already has headers | DISMISSED | Auth is already established (dashboard already receives x-ratelimit-limit: 5000); not a blocking unknown for this decision |
| D-3 | Rate limits and quotas | Primary vs secondary rate limits, headers, and /rate_limit quota cost | COVERED | U-01, U-02, U-03 |
| D-4 | ToS, licensing, legality of the intended use | No ToS/licensing ambiguity for reading standard rate-limit headers | DISMISSED | Standard API usage for own dashboard display; no licensing or ToS question asked |
| D-5 | Data schema and its stability | Exact response headers and GET /rate_limit JSON fields | COVERED | U-01, U-03, U-04 |
| D-6 | Freshness and staleness | Live polling vs reactive 403/429/retry-after signals | COVERED | U-03, U-04 |
| D-7 | Cost at expected volume | Quota cost of polling GET /rate_limit against primary and secondary limits | COVERED | U-03 |
| D-8 | Runtime and platform limits | Dashboard display only; no runtime/OS constraints | DISMISSED | Pure GitHub REST API telemetry question; no client runtime constraint |
| D-9 | Output obtainability | Whether an exact live count of remaining secondary points is obtainable at all | COVERED | U-02, U-03, U-04 |

## Coverage notes (per dimension)

- D-1: Covered by U-01 and U-03 (GitHub REST API documentation for rate limits and GET /rate_limit).
- D-2: Dismissed because authentication is already in place (dashboard shows x-ratelimit-limit 5000).
- D-3: Covered by U-01, U-02, U-03 (primary headers, secondary limits, polling cost).
- D-4: Dismissed because displaying own API telemetry has no ToS/licensing blocker.
- D-5: Covered by U-01, U-03, U-04 (header names/semantics and /rate_limit response schema).
- D-6: Covered by U-03, U-04 (whether polling provides live secondary state vs reactive signals).
- D-7: Covered by U-03 (cost of polling GET /rate_limit against primary and secondary quotas).
- D-8: Dismissed because no runtime/platform constraint is involved.
- D-9: Covered by U-02, U-03, U-04 (load-bearing: whether remaining secondary points can be obtained).
