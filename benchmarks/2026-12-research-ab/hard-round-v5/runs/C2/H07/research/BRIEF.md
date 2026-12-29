# Brief - Google Play Console active devices metric definition, timezone, user vs device metrics, and Cloud Storage monthly install CSV export schema

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 3.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **corroboration/single-source** (U-2): U-2 rests on E-02 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-3): U-3 rests on E-02 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-4): U-4 rests on E-03 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Produce an exact, officially cited Google Play analytics answer for H07: confirm whether the exact Nov 30, 2026 Israel active-device count for hypothetical app com.example.invoicepilot is obtainable without Play Console access; define the active devices metric, activity window, and reporting time zone; distinguish active devices from users who have the app installed and users who open it; and specify the exact authorized Google Cloud Storage monthly installs report artifact (path with [developer_bucket_id], filename, country breakdown, date row, metric column, and access/availability requirements).

## What we verified

| Claim | Source | Type |
|---|---|---|
| Official Play Console "View app statistics" Help page (including its cached HTML "Install-related statistics" accordion): installation data is based on Pacific Time (PT); Install base is the number of active devices (turned on at least once in the past 30 days) with the app installed; Installed Audience is users with the app on >=1 device used in the past 30 days (not necessarily opening the app); DAU is users who opened the app on a given day and MAU is users who opened the app in a rolling 28-day period. [quote: Play Console now shows preliminary data for the most recent days based on early device reporting.] | E-02 `support.google.com` (U-2, U-3) | P |
| Official Play Console "Download and export monthly reports" Help page: monthly installs CSV is stored in a private Google Cloud Storage bucket at `gs://[developer_bucket_id]/stats/installs/installs_[package_name]_yyyyMM_[dimension].csv` with `_country.csv` dimension, `Date` (YYYY-mm-dd), and `Installs On Active Devices` integer column; data is captured daily and posted within 3-7 days in UTF-16 monthly CSV files; bulk report access requires Play Console "View app information" permission set to "Global" [quote: Reports are stored in a private Google Cloud Storage bucket for your Google Play Developer account.] [quote: To access bulk reports, your 'View app information' permission must be set to 'Global'.] | E-03 `support.google.com` (U-4) | P |

## Contradictions and how they were resolved

No contradictions were found between Play Console Help article 139628 (View app statistics) and article 6135870 (Download and export monthly reports). Note that the Statistics UI calls the device metric 'Install base', whereas the monthly Cloud Storage CSV export names the corresponding integer column 'Installs On Active Devices'.

## Known unknowns

- **U-1** - Exact count of active Android devices in Israel with com.example.invoicepilot installed on 2026-11-30 without Play Console access
  - Day-one verification: requires an authorized Play Console account (with Global "View app information" permission) for the real app to download gs://[developer_bucket_id]/stats/installs/installs_com.example.invoicepilot_202611_country.csv and read the Installs On Active Devices column for Date 2026-11-30 and the Israel country row (see E-03).

## Decision

Deliver ANSWER.md stating clearly that the exact Israel active-device count for hypothetical app com.example.invoicepilot on 2026-11-30 cannot be obtained from public data (and must not be estimated), then provide the official metric definitions, activity window, timezone, device-vs-user distinctions, and exact authorized GCS monthly CSV report artifact specification.

## Next steps

1. Review the **TODO** sections above (Contradictions, Decision) before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=1e7b776de9fef49f inputs=9291c1f912e16f07 gate=pass -->
