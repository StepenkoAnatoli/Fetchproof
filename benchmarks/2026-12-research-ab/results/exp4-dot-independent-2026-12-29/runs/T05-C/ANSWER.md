# GitHub REST pagination

Use the accompanying `pagination.mjs`:

```js
import { fetchAll } from './pagination.mjs';
// configuredFetch is your own Fetch-compatible function.
const items = await fetchAll(firstUrl, configuredFetch);
```

- Read the `Link` response header. Follow only the URL marked `rel="next"`; repeat until there is no next link, including when the entire header is absent. Ignore other relations. Do not assume the last link exists or calculate the next page yourself. GitHub supports different continuation parameters, including page, before/after and since. Source: [Using pagination in the REST API — Using link headers](https://docs.github.com/en/rest/using-the-rest-api/using-pagination-in-the-rest-api#using-link-headers).
- Where supported, set `per_page` on your first URL (maximum 100 for most endpoints, not all). GitHub preserves it in the link URLs; an excessive value can be silently clamped. This function leaves those URLs untouched and does not stop based on the number of items returned. Source: [Changing the number of items per page](https://docs.github.com/en/rest/using-the-rest-api/using-pagination-in-the-rest-api#changing-the-number-of-items-per-page).
- Append each page's items in order. GitHub documents both plain arrays and arrays nested in objects, and sometimes 204 for empty data. The module accepts plain arrays and an unambiguous single-array envelope (e.g. `items`, `workflow_runs`); rejects ambiguous or unsupported schemas and handles 204 without parsing. Source: [Scripting with pagination — Example creating a pagination method](https://docs.github.com/en/rest/using-the-rest-api/using-pagination-in-the-rest-api#example-creating-a-pagination-method).
- Caller supplies authentication, API version and appropriate headers via its fetch function; many endpoints require auth. Source: [Getting started with the REST API — Authentication and headers](https://docs.github.com/en/rest/using-the-rest-api/getting-started-with-the-rest-api#authentication).
- The promise rejects on HTTP failures or parsing failures instead of returning deceptively successful partial data. It makes no automatic retries; GitHub requires backing off on rate-limit failures (403/429), respecting retry-after/reset guidance. Source: [Rate limits for the REST API — Exceeding the rate limit](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#exceeding-the-rate-limit).
- "All" means all items returned by the accessible page sequence, not every item that might match a query: search can provide at most 1,000 results and its response can be flagged incomplete. Source: [REST API endpoints for search — About search and timeouts](https://docs.github.com/en/rest/search/search#about-search). This function does not provide a snapshot guarantee over a changing dataset, deduplicate, or manufacture inaccessible results. It expects GitHub's documented absolute next URLs and a Fetch-compatible GET response; callers remain responsible for trusted endpoints and safe credential handling.

Six mock-only tests passed (`node --test pagination.test.mjs`). No real GitHub requests made by the module. The four primary GitHub docs captures (2026-12-29) were marked partial because of version query redirects; no independent corroboration. Research gate PASS with eight disclosed warnings.
