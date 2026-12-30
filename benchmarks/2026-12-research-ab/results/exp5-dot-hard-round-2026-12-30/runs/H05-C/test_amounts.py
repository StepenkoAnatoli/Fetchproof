import unittest
from amounts import encode


class Tests(unittest.TestCase):
    def test_scale(self):
        for provider, operation, expected in (
            ("stripe", "charge", dict(USD=500, JPY=5, CLP=5, CVE=500, IDR=500,
                                     ISK=500, UGX=500, HUF=500, TWD=500)),
            ("stripe", "manual_payout", dict(HUF=500, TWD=500)),
            ("adyen", "payment", dict(USD=500, JPY=5, CLP=500, CVE=5, IDR=5,
                                      ISK=500, UGX=5, HUF=500, TWD=500, BHD=5000)),
        ):
            for currency, value in expected.items():
                with self.subTest(provider=provider, operation=operation, currency=currency):
                    self.assertEqual(encode(provider, operation, currency, "5.000000"), value)

    def test_fractional(self):
        cases = [
            ("stripe", "charge", "USD", "1.230000", 123),
            ("stripe", "charge", "CVE", "1.23", 123),
            ("stripe", "charge", "IDR", "1.23", 123),
            ("stripe", "charge", "HUF", "1.23", 123),
            ("stripe", "charge", "TWD", "1.23", 123),
            ("adyen", "payment", "CLP", "1.23", 123),
            ("adyen", "payment", "ISK", "1.23", 123),
            ("adyen", "payment", "BHD", "999999999.999000", 999999999999),
            ("adyen", "payment", "BHD", "0.001", 1),
        ]
        for *args, want in cases:
            with self.subTest(args=args):
                self.assertEqual(encode(*args), want)

    def test_reject(self):
        for provider, operation, currency, value in [
            ("stripe", "charge", "JPY", "1.1"),
            ("stripe", "charge", "CLP", "1.1"),
            ("stripe", "charge", "ISK", "1.01"),
            ("stripe", "charge", "UGX", "1.01"),
            ("stripe", "manual_payout", "HUF", "1.01"),
            ("stripe", "manual_payout", "TWD", "1.01"),
            ("stripe", "charge", "USD", "1.000001"),
            ("adyen", "payment", "CVE", "1.01"),
            ("adyen", "payment", "IDR", "1.01"),
            ("adyen", "payment", "JPY", "1.01"),
            ("adyen", "payment", "UGX", "1.01"),
            ("adyen", "payment", "BHD", "1.0001"),
            ("stripe", "manual_payout", "USD", "1"),
            ("stripe", "charge", "BHD", "1"),
            ("adyen", "payment", "USD", "0.000000"),
        ]:
            with self.subTest(provider=provider, operation=operation, currency=currency, value=value):
                with self.assertRaises(ValueError):
                    encode(provider, operation, currency, value)


if __name__ == "__main__":
    unittest.main()
