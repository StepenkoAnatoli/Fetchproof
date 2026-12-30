# H01: Google Cloud Pub/Sub Accounting, Storage, Cross-Project Attribution & Quota Analysis

## 1. Monthly Throughput Fees (Basic vs. BigQuery) & Filtered-Message Treatment

Source: [Pub/Sub pricing — Throughput costs, Throughput costs for BigQuery subscriptions, Filtered messages costs](https://cloud.google.com/pubsub/pricing#throughput-costs).

### Filtered-Message Sizing & Data-Transfer Treatment
- **Throughput billing & sizing**: Pub/Sub automatically acknowledges messages rejected by a subscription filter, and **throughput fees still apply** under the Message Delivery Basic SKU. Crucially, **the 1,000-byte per-request minimum does NOT apply** to messages automatically acknowledged by Pub/Sub due to a filter — fees are based on the exact byte volume of those messages regardless of how small each message is. Therefore, the 5 GiB of sub-1,000-byte filtered-out messages counts as **exact 5 GiB** (not inflated to 1 KB per message).
- **Data transfer**: **No data transfer fees** are charged for filtered-out messages.
  - Source: [Pub/Sub pricing — Filtered messages costs](https://cloud.google.com/pubsub/pricing#filtered-message-costs).

### Basic Throughput Fee (Message Delivery Basic SKU)
- **Rate & free tier**: First **10 GiB/calendar month** per billing account is **free**; excess is **$40 per TiB** (`1 TiB = 1,024 GiB`) in all regions.
- **Total Basic throughput**: `512 GiB` (publish) + `256 GiB` (ordinary subscription delivery) + `5 GiB` (filtered-out messages) = **`773 GiB`**.
- **Billable Basic throughput**: `773 GiB - 10 GiB` = **`763 GiB`** = `763 / 1,024 TiB` (`0.7451171875 TiB`).
- **Basic throughput fee**: `(763 / 1,024) × $40` = **`$29.8046875`** (**≈ `$29.80`**).

### BigQuery Subscription Throughput Fee
- **Rate & free tier**: **$50 per TiB** in all regions; **"The first 10 GiB of BigQuery subscription throughput is not free."** (No additional BigQuery data ingestion charge, though BigQuery storage/extraction charges apply separately.)
- **Billable BigQuery throughput**: **`20 GiB`** = `20 / 1,024 TiB` (`0.01953125 TiB`).
- **BigQuery throughput fee**: `(20 / 1,024) × $50` = **`$0.9765625`** (**≈ `$0.98`**).

*(Combined estimated throughput fees excluding storage and data transfer: `$29.8046875 + $0.9765625 = $30.78125` ≈ `$30.78`.)*

## 2. Storage Charge Allocation (First 6 Days)

Scenario: Topic message retention = **4 days**; subscription unacknowledged message retention = **7 days**; message stays unacknowledged for **6 days**, then is acknowledged.

- **Days 1–4 (first 4 days)**: Charged to **topic message retention storage** (at `$0.27/GiB-month`). **No subscription unacknowledged-message storage charge** is incurred during these 4 days, because Pub/Sub does not double-charge subscriptions for unacknowledged messages already retained by the topic.
- **Days 5–6 (next 2 days)**: Charged to **subscription unacknowledged message storage** (at `$0.27/GiB-month`), because topic retention has expired after day 4 and the unacknowledged message is older than 1 day until acknowledgement at day 6.
- *(After acknowledgement at day 6, no further subscription storage applies unless acknowledged-message retention is enabled.)*
- Source: [Pub/Sub pricing — Storage costs](https://cloud.google.com/pubsub/pricing#storage-costs) (explicitly documents the 4-day topic / 7-day subscription example).

## 3. Cross-Project Quota and Billing Attribution

Scenario: Service account in **Project C** publishes to a topic in **Project A** and performs **unary pulls** from a subscription in **Project B**, with no `X-Goog-User-Project` quota override.

| Operation | Quota-Bearing Project | Billed Project |
|---|---|---|
| Publish (SA in C → topic in A) | **Project C** (credentials' project) | **Project A** (topic's project) |
| Unary Pull (SA in C → subscription in B) | **Project C** (credentials' project) | **Project B** (subscription's project) |

- **Why**:
  - **Billing**: Pub/Sub always bills the project containing the requested resource — the topic's project (**A**) for publishing and the subscription's project (**B**) for subscribing.
    - Source: [Pub/Sub pricing — Cross-project Pub/Sub billing](https://cloud.google.com/pubsub/pricing#cross-project-billing).
  - **Quota**: Only *push* subscriber throughput is charged against the subscription's project; for **all other quotas** (including publisher throughput and unary pull subscriber throughput), quota is charged against the project associated with the request credentials (**Project C**) unless overridden via `X-Goog-User-Project`.
    - Source: [Pub/Sub quotas and limits — Quota usage attribution](https://cloud.google.com/pubsub/quotas#quota_usage_attribution).

## 4. Quota Comparison: Batched vs. Individual `PublishRequest`s

Source: [Pub/Sub quotas and limits — Throughput quota units & Quota mismatches](https://cloud.google.com/pubsub/quotas#throughput_quota_units).

Throughput quota is measured in **1 kB units (1 kB = 1,000 bytes)** per request using `max(1 kB, ceil(request_bytes / 1000))`:

- **Single `PublishRequest` with 15 messages × 110 bytes**:
  - Total quota-accounted size = `15 × 110 = 1,650 bytes`.
  - Quota charged = `max(1 kB, ceil(1,650 / 1,000))` = **`2 kB`** (`2,000 bytes`, 2 quota units).
- **15 individual `PublishRequest`s of 110 bytes each**:
  - Per request = `max(1 kB, ceil(110 / 1,000))` = `1 kB` (`1,000 bytes`).
  - Total across 15 requests = `15 × 1 kB` = **`15 kB`** (`15,000 bytes`, 15 quota units).
- **Comparison**: Sending 15 separate requests consumes **15 kB** vs. **2 kB** batched — **7.5×** the publisher throughput quota (**13 kB** more).

## 5. Material Unknowns

- None for the scoped fee, storage-allocation, cross-project attribution, and quota-unit rules. Data-transfer charges for non-filtered traffic depend on actual publisher/storage/subscriber regions and are excluded per the prompt.
