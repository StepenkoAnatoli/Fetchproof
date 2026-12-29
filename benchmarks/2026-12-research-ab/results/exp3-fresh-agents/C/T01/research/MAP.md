# MAP - topic decomposition

## Topic

OpenStreetMap Nominatim public usage policy limits attribution autocomplete

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public Nominatim usage policy vs self-hosted / third-party providers | COVERED | U-01, U-03 |
| D-2 | Auth and credentials | Required identification headers (User-Agent / Referer) instead of API keys | COVERED | U-02 |
| D-3 | Rate limits and quotas | Maximum 1 req/s, single-threaded, bulk/scheduled usage, peak concurrency across 8,000 daily users | COVERED | U-01, U-03 |
| D-4 | ToS, licensing, legality of the intended use | Acceptable use rules (autocomplete, caching, scheduled reverse-geocoding, app hard-coding) and ODbL/OSM attribution | COVERED | U-01, U-02, U-03, U-04 |
| D-5 | Data schema and its stability | Not a schema question; policy governs usage and attribution | DISMISSED | Policy compliance and redesign decision; response JSON schema is not in question |
| D-6 | Freshness and staleness | Caching requirements for results vs hourly re-geocoding of saved locations | COVERED | U-01 |
| D-7 | Cost at expected volume | Public instance is donated/free with strict non-heavy-use rules; 8,000 daily users may require self-hosting or commercial provider | COVERED | U-03 |
| D-8 | Runtime and platform limits | Mobile app distribution requirements (no hard-coded endpoint / kill-switch / ability to switch providers) | COVERED | U-02, U-03 |
| D-9 | Output obtainability | Whether the proposed mobile address feature can legally/technically run on the public Nominatim instance | COVERED | U-01, U-02, U-03, U-04 |

## Coverage notes (per dimension)

- D-1: Covered by U-01, U-03 (public Nominatim usage policy and alternatives).
- D-2: Covered by U-02 (custom User-Agent / Referer identification rules).
- D-3: Covered by U-01, U-03 (1 req/s max, peak concurrency of 4 phones/sec, 8,000 daily users).
- D-4: Covered by U-01, U-02, U-03, U-04 (autocomplete ban, scheduled bulk reverse-geocoding, caching, OSM/ODbL attribution).
- D-5: Dismissed (API payload schema not at issue).
- D-6: Covered by U-01 (caching requirement vs hourly reverse-geocoding).
- D-7: Covered by U-03 (public donated service vs self-hosted/commercial provider for 8,000 daily users).
- D-8: Covered by U-02, U-03 (mobile app requirements: configurable endpoint / switchability).
- D-9: Covered by U-01..U-04 (launch decision and compliant redesign).
