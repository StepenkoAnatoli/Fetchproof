# H07: Google Play Analytics — Active Device Installs & Report Specification

## 1. Exact Count for `com.example.invoicepilot` in Israel on November 30, 2026

- **Exact count**: **Unknown / cannot be determined.**
- **Why**:
  1. `com.example.invoicepilot` is a hypothetical app, and no Play Console access or developer export is available.
  2. Google Play's daily/country-level active-device install statistics are private developer analytics stored in Play Console and in a private Google Cloud Storage bucket for the developer account; they are **not** publicly exposed and cannot be derived from a public Play Store listing's coarse `10K+` worldwide downloads badge.
  - Source: [Download and export monthly reports — Download reports from Google Cloud Storage](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en) ("Reports are stored in a private Google Cloud Storage bucket for your Google Play Developer account.").

## 2. Metric Definition, Activity Window, and Time Zone

- **Metric**: **Install base** (in Play Console Statistics) / **Installs on active devices** (in downloadable monthly CSV reports and release statistics).
  - **Definition**: The number of active Android devices on which the app is installed. A **Device** is an Android device associated with a user (if reset or transferred to a different user, it is counted as a new device).
  - **Activity window**: **Past 30 days** — an active device is one that has been **turned on** (or online) at least once in the past 30 days (the user does not need to have opened the app).
  - **Time zone**: **Pacific Time (PT)** ("Installation data is based on Pacific Time (PT).").
  - Source: [View app statistics — Metrics / Install-related statistics](https://support.google.com/googleplay/android-developer/answer/139628?hl=en); [Review your app's data per release — Metrics](https://support.google.com/googleplay/android-developer/answer/7383463?hl=en).

## 3. Distinguishing Devices vs. People Who Have the App vs. People Who Open It

All three metrics are distinct in Play Console ([View app statistics — Metrics / Install-related statistics](https://support.google.com/googleplay/android-developer/answer/139628?hl=en)):

1. **Active devices (`Install base` / `Installs on active devices`) — Device-level install count**:
   - Counts **Android devices** that have the app installed and have been turned on at least once in the **past 30 days**. One person with the app on two active devices counts as **2**; a reset or transferred device counts as a new device. Does **not** require opening the app.
2. **People who have the app (`Installed Audience`) — User-level install count**:
   - Counts individual **Google Play users** who have the app installed on **at least one device** and have used the device (though **not necessarily the app**) in the **past 30 days**. One person with multiple devices counts as **1**.
3. **People who open the app (`Daily Active Users (DAU)` and `Monthly Active Users (MAU)`) — User-level engagement**:
   - **`Daily Active Users (DAU)`**: The number of individual users who **opened the app** on a given day.
   - **`Monthly Active Users (MAU)`**: The number of individual users who **opened the app** in a **rolling 28-day period** (distinct from the 30-day device-activity window used by `Install base` and `Installed Audience`).

*(Note: Play Console also notes in [View app statistics — Metrics](https://support.google.com/googleplay/android-developer/answer/139628?hl=en) that some metrics are calculated from users who agreed to share aggregate data and adjusted to compensate for users who opted out.)*

## 4. Authorized Monthly Google Play Report Artifact

From [Download and export monthly reports — Commands and file formats for aggregated reports / Statistics (Installs)](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en):

- **Google Cloud Storage path**:
  `gs://[developer_bucket_id]/stats/installs/installs_com.example.invoicepilot_202611_country.csv`
  - `[developer_bucket_id]` is the developer account's private Cloud Storage URI, which begins with `pubsite_prod_rev_` (e.g., `pubsite_prod_rev_01234567890987654321`), found via **Copy Cloud Storage URI** on the **Play apps reports** page.
- **Filename**: `installs_com.example.invoicepilot_202611_country.csv` (template: `installs_[package_name]_yyyyMM_[dimension].csv`; CSV files are encoded in `UTF-16`).
- **Country breakdown**: `country` dimension (`..._country.csv`); filter the `Country` column for Israel (two-letter ISO country code `IL`; Play Console defines Country/Region as the country or region where the user's Google account is registered — [Understand and grow your app's user base — Metrics and dimensions / Dimensions](https://support.google.com/googleplay/android-developer/answer/9859173?hl=en)).
- **Date row**: `2026-11-30` in the `Date` column (`YYYY-mm-dd` format, based on Pacific Time).
- **Metric column**: `Installs on active devices` (integer, non-optional; alongside `Package Name` = `com.example.invoicepilot`).

### Documented Availability & Access Requirements

From [Download and export monthly reports — Download reports from Google Cloud Storage & Control access to Google Cloud Storage](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en):

- **Generation & posting latency**: Data is captured daily and posted within **3 to 7 days** in monthly CSV files (so November 30, 2026 data would be posted within 3–7 days after month-end).
- **Storage & access methods**: Stored in the developer account's **private Google Cloud Storage bucket**. Accessible via Play Console (**Play apps reports**), Google Cloud Storage browser UI, `gsutil` (authenticated with an account that has Play Console access), or programmatically via a Google Cloud service account added in Play Console (**Users and permissions**) using OAuth2 scope `https://www.googleapis.com/auth/devstorage.read_only`.
- **Required Play Console permission**: Cloud Storage reports mirror Play Console access controls; specifically, **"To access bulk reports, your 'View app information' permission must be set to 'Global.'"**

## 5. Material Unknowns

- **Exact Israel active-device install count on 2026-11-30**: Unknown and unavailable without authorized Play Console / Cloud Storage access (and the app `com.example.invoicepilot` is hypothetical).
- **Exact country string formatting in `installs_*_country.csv`**: While the [Download and export monthly reports](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en) page documents two-letter country codes (`US, CA, etc.`) for the `Country` field in other tables on the page, the `Installs` table lists the dimension column generically as `Device (or any other supported dimension)` without explicitly printing an Israel example; `IL` is the standard ISO 3166-1 alpha-2 code used by Google Play country exports.
