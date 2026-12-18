import unittest
import datetime
if __package__:
    from .offer_evidence import gaps
else:
    from offer_evidence import gaps


class Review(unittest.TestCase):
    def test_checks(self):
        now=datetime.date(2026,12,18)
        rows=[dict(kind=k,claim="fact",quote="support",capture="E-01",source="https://example.org",
                   checked=str(now),reviewer="editor",primary=True,supported=True,
                   currency="USD",plan="A",unit="month") for k in ("competitor","price","market")]
        self.assertFalse(any(gaps(rows,now).values()))
        for key,val in (("currency",""),("primary",1),("supported",False),("checked","2026-01-01")):
            report=gaps([rows[0],dict(rows[1],**{key:val}),rows[2]],now)
            self.assertEqual(report["missing"],["price"])
            self.assertTrue(report["issues"])
