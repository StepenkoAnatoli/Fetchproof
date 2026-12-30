"""Offline unit tests for amounts.encode."""

from __future__ import annotations

import unittest

from amounts import encode


class TestAmountsEncode(unittest.TestCase):
    def test_stripe_charges_standard_and_zero_decimal(self) -> None:
        self.assertEqual(encode("stripe", "charge", "USD", "10.25"), 1025)
        self.assertEqual(encode("stripe", "charge", "CVE", "12.34"), 1234)
        self.assertEqual(encode("stripe", "charge", "IDR", "1500.50"), 150050)
        self.assertEqual(encode("stripe", "charge", "HUF", "10.45"), 1045)
        self.assertEqual(encode("stripe", "charge", "TWD", "800.45"), 80045)
        self.assertEqual(encode("stripe", "charge", "JPY", "500"), 500)
        self.assertEqual(encode("stripe", "charge", "JPY", "500.00"), 500)
        self.assertEqual(encode("stripe", "charge", "CLP", "1000"), 1000)

    def test_stripe_charges_special_cases_isk_ugx(self) -> None:
        self.assertEqual(encode("stripe", "charge", "ISK", "5"), 500)
        self.assertEqual(encode("stripe", "charge", "ISK", "5.00"), 500)
        self.assertEqual(encode("stripe", "charge", "UGX", "5"), 500)
        with self.assertRaises(ValueError):
            encode("stripe", "charge", "ISK", "5.50")
        with self.assertRaises(ValueError):
            encode("stripe", "charge", "UGX", "5.01")

    def test_stripe_manual_payout_huf_twd(self) -> None:
        self.assertEqual(encode("stripe", "manual_payout", "HUF", "10"), 1000)
        self.assertEqual(encode("stripe", "manual_payout", "HUF", "10.00"), 1000)
        self.assertEqual(encode("stripe", "manual_payout", "TWD", "800"), 80000)
        with self.assertRaises(ValueError):
            encode("stripe", "manual_payout", "HUF", "10.45")
        with self.assertRaises(ValueError):
            encode("stripe", "manual_payout", "TWD", "800.45")

    def test_adyen_payments_including_iso_divergences_and_bhd(self) -> None:
        self.assertEqual(encode("adyen", "payment", "USD", "10.00"), 1000)
        self.assertEqual(encode("adyen", "payment", "JPY", "10"), 10)
        self.assertEqual(encode("adyen", "payment", "CLP", "10.50"), 1050)
        self.assertEqual(encode("adyen", "payment", "ISK", "10.50"), 1050)
        self.assertEqual(encode("adyen", "payment", "CVE", "10"), 10)
        self.assertEqual(encode("adyen", "payment", "IDR", "1000"), 1000)
        self.assertEqual(encode("adyen", "payment", "UGX", "500"), 500)
        self.assertEqual(encode("adyen", "payment", "HUF", "10.45"), 1045)
        self.assertEqual(encode("adyen", "payment", "TWD", "800.45"), 80045)
        self.assertEqual(encode("adyen", "payment", "BHD", "10.125"), 10125)

    def test_rejects_unrepresentable_fractions_and_invalid_inputs(self) -> None:
        for args in [
            ("stripe", "charge", "USD", "10.001"),
            ("stripe", "charge", "JPY", "10.5"),
            ("stripe", "charge", "CLP", "10.5"),
            ("adyen", "payment", "CVE", "10.50"),
            ("adyen", "payment", "IDR", "10.50"),
            ("adyen", "payment", "UGX", "10.5"),
            ("adyen", "payment", "BHD", "10.1234"),
            ("stripe", "charge", "USD", "0"),
            ("stripe", "charge", "USD", "-5"),
            ("stripe", "charge", "USD", "1e2"),
            ("stripe", "manual_payout", "USD", "10"),
            ("stripe", "charge", "BHD", "10"),
        ]:
            with self.subTest(args=args):
                with self.assertRaises(ValueError):
                    encode(*args)


if __name__ == "__main__":
    unittest.main()
