# Brief - OpenStreetMap Nominatim public usage policy limits attribution autocomplete

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 3.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **corroboration/single-source** (U-01): U-01 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-02): U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-03): U-03 rests on E-01 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Review a proposed mobile address feature for 8,000 daily users targeting the public OpenStreetMap Nominatim instance (stock HTTP library User-Agent, no Referer, keystroke autocomplete, hourly scheduled server reverse-geocoding of saved locations, 4 peak requests in 1 second, hard-coded endpoint, no map/results attribution) and deliver a launch decision and compliant redesign grounded in the official Nominatim Usage Policy and OSM copyright/attribution rules.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Public Nominatim (nominatim.openstreetmap.org) enforces: absolute maximum 1 request/second per website/application (sum of traffic across all users); valid HTTP Referer or custom User-Agent identifying the app (stock HTTP library User-Agents forbidden); clear attribution under ODbL; apps must be able to switch providers without a software update and should use a proxy + caching; periodic app requests are treated as bulk geocoding (single-threaded, 1 machine, max 4 requests/minute for scripts >1 day or run at regular intervals, results must be cached—repeated identical queries risk blocking); auto-complete search is strictly forbidden ("will get you banned"); policy may change without notice; larger/regular workloads should use third-party providers or self-host Nominatim. | E-01 `operations.osmfoundation.org` (U-01, U-02, U-03, U-04) | P |
| OpenStreetMap data is licensed under ODbL (share-alike). Where OSM data is used, you must: (1) provide credit to OpenStreetMap by displaying the attribution notice (following OSMF Attribution Guidelines for the medium, e.g., map corner/results), and (2) make clear that the data is available under the Open Database License (generally by linking to https://www.openstreetmap.org/copyright). | E-03 `openstreetmap.org` (U-04) | P |

## Contradictions and how they were resolved

No contradictions between the OSMF Nominatim Usage Policy and the OpenStreetMap Copyright/License page (English authoritative version; the Greek-localized copy returned by Firecrawl's proxy explicitly defers to the English original).

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

**Do NOT ship as proposed.** The proposal violates nearly every requirement of the public Nominatim Usage Policy (auto-complete search is strictly forbidden and causes bans; 4 phones sending 1 req in the same second violates the 1 req/s per-application ceiling; stock HTTP library User-Agent with no Referer is prohibited; hourly reverse-geocoding of saved locations violates both caching rules and the 4 req/min single-threaded bulk limit; hard-coding the endpoint violates the switchability requirement; omitting attribution violates ODbL). Redesign by moving off `nominatim.openstreetmap.org` to a self-hosted Nominatim/autocomplete stack or commercial third-party provider behind your own caching backend proxy, eliminating repeated hourly reverse-geocoding, and adding required OpenStreetMap + ODbL attribution on both map and results screens.

## Next steps

1. Put a backend proxy + persistent result cache in front of geocoding so mobile apps never hard-code an upstream endpoint and can switch providers without an app update.
2. Replace `nominatim.openstreetmap.org` with a self-hosted Nominatim/autocomplete instance or commercial provider sized for 8,000 DAU, >=4 req/s peaks, and type-ahead autocomplete.
3. Stop hourly re-reverse-geocoding of unchanged saved locations; cache results and only re-query when coordinates change.
4. Add clear OpenStreetMap attribution and ODbL notice/link (`https://www.openstreetmap.org/copyright`) on both map and results screens.
