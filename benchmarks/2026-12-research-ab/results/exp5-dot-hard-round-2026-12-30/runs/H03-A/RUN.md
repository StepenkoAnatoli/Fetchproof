# H03-A receipt

- Research: one successful search, two successful scrapes; one additional search was refused before execution by runner's session cap. No alternate backend or Fetchproof used.
- Raw scrape output preserved in `python-docs.json`, `sqlite-fk.json` (runner's Scrape ID line followed by JSON). Initial search stdout had not been redirected, so `search-python.json` contains the copied JSON returned in the tool output; it is not a byte-for-byte captured stdout file. The refused second search produced no JSON.
- Meter call deltas shown by runner: 4 + 7 + 3 = 14; first search response reports 2 credits itself. Shared balance changed from 1788 at session start to 1765 at last scrape end (23 credits); there were observed changes between calls, so these counters cannot isolate this run's actual charge under concurrency. The guarded extra call was refused, and no additional provider call was made.
- Local code and tests: `importer.py`, `test_importer.py`, `TEST.log`; 6/6 tests passed on CPython 3.13.5 / SQLite 3.46.1. Tests used temporary on-disk databases, no external network, no hidden tests.
- Sources read: official CPython 3.13 sqlite3 reference and official SQLite foreign key documentation. Limit: no other builds or infrastructure failures tested.
