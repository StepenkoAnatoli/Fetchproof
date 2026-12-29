# MAP - topic decomposition

## Topic

Dependency-free Node 22 GitHub REST paginated client with rate-limit handling

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | GitHub REST API is public/token-authenticated; pagination uses Link header | COVERED | U-1 |
| D-2 | Auth and credentials | Bearer token via Authorization header; injected by caller, not our concern | DISMISSED | Caller injects; no design choice needed |
| D-3 | Rate limits and quotas | Primary (X-RateLimit-*) and secondary throttling rules drive retry logic | COVERED | U-2, U-3 |
| D-4 | ToS, licensing, legality | Automated use of REST API is permitted; no scraping prohibition | DISMISSED | Standard GitHub API ToS allows programmatic access |
| D-5 | Data schema and its stability | Paginated JSON arrays; Link header rel=next drives iteration | COVERED | U-1, U-4 |
| D-6 | Freshness and staleness | Not relevant; client fetches on demand | DISMISSED | On-demand fetch; no caching layer |
| D-7 | Cost at expected volume | Free tier 5000 req/hr authenticated; secondary limits apply | COVERED | U-2 |
| D-8 | Runtime and platform limits | Node 22 built-in fetch (undici); no external deps needed | COVERED | U-5 |
| D-9 | Output obtainability | JSON arrays from paginated GitHub REST endpoints are well-documented | COVERED | U-1, U-4 |