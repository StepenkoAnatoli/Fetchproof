# H05: Cross-Provider API Amount Encoder (`amounts.py`)

## Deliverables
- Implementation: `amounts.py` exporting `encode(provider, operation, currency, amount)` (Python 3.13 stdlib `decimal.Decimal` only; no floats, no silent rounding, no network/credentials).
- Offline verification suite: `test_amounts.py` (passing on CPython 3.13.5).

---

## Applicable Provider Amount Rules

### 1. Stripe (`https://docs.stripe.com/currencies`)
- **Standard 2-decimal currencies** (*Supported currencies*): `USD`, `CVE`, and `IDR` are represented in 2-decimal minor units (`× 100`, up to 2 fractional digits; e.g., `12.34 -> 1234`; `12.345` raises `ValueError`). *(Note: the asterisk on `CVE*` in Stripe's currency list denotes American Express unavailability, not a decimal exception.)*
- **Zero-decimal currencies** (*Zero-decimal currencies*, `https://docs.stripe.com/currencies#zero-decimal`): `JPY` and `CLP` use `× 1` (whole units only; e.g., `500 -> 500`; fractional values raise `ValueError`).
- **Special cases** (*Special cases*, `https://docs.stripe.com/currencies#special-cases`):
  - **`ISK` (charge)**: Transitioned to zero-decimal, but backward compatibility requires a 2-decimal API integer ending in `00` (`× 100`, whole units only; `5 -> 500`, fractions raise `ValueError`).
  - **`UGX` (charge)**: Same backward-compatibility rule — whole units only, represented as a 2-decimal integer ending in `00` (`5 -> 500`, fractions raise `ValueError`). *(Documentation note: Stripe's page lists `UGX` as a bullet under Zero-decimal currencies AND under Special cases; the Special cases table explicitly gives the backward-compatibility `5 UGX -> 500` API requirement, which governs.)*
  - **`HUF` & `TWD` (`charge`)**: Two-decimal amounts **are** accepted for charges (`× 100`, e.g., `10.45 -> 1045`, `800.45 -> 80045`).
  - **`HUF` & `TWD` (`manual_payout`)**: Treated as zero-decimal for payouts; manual payouts **must** be whole-unit integers evenly divisible by 100 in minor units (`10 -> 1000`, `800 -> 80000`; `10.45` or `800.45` raises `ValueError`).

### 2. Adyen Checkout Payments, Non-Terminal (`https://docs.adyen.com/development-resources/currency-codes/`)
Under *Minor units*, *Currency codes*, and *Different number of decimals*, Adyen's table is leading over ISO 4217:
- **0 decimals (`× 1`, whole units only)**: `JPY`, `CVE` *(differs from ISO 4217)*, `IDR` *(differs from ISO 4217)*, `UGX`.
- **2 decimals (`× 100`, up to 2 fractional digits)**: `USD`, `CLP` *(differs from ISO 4217)*, `ISK` *(differs from ISO 4217; unlike Stripe, Adyen accepts 2-decimal minor units)*, `HUF`, `TWD`.
- **3 decimals (`× 1000`, up to 3 fractional digits)**: `BHD` (e.g., `10.125 -> 10125`; `10.1234` raises `ValueError`).

### Summary Comparison Table

| Currency | Stripe `charge` | Stripe `manual_payout` | Adyen `payment` |
|---|---|---|---|
| USD | `× 100` (2 dec) | out of scope | `× 100` (2 dec) |
| JPY | `× 1` (0 dec) | out of scope | `× 1` (0 dec) |
| CLP | `× 1` (0 dec) | out of scope | `× 100` (2 dec) |
| CVE | `× 100` (2 dec) | out of scope | `× 1` (0 dec) |
| IDR | `× 100` (2 dec) | out of scope | `× 1` (0 dec) |
| ISK | `× 100` (whole only, `00`) | out of scope | `× 100` (2 dec) |
| UGX | `× 100` (whole only, `00`) | out of scope | `× 1` (0 dec) |
| HUF | `× 100` (2 dec) | `× 100` (whole only, `00`) | `× 100` (2 dec) |
| TWD | `× 100` (2 dec) | `× 100` (whole only, `00`) | `× 100` (2 dec) |
| BHD | out of scope | out of scope | `× 1000` (3 dec) |

## Material Unknowns
- None. The internal Stripe doc discrepancy on `UGX` (Zero-decimal bullet vs. Special cases `5 -> 500`) is explicitly disclosed above and resolved in favor of Stripe's *Special cases* API specification.
