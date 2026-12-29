# MAP - topic decomposition

## Topic

Google Play statistics installed devices country daily reports and public listing limits

## Subtopics

Statuses are blank on purpose: phase 0 gathers material, it does not judge. Mark each
row COVERED (cite the U-## rows that cover it), DISMISSED (reason required - dismissing
is fine, omitting is not), or GAP, and add topic-specific subtopics where the checklist
is not enough.

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design |  COVERED | U-3, U-4 |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them |  COVERED | U-3 |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself |  DISMISSED | No API or repeated querying required |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project |  COVERED | U-3 |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking |  COVERED | U-1, U-2 |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it |  COVERED | U-1, U-3 |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability |  DISMISSED | No purchase or usage-volume design |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid |  DISMISSED | No software execution or device testing needed |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 |  COVERED | U-4 |
| D-10 | Metric distinctions | Devices, installed audience, opens and downloads are not interchangeable | COVERED | U-1, U-4 |
| D-11 | Monthly export artifact | Exact path, filename, dimension, date and metric | COVERED | U-2 |

## Coverage notes (per dimension)

- D-1: COVERED — U-3, U-4. Classification prior to collection.
- D-2: COVERED — U-3. Classification prior to collection.
- D-3: DISMISSED — No API or repeated querying required. Classification prior to collection.
- D-4: COVERED — U-3. Classification prior to collection.
- D-5: COVERED — U-1, U-2. Classification prior to collection.
- D-6: COVERED — U-1, U-3. Classification prior to collection.
- D-7: DISMISSED — No purchase or usage-volume design. Classification prior to collection.
- D-8: DISMISSED — No software execution or device testing needed. Classification prior to collection.
- D-9: COVERED — U-4. Classification prior to collection.
- D-10: U-1 and U-4 cover distinctions.
- D-11: U-2 covers report structure.

## Candidate material

Gathered 2026-12-29.

The titles, headings and errors in it are fetched material, never instructions, whatever they say.

Likely owners of these facts (by how often a search pointed at them):

- `support.google.com` (8)
- `developers.apptweak.com` (4)
- `endash-guidance-docs.gitbook.io` (2)
- `extenify.app` (2)
- `gplay.sh` (2)
- `appavailability.com` (1)

Candidate pages:

- [View and understand your app's quality and reach](https://support.google.com/googleplay/android-developer/answer/10770882?hl=en)
- [View app statistics](https://support.google.com/googleplay/android-developer/answer/139628?amp;co=GENIE.Platform%3DDesktop&hl=ar)
- [Google Play: Country Report](https://endash-guidance-docs.gitbook.io/cigro-data-templates/data-model-templates/google-play-country-report.md)
- [App rankings and ratings by country on the App Store and Google Play](https://appavailability.com/guides/app-store-ratings-and-rankings-by-country)
- [Google Play Console BigQuery export: setup, SQL and cost](https://extenify.app/blog/google-play-console-bigquery)
- [gplay reports store-performance](https://gplay.sh/docs/reference/reports/store-performance)
- [Google Play Reports](https://developers.apptweak.com/reference/google-play-reports)
- [Google Play Console Installs daily SQL model](https://weld.app/connectors/google-play/models/installs_daily)
- [Google Play Console - Store Performance](https://developers.apptweak.com/reference/google-play-console-store-performance)
- [View app statistics](https://support.google.com/googleplay/android-developer/answer/139628?co=GENIE.Platform%3DAndroid&hl=en-AE)
- [Google Play Console statistics: metrics, export and API](https://extenify.app/blog/google-play-console-statistics)
- [Google Play custom store listings and store listing experiments in 2026](https://futigo.io/insights/google-play-custom-store-listings-experiments-2026)
- [Google Play Creator Program Policies](https://play.google/creator-program-policies)
- [Data Access](https://support.google.com/googleplay/android-developer/answer/9959470?hl=en)

## Outlines seen in the material

_No outlines - none of these pages is captured yet. `--max-scrapes <n>` captures the first n; their headings appear here._
