# Brief - Google Play statistics installed devices country daily reports and public listing limits

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Claim evidence was assembled from the research corpus; contradiction and decision sections have been reviewed by the agent._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 3.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **corroboration/one-voice** (U-1): U-1 cites 3 rows and all are google.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-2): U-2 cites 2 rows and all are google.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/single-source** (U-3): U-3 rests on E-02 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

A source-backed answer for an acquisition analyst about active Android devices installed in Israel on November 30 2026, for hypothetical com.example.invoicepilot. Define the requested measure, distinguish user and engagement metrics, identify the exact authorized monthly export and its availability/access, then state what cannot be determined from the supplied 10K+ worldwide downloads badge. No account access or estimation.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Statistics dimensions define country/region as user country/region [quote: Country/region: User's country/region]. In the captured source HTML of Metrics > Install-related statistics (collapsed in Markdown), installation data uses PT; installed audience counts users with at least one installed device used in the last 30 days (not necessarily opening the app); install base counts active devices on which app installed, turned on during last 30 days; DAU counts users opening the app that day. Some metrics adjust for opted-out users. | E-01 `support.google.com` (U-1) | P |
| App-level install base describes a 30-day device activity window, not the 28-day all-Play aggregate [quote: An active device is one that has been turned on at least once in the previous 30 days.] Reach and devices country refers to detected device location and may differ from account country; do not transfer that definition to Statistics. | E-03 `support.google.com` (U-1) | P |
| The public troubleshooting page dates Google Play transition to active installs [quote: September 29, 2016: Introduction of "Installs on active devices"]. Captured source HTML under November 30, 2016 (Current installs data) says former current installs by device/user available until that date only, thereafter use Installs on active devices; September 29 expansion specifies devices online at least once in past 30 days with app installed. | E-05 `support.google.com` (U-1, U-2) | P |
| The Statistics > Installs report is a monthly CSV for package and dimension, with Date, Package Name, country dimension and integer Installs on active devices. Also lists legacy Current Device Installs separately. The storage report cadence is daily with 3–7 day posting delay; developer private bucket access is restricted [quote: Reports are stored in a private Google Cloud Storage bucket for your Google Play Developer account.] Bulk requires Global View app information; console download or authenticated storage/authorized service account supported. | E-02 `support.google.com` (U-2, U-3) | P |

## Contradictions and how they were resolved

No substantive contradiction: the export schema lists both historical Current Device Installs and Installs on active devices. E-05 explicitly retires the former for post-November 2016 data, so select the latter. E-03's 28-day platform-wide Google Play aggregate is different from app install base (30 days); its device location attribute is not the Statistics user-country dimension (E-01). E-01's expanded metric definitions and E-05's dated changes were read in the captured source HTML where the Markdown converter omitted collapsed text. E-04 is a duplicate, E-06 is unrelated promotional engagement; neither independently corroborates the requested metric. Only Google official sources permitted, so no independent external corroboration; the three gate warnings are acknowledged.

## Known unknowns

- **U-4** - D-1/D-9/D-10: Exact app-country-date count and public badge inference limits
  - Day-one verification: Obtain only an authorized developer export for the specified package, country breakdown and date, then read the integer from the Installs on active devices column; no such export provided, no estimate from worldwide badge. E-02 documents private access; E-01/E-03 explain the metric distinction.

## Decision

Write a source-backed answer stating exact count unavailable; identify app install base, 30-day device activity (not app opens), PT, installed audience and DAU distinctions. Give the authorized CSV URI gs://[developer_bucket_id]/stats/installs/installs_com.example.invoicepilot_202611_country.csv, filter November 30, package and reported Israel country, select Installs on active devices. Explain daily data, monthly CSV and 3–7 day posting lag, private bucket and Global View app information requirement for bulk reports. No account access, no numerical inference, no code or actual download. The owner would need to supply an authorized report to resolve U-4.

## Next steps

1. Both judged sections have been reviewed; run handoff to verify corpus integrity.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=4aed5a0e81a6895b inputs=ca073ae176718073 gate=pass -->
