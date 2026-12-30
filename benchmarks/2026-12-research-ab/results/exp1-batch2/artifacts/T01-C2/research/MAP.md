# MAP - topic decomposition

## Topic

Compliance review of public Nominatim usage for mobile address feature (8000 daily users)

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public Nominatim instance – no key required, but policy-governed | COVERED | U-1 |
| D-2 | Auth and credentials | No API key; identification via valid HTTP User-Agent and Referer required by policy | COVERED | U-1, U-2 |
| D-3 | Rate limits and quotas | Hard 1 req/s limit per IP; bulk/batch rules; no SLA | COVERED | U-1, U-2, U-3 |
| D-4 | ToS, licensing, legality of the intended use | ODbL data license; OSMF Nominatim Usage Policy; attribution requirements | COVERED | U-1, U-4 |
| D-5 | Data schema and its stability | JSON response fields; reverse-geocode endpoint | COVERED | U-5 |
| D-6 | Freshness and staleness | OSM data update cadence; hourly reverse-geocode batch implications | COVERED | U-1, U-3 |
| D-7 | Cost at expected volume | Free but policy-capped; self-hosting or commercial alternative costs | COVERED | U-1, U-6 |
| D-8 | Runtime and platform limits | Mobile HTTP client identification; server-side batch script constraints | COVERED | U-1, U-2 |
| D-9 | Output obtainability | Geocoding and reverse-geocoding outputs exist and are documented | COVERED | U-5 |

## Coverage notes

- D-1/D-2: OSMF policy page is the primary source; no key needed but User-Agent + Referer mandatory.
- D-3: 1 req/s stated in policy; bulk use explicitly prohibited on public instance.
- D-4: ODbL license requires attribution; policy prohibits heavy/commercial use without self-hosting.
- D-5/D-9: Nominatim API docs cover JSON schema for forward and reverse geocoding.
- D-6: Hourly batch reverse-geocoding of saved locations is bulk use, prohibited.
- D-7: Public instance is free but non-commercial/low-volume only; alternatives exist.
- D-8: Missing User-Agent and Referer are policy violations; mobile keystroke-per-request is bulk.
