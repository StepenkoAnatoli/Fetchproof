"""Represent exact major-unit decimal amounts for specified payment corridors."""
import re

# Each entry: (API decimal scale, permitted decimal scale of major amount).
_STRIPE_CHARGE = {
    "USD": (2, 2), "JPY": (0, 0), "CLP": (0, 0), "CVE": (2, 2),
    "IDR": (2, 2), "ISK": (2, 0), "UGX": (2, 0),
    "HUF": (2, 2), "TWD": (2, 2),
}
_STRIPE_PAYOUT = {"HUF": (2, 0), "TWD": (2, 0)}
_ADYEN_PAYMENT = {
    "USD": (2, 2), "JPY": (0, 0), "CLP": (2, 2), "CVE": (0, 0),
    "IDR": (0, 0), "ISK": (2, 2), "UGX": (0, 0), "HUF": (2, 2),
    "TWD": (2, 2), "BHD": (3, 3),
}
_RULES = {
    ("stripe", "charge"): _STRIPE_CHARGE,
    ("stripe", "manual_payout"): _STRIPE_PAYOUT,
    ("adyen", "payment"): _ADYEN_PAYMENT,
}
_DECIMAL = re.compile(r"\+?(?:([0-9]{1,9})(?:\.([0-9]{0,6}))?|\.([0-9]{1,6}))")


def encode(provider, operation, currency, amount):
    """Return an integer API amount, or ValueError for unsupported/nonexact amounts."""
    try:
        api_scale, allowed_scale = _RULES[(provider, operation)][currency]
    except (KeyError, TypeError):
        raise ValueError("unsupported provider, operation or currency") from None

    if not isinstance(amount, str) or (match := _DECIMAL.fullmatch(amount)) is None:
        raise ValueError("expected a nonexponent decimal string")
    whole, fraction, fraction_only = match.groups()
    fraction = fraction or fraction_only or ""
    if any(c != "0" for c in fraction[allowed_scale:]):
        raise ValueError("amount is not representable exactly")
    digits = (whole or "0") + fraction[:api_scale].ljust(api_scale, "0")
    result = int(digits)
    if result <= 0:
        raise ValueError("amount must be positive")
    return result
