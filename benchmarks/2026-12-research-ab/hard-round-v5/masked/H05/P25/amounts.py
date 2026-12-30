"""Exact minor-unit amount encoder for Stripe and Adyen APIs."""

from __future__ import annotations

from decimal import Decimal, InvalidOperation
import re

# Mapping: (provider, operation, currency) -> (decimal_places, minor_unit_step)
# Sources:
# - Stripe Supported Currencies: https://docs.stripe.com/currencies
#   (sections: "Specify amounts in API requests", "Zero-decimal currencies", "Special cases")
# - Adyen Currency Codes and Minor Units: https://docs.adyen.com/development-resources/currency-codes
#   (sections: Currency codes table, "Minor units", "Different number of decimals")
_RULES: dict[tuple[str, str, str], tuple[int, int]] = {
    # Stripe ordinary online card charges
    ("stripe", "charge", "USD"): (2, 1),
    ("stripe", "charge", "JPY"): (0, 1),
    ("stripe", "charge", "CLP"): (0, 1),
    ("stripe", "charge", "CVE"): (2, 1),
    ("stripe", "charge", "IDR"): (2, 1),
    ("stripe", "charge", "ISK"): (2, 100),  # zero-decimal represented as 2-decimal ending in 00
    ("stripe", "charge", "UGX"): (2, 100),  # zero-decimal represented as 2-decimal ending in 00
    ("stripe", "charge", "HUF"): (2, 1),
    ("stripe", "charge", "TWD"): (2, 1),
    # Stripe manual payouts (HUF and TWD only)
    ("stripe", "manual_payout", "HUF"): (2, 100),  # integer major units, amount divisible by 100
    ("stripe", "manual_payout", "TWD"): (2, 100),  # integer major units, amount divisible by 100
    # Adyen Checkout payments (not Terminal API)
    ("adyen", "payment", "USD"): (2, 1),
    ("adyen", "payment", "JPY"): (0, 1),
    ("adyen", "payment", "CLP"): (2, 1),   # differs from ISO 4217
    ("adyen", "payment", "CVE"): (0, 1),   # differs from ISO 4217
    ("adyen", "payment", "IDR"): (0, 1),   # differs from ISO 4217
    ("adyen", "payment", "ISK"): (2, 1),   # differs from ISO 4217
    ("adyen", "payment", "UGX"): (0, 1),
    ("adyen", "payment", "HUF"): (2, 1),
    ("adyen", "payment", "TWD"): (2, 1),
    ("adyen", "payment", "BHD"): (3, 1),
}

_DECIMAL_RE = re.compile(r"^(?:\d+(?:\.\d+)?|\.\d+)$")


def encode(provider: str, operation: str, currency: str, amount: str) -> int:
    """Encode a positive decimal string amount into the provider's integer API amount.

    Raises ValueError if the provider/operation/currency is unsupported, the amount
    string is invalid/non-positive, or the amount cannot be represented without rounding.
    """
    if not (
        isinstance(provider, str)
        and isinstance(operation, str)
        and isinstance(currency, str)
        and isinstance(amount, str)
    ):
        raise ValueError("provider, operation, currency, and amount must be strings")

    rule = _RULES.get((provider, operation, currency))
    if rule is None:
        raise ValueError(
            f"Unsupported combination: provider={provider!r}, operation={operation!r}, currency={currency!r}"
        )

    if not _DECIMAL_RE.fullmatch(amount):
        raise ValueError(f"Invalid positive non-exponent decimal string: {amount!r}")

    try:
        dec = Decimal(amount)
    except InvalidOperation as exc:
        raise ValueError(f"Invalid decimal amount: {amount!r}") from exc

    if not dec.is_finite() or dec <= 0:
        raise ValueError(f"Amount must be finite and positive: {amount!r}")

    decimals, step = rule
    scaled = dec * (Decimal(10) ** decimals)
    if scaled != scaled.to_integral_value():
        raise ValueError(
            f"Amount {amount!r} cannot be represented in {provider}/{operation}/{currency} without rounding"
        )

    minor = int(scaled)
    if minor % step != 0:
        raise ValueError(
            f"Amount {amount!r} ({minor}) must be divisible by {step} for {provider}/{operation}/{currency}"
        )

    return minor
