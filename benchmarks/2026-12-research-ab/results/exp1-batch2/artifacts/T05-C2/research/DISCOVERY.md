# Discovery Contract

## Build intent

Build pagination.mjs, a single ESM module with no npm dependencies, targeting Node 22 built-in fetch. Exports async function fetchAll(firstUrl, fetchImpl, sleep, now) that fetches every page of a GitHub REST API paginated endpoint returning JSON arrays, concatenates results in order, and returns the combined array. Pagination follows Link rel=next header. Rate-limit handling follows GitHub documented primary-exhaustion and secondary-throttling rules, with local policy for retry count (max 2 per page) and message-only back-off (60s then 120s).

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-1 | GitHub REST pagination Link header format and rel=next semantics | Drives page-iteration loop | CLOSED | E-1 |
| U-2 | GitHub primary rate limit headers X-RateLimit-Remaining X-RateLimit-Reset and 403/429 secondary throttling rules | Drives retry/wait logic | CLOSED | E-2 |
| U-3 | Retry-After header semantics decimal seconds for secondary throttling | Drives delay calculation | CLOSED | E-3 |
| U-4 | GitHub JSON error body shape for secondary rate limit message | Needed to detect message-only throttling | CLOSED | E-4 |
| U-5 | Node 22 global fetch availability no external deps | Confirms no polyfill needed caller injects fetchImpl anyway | CLOSED | E-5 |

## Already decided

- Max 2 retries per page (local policy).
- Message-only secondary throttle back-off: 60s first retry, 120s second retry (local policy).
- Clamp negative reset delays to zero.
- Reject all non-2xx responses that are not retryable 403/429.
- Preserve insertion order across pages.