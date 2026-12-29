# H01 — Regular Google Cloud Pub/Sub accounting

USD estimates for the stated calendar month, assuming the supplied throughput values are already metered except for the additional filtered-message bytes.

## Throughput fees

| SKU | Calculation | Charge |
|---|---|---:|
| Message Delivery Basic | (512 + 256 + 5 − 10) GiB × $40 / 1,024 GiB | $29.8046875 (≈ $29.80) |
| BigQuery subscription | 20 GiB × $50 / 1,024 GiB | $0.9765625 (≈ $0.98) |

Basic combines the ordinary publish and ordinary subscription throughput plus the filtered subscription bytes for this billing account. Its 10 GiB allowance is once per calendar month per billing account, not once per operation. BigQuery subscription throughput is a separate $50/TiB charge with no 10 GiB free allowance; writing to BigQuery this way does not add a separate ingestion charge, although other BigQuery charges can apply. Sources: [Throughput costs](https://cloud.google.com/pubsub/pricing#throughput-costs) and [Throughput costs for BigQuery subscriptions](https://cloud.google.com/pubsub/pricing#throughput-costs-for-bigquery-subscriptions), E-01.

**Filtering.** Pub/Sub automatically acknowledges nonmatching messages rather than delivering them, but the subscription still incurs delivery throughput fees on their actual complete size. The normal minimum is 1,000 bytes **per request**, but that minimum does not apply to filtered automatically acknowledged messages. The stated 5 GiB therefore needs no per-message uplift; do not count those bytes as delivered traffic again. Complete message size includes encoded body, attribute keys/values, 20-byte timestamp, message ID and additional optional fields. There is no data-transfer charge for these excluded messages. Sources: [Message volume calculation](https://cloud.google.com/pubsub/pricing#message-volume-calculation), [Filtered messages costs](https://cloud.google.com/pubsub/pricing#filtered-message-costs), E-01; [Filter messages from a subscription](https://docs.cloud.google.com/pubsub/docs/subscription-message-filter), introduction, E-03.

Ordinary ingress to Pub/Sub is free (the originating service may still charge for egress); Pub/Sub charges no zone transfer fee. Internet delivery and inter-region crossings may incur transfer costs, including egress to Google products; cross-region delivery can be charged separately for each subscriber. Export subscriptions writing to multi-/dual-region destinations have specific destination-coverage and optimized-routing conditions. No transfer dollar charge is calculated because it is excluded and routes are unspecified. Source: [Data transfer costs](https://cloud.google.com/pubsub/pricing#data-transfer-costs), E-01.

## Independent retention scenario

- Age 0 through 4 days: topic owner pays for four days of topic storage; subscription owner pays no additional fee, because the message is retained by the topic.
- Age 4 through 6 days: the topic retention has elapsed, so subscription owner pays for two days of unacknowledged backlog storage. The backlog is already older than one day, so there is no new 24-hour grace period at day 4.
- At acknowledgement on day 6, the unacknowledged retention ends. No storage dollar costs calculated; acknowledged retention wasn't specified.

Source: [Storage costs](https://cloud.google.com/pubsub/pricing#storage-costs), E-01, especially its exact four-day topic / seven-day subscription example and no duplicate charge rule.

## Cross-project attribution

| Operation | Quota project | Fee billed to |
|---|---|---|
| Publish to topic in A | C | A |
| Unary pulls from subscription in B | C | B |

Without override, quota follows the request credentials (C); push subscriptions are the special exception, not this unary-pull case. A quota override can change quota attribution, not billing ownership. Billing follows the resource's project. Sources: [Quota usage attribution](https://docs.cloud.google.com/pubsub/quotas#quota_usage_attribution), E-02; [Cross-project Pub/Sub billing](https://cloud.google.com/pubsub/pricing#cross-project-billing), E-01.

## Separate quota sizing example

Quota uses decimal kB (1,000 bytes) and rounds each request upward to whole kB, minimum 1 kB.

- Batched PublishRequest: 15 × 110 = 1,650 bytes → ceil(1,650/1,000) = **2 kB**.
- 15 individual requests: 15 × ceil(110/1,000) = **15 kB**.
- Batching saves 13 kB of publisher quota in this example; the individual requests use 7.5× as much.

Sources: [Throughput quota units](https://docs.cloud.google.com/pubsub/quotas#throughput_quota_units) and [Quota mismatches](https://docs.cloud.google.com/pubsub/quotas#quota_mismatches), E-02.

Evidence captured 2026-12-29. The quota and filter captures were marked partial because Firecrawl followed redirects to the official docs.cloud.google.com URLs; the relevant sections are present, but no independent corroboration was obtained. No missing material rule identified. Prices can change. Gate PASS with six warnings, not an independent correctness guarantee.
