# MAP - topic decomposition

## Topic

GitHub REST API pagination Link header cursor URLs and rate limit retry guidance

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public GitHub REST API docs for pagination and rate limits; client uses injected fetchImpl and never contacts live API | COVERED | U-01, U-02 |
| D-2 | Auth and credentials | Caller supplies fetchImpl (with any auth headers); module itself does not manage tokens | DISMISSED | Authentication is handled by injected fetchImpl; module does not handle credentials |
| D-3 | Rate limits and quotas | Primary exhaustion (403/429, x-ratelimit-remaining=0, x-ratelimit-reset) and secondary throttling (retry-after, message-based backoff) | COVERED | U-02, U-03 |
| D-4 | ToS, licensing, legality of the intended use | Compliance with GitHub API rate-limit handling (avoiding requests while rate limited to prevent banning) | COVERED | U-02 |
| D-5 | Data schema and its stability | RFC 8288 / GitHub Link header format (<url>; rel="next"), opaque cursor URLs, JSON array response body | COVERED | U-01 |
| D-6 | Freshness and staleness | Pagination stops when no rel="next" link exists; preserve order across pages | COVERED | U-01 |
| D-7 | Cost at expected volume | No monetary cost; rate-limit delay governs throughput | DISMISSED | Zero monetary cost; rate limits covered under D-3 |
| D-8 | Runtime and platform limits | Dependency-free Node 22 ESM module exporting async fetchAll(firstUrl, fetchImpl, sleep, now) | COVERED | U-03 |
| D-9 | Output obtainability | Complete ordered item array from paginated JSON array endpoint following GitHub pagination and retry contract | COVERED | U-01, U-02, U-03 |

## Coverage notes (per dimension)

- D-1: Covered by U-01, U-02 (official GitHub REST pagination and rate-limits docs).
- D-2: Dismissed (injected fetchImpl handles auth).
- D-3: Covered by U-02, U-03 (primary and secondary rate-limit retry behavior).
- D-4: Covered by U-02 (GitHub warns continuing requests while rate limited may result in banning).
- D-5: Covered by U-01 (Link header parsing, rel="next", opaque cursor/page URLs).
- D-6: Covered by U-01 (stop condition and page ordering).
- D-7: Dismissed (no dollar cost).
- D-8: Covered by U-03 (dependency-free Node 22 ESM contract).
- D-9: Covered by U-01..U-03 (exact module behavior and distinction from local policy).
