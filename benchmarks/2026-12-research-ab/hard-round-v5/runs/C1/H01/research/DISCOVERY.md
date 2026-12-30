# Discovery Contract - Google Cloud Pub/Sub pricing, retention storage, cross-project billing, and quota accounting

Started 2026-12-30. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Produce an accurate, fully cited engineering accounting analysis for regular Google Cloud Pub/Sub covering: (1) monthly Basic and BigQuery throughput fee estimates with free-tier and filtered-message sizing/data-transfer rules, (2) 6-day retention storage charge allocation when topic retention is 4 days and subscription unacknowledged retention is 7 days, (3) cross-project quota and billing attribution for a service account in project C publishing to A and unary-pulling from B without quota override, and (4) PublishRequest quota accounting comparing one 15x110-byte batch request against 15 individual requests.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-01 | Regular Pub/Sub Basic throughput pricing ($/TiB or $/GiB), monthly free tier, and BigQuery subscription throughput pricing (separate SKU and free-tier eligibility) | Needed to compute exact Basic and BigQuery throughput USD fees | CLOSED | E-01 |
| U-02 | How Pub/Sub sizes and bills filtered-out messages (including 1,000-byte minimum) and how data transfer is treated for filtered messages | Needed to explain filtered-message sizing (5 GiB of <1,000-byte messages) and data-transfer treatment | CLOSED | E-01 |
| U-03 | How Pub/Sub allocates message retention storage charges when both topic retention (4 days) and subscription unacknowledged retention (7 days) are enabled and a message is unacked for 6 days | Needed to allocate the first 6 days of storage charges without misattribution or double-counting | CLOSED | E-01 |
| U-04 | Which project bears quota and which bears billing when a service account in project C publishes to topic in project A and unary-pulls from subscription in project B without quota override | Needed to assign quota and bill to A, B, or C for publish and unary pull | CLOSED | E-01, E-05 |
| U-05 | How Pub/Sub quota accounts for PublishRequest size (minimum per request vs per message, batch of 15x110 bytes vs 15 single-message requests) | Needed to compare exact quota-accounted bytes for 1 batched request vs 15 individual requests | CLOSED | E-05 |

## Questions for the human (maximum 3)

None — all required facts are in public Google Cloud Pub/Sub documentation.

## Already decided

Regular Google Cloud Pub/Sub (not Lite), single billing account, no other Pub/Sub usage, exclude storage and data-transfer dollar amounts from the throughput fee estimate.
