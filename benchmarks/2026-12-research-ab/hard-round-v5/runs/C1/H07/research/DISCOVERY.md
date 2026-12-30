# Discovery Contract - Google Play Console active devices metric, timezone, and Cloud Storage monthly installs country CSV export

Started 2026-12-30. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Answer the acquisition analyst's evaluation of hypothetical app `com.example.invoicepilot` honestly and precisely using official public Google Play documentation only: state that the exact November 30, 2026 Israel active-device count cannot be established without authorized Play Console access/export, define the Active devices metric (including activity window, time zone, and distinctions from installed audience and active users who open the app), and specify the exact authorized monthly Cloud Storage report artifact (GCS path with `[developer_bucket_id]`, filename, country breakdown, date row, metric column) and its documented availability/access requirements.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-01 | Exact count of active Android devices in Israel with `com.example.invoicepilot` installed on 2026-11-30 | Requested directly by the analyst; private Play Console data for a hypothetical app with no developer export | KNOWN-UNKNOWN | Unreachable without authorized Play Console / GCS bucket access from the app owner (and `com.example.invoicepilot` is hypothetical). Day-one verification step: obtain Global "View app information" permission in Play Console, copy the `pubsite_prod_rev_...` bucket ID, download `gs://[developer_bucket_id]/stats/installs/installs_com.example.invoicepilot_202611_country.csv`, and read `Installs on active devices` for Date `2026-11-30` and Country `IL`. |
| U-02 | Official Google Play Console definition of "Active devices" (activity window, time zone) and how it differs from "Installed audience" (users/people who have the app) and active users who open the app | Needed to define the metric accurately and distinguish devices from people who have vs open the app | CLOSED | E-05, E-06, E-07, E-08 |
| U-03 | Official Google Play Cloud Storage monthly installs report path (`[developer_bucket_id]`), filename format, country breakdown suffix/codes, date format, and exact CSV metric column name | Needed to specify the exact authorized monthly report artifact for November 30, 2026 Israel active devices | CLOSED | E-03 |
| U-04 | Documented availability (update cadence, timezone, retention) and access/permission requirements for Google Play Console Cloud Storage bulk reports | Needed to state the official availability and access requirements | CLOSED | E-03 |

## Questions for the human (maximum 3)

None — metric definitions and report specs are in official public Google Play Help documentation, and the private app count is an honest KNOWN-UNKNOWN.

## Already decided

Official public Google documentation only; no Play Console account access and no estimation of the unknown count.
