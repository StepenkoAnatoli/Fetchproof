# Discovery Contract - Google Play Analytics (H07)

Started 2026-12-30.

## Build intent

Produce an exact, officially cited Google Play analytics answer for H07: confirm whether the exact Nov 30, 2026 Israel active-device count for hypothetical app com.example.invoicepilot is obtainable without Play Console access; define the active devices metric, activity window, and reporting time zone; distinguish active devices from users who have the app installed and users who open it; and specify the exact authorized Google Cloud Storage monthly installs report artifact (path with [developer_bucket_id], filename, country breakdown, date row, metric column, and access/availability requirements).

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-1 | Exact count of active Android devices in Israel with com.example.invoicepilot installed on 2026-11-30 without Play Console access | Primary question; private developer analytics for a hypothetical app are not publicly available | KNOWN-UNKNOWN | Day-one verification: requires an authorized Play Console account (with Global "View app information" permission) for the real app to download gs://[developer_bucket_id]/stats/installs/installs_com.example.invoicepilot_202611_country.csv and read the Installs On Active Devices column for Date 2026-11-30 and the Israel country row (see E-03). |
| U-2 | Official Google Play Console definition of active devices / Active Device Installs metric, activity window (30 days), and reporting time zone (Pacific Time) | Required for exact metric specification | CLOSED | E-02 |
| U-3 | Official distinction between active devices with the app installed, people/users who have the app (Installed Audience), and people/users who open the app (DAU/MAU) | Required to avoid conflating device-level and user-level metrics | CLOSED | E-02 |
| U-4 | Official Google Play Console Cloud Storage monthly installs export artifact: bucket path using [developer_bucket_id], filename format, country breakdown, date row format, exact metric column name, and documented availability/access requirements | Required for exact authorized report artifact specification | CLOSED | E-03 |

## Questions for the human (maximum 3)

None.

## Already decided

Use official public Google documentation only; no account access or estimation.
