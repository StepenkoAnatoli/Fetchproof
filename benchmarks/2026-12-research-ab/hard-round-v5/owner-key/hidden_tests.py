"""Owner-only deterministic group tests. Run untrusted submissions separately in an
offline disposable process/container with no secrets, CPU/time/memory caps and a temporary working directory.
Usage: python3.13 hidden_tests.py H03 /path/to/importer.py
       python3.13 hidden_tests.py H05 /path/to/amounts.py
Machine output: one Hxx.i PASS/FAIL per group; grade source support separately.
"""
import importlib.util
import sqlite3
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

def load(path):
    spec = importlib.util.spec_from_file_location("candidate", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def schema(path):
    con = sqlite3.connect(path, autocommit=True)
    try:
        con.executescript(
            "CREATE TABLE P(id INTEGER PRIMARY KEY, name TEXT NOT NULL);"
            "CREATE TABLE C(id INTEGER PRIMARY KEY, pid INTEGER NOT NULL "
            "REFERENCES P(id) DEFERRABLE INITIALLY DEFERRED);"
        )
    finally:
        con.close()

def rows(path):
    con = sqlite3.connect(path)
    try:
        return (con.execute("SELECT * FROM P ORDER BY id").fetchall(),
                con.execute("SELECT * FROM C ORDER BY id").fetchall())
    finally:
        con.close()

def run_import(path, records, expected, expected_error=None, identity=None, check_closed=False):
    original = sqlite3.connect
    owned = []
    def tracked(*a, **kw):
        con = original(*a, **kw)
        owned.append(con)
        return con
    with tempfile.TemporaryDirectory() as directory:
        db = Path(directory)/"test.sqlite"
        schema(db)
        with patch("sqlite3.connect", side_effect=tracked):
            candidate = load(path)
            try:
                result = candidate.batch_import(db, records)
            except BaseException as e:
                if expected_error is None or not isinstance(e, expected_error):
                    raise
                if identity is not None:
                    assert e is identity, "must re-raise original exception"
            else:
                assert expected_error is None, "expected an exception"
                assert type(result) is int and result == expected, "incorrect return"
        if check_closed:
            assert owned, "no tracked connection"
            for con in owned:
                try:
                    con.execute("SELECT 1")
                except sqlite3.ProgrammingError:
                    pass
                else:
                    con.close()
                    raise AssertionError("owned connection remained open")
        if expected_error is None:
            wanted = ([(1, "O'Brien; café")], [(1,1)]) if records[0][0] == "P" else ([(7,"late")], [(1,7)])
            assert rows(db) == wanted, "wrong database rows"
        else:
            assert rows(db) == ([],[]), "partial batch persists"

def h03(path):
    failure = RuntimeError("read failed")
    def generated():
        yield ("P",1,"one")
        raise failure
    return [
        lambda:run_import(path,[("P",1,"O'Brien; café"),("C",1,1)],2),
        lambda:run_import(path,[("C",1,7),("P",7,"late")],2),
        lambda:run_import(path,[("P",1,"one"),("C",1,99)],None,sqlite3.IntegrityError),
        lambda:run_import(path,[("P",1,"one"),("P",1,"dupe")],None,sqlite3.IntegrityError),
        lambda:run_import(path,generated(),None,RuntimeError,identity=failure,check_closed=True)
    ]

def h05(path):
    def check(cases):
        encode=load(path).encode
        for provider,op,currency,amount,expected in cases:
            if expected is None:
                try:
                    encode(provider,op,currency,amount)
                except ValueError:
                    continue
                raise AssertionError("unrepresentable amount accepted")
            result=encode(provider,op,currency,amount)
            assert type(result) is int and result==expected,(provider,op,currency,amount,result,expected)
    both=[("stripe","charge"),("adyen","payment")]
    pairs=[(p,o,c,a,v) for p,o in both for c,a,v in [("USD","12.34",1234),("JPY","12",12),("JPY","12.5",None)]]
    exceptions=[]
    for c,sa,ad in [("CLP",100,10000),("CVE",10000,100),("IDR",10000,100)]:
        exceptions.extend([("stripe","charge",c,"100",sa),("adyen","payment",c,"100",ad)])
    special=[]
    for c,ad in [("ISK",50000),("UGX",500)]:
        special.extend([("stripe","charge",c,"500",50000),("stripe","charge",c,"500.01",None),("adyen","payment",c,"500",ad)])
    payouts=[]
    for c in ("HUF","TWD"):
        payouts.extend([("stripe","charge",c,"1000.45",100045),("stripe","manual_payout",c,"1000.45",None),("stripe","manual_payout",c,"1000",100000)])
    exact=[("adyen","payment","BHD","1.234",1234),("adyen","payment","BHD","1.2345",None)]+[(p,o,"USD","1.005",None) for p,o in both]
    return [lambda c=c:check(c) for c in (pairs,exceptions,special,payouts,exact)]

def main():
    if len(sys.argv)!=3 or sys.argv[1] not in ("H03","H05"):
        raise SystemExit(__doc__)
    task,path=sys.argv[1],Path(sys.argv[2]).resolve()
    if task=="H03" and sys.version_info[:2]!=(3,13):
        raise SystemExit("H03 must be checked with CPython 3.13")
    checks=h03(path) if task=="H03" else h05(path)
    ok=0
    for i,check in enumerate(checks,1):
        try:check()
        except Exception as e: print(f"{task}.{i} FAIL ({type(e).__name__}): {e}")
        else: print(f"{task}.{i} PASS");ok+=1
    print(f"Code groups passed: {ok}/5; citation/support grading pending")
    return int(ok!=5)
if __name__=="__main__":
    raise SystemExit(main())
