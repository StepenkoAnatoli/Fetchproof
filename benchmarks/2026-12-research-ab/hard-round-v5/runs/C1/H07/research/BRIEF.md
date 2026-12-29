# Brief - Google Play Console active devices metric, timezone, and Cloud Storage monthly installs country CSV export

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 4.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **collection-attempts/unknown-attempted** (U-01): U-01 is KNOWN-UNKNOWN with no recorded fetch attempt - an unreachable fact should have been reached for
- **corroboration/one-voice** (U-02): U-02 cites 4 rows and all are google.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/single-source** (U-03): U-03 rests on E-03 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-04): U-04 rests on E-03 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Answer the acquisition analyst's evaluation of hypothetical app `com.example.invoicepilot` honestly and precisely using official public Google Play documentation only: state that the exact November 30, 2026 Israel active-device count cannot be established without authorized Play Console access/export, define the Active devices metric (including activity window, time zone, and distinctions from installed audience and active users who open the app), and specify the exact authorized monthly Cloud Storage report artifact (GCS path with `[developer_bucket_id]`, filename, country breakdown, date row, metric column) and its documented availability/access requirements.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Establishes (en copy of answer/139628, Install-related statistics) exact definitions distinguishing: Devices > Install base (active devices turned on >=1 time in past 30 days with app installed), Users > Installed Audience (users with app on >=1 device used in past 30 days, not necessarily opening the app), and engagement metrics DAU (users who opened app on a given day) / MAU (users who opened app in rolling 28-day period). | E-05 `support.google.com` (U-02) | P |
| Establishes under 'Troubleshoot app statistics problems' (answer/9859366, Sept 29, 2016 update) that 'Installs on active devices' counts devices that have been online at least once in the past 30 days and have the app installed. | E-06 `support.google.com` (U-02) | P |
| Establishes under 'Understanding recent changes to report metrics' (answer/9419939) the mapping from CSV metric 'Installs on active devices' to Play Console 'Devices > Active devices' and defines active devices as devices that have checked in with Google at least once in the past 30 days. | E-07 `support.google.com` (U-02) | P |
| Establishes under 'Review your app's data per release' (answer/7383463) that 'Installation data is based on Pacific Time (PT)' and active devices are those online at least once in the past 30 days. | E-08 `support.google.com` (U-02) | P |
| Establishes under 'Download and export monthly reports': GCS path `gs://[developer_bucket_id]/stats/installs/installs_[package_name]_yyyyMM_[dimension].csv` (`pubsite_prod_rev_...`), `_country.csv` dimension, Date `YYYY-mm-dd`, metric column `Installs on active devices`, UTF-16 CSV encoding, daily capture posted within 3–7 days in monthly CSVs, and access requirement ('View app information' permission set to 'Global', via GCS browser, gsutil, or service account with `devstorage.read_only`). | E-03 `support.google.com` (U-03, U-04) | P |

## Contradictions and how they were resolved

No contradictions were found across the official Google Play Console Help articles (E-03, E-05, E-06, E-07, E-08). Naming evolved across Play Console UI updates — the CSV export column `Installs on active devices` (E-03) corresponds to `Devices > Active devices` (E-07) and `Devices > Install base` in the current Statistics UI (E-05) — while the underlying definition (Android devices with the app installed that were turned on / online / checked in with Google at least once in the past 30 days) and Pacific Time (PT) basis (E-08) are consistent across all sources.

## Known unknowns

- **U-01** - Exact count of active Android devices in Israel with `com.example.invoicepilot` installed on 2026-11-30
  - Day-one verification: Unreachable without authorized Play Console / GCS bucket access from the app owner (and `com.example.invoicepilot` is hypothetical). Day-one verification step: obtain Global "View app information" permission in Play Console, copy the `pubsite_prod_rev_...` bucket ID, download `gs://[developer_bucket_id]/stats/installs/installs_com.example.invoicepilot_202611_country.csv`, and read `Installs on active devices` for Date `2026-11-30` and Country `IL`.

## Decision

Deliver `ANSWER.md` explicitly stating that the exact November 30, 2026 Israel active-device count for hypothetical app `com.example.invoicepilot` cannot be established without authorized Play Console access (no estimation), defining the Active devices / Install base metric (30-day activity window, Pacific Time, and distinctions from Installed Audience and DAU/MAU), and specifying the exact GCS monthly CSV artifact (`gs://[developer_bucket_id]/stats/installs/installs_com.example.invoicepilot_202611_country.csv`, date `2026-11-30`, Country `IL`, column `Installs on active devices`) and its availability/access requirements. Private account access and statistical estimation are out of scope.

## Next steps

1. Review the **TODO** sections above (Contradictions, Decision) before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=9057df47060052db inputs=b07d251a9aabc876 gate=pass -->
