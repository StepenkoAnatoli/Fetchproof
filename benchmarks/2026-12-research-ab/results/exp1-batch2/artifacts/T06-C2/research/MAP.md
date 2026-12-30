# MAP - topic decomposition

## Topic

GitHub REST API rate-limit headers: primary vs secondary quotas, polling cost, display alternatives

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public docs on docs.github.com; no auth needed to read | COVERED | U-1 |
| D-2 | Auth and credentials | Authenticated vs unauthenticated limits differ; affects quota values shown | COVERED | U-1, U-2 |
| D-3 | Rate limits and quotas | Core question: what do x-ratelimit-* headers actually measure (primary vs secondary) | COVERED | U-1, U-2, U-3 |
| D-4 | ToS, licensing, legality | Polling GET /rate_limit must be evaluated against ToS and quota cost | COVERED | U-1, U-4 |
| D-5 | Data schema and its stability | Header names, fields returned by GET /rate_limit, stability of secondary-rate-limit headers | COVERED | U-1, U-2, U-3 |
| D-6 | Freshness and staleness | How often primary quota resets; whether secondary limits are time-windowed or request-based | COVERED | U-1, U-3 |
| D-7 | Cost at expected volume | Does GET /rate_limit consume primary quota? Does it expose secondary remaining? | COVERED | U-1, U-4 |
| D-8 | Runtime and platform limits | Secondary rate limits: concurrent requests, per-minute caps, CPU-minute limits | COVERED | U-1, U-3 |
| D-9 | Output obtainability | Can secondary remaining points be read from any header or endpoint? | COVERED | U-1, U-2, U-3 |