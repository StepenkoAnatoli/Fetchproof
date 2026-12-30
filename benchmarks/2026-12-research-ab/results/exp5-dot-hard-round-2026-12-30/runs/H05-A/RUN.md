# H05-A receipt

- Task started by runner begin.
- Official-source research: 2 search calls (4 credits) and 2 scrape calls (2 credits), all exited 0 according to METER-CALLS.jsonl; total 6 credits of 24 cap. Raw search results and raw scrape responses retained; scrape JSON also separated from the runner's scrape-ID header.
- Used Stripe and Adyen official HTML documentation only for final factual rules. No alternate provider, Fetchproof, other arms, grading key or PSP transactions.
- Artifacts: ANSWER.md, amounts.py, test_amounts.py, TEST.log, stripe/adyen search and page captures.
- Tests: 4 unittest methods, all passing, plus parameterized cases. No external calls in tests.
- Limitations: scoped amount representability only; no live provider validation.
