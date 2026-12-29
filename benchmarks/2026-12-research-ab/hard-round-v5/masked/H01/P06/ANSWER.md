# H01: Google Cloud Pub/Sub Accounting & Quota Analysis

## 1. Monthly Basic and BigQuery Throughput Fees (Excluding Storage & Data Transfer)

### Basic Throughput Fee (`Message Delivery Basic` SKU)
- **Rates & free tier**: Regular Pub/Sub charges **`$40 per TiB`** (`1 TiB = 1,024 GiB`) for `Message Delivery Basic` throughput, with the **first `10 GiB` per calendar month per billing account free**.
  - Source: [Pub/Sub Pricing — Throughput costs](https://cloud.google.com/pubsub/pricing#throughput_costs).
- **Filtered-message sizing & data-transfer treatment**:
  - **Sizing**: Messages rejected by a subscription filter are automatically acknowledged by Pub/Sub and **still incur Basic throughput fees**, **but the 1,000-byte minimum does NOT apply** to auto-acknowledged filtered messages; they are billed on their exact complete message bytes (**`5 GiB`**), regardless of each message being under 1,000 bytes.
  - **Data transfer**: **No data transfer (egress) fees** apply to filtered messages because they are not delivered to a subscriber.
  - Source: [Pub/Sub Pricing — Filtered messages costs](https://cloud.google.com/pubsub/pricing#filtered-message-costs); [Filter messages from a subscription](https://cloud.google.com/pubsub/docs/filtering).
- **Calculation**:
  - Total Basic throughput = `512 GiB` (publish) + `256 GiB` (delivered ordinary subscription) + `5 GiB` (filtered-out ordinary subscription messages) = **`773 GiB`**.
  - Minus `10 GiB` monthly free tier = **`763 GiB`** billable.
  - **Basic throughput fee** = `(763 / 1,024) × $40` = **`$29.8046875`** (≈ **`$29.80`**).

### BigQuery Subscription Throughput Fee
- **Rates & free tier**: BigQuery subscriptions cost **`$50 per TiB`** (`1 TiB = 1,024 GiB`) in all regions, and **the first `10 GiB` is NOT free**.
  - Source: [Pub/Sub Pricing — Throughput costs for BigQuery subscriptions](https://cloud.google.com/pubsub/pricing).
- **Calculation**:
  - Billable BigQuery subscription throughput = **`20 GiB`**.
  - **BigQuery throughput fee** = `(20 / 1,024) × $50` = **`$0.9765625`** (≈ **`$0.98`**).

## 2. Storage Charge Allocation Over the First 6 Days

Configuration: topic retains messages for **4 days**; subscription retains unacknowledged messages for **7 days**; message stays unacknowledged for **6 days** then is acknowledged.

- **Days 1–4 (first 4 days)**: Charged to the **topic** (topic message retention bills for storing all messages published to the topic for its 4-day retention duration). **No** subscription unacknowledged storage charge is incurred during days 1–4 because Pub/Sub does not double-charge subscriptions for unacknowledged messages already retained by the topic.
- **Days 5–6 (next 2 days)**: Charged to the **subscription** (unacknowledged messages older than 1 day that are no longer retained by the topic incur subscription unacknowledged storage charges until acknowledged at day 6).
- **Total allocation over the 6 days**: **4 days on the topic + 2 days on the subscription** (no overlap/double-billing; assuming `retain_acked_messages` is not enabled, subscription storage ends upon acknowledgment at day 6).
  - Source: [Pub/Sub Pricing — Storage costs](https://cloud.google.com/pubsub/pricing#storage_costs) (*"Consider a topic with message retention duration set to 4 days and an attached subscription with message retention duration set to the default of 7 days. Subscription owners are not charged storage fees for unacknowledged messages retained for less than 4 days of publishing, since those messages are already retained by the topic."*).

## 3. Cross-Project Billing & Quota Attribution (SA in C, Topic in A, Subscription in B, No Quota Override)

| Operation | Project Billed | Project Charged Quota |
|---|---|---|
| **Publish** (SA in C → topic in A) | **Project A** (project containing the topic) | **Project C** (project of the service account credentials) |
| **Unary Pull** (SA in C → subscription in B) | **Project B** (project containing the subscription) | **Project C** (project of the service account credentials) |

- **Billing rule**: *"If you use Pub/Sub across projects, Pub/Sub fees are billed to the project that contains the requested resource: The project that is billed for publishing is the project that contains the topic. The project that is billed for subscribing is the project that contains the subscription."*
  - Source: [Pub/Sub Pricing — Cross-project Pub/Sub billing](https://cloud.google.com/pubsub/pricing#cross-project-billing).
- **Quota rule**: Only **push** subscriber throughput charges quota to the project containing the subscription; **for all other quotas** (including publish and unary pull), quota usage is charged against the project associated with the request's credentials (Project C) unless overridden via `X-Goog-User-Project`.
  - Source: [Pub/Sub Quotas and Limits — Quota usage attribution](https://cloud.google.com/pubsub/quotas#quota_usage_attribution).

## 4. PublishRequest Quota Test: 1 Batched Request (15 × 110 B) vs. 15 Individual Requests (110 B Each)

Pub/Sub measures throughput quota usage in **`1 kB` (`1,000-byte`) units per request**, using `max(1 kB, ceil(total_request_bytes / 1,000))`, with no additional per-message quota charge inside a batched `PublishRequest`.

- **Single batched `PublishRequest` (15 messages × 110 bytes = `1,650 bytes`)**:
  - `max(1 kB, ceil(1,650 / 1,000))` = **`2 kB`** (**`2,000 bytes`**).
- **15 individual `PublishRequest`s (110 bytes each)**:
  - Each request: `max(1 kB, ceil(110 / 1,000))` = `1 kB` (`1,000 bytes`).
  - Total across 15 requests: `15 × 1 kB` = **`15 kB`** (**`15,000 bytes`**).
- **Comparison**: 15 individual requests consume **`15 kB` (15,000 bytes)** vs. **`2 kB` (2,000 bytes)** for the single batched request — **7.5× more publisher throughput quota** (**`+13 kB`** / `+13,000 bytes`).
  - Source: [Pub/Sub Quotas and Limits — Pub/Sub quotas, Throughput quota units, & Quota mismatches](https://cloud.google.com/pubsub/quotas#throughput_quota_units).

## Material Unknowns

None. All pricing rates, free-tier rules, filtered-message sizing/egress rules, storage overlap rules, cross-project attribution rules, and quota rounding formulas are explicitly documented in official Google Cloud Pub/Sub documentation.
