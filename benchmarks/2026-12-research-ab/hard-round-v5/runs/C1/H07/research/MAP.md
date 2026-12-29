# MAP - topic decomposition

## Topic

Google Play Console active devices metric, timezone, and Cloud Storage monthly installs country CSV export

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design | COVERED | U-01, U-04 |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them | COVERED | U-01, U-04 |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself | DISMISSED | No API polling is performed; task specifies static monthly Cloud Storage CSV export artifacts. |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project | DISMISSED | Evaluation uses official public Google Play Help docs only; no scraping or unauthorized access. |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking | COVERED | U-03 |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it | COVERED | U-02, U-03 |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability | DISMISSED | No paid service or usage pricing calculation is requested. |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid | COVERED | U-02, U-04 |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 | COVERED | U-01 |

## Coverage notes (per dimension)

- **D-1**: Covered by U-01 and U-04 (Play Console / GCS bulk reports are private, owner-authenticated artifacts; public Play listings do not expose per-country active device counts).
- **D-2**: Covered by U-01 and U-04 (Play Console account / Google Cloud Storage bucket permissions required to download reports).
- **D-3**: Dismissed because no live API rate-limited polling is part of this task.
- **D-4**: Dismissed because only official public documentation is consulted.
- **D-5**: Covered by U-03 (exact GCS bucket path, filename, country breakdown, date row, and CSV metric column).
- **D-6**: Covered by U-02 and U-03 (30-day activity window, report time zone, and monthly CSV update/availability schedule).
- **D-7**: Dismissed because no cost estimate is requested.
- **D-8**: Covered by U-02 and U-04 (metric definitions, device vs user distinctions, and Play Console / gsutil / GCS access requirements).
- **D-9**: Covered by U-01 — load-bearing: the exact Israel active-device count for `com.example.invoicepilot` on 2026-11-30 is UNOBTAINABLE without Play Console / developer export access (and the app is hypothetical).

## Candidate material

Gathered 2026-12-30.
