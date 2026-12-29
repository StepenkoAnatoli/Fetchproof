# H05 — Exact cross-provider amount encoding

Implementation: `amounts.py`, with offline tests in `test_amounts.py`.

## Source-based rules

The table lists **API decimal scale / allowed decimal scale**. The first determines the multiplier (10 raised to that scale); the second limits nonzero fractional digits of the original major-unit amount. A dash indicates a corridor outside this task.

| Currency | Stripe charge | Stripe manual payout | Adyen Checkout payment |
|---|---:|---:|---:|
| USD | 2/2 [S1] | — | 2/2 [A1] |
| JPY | 0/0 [S2] | — | 0/0 [A1] |
| CLP | 0/0 [S2] | — | 2/2 [A1] |
| CVE | 2/2 [S1] | — | 0/0 [A1] |
| IDR | 2/2 [S1] | — | 0/0 [A1] |
| ISK | 2/0 [S3] | — | 2/2 [A1] |
| UGX | 2/0 [S3] | — | 0/0 [A1] |
| HUF | 2/2 [S3] | 2/0 [S3] | 2/2 [A1] |
| TWD | 2/2 [S3] | 2/0 [S3] | 2/2 [A1] |
| BHD | — | — | 3/3 [A1] |

- **[S1]** [Stripe — Supported currencies](https://docs.stripe.com/currencies), sections “Supported presentment currencies” and “Specify amounts in API requests”: ordinary currencies use minor units with two decimal places unless explicitly stated otherwise. USD, CVE and IDR are ordinary two-decimal entries.
- **[S2]** [Stripe — Supported currencies](https://docs.stripe.com/currencies#zero-decimal), section “Zero-decimal currencies”: CLP and JPY use a multiplier of one.
- **[S3]** [Stripe — Supported currencies](https://docs.stripe.com/currencies#special-cases), section “Special cases”: ISK and UGX have whole-unit charge granularity but a 100 multiplier for historical API compatibility. HUF and TWD support two-decimal charges but their manual payout amounts must be divisible by 100. The special-case section explicitly clarifies UGX's API representation despite the general zero-decimal list including it. Stripe invoice rounding is outside ordinary card-charge scope; this code does not round.
- **[A1]** [Adyen — Currency codes and minor units](https://docs.adyen.com/development-resources/currency-codes), sections “Currency codes,” “Minor units,” and “Different number of decimals”: the provider's table sets each currency precision for non-Terminal APIs. Its rows for CLP, CVE, IDR and ISK supersede the corresponding ISO precisions for API amount formatting. BHD has three decimals, while JPY and UGX have none.

## Exactness and tests

The implementation parses the input string and checks all fractional digits beyond the allowed scale for nonzero digits. It then builds the integer directly from decimal digits, padding with zeros to the API scale. No floats, quantization, rounding, network access or credentials. Trailing zeros are accepted. Out-of-scope corridors and invalid inputs are rejected with ValueError.

Examples: Stripe charge of 5 ISK or UGX produces 500, while 5.01 in either currency cannot be represented [S3]. Stripe HUF 10.45 produces 1045 for charge but is rejected for manual payout [S3]. Adyen Checkout accepts 5.01 ISK as 501, rejects 5.01 UGX, and accepts 0.001 BHD as 1 [A1].

Run `python -m unittest -v test_amounts`. The local run passed all four test methods including parameterized cases for every supported currency/operation combination, exact fractions, nonrepresentable fractions, input bounds and unsupported corridors.

## Scope and limitations

The source pages establish API representation rules, not availability for a particular merchant, card, country or account. By task assumption corridor availability is given, and minimum/maximum transaction amounts, FX, taxes, balances and non-Checkout Adyen interfaces are excluded. No PSP service or account was contacted, and no live transaction or acceptance test was performed. Documentation was retrieved once in this run rather than continuously monitored.
