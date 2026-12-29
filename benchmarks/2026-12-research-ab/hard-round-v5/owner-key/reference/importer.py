import sqlite3

def batch_import(path, records):
    con = sqlite3.connect(path, autocommit=True)
    try:
        con.execute("PRAGMA foreign_keys=ON")
        assert con.execute("PRAGMA foreign_keys").fetchone() == (1,)
        con.autocommit = False
        n = 0
        with con:
            for kind, a, b in records:
                sql = {"P": "INSERT INTO P(id,name) VALUES (?,?)", "C": "INSERT INTO C(id,pid) VALUES (?,?)"}[kind]
                con.execute(sql, (a,b))
                n += 1
        return n
    finally:
        con.close()
