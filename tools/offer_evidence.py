"""Check a commercial research worksheet for gaps. Existing preflight remains authoritative."""
import datetime
import json
import sys
from urllib.parse import urlsplit


def gaps(rows, today):
    missing = {"competitor","price","market"}
    issues = []
    for i,row in enumerate(rows,1):
        kind = row.get("kind")
        required = ["claim","quote","capture","reviewer","source","checked"]
        if kind=="price":
            required.extend(["currency","unit","plan"])
        if any(not isinstance(row.get(k),str) or not row[k].strip() for k in required):
            issues.append([i,"incomplete"])
            continue
        try:
            url = urlsplit(row["source"])
            days = (today-datetime.date.fromisoformat(row["checked"])).days
            if url.scheme!="https" or not url.hostname or not 0<=days<=30:
                raise ValueError
        except ValueError:
            issues.append([i,"review source and date"])
            continue
        if row.get("primary") is not True or row.get("supported") is not True:
            issues.append([i,"pending source review"])
            continue
        missing.discard(kind)
    return {"missing":sorted(missing),"issues":issues}


if __name__=="__main__":
    report=gaps(json.load(sys.stdin),datetime.date.today())
    print(json.dumps(report))
    sys.exit(2 if any(report.values()) else 0)
