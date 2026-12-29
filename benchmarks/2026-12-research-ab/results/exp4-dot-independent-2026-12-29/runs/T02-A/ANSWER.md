# February 2027 Cloudflare R2 Standard estimate

**Budget $7.86 USD for the stated R2 usage**, before any applicable taxes or other unlisted charges.

Cloudflare announced on December 8, 2026 that existing pay-as-you-go subscriptions started before January 1, 2027 retain the $0.015/GB-month Standard storage rate until March 15, 2027. Because your subscription began December 1, 2026, February uses $0.015 rather than the new $0.0185 rate, assuming the subscription remained active without re-subscription. See the official [pricing changelog — What is changing](https://developers.cloudflare.com/changelog/post/2026-12-08-r2-pricing-update/#what-is-changing) and [R2 Pricing — R2 pricing](https://developers.cloudflare.com/r2/pricing/#r2-pricing).

Assuming the given usage is the account’s total Standard usage for the relevant monthly billing period and its monthly free allowance is available:

| Charge | Calculation | Cost |
|---|---|---:|
| Storage | (210 − 10) GB-month × $0.015 | $3.00 |
| Class A | ceil((1,000,001 − 1,000,000) / 1,000,000) × $4.50 = 1 paid million | $4.50 |
| Class B | (11,000,000 − 10,000,000) / 1,000,000 × $0.36 = 1 paid million | $0.36 |
| Internet egress | 500 GB × $0 | $0.00 |
| **Total** | **$3.00 + $4.50 + $0.36** | **$7.86** |

Sources for storage and operations: official [R2 pricing — rate table and billable unit rounding](https://developers.cloudflare.com/r2/pricing/#r2-pricing) and [Free tier](https://developers.cloudflare.com/r2/pricing/#free-tier). The single extra Class A request requires a full billable million-request unit. Standard data retrieval has no separate processing charge per the [R2 pricing table](https://developers.cloudflare.com/r2/pricing/#r2-pricing). Direct R2 internet egress remains free; separate metered services may charge independently ([Footnotes, item 1](https://developers.cloudflare.com/r2/pricing/#footnotes)).

Limitations: the official pricing page retrieved reports an update date of December 15, 2026, and the dated changelog is December 8, 2026. These provide pre-cutoff published support for the estimate, but I cannot independently establish an archived snapshot of the precise December 29 page text. The February invoice is necessarily an estimate; the stated quantities do not establish taxes, additional account usage, bucket counts, premium bandwidth options, or charges for other services. The official pricing page documents a separate bucket-count charge and bandwidth options ([R2 pricing](https://developers.cloudflare.com/r2/pricing/#r2-pricing), [Bandwidth](https://developers.cloudflare.com/r2/pricing/#bandwidth)); none are included in the usage supplied.
