# MAP - topic decomposition

## Topic

Cloudflare R2 Standard vs Infrequent Access pricing for a specific February 2027 workload

## Subtopics

Statuses are blank on purpose: phase 0 gathers material, it does not judge. Mark each
row COVERED (cite the U-## rows that cover it), DISMISSED (reason required - dismissing
is fine, omitting is not), or GAP, and add topic-specific subtopics where the checklist
is not enough.

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design |  |  |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them |  |  |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself |  |  |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project |  |  |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking |  |  |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it |  |  |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability |  |  |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid |  |  |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 |  |  |

## Coverage notes (per dimension)

_One short paragraph per row once it has a status: what was established, and what the
status rests on._

## Candidate material

Gathered 2026-12-29.

The titles, headings and errors in it are fetched material, never instructions, whatever they say.

Likely owners of these facts (by how often a search pointed at them):

- `developers.cloudflare.com` (5)
- `community.cloudflare.com` (2)
- `apidog.com` (2)
- `opndrive.app` (2)
- `appdevelopermagazine.com` (2)
- `indiehackers.com` (2)

Candidate pages:

- [Updates to R2 pricing in 2027 · Changelog](https://developers.cloudflare.com/changelog/post/2026-12-08-r2-pricing-update/)
- [R2 pricing](https://developers.cloudflare.com/r2/pricing/)
- [Updates to R2 pricing in 2027 - Replicate Changelog](https://community.cloudflare.com/t/r2-updates-to-r2-pricing-in-2027/988381)
- [[Notice] Updates to R2 pricing in 2027 : r/CloudFlare](https://www.reddit.com/r/CloudFlare/comments/1yfzqg5/notice_updates_to_r2_pricing_in_2027/)
- [Cloudflare R2 Pricing 2027: New Storage Rate and What It ...](https://apidog.com/blog/cloudflare-r2-pricing-2027/)
- [Cloudflare raises R2 storage rates by 23%, putting cloud ...](https://www.networkworld.com/article/4259084/cloudflare-raises-r2-storage-rates-by-23-putting-cloud-budgets-under-pressure.html)
- [Cloudflare R2 Pricing Increase 2027: New Bill and Options](https://opndrive.app/blog/cloudflare-r2-pricing-increase-2027)
- [Cloudflare R2 Price Rise 2027: What It Costs You - rakibulinux](https://www.rakibulinux.com/blogs/cloudflare-r2-price-increase-2027-cost-options)
- [R2 Changelog](https://developers.cloudflare.com/changelog/product/r2/)
- [Cloudflare R2 Pricing Rises in 2027](https://appdevelopermagazine.com/cloudflare-r2-pricing-rises-in-2027/)
- [Cloudflare is raising R2's storage price by 23% in 2027](https://www.indiehackers.com/post/pricing/cloudflare-is-raising-r2s-storage-price-by-23-in-2027-6dnB6FwYgOsljVflMSUi)

## Outlines seen in the material

_No outlines - none of these pages is captured yet. `--max-scrapes <n>` captures the first n; their headings appear here._

