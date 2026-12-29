"""Cross-provider API integer amount encoder for Stripe and Adyen.

Python standard library only; no network calls or credentials.
Never silently rounds: raises ValueError whenever the input cannot be
represented exactly under the provider and operation rules.
"""

from __future__ import annotations

from decimal import Decimal, InvalidOperation
import re

_AMOUNT_RE = re.compile(r"^\d{1,9}(?:\.\d{1,6})?$")

# Mapping: (provider, operation, currency) -> (scale_decimals, must_be_whole_major)
# scale_decimals: power of 10 to multiply the major-unit Decimal by for the API integer.
# must_be_whole_major: True when fractional major units are forbidden even though
#   scale_decimals > 0 (so the encoded integer must end in "00", i.e. divisible by 100).
_RULES: dict[tuple[str, str, str], tuple[int, bool]] = {
    # Stripe ordinary online card charges (https://docs.stripe.com/currencies)
    ("stripe", "charge", "USD"): (2, False),
    ("stripe", "charge", "JPY"): (0, True),
    ("stripe", "charge", "CLP"): (0, True),
    ("stripe", "charge", "CVE"): (2, False),
    ("stripe", "charge", "IDR"): (2, False),
    ("stripe", "charge", "HUF"): (2, False),
    ("stripe", "charge", "TWD"): (2, False),
    ("stripe", "charge", "ISK"): (2, True),   # Special case: whole ISK * 100 (ends in 00)
    ("stripe", "charge", "UGX"): (2, True),   # Special case: whole UGX * 100 (ends in 00)
    # Stripe manual payouts (https://docs.stripe.com/currencies#special-cases)
    ("stripe", "manual_payout", "HUF"): (2, True),  # Whole HUF * 100 (divisible by 100)
    ("stripe", "manual_payout", "TWD"): (2, True),  # Whole TWD * 100 (divisible by 100)
    # Adyen Checkout payments, non-Terminal (https://docs.adyen.com/development-resources/currency-codes)
    ("adyen", "payment", "USD"): (2, False),
    ("adyen", "payment", "JPY"): (0, True),
    ("adyen", "payment", "CLP"): (2, False),  # Differs from ISO 4217; Adyen table is leading
    ("adyen", "payment", "CVE"): (0, True),   # Differs from ISO 4217; Adyen table is leading
    ("adyen", "payment", "IDR"): (0, True),   # Differs from ISO 4217; Adyen table is leading
    ("adyen", "payment", "ISK"): (2, False),  # Differs from ISO 4217; Adyen table is leading
    ("adyen", "payment", "UGX"): (0, True),
    ("adyen", "payment", "HUF"): (2, False),
    ("adyen", "payment", "TWD"): (2, False),
    ("adyen", "payment", "BHD"): (3, False),  # Three-decimal currency
}


def encode(provider: str, operation: str, currency: str, amount: str) -> int:
    """Encode a positive decimal amount string into the provider's integer API amount.

    Raises ValueError if provider/operation/currency is unsupported, if amount is
    malformed or non-positive, or if the amount cannot be represented without rounding.
    """
    if not (isinstance(provider, str) and isinstance(operation, str) and isinstance(currency, str)):
        raise ValueError("provider, operation, and currency must be strings")
    if not isinstance(amount, str) or not _AMOUNT_RE.match(amount):
        raise ValueError(f"invalid amount format: {amount!r}")

    key = (provider, operation, currency)
    rule = _RULES.get(key)
    if rule is None:
        raise ValueError(f"unsupported (provider, operation, currency): {key!r}")

    try:
        dec = Decimal(amount)
    except InvalidOperation as exc:
        raise ValueError(f"invalid decimal amount: {amount!r}") from exc

    if not dec.is_finite() or dec <= 0:
        raise ValueError(f"amount must be finite and positive: {amount!r}")

    scale_decimals, must_be_whole_major = rule

    if must_be_whole_major and dec != dec.to_integral_value():
        raise ValueError(
            f"{provider}/{operation}/{currency} does not allow fractional major units: {amount!r}"
        )

    scaled = dec * (Decimal(10) ** scale_decimals)
    if scaled != scaled.to_integral_value():
        raise ValueError(
            f"amount {amount!r} cannot be represented with {scale_decimals} minor-unit decimals without rounding"
        )

    return int(scaled)
