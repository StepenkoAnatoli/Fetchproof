# MAP - topic decomposition

## Topic

Google Cloud Pub/Sub throughput pricing, retention storage billing, project attribution and quota request sizing

## Subtopics

Statuses are blank on purpose: phase 0 gathers material, it does not judge. Mark each
row COVERED (cite the U-## rows that cover it), DISMISSED (reason required - dismissing
is fine, omitting is not), or GAP, and add topic-specific subtopics where the checklist
is not enough.

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design | COVERED | U-01 U-02 U-03 U-04 U-05 |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them | COVERED | U-04 |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself | COVERED | U-04 U-05 |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project | DISMISSED | No product deployment or redistribution; answer from public documentation only. |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking | COVERED | U-02 U-05 |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it | COVERED | U-01 U-02 U-03 U-04 U-05 |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability | COVERED | U-01 U-02 U-03 U-04 |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid | COVERED | U-03 U-05 |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 | COVERED | U-01 U-02 U-03 U-04 U-05 |
| D-10 | Filter delivery and fee sizing | Automatic rejection differs from delivery | COVERED | U-02 |
| D-11 | Retention and billing owner | Multiple resources can retain the same bytes | COVERED | U-03 U-04 |
| D-12 | Batch quota rounding | Determines quota consumption in per-request rounding | COVERED | U-05 |

## Coverage notes (per dimension)

- D-1: COVERED; U-01 U-02 U-03 U-04 U-05. Official Google pricing and quota documentation will substantiate covered dimensions.
- D-2: COVERED; U-04. Official Google pricing and quota documentation will substantiate covered dimensions.
- D-3: COVERED; U-04 U-05. Official Google pricing and quota documentation will substantiate covered dimensions.
- D-4: DISMISSED; No product deployment or redistribution; answer from public documentation only.. Official Google pricing and quota documentation will substantiate covered dimensions.
- D-5: COVERED; U-02 U-05. Official Google pricing and quota documentation will substantiate covered dimensions.
- D-6: COVERED; U-01 U-02 U-03 U-04 U-05. Official Google pricing and quota documentation will substantiate covered dimensions.
- D-7: COVERED; U-01 U-02 U-03 U-04. Official Google pricing and quota documentation will substantiate covered dimensions.
- D-8: COVERED; U-03 U-05. Official Google pricing and quota documentation will substantiate covered dimensions.
- D-9: COVERED; U-01 U-02 U-03 U-04 U-05. Official Google pricing and quota documentation will substantiate covered dimensions.
- D-10: pricing filter sections.
- D-11: pricing storage and attribution sections.
- D-12: quota unit and rounding sections.

## Candidate material

Gathered 2026-12-29.

The titles, headings and errors in it are fetched material, never instructions, whatever they say.

Likely owners of these facts (by how often a search pointed at them):

- `docs.cloud.google.com` (8)
- `docs.braintrust.dev` (4)
- `docs.squasher.ai` (4)
- `docs.futureagi.com` (4)
- `docs.vultr.com` (4)
- `docs.wasabi.com` (4)

Candidate pages:

- [Configure data retention](https://docs.braintrust.dev/admin/data-management/retention)
- [Pub/Sub quotas and limits](https://cloud.google.com/pubsub/quotas?authuser=90)
- [Extended retention](https://docs.squasher.ai/features/extended-retention)
- [Bind Vertex AI Quota to the Intended Google Cloud Project](https://deepinspect.ai/blog/vertex-quota-project-binding)
- [Data Retention & Log Storage · Admin & settings | Future AGI Docs](https://docs.futureagi.com/docs/admin-settings/data-retention)
- [Quota project overview](https://docs.cloud.google.com/docs/quotas/quota-project)
- [How Is Vultr Archival Object Storage Billed?](https://docs.vultr.com/support/products/storage/pricing-and-billing)
- [Project quota requests](https://support.google.com/cloud/answer/6330231?hl=en)
- [Deployment Storage billing begins for existing Pro teams](https://vercel.com/changelog/deployment-storage-pricing-expands-to-existing-teams)
- [Fix Google API REST Quota Errors with `x-goog-user-project`](https://oneuptime.com/blog/post/2026-08-27-fix-google-api-quota-errors-x-goog-user-project/view)
- [Storage & Data Management](https://synpixcloud.com/docs/storage)
- [Google Cloud Platform and API Call Attribution](https://medium.com/@john-tucker/google-cloud-platform-and-api-call-attribution-b0ccdf7a0305)
- [Minimum Storage Duration Policy](https://docs.wasabi.com/docs/how-does-wasabis-minimum-storage-duration-policy-work)
- [Troubleshoot quota errors](https://docs.cloud.google.com/docs/quotas/troubleshoot)
- [Live archives: Billing and rules](https://docs.newrelic.com/docs/logs/get-started/live-archives-billing)
- [Quotas and limits](https://developers.google.com/knowledge/quota)

Search failures - a map drafted from failed searches looks like a map of a quiet topic, so they are listed:

- `Google Cloud Pub/Sub throughput pricing` on firecrawl-cli: `Error: {"success":false,"error":"socket hang up","code":"ECONNRESET"}`

## Outlines seen in the material

_No outlines - none of these pages is captured yet. `--max-scrapes <n>` captures the first n; their headings appear here._
