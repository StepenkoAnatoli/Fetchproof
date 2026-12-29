# MAP - topic decomposition

## Topic

Compliance review of public Nominatim usage for mobile address feature (8000 daily users)

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public Nominatim endpoint, no auth key required | COVERED | U-1 |
| D-2 | Auth and credentials | Nominatim requires a valid HTTP User-Agent or Referer; no API key | COVERED | U-1, U-2 |
| D-3 | Rate limits and quotas | Hard cap of 1 req/s per IP; bulk/automated use prohibited | COVERED | U-1, U-2, U-3 |
| D-4 | ToS, licensing, legality of the intended use | Usage policy prohibits heavy use, requires attribution, forbids scheduled bulk reverse-geocoding | COVERED | U-1, U-2, U-4 |
| D-5 | Data schema and its stability | Nominatim JSON response fields; ODbL data license | COVERED | U-4 |
| D-6 | Freshness and staleness | OSM data updated continuously; hourly reverse-geocode batch is a policy violation regardless | DISMISSED | Not a blocking unknown; staleness is irrelevant if the batch is prohibited |
| D-7 | Cost at expected volume | Public instance is free but policy-limited; self-hosted or commercial alternatives have cost | COVERED | U-3, U-5 |
| D-8 | Runtime and platform limits | Mobile HTTP library User-Agent requirement; server-side scheduled script rate | COVERED | U-1, U-2 |
| D-9 | Output obtainability | Geocoding output is obtainable via compliant self-hosted or commercial Nominatim | COVERED | U-5 |

## Coverage notes

- D-1/D-2: Policy page specifies no API key but mandates valid User-Agent or Referer header.
- D-3: Policy states maximum 1 request per second; bulk use and automated scripts explicitly prohibited.
- D-4: Attribution to OpenStreetMap contributors required on all map/result displays; ODbL license applies.
- D-5: JSON schema is stable; ODbL governs derived data.
- D-6: Dismissed — hourly batch is a policy violation; staleness is moot.
- D-7: Public instance free but non-viable at scale; self-hosted or commercial options exist.
- D-8: No Referer and no custom User-Agent violates policy; scheduled server script violates bulk-use prohibition.
- D-9: Compliant path exists via self-hosted Nominatim or commercial geocoding API.