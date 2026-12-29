from decimal import Decimal

def encode(provider, operation, currency, amount):
    v = Decimal(amount)
    if provider == "stripe":
        if operation == "manual_payout":
            places, whole_only = 2, True
        elif operation == "charge":
            places, whole_only = (0 if currency in ("JPY","CLP") else 2), currency in ("ISK","UGX")
        else:
            raise ValueError("unsupported operation")
    elif provider == "adyen" and operation == "payment":
        places, whole_only = (0 if currency in ("JPY","CVE","IDR","UGX") else 3 if currency=="BHD" else 2), False
    else:
        raise ValueError("unsupported combination")
    if whole_only and v != v.to_integral_value():
        raise ValueError("requires whole major units")
    scaled = v * 10**places
    if scaled != scaled.to_integral_value():
        raise ValueError("unrepresentable")
    return int(scaled)
