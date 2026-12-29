# H06-A run receipt

- Method: one approved runner web search, followed by six official public HTML scrapes.
- Search credits: 2. Scrape credits: 6 (each raw result metadata reports 1). Total: 8/24 credits based on returned receipts.
- Search output: search-1.json. Raw scrape stdout: scrape-1.json to scrape-6.json; each has a leading Scrape ID line followed by a JSON object including markdown, raw HTML and metadata. All six metadata HTTP statuses are 200.
- An initial JSON parser expected pure JSON but found the Scrape ID prefix; corrected by reading the JSON after the first newline. No repeat provider request was made for that capture.
- Android documentation and Google Play policy only. No device, code execution against Android, or non-approved web provider. Recommendations are a documentation-based engineering design, not measured SLA.
- No Fetchproof. No other runs consulted.
