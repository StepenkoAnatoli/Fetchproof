"""Exact cross-provider integer API amount encoder for Stripe and Adyen."""

from __future__ import annotations

from decimal import Decimal
import re

_AMOUNT_RE = re.compile(r"^[0-9]{1,9}(?:\.[0-9]{1,6})?$")

# Each rule is (scale_exponent, require_whole_major_unit):
# - scale_exponent: power of 10 to multiply the major-unit amount by (0, 2, or 3)
# - require_whole_major_unit: if True, the input major-unit amount must be an exact integer
#   (so the resulting minor-unit integer ends in '00' / is divisible by 10**scale_exponent).
_RULES: dict[tuple[str, str, str], tuple[int, bool]] = {
    # Stripe ordinary online card charges (https://docs.stripe.com/currencies)
    ("stripe", "charge", "USD"): (2, False),
    ("stripe", "charge", "JPY"): (0, True),
    ("stripe", "charge", "CLP"): (0, True),
    ("stripe", "charge", "CVE"): (2, False),
    ("stripe", "charge", "IDR"): (2, False),
    ("stripe", "charge", "ISK"): (2, True),   # Special case: whole ISK only, represented as *100 (ending in 00)
    ("stripe", "charge", "UGX"): (2, True),   # Special case: whole UGX only, represented as *100 (ending in 00)
    ("stripe", "charge", "HUF"): (2, False),  # Special case: 2-decimal allowed for charges
    ("stripe", "charge", "TWD"): (2, False),  # Special case: 2-decimal allowed for charges
    # Stripe manual payouts (https://docs.stripe.com/currencies#special-cases)
    ("stripe", "manual_payout", "HUF"): (2, True),  # Whole HUF only, amount divisible by 100
    ("stripe", "manual_payout", "TWD"): (2, True),  # Whole TWD only, amount divisible by 100
    # Adyen Checkout payments, non-Terminal (https://docs.adyen.com/development-resources/currency-codes/)
    ("adyen", "payment", "USD"): (2, False),
    ("adyen", "payment", "JPY"): (0, True),
    ("adyen", "payment", "CLP"): (2, False),  # Differs from ISO 4217: 2 decimals in Adyen
    ("adyen", "payment", "CVE"): (0, True),   # Differs from ISO 4217: 0 decimals in Adyen
    ("adyen", "payment", "IDR"): (0, True),   # Differs from ISO 4217: 0 decimals in Adyen
    ("adyen", "payment", "ISK"): (2, False),  # Differs from ISO 4217: 2 decimals in Adyen
    ("adyen", "payment", "UGX"): (0, True),
    ("adyen", "payment", "HUF"): (2, False),
    ("adyen", "payment", "TWD"): (2, False),
    ("adyen", "payment", "BHD"): (3, False),  # Three-decimal currency
}


def encode(provider: str, operation: str, currency: str, amount: str) -> int:
    """Encode a positive non-exponent decimal string into the provider's integer API amount.

    Raises ValueError if the (provider, operation, currency) tuple is out of scope,
    if `amount` is not a valid finite positive non-exponent decimal string within
    9 whole / 6 fractional digits, or if the value cannot be represented without rounding.
    """
    if not isinstance(provider, str) or not isinstance(operation, str) or not isinstance(currency, str):
        raise ValueError("provider, operation, and currency must be strings")
    if not isinstance(amount, str) or not _AMOUNT_RE.match(amount):
        raise ValueError(f"Invalid amount format: {amount!r}")

    key = (provider, operation, currency)
    rule = _RULES.get(key)
    if rule is None:
        raise ValueError(f"Unsupported combination: provider={provider!r}, operation={operation!r}, currency={currency!r}")

    dec = Decimal(amount)
    if dec <= 0:
        raise ValueError(f"Amount must be strictly positive, got {amount!r}")

    scale_exp, require_whole = rule

    if require_whole and dec != dec.to_integral_value():
        raise ValueError(
            f"Amount {amount!r} in {currency} for {provider}/{operation} has fractional units "
            "and cannot be represented without rounding"
        )

    scaled = dec * (Decimal(10) ** scale_exp)
    if scaled != scaled.to_integral_value():
        raise ValueError(
            f"Amount {amount!r} in {currency} for {provider}/{operation} exceeds "
            f"{scale_exp} minor-unit decimals and cannot be represented without rounding"
        )

    return int(scaled)
