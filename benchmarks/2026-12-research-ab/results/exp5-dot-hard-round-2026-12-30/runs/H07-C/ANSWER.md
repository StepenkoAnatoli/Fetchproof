# Google Play install base: Israel, November 30, 2026

**Exact count: unknown; it cannot be determined from the supplied public information.** The 10K+ badge is a worldwide downloads threshold, not the number of currently installed active devices for one country on one date. It reveals neither the requested country/date split nor which devices still have the app. No estimation is justified. The relevant app-specific report is private to the developer; none has been provided. [Google Play Console Help — Download and export monthly reports, “Download reports from Google Cloud Storage” and “Control access to Google Cloud Storage”](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en).

## What to count

- **Install base / installs on active devices:** devices with the app installed for which the device was turned on at least once during the previous 30 days; app launch is not required. This is an installed-device stock on the selected day, not new daily installs or the number of opens. Install statistics use Pacific Time (PT), not Israeli local time. [View app statistics — Metrics > Install-related statistics](https://support.google.com/googleplay/android-developer/answer/139628?hl=en); [View and understand your app's quality and reach — Understand Reach and devices data > Metric definitions > Install base](https://support.google.com/googleplay/android-developer/answer/10770882?hl=en).
- **Installed Audience:** users with the app installed on at least one device they used over the past 30 days, even without launching the app. One person may have several devices, so this user measure is distinct from install base. **DAU** measures users opening the app that day; **MAU** measures users opening it within a rolling 28-day period, not simply having it installed. [View app statistics — Metrics > Install-related statistics](https://support.google.com/googleplay/android-developer/answer/139628?hl=en).
- Use the reported Statistics country/region dimension (Google describes it as the user's country/region). Do not treat it as proven physical location: the separate Reach and devices surface describes its country attribute as detected device location and explicitly distinguishes that from the Play account country. [View app statistics — Dimensions](https://support.google.com/googleplay/android-developer/answer/139628?hl=en); [View and understand your app's quality and reach — Attributes and filters](https://support.google.com/googleplay/android-developer/answer/10770882?hl=en). Google notes that some Console metrics are adjusted for opted-out users, so the requested exact figure means the integer reported by Google, not an independent physical-device census. [View app statistics — Metrics](https://support.google.com/googleplay/android-developer/answer/139628?hl=en).

## Authorized monthly report

Google documents the Statistics → Installs monthly CSV schema, including country breakdown and the integer field `Installs on active devices`. Instantiate the documented template as:

```
gs://[developer_bucket_id]/stats/installs/installs_com.example.invoicepilot_202611_country.csv
```

- Filename: `installs_com.example.invoicepilot_202611_country.csv`
- Breakdown: Country (`_country.csv`); select reported Israel (normally `IL`, verify actual dimension representation in the authorized CSV).
- Date: `2026-11-30`; Package Name: `com.example.invoicepilot`.
- Read the integer in `Installs on active devices` for that row, not `Current Device Installs`, daily installs, or current user installs. The old current-install metrics were replaced for dates after November 30, 2016.

[Download and export monthly reports — Commands and file formats for aggregated reports > Statistics > Installs > Command, File format, Supported dimensions](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en); [Troubleshoot app statistics problems — November 30, 2016: Change to store listing experiment results and your app's current installs data, “Current installs data”; September 29, 2016: Introduction of “Installs on active devices”](https://support.google.com/googleplay/android-developer/answer/9859366?hl=en).

Data is recorded daily and posted in monthly CSVs within 3–7 days; Google advises against depending on a particular export update time. By December 29 the November 30 data would ordinarily be past this publication delay, but the actual artifact and row cannot be verified here. Authorized users can select Statistics, the application, year and month via Play Console > Manage account > Play apps reports, or obtain the private developer Cloud Storage URI (prefix `pubsite_prod_rev`) and use authenticated storage access. Cloud Storage follows Play Console permissions; bulk reports require Global View app information access. A service account must be added to Play Console with the appropriate permissions, using OAuth2 server-to-server authentication with the read-only storage scope. [Download and export monthly reports — Download reports, Download reports from Google Cloud Storage, Find your Google Cloud Storage URI, Download reports using a client library and service account, Control access to Google Cloud Storage](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en).

No account data was accessed. An authorized export containing that row is the necessary next evidence. If the report or row is missing, the exact value remains unknown rather than zero.
