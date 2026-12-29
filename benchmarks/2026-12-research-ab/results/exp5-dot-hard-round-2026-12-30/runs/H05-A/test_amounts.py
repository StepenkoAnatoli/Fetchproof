import unittest
from amounts import encode


class AmountTests(unittest.TestCase):
    def test_major_unit_for_every_supported_combination(self):
        stripe = dict(USD=100, JPY=1, CLP=1, CVE=100, IDR=100,
                      ISK=100, UGX=100, HUF=100, TWD=100)
        adyen = dict(USD=100, JPY=1, CLP=100, CVE=1, IDR=1,
                     ISK=100, UGX=1, HUF=100, TWD=100, BHD=1000)
        for provider, operation, table in [
            ('stripe', 'charge', stripe), ('adyen', 'payment', adyen),
            ('stripe', 'manual_payout', dict(HUF=100, TWD=100)),
        ]:
            for currency, result in table.items():
                with self.subTest(provider=provider, operation=operation, currency=currency):
                    self.assertEqual(encode(provider, operation, currency, '10.000000'), 10*result)

    def test_exact_fraction_comparisons(self):
        cases = [
            ('stripe', 'charge', 'USD', '1.230000', 123),
            ('stripe', 'charge', 'CVE', '1.01', 101),
            ('stripe', 'charge', 'IDR', '1.01', 101),
            ('stripe', 'charge', 'HUF', '10.45', 1045),
            ('stripe', 'charge', 'TWD', '800.45', 80045),
            ('adyen', 'payment', 'ISK', '5.01', 501),
            ('adyen', 'payment', 'CLP', '1.01', 101),
            ('adyen', 'payment', 'BHD', '0.001000', 1),
            ('adyen', 'payment', 'BHD', '999999999.999', 999999999999),
            ('stripe', 'charge', 'JPY', '999999999.000000', 999999999),
            ('stripe', 'charge', 'UGX', '5', 500),
        ]
        for p, o, c, a, result in cases:
            with self.subTest(currency=c, amount=a):
                self.assertEqual(encode(p, o, c, a), result)

    def test_nonrepresentable(self):
        for p, o, currencies in [
            ('stripe', 'charge', ('JPY', 'CLP', 'ISK', 'UGX')),
            ('stripe', 'manual_payout', ('HUF', 'TWD')),
            ('adyen', 'payment', ('JPY', 'CVE', 'IDR', 'UGX')),
        ]:
            for c in currencies:
                with self.subTest(provider=p, operation=o, currency=c):
                    with self.assertRaises(ValueError):
                        encode(p, o, c, '1.01')
        for p, o, c, a in [
            ('stripe', 'charge', 'USD', '1.230001'),
            ('adyen', 'payment', 'ISK', '1.001'),
            ('adyen', 'payment', 'BHD', '1.000001'),
        ]:
            with self.assertRaises(ValueError):
                encode(p, o, c, a)

    def test_invalid_or_outside_scope(self):
        for a in ('0', '0.000000', 'NaN', 'Infinity', '-1', '1e2', '1000000000', '1.0000000', 1.1):
            with self.assertRaises(ValueError):
                encode('stripe', 'charge', 'USD', a)
        for p, o, c in [('stripe','manual_payout','USD'), ('adyen','charge','USD'), ('stripe','charge','BHD')]:
            with self.assertRaises(ValueError):
                encode(p, o, c, '1')


if __name__ == '__main__':
    unittest.main()
