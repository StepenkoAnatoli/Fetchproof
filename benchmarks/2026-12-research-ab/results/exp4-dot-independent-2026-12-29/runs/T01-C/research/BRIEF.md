# Brief - We use the public OpenStreetMap Nominatim service (nominatim.openstreetmap.org) in a mobile app for 8,000 daily users. Clients use a stock HTTP library User-Agent, no Referer, and want address autocomplete. Is this allowed under the usage policy? What exactly must change?

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 5.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **collection-attempts/unknown-attempted** (U-5): U-5 is KNOWN-UNKNOWN with no recorded fetch attempt - an unreachable fact should have been reached for
- **corroboration/single-source** (U-1): U-1 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-2): U-2 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-3): U-3 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-4): U-4 rests on E-01 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Determine whether the described mobile app can use the OSMF public Nominatim endpoint and identify mandatory policy changes and practical architecture. No implementation or capacity test; distinguish verifiable policy from app load that daily-user count cannot establish.

## What we verified

| Claim | Source | Type |
|---|---|---|
| The OSMF policy only covers its public host. Requirements and Websites and Apps require app-identifying Referer or User-Agent (not stock HTTP library), clear attribution, ODbL, moderate direct user-triggered usage with an absolute one-request-per-second ceiling aggregated across the whole app, switchable service without an update, and proxy/caching if possible. Unacceptable Use expressly bans autocomplete, even client-side; resellers and geocoding-primary apps require their own service. Periodic/bulk requests are discouraged and additional restrictions apply. Privacy bars submission of personal/confidential material. Changes to this Policy warns access may be withdrawn; Alternatives identifies commercial providers or self-hosting. [quote: The following uses are strictly forbidden and will get you banned:] | E-01 `operations.osmfoundation.org` (U-1, U-2, U-3, U-4) | P |

## Contradictions and how they were resolved

No contradiction within the only governing source. Independent corroboration was not attempted: the OSM Foundation’s own public-host policy is the authoritative source for this specific question. No public source can establish this app’s actual demand; U-5 remains unknown.

## Known unknowns

- **U-5** - Real app peak requests, caching and usage shape for 8,000 users (D-3, D-7)
  - Day-one verification: Before any production use, measure aggregate peak and sustained requests, cache misses, periodic jobs and total workload in an internal test; confirm the number is moderate with OSMF if in doubt. Do not test by loading the public endpoint.

## Decision

Do not ship the described configuration. First remove autocomplete from the public OSMF endpoint (or migrate autocomplete to a provider explicitly permitting it); configure a remote-switchable backend with identifying User-Agent, aggregate rate control and shared caching for a permissible direct-user-search fallback. Display attribution and follow ODbL; never send personal or confidential data. Confirm app-wide workload fits all policy conditions before enabling; no load testing against public service. If geocoding is the primary function, run your own service. No code or provider selection is part of this scope.

## Next steps

1. Read the reviewed Contradictions and Decision sections above before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=6547a8be5c232015 inputs=b820e28d51c1bc31 gate=pass -->
