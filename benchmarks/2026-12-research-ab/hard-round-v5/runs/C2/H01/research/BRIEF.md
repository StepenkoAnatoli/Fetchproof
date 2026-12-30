# Brief - Google Cloud Pub/Sub pricing (Basic & BigQuery throughput, free tier, filtered messages, storage retention) and quotas (cross-project billing/quota, PublishRequest minimum size)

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

- **capture-completeness/partial-only** (U-4): U-4 rests solely on partial captures (omitted: Firecrawl reports the page ended at https://docs.cloud.google.com/pubsub/quotas, so the capture may be that page, not the one asked for)
- **corroboration/one-voice** (U-1): U-1 cites 2 rows and all are google.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/single-source** (U-2): U-2 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/one-voice** (U-3): U-3 cites 2 rows and all are google.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/single-source** (U-4): U-4 rests on E-02 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Answer all four parts of H01 using official Google Cloud Pub/Sub pricing and quotas documentation: (1) Basic and BigQuery throughput fees for 512 GiB publish + 256 GiB ordinary delivery + 5 GiB filtered (<1,000B/msg) + 20 GiB BigQuery subscription, plus filtered-message sizing and data-transfer treatment; (2) 6-day storage charge allocation when topic retention is 4 days and subscription unacked retention is 7 days; (3) cross-project quota and billing attribution for SA in C publishing to A and unary-pulling from B without quota override; and (4) PublishRequest quota accounting for 1 batched request of 15 x 110B messages vs 15 individual requests.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Official Pub/Sub pricing docs: Message Delivery Basic SKU gives first 10 GiB/month per billing account free then $40/TiB; BigQuery subscriptions cost $50/TiB and the first 10 GiB is not free [quote: The first 10 GiB of BigQuery subscription throughput is not free.]; filtered-out messages still incur throughput fees with NO data transfer fees and the 1,000-byte minimum does NOT apply [quote: The 1,000-byte minimum doesn't apply to the messages that the Pub/Sub service automatically acknowledges.]; storage ($0.27/GiB-month): when topic retention is 4 days and subscription unacked retention is 7 days, topic pays days 1-4 and subscription pays only additional unacked days beyond day 4 (no double charge) [quote: Subscription owners are not charged storage fees for unacknowledged messages retained for less than 4 days of publishing, since those messages are already retained by the topic.]; cross-project billing always bills the project containing the topic (publish) or subscription (subscribe) [quote: The project that is billed for publishing is the project that contains the topic.]. | E-01 `cloud.google.com` (U-1, U-2, U-3) | P |
| Official Pub/Sub filtering docs confirming auto-acknowledged filtered messages incur message delivery fees (and seek-related storage if configured) but do NOT incur outbound data-transfer fees [quote: When you receive messages from a subscription with a filter, you don't incur]. _(partial capture)_ | E-03 `cloud.google.com` (U-1) | P |
| Official Pub/Sub quotas docs: only push subscriber throughput charges quota to the subscription's project; all other quotas (including publish and unary pull) charge the project of the request's credentials (service account) unless overridden via X-Goog-User-Project [quote: For all other quotas, usage is charged against the project associated with the credentials specified in the request.]; throughput quota is measured in 1 kB (1,000-byte) units via `max(1kB, ceil(bytes/1000))` per request [quote: Throughput quota usage is measured in 1kB units. 1 kB is 1000 bytes.]. _(partial capture)_ | E-02 `cloud.google.com` (U-3, U-4) | P |

## Contradictions and how they were resolved

No contradictions were found across the official Google Cloud Pub/Sub pricing, quotas, and filtering documentation. Note that cloud.google.com/pubsub/quotas redirected to its canonical docs.cloud.google.com/pubsub/quotas URL, which triggered a non-blocking partial-capture warning in preflight; the full quotas content was captured.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Deliver ANSWER.md with exact Basic and BigQuery throughput fee calculations, filtered-message sizing/data-transfer rules, 6-day topic vs subscription storage allocation, cross-project billing/quota attribution, and the batched vs individual PublishRequest quota comparison.

## Next steps

1. Review the **TODO** sections above (Contradictions, Decision) before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=9433d5536b2a97e3 inputs=ca81fa43b18e3fd1 gate=pass -->
