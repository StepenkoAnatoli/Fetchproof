# Discovery Contract - Google Cloud Pub/Sub Accounting (H01)

Started 2026-12-30.

## Build intent

Answer all four parts of H01 using official Google Cloud Pub/Sub pricing and quotas documentation: (1) Basic and BigQuery throughput fees for 512 GiB publish + 256 GiB ordinary delivery + 5 GiB filtered (<1,000B/msg) + 20 GiB BigQuery subscription, plus filtered-message sizing and data-transfer treatment; (2) 6-day storage charge allocation when topic retention is 4 days and subscription unacked retention is 7 days; (3) cross-project quota and billing attribution for SA in C publishing to A and unary-pulling from B without quota override; and (4) PublishRequest quota accounting for 1 batched request of 15 x 110B messages vs 15 individual requests.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-1 | Official Pub/Sub Basic throughput rate, BigQuery subscription throughput rate, monthly free tier (GiB), 1,000-byte minimum per message/request, and billing/data-transfer treatment of subscription-filtered messages | Determines exact Basic and BigQuery throughput fee formulas and filtered message billing | CLOSED | E-01, E-03 |
| U-2 | Official Pub/Sub storage charge rules for topic message retention (4 days) vs subscription unacknowledged message retention (7 days) when a message is unacked for 6 days then acked | Determines exact day-by-day storage billing allocation | CLOSED | E-01 |
| U-3 | Official Pub/Sub cross-project billing and quota attribution when a service account in project C publishes to a topic in project A and unary-pulls from a subscription in project B without a quota override | Directly determines which project bears quota vs bill for publish and pull | CLOSED | E-01, E-02 |
| U-4 | Official Pub/Sub PublishRequest quota accounting rule (per-request minimum size / rounding) for 1 request with 15 x 110B messages vs 15 individual requests of 110B | Directly determines quota consumption comparison | CLOSED | E-02 |

## Questions for the human (maximum 3)

None.

## Already decided

Regular Google Cloud Pub/Sub (not Lite); exclude storage and data-transfer dollar costs; cite official docs.
