"""Exact wire-amount encoding for the specified payment-provider operations."""
import re

# Each value is (wire decimal places, required integer-wire divisor).
_RULES = {
    ("stripe", "charge"): {
        "USD": (2, 1), "JPY": (0, 1), "CLP": (0, 1),
        "CVE": (2, 1), "IDR": (2, 1), "ISK": (2, 100),
        "UGX": (2, 100), "HUF": (2, 1), "TWD": (2, 1),
    },
    ("stripe", "manual_payout"): {"HUF": (2, 100), "TWD": (2, 100)},
    ("adyen", "payment"): {
        "USD": (2, 1), "JPY": (0, 1), "CLP": (2, 1),
        "CVE": (0, 1), "IDR": (0, 1), "ISK": (2, 1),
        "UGX": (0, 1), "HUF": (2, 1), "TWD": (2, 1),
        "BHD": (3, 1),
    },
}
_DECIMAL = re.compile(r"\+?(?:[0-9]{1,9}(?:\.[0-9]{0,6})?|\.[0-9]{1,6})")


def encode(provider, operation, currency, amount):
    """Return an exact positive integer amount; raise ValueError otherwise."""
    try:
        places, divisor = _RULES[provider, operation][currency]
    except (KeyError, TypeError):
        raise ValueError("unsupported provider/operation/currency") from None
    if not isinstance(amount, str) or not _DECIMAL.fullmatch(amount):
        raise ValueError("expected a bounded nonexponent decimal string")
    whole, _, fractional = amount.lstrip("+").partition(".")
    numerator = int((whole or "0") + fractional)
    wire, remainder = divmod(numerator * 10**places, 10**len(fractional))
    if wire <= 0 or remainder or wire % divisor:
        raise ValueError("amount cannot be represented exactly")
    return wire
