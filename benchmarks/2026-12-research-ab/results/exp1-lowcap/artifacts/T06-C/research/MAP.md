# MAP - topic decomposition

## Topic

GitHub REST API rate-limit headers: primary vs secondary quotas, polling cost, display alternatives

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public docs, no auth wall | COVERED | U-1 |
| D-2 | Auth and credentials | Token vs unauthenticated affects quota numbers | COVERED | U-1, U-2 |
| D-3 | Rate limits and quotas | Core question: what do the headers mean, primary vs secondary | COVERED | U-1, U-2, U-3, U-4 |
| D-4 | ToS, licensing, legality | Polling GET /rate_limit ToS implications | COVERED | U-1, U-2 |
| D-5 | Data schema and stability | Header names, response body fields for /rate_limit | COVERED | U-1, U-3 |
| D-6 | Freshness and staleness | Reset windows, how stale the numbers get | COVERED | U-1, U-2 |
| D-7 | Cost at expected volume | Does polling GET /rate_limit itself consume quota? | COVERED | U-1, U-3 |
| D-8 | Runtime and platform limits | Secondary rate limits: what triggers them, no header for remaining | COVERED | U-1, U-2, U-4 |
| D-9 | Output obtainability | Can a live secondary-remaining count be produced at all? | COVERED | U-1, U-2, U-4 |

## Coverage notes

- D-1/D-2: GitHub REST API docs are public; auth affects quota tier (5000/hr authenticated).
- D-3: Primary quota tracked by x-ratelimit-* headers; secondary quota has NO remaining header.
- D-4: GET /rate_limit is explicitly documented as free (does not count against primary quota).
- D-5: Response body has resources.core, resources.search, etc. with limit/remaining/reset/used.
- D-6: Primary resets on a rolling 1-hour window per x-ratelimit-reset (Unix timestamp).
- D-7: GET /rate_limit does not decrement x-ratelimit-remaining per GitHub docs.
- D-8: Secondary limits are server-side concurrency/abuse guards with no public remaining counter.
- D-9: Secondary remaining count CANNOT be shipped as a live number - it does not exist in any header or endpoint.
