---
url: https://github.blog/changelog/2023-10-18-rate-limits-for-rate_limit-rest-api-endpoint/
retrieved: 2026-12-29
command: firecrawl scrape https://github.blog/changelog/2023-10-18-rate-limits-for-rate_limit-rest-api-endpoint/ --only-main-content --max-age 0 --format markdown,rawHtml --json
statusCode: 200
transport: firecrawl-cli
completeness: partial
omitted: Firecrawl reports the page ended at https://blog.github.com/changelog/2023-10-18-rate-limits-for-rate_limit-rest-api-endpoint/, so the capture may be that page, not the one asked for
title: Rate limits for /rate_limit REST API endpoint - GitHub Changelog
---
[Back to changelog](https://blog.github.com/changelog/)

Improvement

October 18, 20231 minute read

# Rate limits for /rate\_limit REST API endpoint

![](https://blog.github.com/changelog-banners/featured-v3-improvements.svg)

Up until recently, [the `/rate_limit` REST API endpoint](https://docs.github.com/en/rest/rate-limit/rate-limit?apiVersion=2022-11-28#get-rate-limit-status-for-the-authenticated-user) was not covered by the API's rate limit. While this allowed API consumers to fetch rate limit information whenever they wanted, it was also a potential vector for abuse.

With that in mind, the `/rate_limit` endpoint is now covered by rate limits. Requests to the endpoint will not consume [the primary rate limit quotas](https://docs.github.com/en/rest/overview/resources-in-the-rest-api?apiVersion=2022-11-28#rate-limiting) for the authenticated user. However, making a very high number of requests to the endpoint in a short period of time will trigger [the secondary rate limits](https://docs.github.com/en/rest/guides/best-practices-for-using-the-rest-api?apiVersion=2022-11-28#dealing-with-secondary-rate-limits). Please follow [the guidelines](https://docs.github.com/en/rest/guides/best-practices-for-using-the-rest-api?apiVersion=2022-11-28#dealing-with-secondary-rate-limits) on avoiding the limits and what to do if you do hit them.

These limits are not intended to cause friction for any normal usage of the API. Rather, their aim is to prevent abusive patterns. If you run into any problems with these limits for the `/rate_limit` endpoint, please contact [GitHub Support](https://support.github.com/).
