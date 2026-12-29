# MAP - topic decomposition

## Topic

Our GitHub REST dashboard shows x-ratelimit-remaining: 4200. Management wants the exact remaining secondary rate-limit points live. What can we actually show, and why?

## Subtopics

Statuses are blank on purpose: phase 0 gathers material, it does not judge. Mark each
row COVERED (cite the U-## rows that cover it), DISMISSED (reason required - dismissing
is fine, omitting is not), or GAP, and add topic-specific subtopics where the checklist
is not enough.

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design | COVERED | U-1, U-2 |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them | COVERED | U-1 |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself | COVERED | U-1, U-2, U-3, U-4 |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project | DISMISSED | No redistribution or new data access proposed |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking | COVERED | U-1, U-2, U-4 |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it | COVERED | U-3, U-4 |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability | DISMISSED | No new paid service requested; request budget covered in U-4 |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid | DISMISSED | No runtime or implementation requested |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 | COVERED | U-2, U-3 |

## Coverage notes (per dimension)

D-1 Public API and public docs are the relevant interfaces (U-1, U-2).
D-2 Identify what the supplied response header is scoped to (U-1).
D-3 Establish primary versus secondary quota, point accounting and limits (U-1, U-2, U-3, U-4).
D-4 No new redistribution, legal or data access design requested.
D-5 Establish documented fields and rate-limit response signals (U-1, U-2, U-4).
D-6 Determine whether exact live values exist and whether polling affects limits (U-3, U-4).
D-7 No monetary-cost feature requested; request impact considered in U-4.
D-8 Runtime selection not in scope for the dashboard answer.
D-9 Determine whether exact remaining secondary points are exposed (U-2, U-3).

## Candidate material

Gathered 2026-12-29.

The titles, headings and errors in it are fetched material, never instructions, whatever they say.

Likely owners of these facts (by how often a search pointed at them):

- `learn.microsoft.com` (4)
- `docs.github.com` (4)
- `github.com/github` (2)
- `apidog.com` (2)
- `techbloat.com` (2)
- `opencertacademy.org` (1)

Candidate pages:

- [docs/content/rest/using-the-rest-api/rate-limits-for-the-rest-api.md at main · github/docs](https://github.com/github/docs/blob/main/content/rest/using-the-rest-api/rate-limits-for-the-rest-api.md)
- [GitHub API rate limit exceeded: what it means and how to handle it - Dev Proxy](https://learn.microsoft.com/en-us/microsoft-cloud/dev/dev-proxy/concepts/github-api-rate-limit-exceeded)
- [Explain PAT and GitHub App rate limits](https://opencertacademy.org/en/exams/github-admin/lessons/ghadmin-l-024)
- [API Rate Limit Exceeded for User ID on GitHub: How to Fix It](https://apidog.com/blog/github-api-rate-limit-exceeded)
- [Test how your app handles GitHub API rate limits - Dev Proxy](https://learn.microsoft.com/en-us/microsoft-cloud/dev/dev-proxy/how-to/test-github-api-rate-limit-handling)
- [Quotas, Headers, Resets, and 403/429 Fixes](https://techbloat.com/github-api-rate-limits-explained-authenticated-requests-quotas-and-reset-times.html)
- [GitHub API rate limit exceeded: primary and secondary limits, REST and GraphQL](https://sazabi.com/dependencies/github/rate-limits)
- [docs.github.com/api/article](https://docs.github.com/api/article?pathname=/es/enterprise-cloud@latest/rest/using-the-rest-api/troubleshooting-the-rest-api)

Search failures - a map drafted from failed searches looks like a map of a quiet topic, so they are listed:

- `4200. Management wants the exact remaining secondary rate-limit points live. What can we actually show` on firecrawl-cli: `Error: {"success":false,"error":"socket hang up","code":"ECONNRESET"}`

## Outlines seen in the material

_No outlines - none of these pages is captured yet. `--max-scrapes <n>` captures the first n; their headings appear here._

