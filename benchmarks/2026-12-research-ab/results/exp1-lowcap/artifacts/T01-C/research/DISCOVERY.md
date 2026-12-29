# Discovery Contract - Compliance review of public Nominatim usage for mobile address feature (8000 daily users)

Started 2026-12-29.

## Build intent

Determine whether the described mobile address feature — using the public OSM Nominatim instance with 8,000 daily users, per-keystroke autocomplete, hourly server-side reverse-geocoding, no Referer header, no custom User-Agent, and no attribution — complies with Nominatim's usage policy. Produce a launch decision and a compliant redesign specifying all operating limits that affect the design.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-1 | Exact text of Nominatim Usage Policy (operations.osmfoundation.org) | Defines all hard rules: rate limit, User-Agent, bulk prohibition, attribution | CLOSED | E-1 |
| U-2 | OSM Wiki Nominatim usage policy page | Secondary authoritative source; may contain additional detail on headers and attribution | CLOSED | E-2 |
| U-3 | Community discussion on rate limits and production use | Confirms practical enforcement and alternatives | CLOSED | E-3 |
| U-4 | ODbL attribution requirements for displayed results | Determines what credit text and link must appear | CLOSED | E-4 |
| U-5 | Self-hosted Nominatim and commercial alternative options | Needed to specify compliant redesign paths | CLOSED | E-5 |

## Already decided

- The public Nominatim instance is the proposed endpoint.
- 8,000 daily users with per-keystroke search and hourly server-side reverse-geocoding batch.
- No Referer header, no custom User-Agent, no attribution currently implemented.