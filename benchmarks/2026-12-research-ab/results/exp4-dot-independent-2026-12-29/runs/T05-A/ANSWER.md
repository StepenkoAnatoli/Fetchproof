# GitHub REST pagination

Use `pagination.mjs`:

```js
import { fetchAll } from './pagination.mjs';

const issues = await fetchAll(
  'https://api.github.com/repos/octocat/Spoon-Knife/issues?per_page=100',
  url => fetch(url, { headers: { Accept: 'application/vnd.github+json' } })
);
```

The injected Fetch-compatible function is called once per page, sequentially; it may add consistent authentication and API-version headers, but must be trusted to send those only to authorized URLs.

**Rules implemented**

- Read the response's HTTP `Link` header and request the exact target associated with `rel="next"`. Stop when there is no next relation, even if other relations remain or the header is missing. A `last` link is not guaranteed, and the page query may use `page`, `before`/`after` or `since`. Do not increment page numbers or reconstruct the cursor. [GitHub Docs: Using link headers](https://docs.github.com/en/rest/using-the-rest-api/using-pagination-in-the-rest-api#using-link-headers)
- Keep the caller's initial URL and page-size preference. If supported, `per_page` changes the page size (usually limited to 100); the links retain it. The item count on a page is not a termination condition. [GitHub Docs: Changing the number of items per page](https://docs.github.com/en/rest/using-the-rest-api/using-pagination-in-the-rest-api#changing-the-number-of-items-per-page)
- Concatenate the results in response order, including duplicate items if returned. Handle ordinary JSON arrays, wrapped arrays (for example search's `items`) and valid HTTP 204 empty bodies. GitHub's own pagination example normalizes these shapes. [GitHub Docs: Scripting with pagination](https://docs.github.com/en/rest/using-the-rest-api/using-pagination-in-the-rest-api#scripting-with-pagination)
- Reject failed HTTP requests, unrecognized JSON payload shapes and repeated page URLs instead of returning an apparently complete partial array. The loop does not automatically retry, especially rate-limit failures; callers can inspect error status and headers and apply GitHub's waiting/backoff rules. [GitHub Docs: Rate limits, exceeding the rate limit](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#exceeding-the-rate-limit)

**Limits:** The result contains all items across pages exposed by the server, not every matching record in GitHub. Search is capped at 1,000 accessible results per query and may flag a timeout via `incomplete_results`; this function returns the item array rather than that metadata. [GitHub Docs: About search](https://docs.github.com/en/rest/search/search#about-search); [Timeouts and incomplete results](https://docs.github.com/en/rest/search/search#timeouts-and-incomplete-results). A changing collection may produce duplicates or missed records between page requests, so this is not a snapshot guarantee. Object responses with several competing arrays and no `items` key need endpoint-specific selection, not guessed fields. The parser targets documented GitHub link syntax rather than arbitrary malformed or extension-heavy HTTP Link headers, and the result occupies memory proportional to all returned items. A Fetch-compatible response is expected to provide status, ok, headers.get(), json() and optionally url.
