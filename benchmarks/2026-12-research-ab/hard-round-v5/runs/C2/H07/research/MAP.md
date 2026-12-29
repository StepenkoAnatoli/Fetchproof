# MAP - topic decomposition

## Topic

Google Play Console active devices metric definition, timezone, user vs device metrics, and Cloud Storage monthly install CSV export schema

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Play Console statistics and GCS report buckets require authorized developer access; public listing exposes only coarse download badges | COVERED | U-1, U-4 |
| D-2 | Auth and credentials | Play Console permissions / Google Cloud Storage access required to download monthly CSV reports | COVERED | U-4 |
| D-3 | Rate limits and quotas | API/export cadence limits | DISMISSED | Analysis-only task; no live API integration |
| D-4 | ToS, licensing, legality of the intended use | Official public Google Play Help documentation only | DISMISSED | Using public Google Help docs only |
| D-5 | Data schema and its stability | Monthly installs CSV path, filename, country breakdown, date format, and exact metric column names | COVERED | U-4 |
| D-6 | Freshness and staleness | Report timezone, activity window, and monthly report availability cadence | COVERED | U-2, U-4 |
| D-7 | Cost at expected volume | Usage economics | DISMISSED | Analysis-only task |
| D-8 | Runtime and platform limits | Definitions distinguishing active devices vs installed users vs active users who open the app | COVERED | U-2, U-3 |
| D-9 | Output obtainability | Exact device count for com.example.invoicepilot in Israel on 2026-11-30 cannot be obtained without authorized Play Console access | COVERED | U-1 |

## Coverage notes (per dimension)

- D-1, D-2, D-5, D-6, D-8, D-9: Covered by U-1 through U-4.
- D-3, D-4, D-7: Dismissed for this documentation-only analytics specification task.
