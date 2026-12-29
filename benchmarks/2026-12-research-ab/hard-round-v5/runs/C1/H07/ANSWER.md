# H07: Google Play Analytics — Active Devices in Israel for `com.example.invoicepilot`

## 1. Exact Count on November 30, 2026 (Israel): Cannot Be Established

**The exact count of active Android devices in Israel with `com.example.invoicepilot` installed on November 30, 2026 cannot be determined from public information** (and no estimate is provided):
- `com.example.invoicepilot` is a hypothetical package name, and no Google Play Console access or developer export is available.
- A public Google Play Store listing badge (`10K+` worldwide downloads) is a coarse, cumulative worldwide bucket and does not expose per-country, per-date, or active-device install counts.
- Per-country active-device install statistics are private developer analytics stored exclusively in Google Play Console and the developer account's private Google Cloud Storage bucket ([`https://support.google.com/googleplay/android-developer/answer/6135870?hl=en`](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en), section *Download reports from Google Cloud Storage*).

---

## 2. Metric Definition, Activity Window, Time Zone, and Distinctions

- **Metric**: **Install base** (current Play Console Statistics UI) / **Active devices** / **`Installs on active devices`** (CSV bulk export column; mapped from CSV `Installs on active devices` → `Devices > Active devices` → `Devices > Install base`) ([`https://support.google.com/googleplay/android-developer/answer/139628?hl=en`](https://support.google.com/googleplay/android-developer/answer/139628?hl=en), section *Metrics → Install-related statistics*; and [`https://support.google.com/googleplay/android-developer/answer/9419939?hl=en`](https://support.google.com/googleplay/android-developer/answer/9419939?hl=en)).
- **Definition & activity window**: *"The number of active devices on which your app is installed. An active device is one that has been **turned on** [online / checked in with Google] **at least once in the past 30 days**."* ([`https://support.google.com/googleplay/android-developer/answer/139628?hl=en`](https://support.google.com/googleplay/android-developer/answer/139628?hl=en), section *Install-related statistics*; [`https://support.google.com/googleplay/android-developer/answer/9859366?hl=en`](https://support.google.com/googleplay/android-developer/answer/9859366?hl=en), *September 29, 2016: Introduction of "Installs on active devices"*).
- **Time zone**: **Pacific Time (PT / `PST8PDT`)** — *"Installation data is based on Pacific Time (PT)."* ([`https://support.google.com/googleplay/android-developer/answer/7383463?hl=en`](https://support.google.com/googleplay/android-developer/answer/7383463?hl=en)).
- **Distinction from people who have the app (*Installed Audience*)**:
  - **Active devices (`Install base` / `Installs on active devices`)** is **device-level**: each Android device is counted separately (one user with two active devices counts as 2; a factory-reset or transferred device counts as a new device).
  - **Installed Audience** is **user-level** (*people*): *"The number of **users** who have your app installed on at least one device and have used the device (**though not necessarily your app**) in the past 30 days."* ([`https://support.google.com/googleplay/android-developer/answer/139628?hl=en`](https://support.google.com/googleplay/android-developer/answer/139628?hl=en), section *Install-related statistics → Users vs. Devices*).
- **Distinction from people who open the app (*DAU / MAU*)**:
  - Neither *Installs on active devices* nor *Installed Audience* measures whether anyone **opened** the app — a device counts as active simply by being turned on/online in the past 30 days while the app remains installed.
  - Users who actually **open** the app are measured separately by engagement metrics: **Daily Active Users (DAU)** (*"The number of users who opened your app on a given day"*) and **Monthly Active Users (MAU)** (*"The number of users who opened your app in a rolling 28-day period"*) ([`https://support.google.com/googleplay/android-developer/answer/139628?hl=en`](https://support.google.com/googleplay/android-developer/answer/139628?hl=en), section *Install-related statistics*).

---

## 3. Authorized Monthly Google Play Report Artifact & Access Requirements

All specifications below come from [`https://support.google.com/googleplay/android-developer/answer/6135870?hl=en`](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en) (*Download and export monthly reports*):

- **GCS URI / Path**:
  `gs://[developer_bucket_id]/stats/installs/installs_com.example.invoicepilot_202611_country.csv`
  *(Template: `gs://[developer_bucket_id]/stats/installs/installs_[package_name]_yyyyMM_[dimension].csv`, where `[developer_bucket_id]` starts with `pubsite_prod_rev_`, copied via **Copy Cloud Storage URI** on the **Play apps reports** page.)*
- **Filename**: `installs_com.example.invoicepilot_202611_country.csv`
- **Country breakdown**: Country dimension file (`..._country.csv`); filter the `Country` dimension column for Israel (`IL`, two-letter country code).
- **Date row**: `2026-11-30` (`Date` column in `YYYY-mm-dd` format, Pacific Time).
- **Metric column**: **`Installs on active devices`** (integer; distinct from `Current Device Installs`).
- **File encoding**: `UTF-16` CSV (must be converted to `UTF-8` if importing into BigQuery).
- **Documented availability**: Stored in a private Google Cloud Storage bucket for the Google Play Developer account; **data is captured daily and posted within 3 to 7 days in monthly CSV files** (Google advises not depending on a fixed update timestamp).
- **Documented access requirements**:
  - Governed by Play Console permissions: *"To access bulk reports, your **'View app information'** permission must be set to **'Global.'**"* (section *Control access to Google Cloud Storage*).
  - Accessible via the Google Cloud Storage browser UI, the `gsutil` CLI (authenticated with a Play Console account holding Global *View app information* permission), or a Google Cloud service account added in Play Console (**Users and permissions**) using OAuth2 scope `https://www.googleapis.com/auth/devstorage.read_only`.

## Material Unknowns
- **Exact Israel active-device count for `com.example.invoicepilot` on 2026-11-30**: Unobtainable without authorized Play Console / GCS bucket access from the app owner (and the app is hypothetical).
