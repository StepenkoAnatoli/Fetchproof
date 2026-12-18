# Flag missing or stale evidence in commercial research worksheets

Use `python tools/offer_evidence.py < worksheet.json` as an optional editorial check before a pricing or positioning brief. Each row records kind (price, competitor or market), claim, quote, capture ID, source URL, checked date (YYYY-MM-DD), reviewer, and two explicit boolean decisions primary and supported. A price needs plan, currency and unit. See the test for shape. Use real first-party captures for work.

This worksheet uses a 30-day freshness window as a local editorial choice. Review issues and absent categories on exit 2. Inspect exclusions and contradicting evidence by hand. A URL and reviewer assertion cannot establish provenance. Still run the existing Fetchproof preflight, validate captures and write the judged handoff. No fetched content or kit settings are altered.

Run the focused test with `cd tools && python -m unittest test_offer_evidence`.
