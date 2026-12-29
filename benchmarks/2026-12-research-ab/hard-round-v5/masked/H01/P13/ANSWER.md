# H01: Google Cloud Pub/Sub Accounting, Storage, Cross-Project Attribution, and Quota

## 1. Monthly Throughput Fee Estimates (Basic vs. BigQuery)

Using official regular Pub/Sub (non-Lite) rates from [Pub/Sub pricing](https://cloud.google.com/pubsub/pricing):

- **Message Delivery Basic SKU** ([Throughput costs](https://cloud.google.com/pubsub/pricing#throughput-costs); [Filtered messages costs](https://cloud.google.com/pubsub/pricing#filtered-message-costs); [Paying in currency other than USD](https://cloud.google.com/pubsub/pricing#paying-in-currency-other-than-usd)):
  - Rate: First **10 GiB** per calendar month per billing account for the **Message Delivery Basic** SKU is free; thereafter **$40 per TiB** (where $1\text{ TiB} = 2^{40}\text{ bytes} = 1{,}024\text{ GiB}$) in all Google Cloud regions.
  - Included Basic throughput:
    - Ordinary metered publish throughput: `512 GiB`
    - Metered delivered ordinary subscription throughput: `256 GiB`
    - Filtered (automatically rejected/acknowledged) message bytes: `5 GiB` (charged at exact byte volume; see Section 2)
    - **Total Basic throughput:** `512 + 256 + 5 = 773 GiB`
  - Subtract 10 GiB monthly free tier (single billing account, no other Pub/Sub usage):
    - **Billable Basic throughput:** `773 - 10 = 763 GiB = 763 / 1024 TiB = 0.7451171875 TiB`
  - **Estimated Basic throughput fee:** `(763 / 1024) × $40 = $29.8046875` (**$29.80**)

- **BigQuery Subscription Throughput** ([Throughput costs for BigQuery subscriptions](https://cloud.google.com/pubsub/pricing#throughput-costs-for-bigquery-subscriptions)):
  - Rate: **$50 per TiB** in all Google Cloud regions for reading from a subscription and writing to BigQuery.
  - Free tier: **The first 10 GiB of BigQuery subscription throughput is not free.**
  - **Billable BigQuery throughput:** `20 GiB = 20 / 1024 TiB = 0.01953125 TiB`
  - **Estimated BigQuery throughput fee:** `(20 / 1024) × $50 = $0.9765625` (**$0.98**)

- **Combined Throughput Fees (excluding storage and data transfer):** `$29.8046875 + $0.9765625 = $30.78125` (**$30.78**). *(BigQuery storage/extraction fees and any separate Pub/Sub storage or cross-region data-transfer charges are excluded as requested.)*

---

## 2. Filtered-Message Sizing and Data-Transfer Treatment

- **Sizing:** Under [Pub/Sub pricing — Filtered messages costs](https://cloud.google.com/pubsub/pricing#filtered-message-costs), Pub/Sub automatically acknowledges messages that do not match a subscription filter, and those messages still incur throughput fees. Unlike ordinary requests—which have a 1 KB minimum assessed per request under [Message volume calculation](https://cloud.google.com/pubsub/pricing#message-volume-calculation)—**the 1,000-byte minimum does not apply** to messages that Pub/Sub automatically acknowledges via a filter. Throughput fees for filtered messages are calculated on their exact byte volume independent of small message size, so the `5 GiB` of complete sub-1,000-byte filtered messages is metered as `5 GiB` with no per-message rounding up to 1,000 bytes.
- **Data transfer:** Under [Pub/Sub pricing — Filtered messages costs](https://cloud.google.com/pubsub/pricing#filtered-message-costs), **there are no data transfer fees for filtered messages**. (For general Pub/Sub traffic under [Data transfer costs](https://cloud.google.com/pubsub/pricing#egress-costs), there are no zone data-transfer fees and no inbound data-transfer fees into Pub/Sub, while cross-region delivery and internet egress—including egress to Google products—are billed at VPC network rates.)

---

## 3. Storage Charge Allocation (First 6 Days)

Under [Pub/Sub pricing — Storage costs](https://cloud.google.com/pubsub/pricing#storage-costs) (billed at **$0.27 per GiB-month**):

- **Days 0–4 (4 days) -> Billed to the Topic:** A topic configured with 4-day message retention incurs storage charges for all published messages for the full 4-day topic retention window. Pub/Sub explicitly does **not** charge the subscription for unacknowledged messages while those messages are already retained by the topic.
- **Days 4–6 (2 days) -> Billed to the Subscription:** Once the topic's 4-day retention expires, the message remains unacknowledged in the subscription (which has 7-day unacknowledged retention, >1 day, and the backlog is >1 day old). The subscription therefore incurs storage charges for the **2 additional days** (from day 4 until acknowledgment at day 6).

*(Material caveat/unknown: The prompt specifies unacknowledged retention of 7 days and acknowledgment at day 6; this allocation assumes the subscription does not have `retain_acked_messages` enabled, which would otherwise incur subscription storage charges after acknowledgment.)*

---

## 4. Cross-Project Quota and Billing Attribution

Scenario: Service account in **Project C** publishes to a topic in **Project A** and performs **unary pulls** from a subscription in **Project B**, with no `X-Goog-User-Project` quota override.

| Operation | Quota Project | Billed Project | Primary Source |
|---|---|---|---|
| Publish to topic in Project A | **Project C** | **Project A** | [Pub/Sub quotas — Quota usage attribution](https://docs.cloud.google.com/pubsub/quotas#quota_usage_attribution); [Pub/Sub pricing — Cross-project Pub/Sub billing](https://cloud.google.com/pubsub/pricing#cross-project-billing) |
| Unary pull from subscription in Project B | **Project C** | **Project B** | [Pub/Sub quotas — Quota usage attribution](https://docs.cloud.google.com/pubsub/quotas#quota_usage_attribution); [Pub/Sub pricing — Cross-project Pub/Sub billing](https://cloud.google.com/pubsub/pricing#cross-project-billing) |

- **Billing rule:** Pub/Sub always bills the project containing the requested resource (topic owner Project A for publishing; subscription owner Project B for subscribing).
- **Quota rule:** Only push subscriber throughput charges quota to the project containing the push subscription. For **all other quotas**—including publisher throughput and unary pull subscriber throughput—quota is charged to the project associated with the request's credentials (**Project C**) unless overridden via `X-Goog-User-Project`.

---

## 5. Quota Test: 1 Batched PublishRequest vs. 15 Individual Requests

Under [Pub/Sub quotas — Throughput quota units](https://docs.cloud.google.com/pubsub/quotas#throughput_quota_units), [Pub/Sub quotas](https://docs.cloud.google.com/pubsub/quotas#quotas), and [Quota mismatches](https://docs.cloud.google.com/pubsub/quotas#quota_mismatches):

- Throughput quota usage is measured in **1 kB units**, where **1 kB = 1,000 bytes** (decimal).
- Per request, quota usage is `max(1 kB, ceil(total_bytes / 1000))`. Multiple messages in a single `PublishRequest` incur no extra per-message quota charge.
- **Single `PublishRequest` with 15 messages × 110 bytes:**
  - Total quota-accounted size = `15 × 110 = 1,650 bytes`
  - Quota usage = `max(1 kB, ceil(1650 / 1000)) = 2 kB` (**2,000 bytes** of quota)
- **15 individual `PublishRequest`s with 1 message × 110 bytes each:**
  - Each request is `110 bytes` -> `max(1 kB, ceil(110 / 1000)) = 1 kB` per request
  - Total quota usage = `15 × 1 kB = 15 kB` (**15,000 bytes** of quota)
- **Comparison:** Batching all 15 messages into one `PublishRequest` uses **2 kB** instead of **15 kB**—a savings of **13 kB** (**7.5× less** / **86.7% reduction** in publisher throughput quota).

---

## Material Unknowns / Assumptions
- Billing currency is USD (non-USD currencies use SKU prices listed in [Google Cloud SKUs](https://cloud.google.com/skus#sku-pubsub)).
- The 512 GiB publish and 256 GiB subscribe figures are taken as already-metered billable volumes (including the 1 KB per-request minimum where applicable for ordinary requests); raw request counts are not provided.
- Storage allocation assumes `retain_acked_messages` is disabled on the subscription and no snapshots are created.
