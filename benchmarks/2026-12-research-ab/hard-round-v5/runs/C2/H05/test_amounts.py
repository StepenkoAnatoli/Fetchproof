"""Offline unit tests for amounts.encode."""

import unittest
from amounts import encode


class TestAmountsEncode(unittest.TestCase):
    def test_stripe_charges_standard_and_zero_decimal(self):
        self.assertEqual(encode("stripe", "charge", "USD", "10.99"), 1099)
        self.assertEqual(encode("stripe", "charge", "USD", "10"), 1000)
        self.assertEqual(encode("stripe", "charge", "JPY", "500"), 500)
        self.assertEqual(encode("stripe", "charge", "JPY", "500.00"), 500)
        self.assertEqual(encode("stripe", "charge", "CLP", "1250"), 1250)
        self.assertEqual(encode("stripe", "charge", "CVE", "12.34"), 1234)
        self.assertEqual(encode("stripe", "charge", "IDR", "100.50"), 10050)
        self.assertEqual(encode("stripe", "charge", "HUF", "10.45"), 1045)
        self.assertEqual(encode("stripe", "charge", "TWD", "800.45"), 80045)

    def test_stripe_charges_special_cases_isk_ugx(self):
        self.assertEqual(encode("stripe", "charge", "ISK", "5"), 500)
        self.assertEqual(encode("stripe", "charge", "ISK", "5.00"), 500)
        self.assertEqual(encode("stripe", "charge", "UGX", "5"), 500)
        self.assertEqual(encode("stripe", "charge", "UGX", "5.00"), 500)
        with self.assertRaises(ValueError):
            encode("stripe", "charge", "ISK", "5.50")
        with self.assertRaises(ValueError):
            encode("stripe", "charge", "UGX", "5.01")

    def test_stripe_manual_payouts_huf_twd(self):
        self.assertEqual(encode("stripe", "manual_payout", "HUF", "10"), 1000)
        self.assertEqual(encode("stripe", "manual_payout", "HUF", "10.00"), 1000)
        self.assertEqual(encode("stripe", "manual_payout", "TWD", "800"), 80000)
        with self.assertRaises(ValueError):
            encode("stripe", "manual_payout", "HUF", "10.45")
        with self.assertRaises(ValueError):
            encode("stripe", "manual_payout", "TWD", "800.45")
        with self.assertRaises(ValueError):
            encode("stripe", "manual_payout", "USD", "10")

    def test_adyen_payments(self):
        self.assertEqual(encode("adyen", "payment", "USD", "10.99"), 1099)
        self.assertEqual(encode("adyen", "payment", "JPY", "10"), 10)
        self.assertEqual(encode("adyen", "payment", "CLP", "10.50"), 1050)
        self.assertEqual(encode("adyen", "payment", "CVE", "10"), 10)
        self.assertEqual(encode("adyen", "payment", "IDR", "1000"), 1000)
        self.assertEqual(encode("adyen", "payment", "ISK", "5.50"), 550)
        self.assertEqual(encode("adyen", "payment", "UGX", "500"), 500)
        self.assertEqual(encode("adyen", "payment", "HUF", "10.45"), 1045)
        self.assertEqual(encode("adyen", "payment", "TWD", "800.45"), 80045)
        self.assertEqual(encode("adyen", "payment", "BHD", "10"), 10000)
        self.assertEqual(encode("adyen", "payment", "BHD", "10.125"), 10125)

    def test_unrepresentable_and_invalid_inputs_raise_value_error(self):
        for args in [
            ("stripe", "charge", "USD", "10.999"),
            ("stripe", "charge", "JPY", "10.5"),
            ("stripe", "charge", "CLP", "10.5"),
            ("adyen", "payment", "CVE", "10.5"),
            ("adyen", "payment", "IDR", "10.01"),
            ("adyen", "payment", "UGX", "5.5"),
            ("adyen", "payment", "BHD", "10.1234"),
            ("stripe", "charge", "USD", "0"),
            ("stripe", "charge", "USD", "-10"),
            ("stripe", "charge", "USD", "1e2"),
            ("stripe", "charge", "usd", "10"),
            ("stripe", "charge", "BHD", "10"),
        ]:
            with self.subTest(args=args):
                with self.assertRaises(ValueError):
                    encode(*args)


if __name__ == "__main__":
    unittest.main()
