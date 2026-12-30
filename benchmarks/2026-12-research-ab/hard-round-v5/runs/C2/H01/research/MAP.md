# MAP - topic decomposition

## Topic

Google Cloud Pub/Sub pricing (Basic & BigQuery throughput, free tier, filtered messages, storage retention) and quotas (cross-project billing/quota, PublishRequest minimum size)

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public official Google Cloud Pub/Sub pricing and quotas docs | DISMISSED | Documentation-based accounting analysis |
| D-2 | Auth and credentials | Cross-project service account (project C) publishing to A and pulling from B without quota override | COVERED | U-3 |
| D-3 | Rate limits and quotas | Cross-project quota attribution and PublishRequest quota accounting (15x110B batched vs 15 individual requests) | COVERED | U-3, U-4 |
| D-4 | ToS, licensing, legality of the intended use | Public GCP docs | DISMISSED | Analysis-only task |
| D-5 | Data schema and its stability | Message throughput sizing (1,000-byte minimum) and filter rejection billing | COVERED | U-1 |
| D-6 | Freshness and staleness | Current regular Pub/Sub pricing rates and free tier | COVERED | U-1, U-2 |
| D-7 | Cost at expected volume | Basic throughput fee, BigQuery subscription throughput fee, free tier, filtered message sizing/data-transfer, and 6-day topic vs subscription storage allocation | COVERED | U-1, U-2, U-3 |
| D-8 | Runtime and platform limits | Topic retention vs subscription unacked retention overlap | COVERED | U-2 |
| D-9 | Output obtainability | Official cloud.google.com/pubsub/pricing and /quotas docs; unknown message count for <1,000B filtered messages | COVERED | U-1, U-2, U-3, U-4 |

## Coverage notes (per dimension)

- D-2, D-3, D-5..D-9: Covered by U-1 through U-4.
- D-1, D-4: Dismissed for documentation-based pricing/quota analysis.
