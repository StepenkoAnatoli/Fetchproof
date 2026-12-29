## Estimated February 2027 Cloudflare R2 Standard bill: **$7.86 USD**

Cloudflare announced on December 8, 2026 that Standard storage increases from $0.015 to $0.0185/GB-month on January 1, 2027 for new subscriptions, but existing pay-as-you-go subscriptions retain $0.015 until March 15, 2027. Since this subscription began December 1, 2026, the lower rate applies in February (assuming uninterrupted subscription). [Official changelog, What is changing](https://developers.cloudflare.com/changelog/post/2026-12-08-r2-pricing-update/).

Monthly included usage and rates are from [Official R2 pricing, R2 pricing and Free tier](https://developers.cloudflare.com/r2/pricing/#r2-pricing). Operations are rounded up to the next million: the same page's “Billable unit rounding” sidebar explicitly uses the example of 1,000,001 operations being billed as 2 million. It appears in the captured source HTML, although the collector's converted markdown omits it.

| Item | Calculation after rounding and monthly allowances | Cost |
|---|---|---:|
| Standard storage | (210 − 10) GB-month × $0.015 | $3.00 |
| Class A operations | (ceil(1,000,001/1,000,000) − 1) × $4.50 | $4.50 |
| Class B operations | (11 − 10) million × $0.36/million | $0.36 |
| Internet egress | 500 GB × $0 | $0.00 |
| **Total** | | **$7.86** |

This is the specified usage subtotal using rates published on December 29, 2026, not a guaranteed future invoice. It assumes the listed usage is the full relevant monthly account usage and does not include other services or applicable taxes. See [Cloudflare Billing policy](https://developers.cloudflare.com/billing/understand/billing-policy/).
