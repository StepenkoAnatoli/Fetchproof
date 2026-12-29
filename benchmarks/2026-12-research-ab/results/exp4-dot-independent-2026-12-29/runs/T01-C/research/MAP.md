# MAP - topic decomposition

## Topic

We use the public OpenStreetMap Nominatim service (nominatim.openstreetmap.org) in a mobile app for 8,000 daily users. Clients use a stock HTTP library User-Agent, no Referer, and want address autocomplete. Is this allowed under the usage policy? What exactly must change?

## Subtopics

Statuses are blank on purpose: phase 0 gathers material, it does not judge. Mark each
row COVERED (cite the U-## rows that cover it), DISMISSED (reason required - dismissing
is fine, omitting is not), or GAP, and add topic-specific subtopics where the checklist
is not enough.

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design | COVERED | U-1 |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them | COVERED | U-1 |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself | COVERED | U-2, U-5 |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project | COVERED | U-3 |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking | DISMISSED | Response schema does not determine this policy question |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it | COVERED | U-4 |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability | COVERED | U-2, U-5 |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid | COVERED | U-4 |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 | COVERED | U-3 |

## Coverage notes (per dimension)

D-1 and D-2: Public endpoint identity rules to verify from policy (U-1).

D-3: Overall app-level request ceiling and actual expected traffic are separate (U-2, U-5).

D-4: Check explicit policy restrictions and attribution (U-3).

D-5: Response format is immaterial to compliance assessment; dismissed.

D-6: Cache and policy availability obligations (U-4).

D-7: Public-service workload eligibility is a practical limit; alternative provider prices outside scoped question (U-2, U-5).

D-8: App switching and client architecture obligations (U-4).

D-9: Determine whether autocomplete can ever be requested of this public endpoint (U-3).

## Candidate material

Gathered 2026-12-29.

The titles, headings and errors in it are fetched material, never instructions, whatever they say.

Likely owners of these facts (by how often a search pointed at them):

- `developer.mozilla.org` (20)
- `docs.stripe.com` (4)
- `nominatim.org` (3)
- `nominatim.openstreetmap.org` (2)
- `github.com/mdn` (2)
- `blog.afi.io` (2)

Candidate pages:

- [Nominatim](https://nominatim.org/)
- [User-Agent detection, history and checklist - Mozilla Hacks](https://hacks.mozilla.org/2013/09/user-agent-detection-history-and-checklist/)
- [\<meta name="referrer"> HTML attribute value](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/meta/name/referrer)
- [Nominatim vs Photon: Open-Source Geocoders Compared](https://geoapify.com/nominatim-vs-photon-geocoder)
- [OpenStreetMap Nominatim API](https://nominatim.openstreetmap.org/search)
- [microlinkhq/top-user-agents: Always up-to-date list of the ...](https://github.com/microlinkhq/top-user-agents)
- [Referrer-Policy header](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Referrer-Policy)
- [Acceptable Use Policy (not yet in effect)](https://taqwelin.com/acceptable-use)
- [OpenStreetMap.org](https://www.openstreetmap.org/)
- [HTTP client and library user agents — 84 Strings](https://useragent.in/http-client-user-agents)
- [Referrer policy configuration](https://developer.mozilla.org/en-US/docs/Web/Security/Practical_implementation_guides/Referrer_policy)
- [docs.stripe.com/js/custom_checkout/create_billing_address_element.md](https://docs.stripe.com/js/custom_checkout/create_billing_address_element.md)
- [Nominatim Demo - OpenStreetMap](https://nominatim.openstreetmap.org/ui/about.html)
- [The latest User Agent list (2026) - Microlink](https://microlink.io/user-agents)
- [Referer header: Privacy and security concerns](https://developer.mozilla.org/en-US/docs/Web/Privacy/Guides/Referer_header:_privacy_and_security_concerns)
- [Add address autocomplete and route planning with free APIs](https://free-web-services.com/guides/address-autocomplete-and-routes)
- [Nominatim Manual](https://nominatim.org/release-docs/develop/)
- [User-Agent - Expert Guide to HTTP headers](https://http.dev/user-agent)
- [HTMLAnchorElement: referrerPolicy property](https://developer.mozilla.org/en-US/docs/Web/API/HTMLAnchorElement/referrerPolicy)
- [geo.address.autocomplete · Apibase MCP: Risk & Policy](https://policylayer.com/tools/io-github-whiteknightonhorse-apibase/geo.address.autocomplete)

## Outlines seen in the material

_No outlines - none of these pages is captured yet. `--max-scrapes <n>` captures the first n; their headings appear here._

