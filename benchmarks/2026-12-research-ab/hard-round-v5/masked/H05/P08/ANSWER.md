# H05: Cross-Provider API Amount Encoding (Stripe & Adyen)

## Deliverables
- `amounts.py`: exports `encode(provider, operation, currency, amount) -> int` using only the Python standard library (`decimal.Decimal`, `re`). Never silently rounds; raises `ValueError` for unsupported combinations, invalid amount strings, or amounts that cannot be represented without rounding.
- `test_amounts.py`: offline `unittest` suite (5 test methods covering all currencies, special cases, ISO 4217 divergences, and rejection paths; all passing under `python3.13`).

---

## Applicable Provider Amount Rules

### 1. Stripe — [Supported currencies](https://docs.stripe.com/currencies)
- **Two-decimal currencies (`charge`):** `USD`, `CVE`, `IDR`, `HUF`, `TWD` — API expects minor units (`amount × 100`), allowing up to 2 fractional digits ([Supported currencies](https://docs.stripe.com/currencies#presentment-currencies); [Minimum and maximum charge amounts](https://docs.stripe.com/currencies#minimum-and-maximum-charge-amounts), noting `IDR` uses 2 decimals).
- **Zero-decimal currencies (`charge`):** `JPY`, `CLP` — API expects whole units (`amount × 1`), no fractional units permitted ([Zero-decimal currencies](https://docs.stripe.com/currencies#zero-decimal)).
- **Special cases (`charge`):** `ISK`, `UGX` — Both transitioned to zero-decimal currencies, but backward compatibility requires representing them as **two-decimal integer values ending in `00`** (`amount × 100`) while **rejecting fractions** (e.g., `5 ISK -> 500`, `5 UGX -> 500`; `5.50` raises `ValueError`) ([Special cases](https://docs.stripe.com/currencies#special-cases)). *(Note: `UGX` appears in Stripe's zero-decimal list, but the `Special cases` table explicitly specifies two-decimal `00` representation for `UGX` charges.)*
- **Special cases (`manual_payout`):** `HUF`, `TWD` — Treated as zero-decimal currencies for payouts even though charges allow 2 decimals. Manual payouts require **integer amounts evenly divisible by 100** (`amount × 100`, no fractional part allowed; e.g., `HUF 10 -> 1000`, `TWD 800 -> 80000`; `HUF 10.45` raises `ValueError`) ([Special cases](https://docs.stripe.com/currencies#special-cases)).

### 2. Adyen Checkout — [Currency codes and minor units](https://docs.adyen.com/development-resources/currency-codes)
Under [Currency codes](https://docs.adyen.com/development-resources/currency-codes#currency-codes), [Minor units](https://docs.adyen.com/development-resources/currency-codes#minor-units), and [Different number of decimals](https://docs.adyen.com/development-resources/currency-codes#note), Adyen Checkout APIs (excluding Terminal API) take integer minor units according to **Adyen's own table**, which overrides ISO 4217 where they differ:
- **0 decimals (`amount × 1`, whole units only):** `JPY`, `UGX`, plus `CVE` *(differs from ISO 4217)* and `IDR` *(differs from ISO 4217)*.
- **2 decimals (`amount × 100`, up to 2 fractional digits):** `USD`, `HUF`, `TWD`, plus `CLP` *(differs from ISO 4217)* and `ISK` *(differs from ISO 4217)*.
- **3 decimals (`amount × 1000`, up to 3 fractional digits):** `BHD` (e.g., `10 BHD -> 10000`).

---

## Summary Encoding Matrix

| Currency | Stripe `charge` | Stripe `manual_payout` | Adyen `payment` |
|---|---|---|---|
| `USD` | 2 frac, ×100 | *(out of scope)* | 2 frac, ×100 |
| `JPY` | 0 frac, ×1 | *(out of scope)* | 0 frac, ×1 |
| `CLP` | 0 frac, ×1 | *(out of scope)* | 2 frac, ×100 *(≠ ISO 4217)* |
| `CVE` | 2 frac, ×100 | *(out of scope)* | 0 frac, ×1 *(≠ ISO 4217)* |
| `IDR` | 2 frac, ×100 | *(out of scope)* | 0 frac, ×1 *(≠ ISO 4217)* |
| `ISK` | 0 frac, ×100 *(ends in `00`)* | *(out of scope)* | 2 frac, ×100 *(≠ ISO 4217)* |
| `UGX` | 0 frac, ×100 *(ends in `00`)* | *(out of scope)* | 0 frac, ×1 |
| `HUF` | 2 frac, ×100 | 0 frac, ×100 *(div by 100)* | 2 frac, ×100 |
| `TWD` | 2 frac, ×100 | 0 frac, ×100 *(div by 100)* | 2 frac, ×100 |
| `BHD` | *(out of scope)* | *(out of scope)* | 3 frac, ×1000 |

---

## Material Unknowns / Scope Boundaries
- Minimum/maximum transaction amounts, corridor availability, FX conversion, balances, and taxes are intentionally out of scope as specified.
- Adyen Terminal API (which uses decimal rather than minor-unit amounts) and non-ordinary Stripe flows (such as invoice proration rounding for `UGX`) are excluded per task scope.
