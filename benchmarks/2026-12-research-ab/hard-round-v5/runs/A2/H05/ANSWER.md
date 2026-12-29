# H05: Cross-Provider API Amount Encoding (`amounts.py`)

Implemented in `amounts.py` (exporting `encode(provider, operation, currency, amount)`) using Python 3.13 standard library only (`decimal.Decimal`, `re`), with offline unit tests in `test_amounts.py` (all 6 test methods pass under `python3.13 -m unittest`).

## 1. Stripe Rules (`provider='stripe'`)

Source: [Stripe Supported Currencies](https://docs.stripe.com/currencies) — sections **Specify amounts in API requests**, **Zero-decimal currencies**, and **Special cases**.

- **Standard two-decimal currencies (`charge`)**: `USD`, `CVE`, `IDR`, `HUF`, `TWD`
  - Represent amounts in minor units (`amount * 100`). Exact up to 2 fractional digits; more precision raises `ValueError`.
  - Note: Stripe explicitly allows two-decimal charges for `HUF` and `TWD` ("even though you can charge two-decimal amounts") and lists `CVE` and `IDR` as standard two-decimal presentment currencies.
- **Zero-decimal currencies (`charge`)**: `JPY`, `CLP`
  - Amount equals major units (`amount * 1`); any non-zero fractional part raises `ValueError`.
- **Backward-compatible zero-decimal special cases (`charge`)**: `ISK`, `UGX`
  - Both transitioned to zero-decimal currencies, but Stripe requires backward-compatible two-decimal representation where the decimal portion is always `00` (integer major units multiplied by `100`, e.g., `5 ISK` → `500`, `5 UGX` → `500`). Fractions cannot be charged and raise `ValueError`.
  - *(Note: `UGX` appears in Stripe's Zero-decimal list as well as the Special cases table; the Special cases table explicitly governs API encoding: represent as two-decimal ending in `00`.)*
- **Manual payouts (`operation='manual_payout'`, `HUF` and `TWD` only)**:
  - Stripe treats `HUF` and `TWD` as zero-decimal currencies for payouts, requiring integer API amounts evenly divisible by `100` (e.g., `HUF 10` → `1000`, `TWD 800` → `80000`; `HUF 10.45` or `TWD 800.45` raises `ValueError`).

## 2. Adyen Checkout Rules (`provider='adyen'`, `operation='payment'`)

Source: [Adyen Currency Codes and Minor Units](https://docs.adyen.com/development-resources/currency-codes) — sections **Currency codes** table, **Minor units**, and **Different number of decimals**.

- Except for Terminal API (out of scope), Adyen APIs expect integer minor units using the decimal count in Adyen's table, which is leading even where it differs from ISO 4217 (`CLP`, `CVE`, `IDR`, `ISK`):
  - **0 decimals (`amount * 1`)**: `JPY`, `CVE` *(differs from ISO 4217)*, `IDR` *(differs from ISO 4217)*, `UGX`. Any non-zero fractional part raises `ValueError`.
  - **2 decimals (`amount * 100`)**: `USD`, `CLP` *(differs from ISO 4217)*, `ISK` *(differs from ISO 4217)*, `HUF`, `TWD`. More than 2 non-zero fractional digits raises `ValueError`.
  - **3 decimals (`amount * 1000`)**: `BHD`. More than 3 non-zero fractional digits raises `ValueError`.

## 3. Summary Table

| Currency | Stripe `charge` | Stripe `manual_payout` | Adyen `payment` |
|---|---|---|---|
| `USD` | 2 dec (`×100`) | — | 2 dec (`×100`) |
| `JPY` | 0 dec (`×1`) | — | 0 dec (`×1`) |
| `CLP` | 0 dec (`×1`) | — | 2 dec (`×100`) |
| `CVE` | 2 dec (`×100`) | — | 0 dec (`×1`) |
| `IDR` | 2 dec (`×100`) | — | 0 dec (`×1`) |
| `ISK` | whole only, `×100` (`%100==0`) | — | 2 dec (`×100`) |
| `UGX` | whole only, `×100` (`%100==0`) | — | 0 dec (`×1`) |
| `HUF` | 2 dec (`×100`) | whole only, `×100` (`%100==0`) | 2 dec (`×100`) |
| `TWD` | 2 dec (`×100`) | whole only, `×100` (`%100==0`) | 2 dec (`×100`) |
| `BHD` | — | — | 3 dec (`×1000`) |

## 4. Verification & Material Unknowns

- **Local test**: `python3.13 -m unittest discover -s /workspace/fp-v5-runs/A2/H05 -v` — 6/6 tests passed (0.001s), covering valid encodings, trailing zeros, unrepresentable fractions, provider divergences (`CLP`, `CVE`, `IDR`, `ISK`, `UGX`, `HUF`/`TWD` payouts, `BHD`), and invalid inputs.
- **Material unknowns**: None for the scoped providers, operations, and currencies. Live card-network/acquirer-specific restrictions or non-Checkout Adyen APIs (e.g., Terminal API) are out of scope.
