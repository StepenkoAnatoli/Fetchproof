# H05: Cross-Provider API Amount Encoding (`amounts.py`)

## Implementation & Offline Verification

- **Module**: `amounts.py` exports `encode(provider, operation, currency, amount) -> int` using Python 3.13 standard library only (`decimal.Decimal`, `re`).
- **No silent rounding**: Raises `ValueError` whenever an input has more fractional precision than the provider/operation allows, violates a whole-major-unit (`00`-ending) requirement, is non-positive/malformed, or is outside the supported `(provider, operation, currency)` scope.
- **Offline test suite**: `test_amounts.py` (run with `python3.13 -m unittest test_amounts.py`).

## Provider Amount Rules (Official Citations)

### 1. Stripe — Charges (`provider='stripe', operation='charge'`)
Source: [Stripe Supported Currencies — Specify amounts in API requests, Zero-decimal currencies, & Special cases](https://docs.stripe.com/currencies).

- **Standard two-decimal currencies (× 100)**: `USD`, `CVE`, `IDR` (e.g., max charge doc shows `9,999,999,999.99 IDR -> 999999999999`), `HUF` (*"you can charge two-decimal amounts"*), and `TWD` (*"you can charge two-decimal amounts"*). More than 2 fractional digits raises `ValueError`.
- **Zero-decimal currencies (× 1, whole units only)**: `JPY`, `CLP`. Any non-zero fractional part raises `ValueError`.
- **Backward-compatible two-decimal special cases (whole units only, × 100 so last two digits are `00`)**:
  - **`ISK`**: *"ISK transitioned to a zero-decimal currency, but backward compatibility requires you to represent it as a two-decimal value, where the decimal amount is always `00`. For example, to charge 5 ISK, provide an `amount` value of `500`. You can’t charge fractions of ISK."*
  - **`UGX`**: *"UGX transitioned to a zero-decimal currency, but backwards compatibility requires you to represent it as a two-decimal value, where the decimal amount is always `00`. For example, to charge 5 UGX, provide an `amount` value of `500`. You can’t charge fractions of UGX."*
  - *(Note: Stripe's page lists `UGX` in both the "Zero-decimal currencies" bullet list and the "Special cases" table; the Special cases table explicitly specifies the wire format `5 UGX -> 500`.)*

### 2. Stripe — Manual Payouts (`provider='stripe', operation='manual_payout'`)
Source: [Stripe Supported Currencies — Special cases](https://docs.stripe.com/currencies).

- **`HUF` and `TWD`**: *"Stripe treats HUF [and TWD] as a zero-decimal currency for payouts, even though you can charge two-decimal amounts. When you create a manual payout in HUF [or TWD], you must provide integer amounts that are evenly divisible by 100."* (e.g., `HUF 10 -> 1000`, `TWD 800 -> 80000`; `10.45` or `800.45` raises `ValueError`).

### 3. Adyen Checkout Payments (`provider='adyen', operation='payment'`, non-Terminal)
Source: [Adyen Currency Codes and Minor Units — Currency codes table & Minor units / Different number of decimals](https://docs.adyen.com/development-resources/currency-codes).

Adyen explicitly specifies that *"When submitting amounts in minor units, the decimals in the table on this page are leading"*, including where Adyen differs from ISO 4217 (`CLP`, `CVE`, `IDR`, `ISK`):

| Currency | Adyen Decimals | Multiplier | Notes |
|---|---|---|---|
| `USD`, `HUF`, `TWD` | 2 | × 100 | Standard 2-decimal |
| `CLP`, `ISK` | 2 | × 100 | Differs from ISO 4217; Adyen table is leading |
| `JPY`, `UGX` | 0 | × 1 | Zero-decimal |
| `CVE`, `IDR` | 0 | × 1 | Differs from ISO 4217; Adyen table is leading |
| `BHD` | 3 | × 1000 | Three-decimal (e.g., `BHD 10 -> 10000`) |

## Material Unknowns

- Stripe's `docs.stripe.com/currencies` page has an internal documentation inconsistency for `UGX` (listed under both "Zero-decimal currencies" and "Special cases"); `amounts.py` follows the explicit "Special cases" wire-format rule (`5 UGX -> 500`).
