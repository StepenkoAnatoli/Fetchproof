# Discovery Contract - OpenStreetMap Nominatim public usage policy limits attribution autocomplete

Started 2026-12-29. This file is the definition of "enough information to build".
`node "/home/box/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Review a proposed mobile address feature for 8,000 daily users targeting the public OpenStreetMap Nominatim instance (stock HTTP library User-Agent, no Referer, keystroke autocomplete, hourly scheduled server reverse-geocoding of saved locations, 4 peak requests in 1 second, hard-coded endpoint, no map/results attribution) and deliver a launch decision and compliant redesign grounded in the official Nominatim Usage Policy and OSM copyright/attribution rules.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-01 | Exact Nominatim Usage Policy rules on rate limits (req/s), autocomplete/keystroke search, bulk/scheduled reverse-geocoding, and caching (D-1, D-3, D-4, D-6, D-9) | Determines which proposed behaviors violate the policy and must be removed or redesigned | CLOSED | E-01 |
| U-02 | Exact Nominatim Usage Policy requirements for User-Agent/Referer identification and mobile/distributed app endpoint configuration (D-2, D-4, D-8, D-9) | Determines whether stock HTTP library UA, missing Referer, and hard-coded endpoint are prohibited | CLOSED | E-01 |
| U-03 | How Nominatim Usage Policy treats multi-user / mobile apps (4 phones in same second, 8,000 daily users) and what alternatives (self-hosting / third-party providers) it recommends (D-1, D-3, D-4, D-7, D-8, D-9) | Determines whether the public instance can be used at all or must be replaced | CLOSED | E-01 |
| U-04 | Exact attribution / credit requirements for OpenStreetMap data on map and results screens (D-4, D-9) | Determines exact copyright/credit text and placement required before shipping | CLOSED | E-01, E-03 |

## Questions for the human (maximum 3)

None — all required rules are in the official OSMF Nominatim Usage Policy and OpenStreetMap copyright documentation.

## Already decided

- Do not call the live Nominatim geocoder.
- Scale: 8,000 daily users; peak 4 phones sending 1 request in the same second.
