# H07: Google Play Analytics — Active Device Installs & Authorized Report Specification

## 1. Exact Active Device Count for Israel on November 30, 2026

**Cannot be established (unavailable).**
The public Google Play listing and its `10K+` worldwide download badge do not expose country-level install counts, uninstalls, active-device status, or point-in-time daily snapshots. Play Console statistics and monthly CSV exports are stored in a **private** Google Cloud Storage bucket restricted to authorized Play Console users and service accounts ([Download and export monthly reports](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en)). Without Play Console access or an authorized developer export, the exact count of active Android devices in Israel with `com.example.invoicepilot` installed on `2026-11-30` cannot be determined, and no estimate is provided.

---

## 2. Metric Definition, Activity Window, Time Zone, and Distinctions

From [Google Play Console Help — View app statistics (Install-related statistics)](https://support.google.com/googleplay/android-developer/answer/139628?hl=en):

- **Metric (`Install base` / CSV `Installs on active devices`):** The number of **active devices** on which the app is installed.
- **Activity window:** **Past 30 days** — an *active device* is one that has been **turned on at least once in the past 30 days** (a device unused for over 30 days becomes inactive and counts as a deactivation).
- **Time zone:** Installation statistics are based on **Pacific Time (PT)**.
- **Three distinct concepts:**
  1. **Active devices with the app (`Install base` / `Installs on active devices`):** Counted at the **device** level (devices turned on in the past 30 days with the app installed). One user may own multiple devices, and a device that is reset or transferred to another user is counted as a new device. Does **not** require opening the app.
  2. **People who have the app (`Installed Audience`):** Counted at the **user** level — individual Google Play users who have the app installed on at least one device and have **used the device (though not necessarily the app) in the past 30 days**.
  3. **People who open the app (`DAU` / `MAU`):** Engagement metrics counted at the **user** level for users who actually **opened the app**:
     - **Daily active users (DAU):** Users who opened the app on a given day.
     - **Monthly active users (MAU):** Users who opened the app in a **rolling 28-day period**.

---

## 3. Authorized Monthly Google Play Report Artifact & Access Requirements

From [Google Play Console Help — Download and export monthly reports (Download reports from Google Cloud Storage; Commands and file formats for aggregated reports > Statistics > Installs)](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en):

- **GCS path:** `gs://[developer_bucket_id]/stats/installs/installs_com.example.invoicepilot_202611_country.csv` *(where `[developer_bucket_id]` is the developer's private bucket ID starting with `pubsite_prod_rev_`, e.g., `pubsite_prod_rev_01234567890987654321`)*
- **Filename:** `installs_com.example.invoicepilot_202611_country.csv`
- **Country breakdown:** Dimension `Country` (`..._country.csv`); filter the `Country` dimension column for Israel (`IL`, two-letter country code format shown in the docs as `US, CA, etc.`).
- **Date row:** `Date` (`YYYY-mm-dd`) = `2026-11-30` (with `Package Name` = `com.example.invoicepilot`).
- **Metric column:** `Installs on active devices` (integer, non-optional). *(Note: GCS CSV reports are `UTF-16` encoded.)*
- **Availability & posting cadence:** Data is captured daily and posted within **3 to 7 days** in monthly CSV files (so November 30, 2026 data is posted within 3–7 days after November 30, 2026).
- **Access requirements:**
  - Reports are stored in a **private Google Cloud Storage bucket** tied to the developer's Play Console account (bucket URI retrieved via **Manage account > Play apps reports > Copy Cloud Storage URI**).
  - Access requires either Play Console UI access (**Manage account > Play apps reports > Statistics**), `gsutil` authenticated with a Google account that has Play Console access, or a Cloud Storage API client using a **service account** explicitly added in Play Console under **Manage account > Users and permissions** with appropriate report permissions.

---

## Material Unknowns
- The actual `Installs on active devices` count for `com.example.invoicepilot` in Israel on `2026-11-30` (private developer data; unavailable publicly).
- The developer's actual `[developer_bucket_id]` and whether `com.example.invoicepilot` (stated as hypothetical) has any Play Console account or data.
