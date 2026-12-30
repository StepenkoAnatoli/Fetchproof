"""Cross-provider API integer amount encoder for Stripe and Adyen (Python stdlib only)."""

from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation

# Positive finite non-exponent decimal string: up to 9 whole digits and up to 6 fractional digits.
_AMOUNT_RE = re.compile(r"^[0-9]{1,9}(?:\.[0-9]{1,6})?$")

# Mapping: (provider, operation, currency) -> (max_fractional_digits, api_scale_exponent)
# max_fractional_digits: maximum non-zero fractional digits permitted without rounding.
# api_scale_exponent: power of 10 multiplied to produce the provider's integer API amount.
_RULES: dict[tuple[str, str, str], tuple[int, int]] = {
    # Stripe ordinary online card charges (https://docs.stripe.com/currencies)
    ("stripe", "charge", "USD"): (2, 2),
    ("stripe", "charge", "CVE"): (2, 2),
    ("stripe", "charge", "IDR"): (2, 2),
    ("stripe", "charge", "HUF"): (2, 2),
    ("stripe", "charge", "TWD"): (2, 2),
    ("stripe", "charge", "JPY"): (0, 0),
    ("stripe", "charge", "CLP"): (0, 0),
    # Stripe special cases: zero-decimal currencies requiring 2-decimal representation ending in 00
    ("stripe", "charge", "ISK"): (0, 2),
    ("stripe", "charge", "UGX"): (0, 2),
    # Stripe manual payouts: HUF and TWD treated as zero-decimal, integer amounts divisible by 100
    ("stripe", "manual_payout", "HUF"): (0, 2),
    ("stripe", "manual_payout", "TWD"): (0, 2),
    # Adyen Checkout payments (https://docs.adyen.com/development-resources/currency-codes)
    ("adyen", "payment", "USD"): (2, 2),
    ("adyen", "payment", "JPY"): (0, 0),
    ("adyen", "payment", "CLP"): (2, 2),  # differs from ISO 4217
    ("adyen", "payment", "CVE"): (0, 0),  # differs from ISO 4217
    ("adyen", "payment", "IDR"): (0, 0),  # differs from ISO 4217
    ("adyen", "payment", "ISK"): (2, 2),  # differs from ISO 4217
    ("adyen", "payment", "UGX"): (0, 0),
    ("adyen", "payment", "HUF"): (2, 2),
    ("adyen", "payment", "TWD"): (2, 2),
    ("adyen", "payment", "BHD"): (3, 3),
}


def encode(provider: str, operation: str, currency: str, amount: str) -> int:
    """Encode a positive decimal amount string to the provider's integer API amount.

    Raises ValueError if the (provider, operation, currency) combination is unsupported,
    if amount is not a valid positive non-exponent decimal string within bounds, or if
    the original value cannot be represented without rounding.
    """
    key = (provider, operation, currency)
    if key not in _RULES:
        raise ValueError(f"Unsupported combination: provider={provider!r}, operation={operation!r}, currency={currency!r}")

    if not isinstance(amount, str) or not _AMOUNT_RE.match(amount):
        raise ValueError(f"Invalid amount string: {amount!r}")

    try:
        dec = Decimal(amount)
    except InvalidOperation as exc:
        raise ValueError(f"Invalid decimal amount: {amount!r}") from exc

    if not dec.is_finite() or dec <= 0:
        raise ValueError(f"Amount must be finite and positive: {amount!r}")

    max_frac, scale_exp = _RULES[key]

    # Verify exact representability at max_frac decimal places without rounding.
    precision_check = dec * (Decimal(10) ** max_frac)
    if precision_check != precision_check.to_integral_value():
        raise ValueError(
            f"Amount {amount!r} in {currency} for {provider}/{operation} cannot be represented without rounding"
        )

    scaled = dec * (Decimal(10) ** scale_exp)
    return int(scaled.to_integral_exact())
