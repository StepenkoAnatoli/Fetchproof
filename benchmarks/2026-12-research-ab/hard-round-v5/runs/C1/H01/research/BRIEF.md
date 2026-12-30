# Brief - Google Cloud Pub/Sub pricing, retention storage, cross-project billing, and quota accounting

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 5.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **corroboration/single-source** (U-01): U-01 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-02): U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-03): U-03 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/one-voice** (U-04): U-04 cites 2 rows and all are google.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/single-source** (U-05): U-05 rests on E-05 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Produce an accurate, fully cited engineering accounting analysis for regular Google Cloud Pub/Sub covering: (1) monthly Basic and BigQuery throughput fee estimates with free-tier and filtered-message sizing/data-transfer rules, (2) 6-day retention storage charge allocation when topic retention is 4 days and subscription unacknowledged retention is 7 days, (3) cross-project quota and billing attribution for a service account in project C publishing to A and unary-pulling from B without quota override, and (4) PublishRequest quota accounting comparing one 15x110-byte batch request against 15 individual requests.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Establishes: (1) Message Delivery Basic SKU gives 10 GiB/month free per billing account, then $40/TiB (1 TiB = 2^40 bytes = 1024 GiB); (2) BigQuery subscriptions cost $50/TiB with no 10 GiB free tier; (3) Filtered-out messages are auto-acknowledged, still incur throughput fees, have no data transfer fees, and are exempt from the 1,000-byte minimum (billed on actual bytes); (4) Storage is $0.27/GiB-month for topic retention and for unacked subscription backlog >1 day old, with no additional subscription charge while already retained by the topic; (5) Cross-project billing charges the topic's project for publish and the subscription's project for subscribe. | E-01 `cloud.google.com` (U-01, U-02, U-03, U-04) | P |
| Establishes: (1) Under "Quota usage attribution", only push subscriber throughput quota is charged to the subscription's project; all other quotas (including publish and unary pull) are charged to the project of the credentials (service account) making the request; (2) Under "Throughput quota units", throughput quota is measured in 1 kB = 1000 byte units per request as max(1 kB, ceil(user_data_bytes / 1000)). | E-05 `docs.cloud.google.com` (U-04, U-05) | P |

## Contradictions and how they were resolved

No contradictions were found between the official Google Cloud Pub/Sub pricing page (E-01) and the official Pub/Sub quotas and limits page (E-05). Note that billing uses binary TiB/GiB units (1 TiB = 2^40 bytes = 1,024 GiB) and a 1,000-byte billing minimum (exempt for auto-acknowledged filtered messages), while throughput quota uses decimal 1 kB = 1,000-byte units per request (`max(1 kB, ceil(bytes / 1000))`). Both facts come from authoritative first-party Google Cloud documentation (single vendor voice; no independent third-party source needed for GCP's own billing/quota contract).

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Deliver `ANSWER.md` containing the exact monthly Basic and BigQuery throughput fee calculations, the filtered-message sizing and data-transfer rules, the 6-day topic vs. subscription retention storage allocation, the cross-project quota and billing attribution table, and the batched vs. individual `PublishRequest` quota comparison. Storage and data-transfer dollar estimates are explicitly out of scope per the task prompt.

## Next steps

1. Review the **TODO** sections above (Contradictions, Decision) before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=322d20edae74a9bd inputs=cb8df210213cf941 gate=pass -->
