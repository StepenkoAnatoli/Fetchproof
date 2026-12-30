# T01-A run receipt

- Arm: A — ordinary web search and retrieval; no Fetchproof or paid service used.
- Observed search calls: 3 (one search, one open with two searches, one find). Search tools reported 0.6 s, 0.9 s, 0.3 s respectively, summing to 1.8 s of reported tool wall time. End-to-end run duration was not instrumented at start; not measured and not inferred from tool times.
- Visible assistant tool invocations up through receipt creation: 4 (3 web calls, 1 filesystem write); internal model turns not exposed, no estimate.
- Model identifier, token usage and cost not reported by the interface.
- Research sources inspected: official OSMF Nominatim Usage Policy (search and direct open); official OSMF Attribution Guidelines (search and section find). Other search results were not used as supporting authorities.
- No external communication, paid lookup, API call to Nominatim, traffic test, or service configuration change.
