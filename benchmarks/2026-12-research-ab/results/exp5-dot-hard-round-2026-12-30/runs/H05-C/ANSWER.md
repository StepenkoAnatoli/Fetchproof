# H05 — Cross-provider amounts

Implementation: `amounts.py`, exporting `encode(provider, operation, currency, amount)`. Run the independent local tests with `python -m unittest -v test_amounts.py`. No provider calls or third-party libraries.

The amount is converted by multiplying the exact decimal-string rational by the provider-specific wire scale, rejecting nonzero remainder or required divisibility violations. Fractional trailing zeros are allowed if the numeric value itself is representable.

| Currency | Stripe charge: multiplier | Stripe manual payout: multiplier | Adyen Checkout payment: multiplier |
|---|---:|---:|---:|
| USD | 100 | — | 100 |
| JPY | 1 | — | 1 |
| CLP | 1 | — | 100 |
| CVE | 100 | — | 1 |
| IDR | 100 | — | 1 |
| ISK | 100 (whole ISK only) | — | 100 |
| UGX | 100 (whole UGX only) | — | 1 |
| HUF | 100 | 100 (whole HUF only) | 100 |
| TWD | 100 | 100 (whole TWD only) | 100 |
| BHD | — | — | 1000 |

**Stripe charge:** [Supported currencies — Specify amounts in API requests](https://docs.stripe.com/currencies#minor-units) and [Zero-decimal currencies](https://docs.stripe.com/currencies#zero-decimal) establish the ordinary minor-unit rule, including CLP and JPY at scale 1 and USD/CVE/IDR at 100 (CVE and IDR are ordinary two-decimal currencies in the Supported presentment currencies list). [Special cases](https://docs.stripe.com/currencies#special-cases) overrides the general zero-decimal UGX listing: ISK/UGX require two-place wire representation with no fractional underlying currency. The same section permits two-place HUF/TWD charges and requires manual payouts in those currencies to be divisible by 100 wire units, not merely rounded to whole units. E.g., HUF 10.45 charge is 1045; payout raises ValueError; payout 10 is 1000. The UGX automatic invoice rounding described there does not apply to the ordinary online card charge and is explicitly out of scope. [Receive payouts from Stripe — Manual payouts](https://docs.stripe.com/payouts#manual-payouts) identifies manual payout creation separately.

**Adyen:** [Currency codes and minor units — Currency codes and Minor units; Different number of decimals](https://docs.adyen.com/development-resources/currency-codes) supplies every Adyen column and states that the table controls over ISO for CLP/CVE/IDR/ISK. Terminal API has a different convention and is excluded. [Advanced flow integration guide — Make a payment](https://docs.adyen.com/checkout/api-integration) confirms the Checkout payment amount object uses minor-unit value. Consequently ISK 1.23 is representable with Adyen (123) but not with the scoped Stripe charge, and BHD 1.234 is 1234 for Adyen.

The contract closes each scoped rule using primary provider documentation. The gate passed but warned about single-provider corroboration; the Adyen guide capture was partial, and the needed payment section was present. No unresolved scoped amount rule remained in the captured documents. This is a point-in-time implementation; no live corridor/acceptance tests were run. Transaction min/max, FX, taxes, balances, invoices and other operations are not considered, as requested.
