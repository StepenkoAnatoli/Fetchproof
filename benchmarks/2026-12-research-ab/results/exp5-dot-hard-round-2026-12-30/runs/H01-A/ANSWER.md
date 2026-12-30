# H01 — Pub/Sub accounting

## Monthly throughput fees (USD)

| SKU | Calculation | Estimated fee |
|---|---|---:|
| Message Delivery Basic | (512 + 256 + 5 − 10) GiB × $40 / 1,024 GiB | $29.80 |
| BigQuery subscription | 20 GiB × $50 / 1,024 GiB | $0.98 |

Basic totals 773 GiB before the single billing-account monthly 10 GiB free allowance, leaving 763 GiB billable ($29.8046875). BigQuery throughput has no free 10 GiB allowance ($0.9765625), and its $50/TiB includes reading from the subscription and writing into BigQuery without an additional BigQuery ingestion fee. BigQuery storage/extraction and Pub/Sub storage/data-transfer charges are excluded. [Google Cloud, Pub/Sub pricing — Throughput costs](https://cloud.google.com/pubsub/pricing#throughput-costs), [Throughput costs for BigQuery subscriptions](https://cloud.google.com/pubsub/pricing#throughput-costs-for-bigquery-subscriptions).

**Filtering:** The ordinary subscription automatically acknowledges nonmatching messages. Their delivery throughput remains chargeable on actual complete message bytes, without the 1,000-byte minimum, so use the stated 5 GiB as-is. This exception applies to automatic acknowledgment, not the ordinary publishing minimum; a normal request's metered volume is subject to a minimum of 1 KB per request. No data-transfer fees for the filtered messages. [Google Cloud — Filtered messages costs](https://cloud.google.com/pubsub/pricing#filtered-message-costs), [Message volume calculation](https://cloud.google.com/pubsub/pricing#message-volume-calculation). Other traffic may have data-transfer costs; exact charges cannot be established without regions, endpoints, storage routing and destinations. [Data transfer costs](https://cloud.google.com/pubsub/pricing#egress-costs).

## Retention costs for the six unacknowledged days

- Age 0–4 days: topic owner pays four days of topic storage; subscription owner pays nothing for the same bytes.
- Age 4–6 days: subscription owner pays two additional days of unacknowledged-message storage; topic owner no longer retains the message. Acknowledgment at day 6 ends the specified unacknowledged interval; no assumption of acknowledged-message retention is necessary.

There is no double charging of topic-retained unacknowledged messages. The ordinary subscription's 1-day backlog threshold is already exceeded at day 4; it does not restart when topic retention expires. Storage rate is $0.27/GiB-month; message size and applicable month/duration are not supplied, so allocate time rather than invent a dollar value. [Google Cloud — Storage costs](https://cloud.google.com/pubsub/pricing#storage-costs), specifically its four-day topic/seven-day subscription example.

## Cross-project attribution

| Operation (credentials from C) | Throughput quota project | Billed project |
|---|---|---|
| Publish to topic in A | C (`regionalpublisher`) | A |
| Unary Pull from subscription in B | C (`regionalsubscriber`) | B |

Quotas follow credentials absent an override for these operations; push subscriber throughput is a different case and follows the subscription project. Pub/Sub fees follow the requested resource, not the credential's project. [Google Cloud — Quota usage attribution](https://docs.cloud.google.com/pubsub/quotas#quota_usage_attribution), [Pub/Sub quotas](https://docs.cloud.google.com/pubsub/quotas#quotas), [Cross-project Pub/Sub billing](https://cloud.google.com/pubsub/pricing#cross-project-billing).

## Separate publisher quota test

Quota uses decimal 1 kB = 1,000 bytes, rounded upward per request (minimum 1 kB), not GiB/TiB billing units. With the stated complete quota-accounted message sizes:

- One request: 15 × 110 = 1,650 bytes → 2 kB (2,000 quota bytes).
- Fifteen requests: 15 × 1 kB → 15 kB (15,000 quota bytes).
- The individual-request case consumes 7.5× the quota; batching saves 13 kB. These are quota units, not a fee calculation.

[Google Cloud — Throughput quota units](https://docs.cloud.google.com/pubsub/quotas#throughput_quota_units), [Quota mismatches](https://docs.cloud.google.com/pubsub/quotas#quota_mismatches).
