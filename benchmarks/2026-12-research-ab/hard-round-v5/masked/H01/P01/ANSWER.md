# H01: Google Cloud Pub/Sub Accounting

## 1. Monthly Throughput Fee Estimates (Basic vs. BigQuery)

### Message Delivery Basic Throughput
- **Pricing & free tier**: Every calendar month, the first **10 GiB** of throughput under the **Message Delivery Basic** SKU per billing account is free; additional throughput is billed at **$40 per TiB** in all Google Cloud regions, where **1 TiB = 2^40 bytes = 1,024 GiB** ([`https://cloud.google.com/pubsub/pricing#throughput-costs`](https://cloud.google.com/pubsub/pricing#throughput-costs), section *Throughput costs*; and [`https://cloud.google.com/pubsub/pricing`](https://cloud.google.com/pubsub/pricing), section *Paying in currency other than USD*).
- **Included volume**:
  - Ordinary metered publish throughput: **512 GiB**
  - Ordinary metered delivered subscription throughput: **256 GiB**
  - Filtered-out messages (ordinary subscription filter): **5 GiB** (still billed for throughput at actual complete message bytes; see Section 2 below) ([`https://cloud.google.com/pubsub/pricing#filtered-message-costs`](https://cloud.google.com/pubsub/pricing#filtered-message-costs), section *Filtered messages costs*).
  - **Total Basic throughput** = `512 + 256 + 5 = 773 GiB`.
  - **Less monthly free tier** (one billing account, no other Pub/Sub usage): `773 - 10 = 763 GiB` billable.
- **Estimated Basic throughput fee**:
  `(763 / 1024) TiB × $40/TiB = $29.8046875` ≈ **$29.80 USD**.

### BigQuery Subscription Throughput
- **Pricing & free tier**: BigQuery subscriptions cost **$50 per TiB** in all Google Cloud regions for reading (subscribe throughput) from a subscription and writing to BigQuery, and **the first 10 GiB of BigQuery subscription throughput is not free** ([`https://cloud.google.com/pubsub/pricing#throughput-costs`](https://cloud.google.com/pubsub/pricing#throughput-costs), section *Throughput costs for BigQuery subscriptions*).
- **Estimated BigQuery throughput fee** (20 GiB metered):
  `(20 / 1024) TiB × $50/TiB = $0.9765625` ≈ **$0.98 USD**.

*(Storage and data-transfer dollar costs are excluded per the prompt. Note: BigQuery storage/query fees are separate from Pub/Sub ingestion throughput, which has no additional BigQuery data ingestion charge.)*

---

## 2. Filtered-Message Sizing and Data-Transfer Treatment

- **Throughput billing & sizing**: Pub/Sub automatically acknowledges messages that do not match a subscription filter, and **you still incur throughput fees** for those messages. Crucially, **the 1,000-byte (1 KB) minimum does not apply to messages automatically acknowledged by Pub/Sub**; delivery fees are based on the actual number of bytes in those messages, independent of each message being under 1,000 bytes ([`https://cloud.google.com/pubsub/pricing#filtered-message-costs`](https://cloud.google.com/pubsub/pricing#filtered-message-costs), section *Filtered messages costs*). Therefore, the 5 GiB of filtered-out messages (<1,000 bytes each) adds exactly **5 GiB** to Basic throughput, with no 1,000-byte-per-message inflation.
- **Data-transfer treatment**: **There are no data transfer fees for filtered messages** ([`https://cloud.google.com/pubsub/pricing#filtered-message-costs`](https://cloud.google.com/pubsub/pricing#filtered-message-costs), section *Filtered messages costs*).

---

## 3. Allocation of the First 6 Days of Retention Storage Charges

- **Applicable rules** (storage rate is **$0.27 per GiB-month**):
  1. When a topic is configured to retain messages, message storage fees are charged for storing all messages published to the topic up to the topic's configured message retention duration ([`https://cloud.google.com/pubsub/pricing#storage-costs`](https://cloud.google.com/pubsub/pricing#storage-costs), section *Storage costs*).
  2. When a subscription has a message retention duration over 1 day and has unacknowledged backlog older than 1 day, storage fees are charged for unacknowledged messages older than 1 day — **however, no additional charge is incurred for unacknowledged messages that are already retained by the subscription's topic** ([`https://cloud.google.com/pubsub/pricing#storage-costs`](https://cloud.google.com/pubsub/pricing#storage-costs), section *Storage costs*).
- **Allocation across days 0–6** (topic retention = 4 days; subscription unacked retention = 7 days; acknowledged at day 6):
  - **Days 0 to 4 (first 4 days)**: Charged to **topic message retention** (topic's project). **No** subscription storage charge is incurred during these 4 days because the message is already retained by the topic.
  - **Days 4 to 6 (remaining 2 days)**: Once topic retention expires at day 4, the message is unacknowledged and already older than 1 day, so **days 4–6 (2 days)** are charged to **subscription unacknowledged-message retention** (subscription's project).
  - **At day 6**: The message is acknowledged; assuming the subscription is not configured to retain acknowledged messages, storage charges stop.
  - **Total billed storage over the 6 days**: **4 days on the topic + 2 days on the subscription** (6 message-days total, with zero double-charging).

---

## 4. Cross-Project Quota and Billing Attribution (SA in C, Topic in A, Unary Pull from B)

| Operation | Project Bearing **Quota** | Project Bearing **Bill** | Primary Citation |
|---|---|---|---|
| **Publish** to topic in **A** (by SA in **C**, no quota override) | **Project C** | **Project A** | Quota: [`https://docs.cloud.google.com/pubsub/quotas#quota_usage_attribution`](https://docs.cloud.google.com/pubsub/quotas#quota_usage_attribution) (*Quota usage attribution*); Billing: [`https://cloud.google.com/pubsub/pricing#cross-project-billing`](https://cloud.google.com/pubsub/pricing#cross-project-billing) (*Cross-project Pub/Sub billing*) |
| **Unary Pull** from subscription in **B** (by SA in **C**, no quota override) | **Project C** | **Project B** | Quota: [`https://docs.cloud.google.com/pubsub/quotas#quota_usage_attribution`](https://docs.cloud.google.com/pubsub/quotas#quota_usage_attribution) (*Quota usage attribution*); Billing: [`https://cloud.google.com/pubsub/pricing#cross-project-billing`](https://cloud.google.com/pubsub/pricing#cross-project-billing) (*Cross-project Pub/Sub billing*) |

- **Why**:
  - **Billing**: Pub/Sub fees are always billed to the project containing the requested resource — the topic's project (**A**) for publishing and the subscription's project (**B**) for subscribing.
  - **Quota**: Only *push subscriber throughput* quota is charged to the subscription's project. For **all other quotas** (including publish and unary pull), without a quota override, quota usage is charged to the project associated with the credentials making the request (**Project C**).

---

## 5. Quota Test: 1 Batched `PublishRequest` (15 × 110 B) vs. 15 Individual Requests

- **Rule**: Throughput quota usage is measured in **1 kB units**, where **1 kB = 1,000 bytes** (decimal), computed per request as `max(1 kB, ceil(user_data_bytes / 1000))` ([`https://docs.cloud.google.com/pubsub/quotas#throughput_quota_units`](https://docs.cloud.google.com/pubsub/quotas#throughput_quota_units), section *Throughput quota units*).
- **Single batched `PublishRequest` (15 messages × 110 bytes)**:
  - Total accounted size = `15 × 110 = 1,650 bytes`.
  - Quota usage = `max(1 kB, ceil(1650 / 1000))` = **2 kB** (2,000 bytes / 2 quota units).
- **15 individual `PublishRequest`s (1 message × 110 bytes each)**:
  - Per request: `max(1 kB, ceil(110 / 1000))` = **1 kB** (1,000 bytes).
  - Total across 15 requests: `15 × 1 kB` = **15 kB** (15,000 bytes / 15 quota units).
- **Comparison**: Sending 15 individual requests consumes **15 kB** of throughput quota vs. **2 kB** for a single batched request — **7.5× more quota** (13 kB extra overhead) for the exact same 1,650 bytes of message data.

## Material Unknowns

- None for the questions asked. For Section 3, we assume the subscription does not enable *retain acknowledged messages* (since the prompt specifies subscription retention of *unacknowledged* messages for 7 days).
