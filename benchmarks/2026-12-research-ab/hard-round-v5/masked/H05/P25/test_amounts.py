"""Offline unit tests for amounts.encode."""

import unittest

from amounts import encode


class TestAmountsEncode(unittest.TestCase):
    def test_stripe_charges_valid(self):
        self.assertEqual(encode("stripe", "charge", "USD", "10"), 1000)
        self.assertEqual(encode("stripe", "charge", "USD", "10.25"), 1025)
        self.assertEqual(encode("stripe", "charge", "USD", "10.250000"), 1025)
        self.assertEqual(encode("stripe", "charge", "JPY", "500"), 500)
        self.assertEqual(encode("stripe", "charge", "JPY", "500.00"), 500)
        self.assertEqual(encode("stripe", "charge", "CLP", "1200"), 1200)
        self.assertEqual(encode("stripe", "charge", "CVE", "12.34"), 1234)
        self.assertEqual(encode("stripe", "charge", "IDR", "999999999.99"), 99999999999)
        self.assertEqual(encode("stripe", "charge", "ISK", "5"), 500)
        self.assertEqual(encode("stripe", "charge", "ISK", "5.00"), 500)
        self.assertEqual(encode("stripe", "charge", "UGX", "5"), 500)
        self.assertEqual(encode("stripe", "charge", "UGX", "5.000000"), 500)
        self.assertEqual(encode("stripe", "charge", "HUF", "10.45"), 1045)
        self.assertEqual(encode("stripe", "charge", "TWD", "800.45"), 80045)

    def test_stripe_charges_unrepresentable(self):
        for cur, amt in [
            ("USD", "10.255"),
            ("JPY", "10.5"),
            ("CLP", "10.01"),
            ("CVE", "10.001"),
            ("IDR", "10.005"),
            ("ISK", "5.50"),
            ("ISK", "5.01"),
            ("UGX", "5.50"),
            ("UGX", "5.01"),
            ("HUF", "10.455"),
            ("TWD", "800.451"),
        ]:
            with self.subTest(currency=cur, amount=amt):
                with self.assertRaises(ValueError):
                    encode("stripe", "charge", cur, amt)

    def test_stripe_manual_payouts(self):
        self.assertEqual(encode("stripe", "manual_payout", "HUF", "10"), 1000)
        self.assertEqual(encode("stripe", "manual_payout", "HUF", "10.00"), 1000)
        self.assertEqual(encode("stripe", "manual_payout", "TWD", "800"), 80000)
        for cur, amt in [("HUF", "10.45"), ("TWD", "800.45"), ("USD", "10")]:
            with self.subTest(currency=cur, amount=amt):
                with self.assertRaises(ValueError):
                    encode("stripe", "manual_payout", cur, amt)

    def test_adyen_payments_valid(self):
        self.assertEqual(encode("adyen", "payment", "USD", "10.25"), 1025)
        self.assertEqual(encode("adyen", "payment", "JPY", "10"), 10)
        self.assertEqual(encode("adyen", "payment", "CLP", "10.50"), 1050)
        self.assertEqual(encode("adyen", "payment", "CVE", "10"), 10)
        self.assertEqual(encode("adyen", "payment", "IDR", "1000"), 1000)
        self.assertEqual(encode("adyen", "payment", "ISK", "5.50"), 550)
        self.assertEqual(encode("adyen", "payment", "UGX", "500"), 500)
        self.assertEqual(encode("adyen", "payment", "HUF", "10.45"), 1045)
        self.assertEqual(encode("adyen", "payment", "TWD", "800.45"), 80045)
        self.assertEqual(encode("adyen", "payment", "BHD", "10.125"), 10125)
        self.assertEqual(encode("adyen", "payment", "BHD", "10"), 10000)

    def test_adyen_payments_unrepresentable(self):
        for cur, amt in [
            ("USD", "10.001"),
            ("JPY", "10.1"),
            ("CLP", "10.001"),
            ("CVE", "10.50"),
            ("IDR", "10.01"),
            ("ISK", "10.001"),
            ("UGX", "10.50"),
            ("HUF", "10.001"),
            ("TWD", "10.001"),
            ("BHD", "10.1251"),
        ]:
            with self.subTest(currency=cur, amount=amt):
                with self.assertRaises(ValueError):
                    encode("adyen", "payment", cur, amt)

    def test_invalid_inputs(self):
        for args in [
            ("stripe", "charge", "USD", "0"),
            ("stripe", "charge", "USD", "0.00"),
            ("stripe", "charge", "USD", "-10"),
            ("stripe", "charge", "USD", "1e2"),
            ("stripe", "charge", "usd", "10"),
            ("stripe", "charge", "BHD", "10"),
            ("adyen", "terminal", "USD", "10"),
        ]:
            with self.subTest(args=args):
                with self.assertRaises(ValueError):
                    encode(*args)


if __name__ == "__main__":
    unittest.main()
