"""Offline unit tests for amounts.encode on CPython 3.13."""

from __future__ import annotations

import unittest

from amounts import encode


class TestEncode(unittest.TestCase):
    def test_stripe_charges_valid(self) -> None:
        self.assertEqual(encode("stripe", "charge", "USD", "12.34"), 1234)
        self.assertEqual(encode("stripe", "charge", "USD", "12.340000"), 1234)
        self.assertEqual(encode("stripe", "charge", "JPY", "500"), 500)
        self.assertEqual(encode("stripe", "charge", "JPY", "500.00"), 500)
        self.assertEqual(encode("stripe", "charge", "CLP", "1000"), 1000)
        self.assertEqual(encode("stripe", "charge", "CVE", "12.34"), 1234)
        self.assertEqual(encode("stripe", "charge", "IDR", "15000.50"), 1500050)
        self.assertEqual(encode("stripe", "charge", "ISK", "5"), 500)
        self.assertEqual(encode("stripe", "charge", "ISK", "5.00"), 500)
        self.assertEqual(encode("stripe", "charge", "UGX", "5"), 500)
        self.assertEqual(encode("stripe", "charge", "HUF", "10.45"), 1045)
        self.assertEqual(encode("stripe", "charge", "TWD", "800.45"), 80045)

    def test_stripe_charges_reject_unrepresentable(self) -> None:
        for cur, amt in [
            ("USD", "12.345"),
            ("JPY", "10.5"),
            ("CLP", "10.01"),
            ("CVE", "1.001"),
            ("IDR", "1.005"),
            ("ISK", "5.50"),
            ("UGX", "5.01"),
            ("HUF", "10.455"),
            ("TWD", "800.451"),
        ]:
            with self.subTest(cur=cur, amt=amt):
                with self.assertRaises(ValueError):
                    encode("stripe", "charge", cur, amt)

    def test_stripe_manual_payouts(self) -> None:
        self.assertEqual(encode("stripe", "manual_payout", "HUF", "10"), 1000)
        self.assertEqual(encode("stripe", "manual_payout", "HUF", "10.00"), 1000)
        self.assertEqual(encode("stripe", "manual_payout", "TWD", "800"), 80000)
        with self.assertRaises(ValueError):
            encode("stripe", "manual_payout", "HUF", "10.45")
        with self.assertRaises(ValueError):
            encode("stripe", "manual_payout", "TWD", "800.45")
        with self.assertRaises(ValueError):
            encode("stripe", "manual_payout", "USD", "10")

    def test_adyen_payments_valid(self) -> None:
        self.assertEqual(encode("adyen", "payment", "USD", "12.34"), 1234)
        self.assertEqual(encode("adyen", "payment", "JPY", "10"), 10)
        self.assertEqual(encode("adyen", "payment", "CLP", "10.50"), 1050)
        self.assertEqual(encode("adyen", "payment", "CVE", "250"), 250)
        self.assertEqual(encode("adyen", "payment", "IDR", "15000"), 15000)
        self.assertEqual(encode("adyen", "payment", "ISK", "5.25"), 525)
        self.assertEqual(encode("adyen", "payment", "UGX", "5000"), 5000)
        self.assertEqual(encode("adyen", "payment", "HUF", "10.45"), 1045)
        self.assertEqual(encode("adyen", "payment", "TWD", "800.45"), 80045)
        self.assertEqual(encode("adyen", "payment", "BHD", "10.125"), 10125)

    def test_adyen_payments_reject_unrepresentable(self) -> None:
        for cur, amt in [
            ("JPY", "10.1"),
            ("CVE", "10.50"),
            ("IDR", "10.50"),
            ("UGX", "10.50"),
            ("CLP", "10.001"),
            ("ISK", "5.001"),
            ("BHD", "10.1234"),
        ]:
            with self.subTest(cur=cur, amt=amt):
                with self.assertRaises(ValueError):
                    encode("adyen", "payment", cur, amt)

    def test_invalid_inputs(self) -> None:
        for bad in ["0", "0.00", "-5", "1e2", "12.3456789", "1000000000", "abc", ""]:
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):
                    encode("stripe", "charge", "USD", bad)


if __name__ == "__main__":
    unittest.main()
