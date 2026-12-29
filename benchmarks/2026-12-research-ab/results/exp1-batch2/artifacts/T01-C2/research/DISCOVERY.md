# Discovery Contract - Compliance review of public Nominatim usage for mobile address feature (8000 daily users)

Started 2026-12-29.

## Build intent

Determine whether the described mobile address feature (8,000 daily users, keystroke autocomplete, hourly server-side reverse-geocode batch, no User-Agent/Referer, no attribution) may legally and operationally ship against the public OpenStreetMap Nominatim instance, and if not, produce a compliant redesign with concrete operating limits.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-1 | Exact text of OSMF Nominatim Usage Policy (rate limit, prohibited uses, identification requirements, attribution) | Core compliance gate | CLOSED | E-1 |
| U-2 | OSM wiki Nominatim usage policy page (may have additional detail or differ) | Cross-reference for policy details | CLOSED | E-2 |
| U-3 | Community discussion: practical enforcement, bulk-use interpretation | Confirms real-world application of policy | CLOSED | E-3 |
| U-4 | ODbL attribution requirements for displayed geocoding results | Attribution compliance | CLOSED | E-4 |
| U-5 | Nominatim API documentation (endpoints, parameters, response schema) | Needed for compliant implementation design | CLOSED | E-5 |
| U-6 | Commercial/self-hosted alternatives and their limits | Needed for compliant redesign recommendation | CLOSED | E-6 |

## Already decided

- The public Nominatim instance at nominatim.openstreetmap.org is the proposed endpoint.
- 8,000 daily active users; keystroke-per-request autocomplete; hourly server-side reverse-geocode batch.
- No Referer header; no User-Agent customization; no attribution displayed.
