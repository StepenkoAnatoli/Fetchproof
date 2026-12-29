# H07: Google Play Analytics — Active Devices & Monthly Export Specification

## 1. Exact Count of Active Android Devices in Israel on November 30, 2026

**Unknown / Unobtainable (cannot be determined from public information; no estimation permitted).**

- `com.example.invoicepilot` is a hypothetical Android app, and no Play Console access or developer export is available.
- Google Play's public store listing badge (`10K+` worldwide downloads) is a coarse cumulative download range and does not expose country-level breakdowns, point-in-time active device counts, or per-date statistics.
- Detailed app install statistics and monthly country-level CSV exports are stored in a **private** Google Cloud Storage bucket belonging to the app's Google Play Developer account and restricted by Play Console permissions.
  - Source: [Download and export monthly reports — Download reports from Google Cloud Storage & Control access to Google Cloud Storage](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en-GB).

## 2. Official Metric Definition, Activity Window, and Reporting Time Zone

- **Metric**:
  - In the Play Console Statistics UI: **`Install base`** (under the **`Devices`** category).
  - In the monthly Cloud Storage installs CSV export: **`Installs On Active Devices`**.
  - Official definition: *"The number of active devices on which your app is installed. An active device is one that has been turned on at least once in the past 30 days."*
  - A **Device** is *"An Android device associated with a user. If a device is reset or transferred to a different user, it's counted as a new device."*
  - Source: [View app statistics — Install-related statistics](https://support.google.com/googleplay/android-developer/answer/139628?hl=en&co=GENIE.Platform%3DDesktop).
- **Activity window**: **Past 30 days** — the Android device must have been turned on at least once in the past 30 days (opening the app itself is not required for a device to count as active). If a device has not been used for over 30 days, it becomes inactive and counts as deactivation (device loss).
  - Source: [View app statistics — Install-related statistics](https://support.google.com/googleplay/android-developer/answer/139628?hl=en&co=GENIE.Platform%3DDesktop).
- **Reporting time zone**: **Pacific Time (PT)** (*"Installation data is based on Pacific Time (PT)."*).
  - Source: [View app statistics — Install-related statistics](https://support.google.com/googleplay/android-developer/answer/139628?hl=en&co=GENIE.Platform%3DDesktop).

## 3. Distinguishing Devices vs. People Who Have the App vs. People Who Open It

| Concept | Official Play Console Metric | Counting Unit & Definition | Activity / Engagement Window |
|---|---|---|---|
| **Active devices with the app installed** | **`Install base`** (UI) / **`Installs On Active Devices`** (CSV) | **Devices** (device-level). Number of active Android devices on which the app is installed. One user can have multiple devices; a reset or transferred device counts as a new device. | Device turned on at least once in the **past 30 days** (app need not be opened). |
| **People who have the app installed** | **`Installed Audience`** | **Users** (individual Google Play user; a user may have multiple devices). Number of users who have the app installed on at least one device and have used the device (though not necessarily the app). | Device used in the **past 30 days** (app need not be opened). |
| **People who open the app** | **`Daily Active Users (DAU)`** and **`Monthly Active Users (MAU)`** | **Users** (user-level engagement). **DAU**: number of users who **opened** the app on a given day. **MAU**: number of users who **opened** the app in a rolling 28-day period. | **1 day** (DAU) or **rolling 28-day period** (MAU), requiring an actual app open. |

- Source: [View app statistics — Install-related statistics](https://support.google.com/googleplay/android-developer/answer/139628?hl=en&co=GENIE.Platform%3DDesktop).

## 4. Authorized Monthly Google Play Report Artifact & Access Requirements

- **Google Cloud Storage URI / Path**:
  `gs://[developer_bucket_id]/stats/installs/installs_com.example.invoicepilot_202611_country.csv`
  - General template: `gs://[developer_bucket_id]/stats/installs/installs_[package_name]_yyyyMM_[dimension].csv`
  - Note: `[developer_bucket_id]` begins with `pubsite_prod_rev` (e.g., `pubsite_prod_rev_01234567890987654321`), found via **Copy Cloud Storage URI** on the Play Console **Play apps reports** page.
- **Filename**: `installs_com.example.invoicepilot_202611_country.csv`
- **Country breakdown**: Country dimension file (`..._country.csv`), filtering the Country dimension column for Israel (country dimension row for Israel).
- **Date row**: `Date` column = `2026-11-30` (format `YYYY-mm-dd`, Pacific Time).
- **Metric column**: `Installs On Active Devices` (integer, required / non-optional).
- **File encoding**: `UTF-16` CSV (Google notes converting `UTF-16` to `UTF-8` if importing into BigQuery).
- **Availability & update cadence**: Data is captured daily and posted within **3 to 7 days** in monthly CSV files stored in the developer account's private Google Cloud Storage bucket. Google recommends not depending on exports updating at a specific time.
- **Access & permission requirements**:
  - Stored in a **private Google Cloud Storage bucket** for the Google Play Developer account; access mirrors Play Console permissions.
  - To access bulk reports (such as monthly installs CSVs), the user or service account must be invited/authorized in Play Console with the **`View app information`** permission set to **`Global`**.
  - Accessible via Play Console (**Manage account > Play apps reports > Statistics**), Google Cloud Storage in the browser, `gsutil` CLI (authenticated with a Play Console account), or programmatically via a Google Cloud service account added to Play Console using OAuth2 scope `https://www.googleapis.com/auth/devstorage.read_only`.
  - Source: [Download and export monthly reports — Download reports from Google Cloud Storage, Control access to Google Cloud Storage, & Installs](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en-GB).

## Material Unknowns

- **Exact active device count in Israel for `com.example.invoicepilot` on 2026-11-30**: Unobtainable without authorized Play Console access (Global `View app information` permission) to the developer's private GCS bucket, and the app itself is hypothetical.
- **Exact country code formatting inside the `Country` column of `_country.csv`** (e.g., ISO 3166-1 alpha-2 `IL` vs full country name): The official installs schema table in Help article `6135870` lists `Device (or any other supported dimension)` as `String` without showing an explicit `_country.csv` value example.
