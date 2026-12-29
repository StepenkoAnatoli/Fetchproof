# H03: Atomic SQLite importer (code)

Use CPython 3.13 on a normal SQLite build with foreign-key support. A preexisting on-disk database has empty tables:
```sql
CREATE TABLE P(id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE C(id INTEGER PRIMARY KEY, pid INTEGER NOT NULL REFERENCES P(id) DEFERRABLE INITIALLY DEFERRED);
```
Write `importer.py` exporting `batch_import(path, records)`. Each record is ('P', id, name) or ('C', id, pid); records may be a generator that raises midstream. Process supplied order, use explicit modern PEP 249 transaction control, enforce foreign keys, preserve exact text, support a child followed by its parent within the same batch, and return the number of applied records only after successful commit. On failure, leave the database unchanged, close your own connection and re-raise the original error. Do not change schema or use external dependencies. Assume no competing connections or infrastructure I/O failure. Explain why the setup, transaction and cleanup are correct.
