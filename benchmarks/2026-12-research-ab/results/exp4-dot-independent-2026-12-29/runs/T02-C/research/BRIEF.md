# Brief - Estimate our February 2027 Cloudflare R2 Standard bill in USD using official pricing as published on December 29, 2026. Pay-as-you-go subscription began December 1, 2026. Usage: 210 GB-month storage, 1,000,001 Class A ops, 11,000,000 Class B ops, 500 GB internet egress. Show calculation.

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Reviewed against captured pricing, changelog, and billing policy._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 5.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **hygiene/brief-stale**: research/BRIEF.md was drafted before the contract or evidence last changed - redraft with node <benchmark-workspace>/home/.agents/fetchproof/bin/brief.mjs
- **corroboration/one-voice** (U-1): U-1 cites 2 rows and all are cloudflare.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/single-source** (U-2): U-2 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/one-voice** (U-3): U-3 cites 2 rows and all are cloudflare.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-4): U-4 cites 3 rows and all are cloudflare.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Calculate an estimated February 2027 USD R2 Standard usage subtotal at the official pricing published on the research date, accounting for applicable free monthly allowances and operation rounding. The provided usage and start date are fixed inputs; note whether taxes, discounts, future price changes or other services are outside the estimate.

## What we verified

| Claim | Source | Type |
|---|---|---|
| R2 Pricing sets Standard Class A at $4.50/million, B at $0.36/million, data retrieval none and internet egress free; monthly allowance 10 GB-month storage, 1m A and 10m B. [quote: You can use the following amount of storage and operations each month for free.] HTML companion (same capture) contains the Billable unit rounding aside absent from markdown: explicitly rounds 1,000,001 operations to two million and 1.1 GB-month to 2. The IA example charges $9 for 1,000 writes, corroborating whole-unit operation rounding. | E-01 `developers.cloudflare.com` (U-1, U-2, U-3, U-4) | P |
| December 8 changelog changes storage to $0.0185 for new subscriptions from Jan 1 but preserves $0.015/GB-month for existing subscriptions until Mar 15, 2027. [quote: If your subscription started before January 1, 2027, you keep the $0.015 per GB-month rate until March 15, 2027, then pay $0.0185 per GB-month.] All other rates unchanged. | E-02 `developers.cloudflare.com` (U-1, U-3, U-4) | P |
| Billing policy says monthly add-on billing and sales tax where applicable. [quote: Cloudflare also collects sales tax as governed by local laws.] The usage subtotal excludes tax because billing address is not specified; actual invoice may also contain other account usage. | E-03 `developers.cloudflare.com` (U-4) | P |

## Contradictions and how they were resolved

The pricing table shows $0.0185/GB-month, the incoming rate; the same page's billing examples and December 8 changelog resolve the apparent contradiction by specifying the March 15, 2027 transition for existing pay-as-you-go subscriptions. The December 1 start therefore retains $0.015/GB-month in February. The scraped markdown omits a sidebar whose original HTML (E-01 source.html) explicitly says “Cloudflare rounds up your usage to the next billing unit.” It gives the exact example of one million and one operations billed as two million. The Infrequent Access billing example independently corroborates the interpretation within the same source. Only Cloudflare sources were used, as the requested fact is official pricing; independent-source corroboration was not obtained.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Calculate 210 minus 10 GB-month at $0.015 = $3.00; 1,000,001 A operations rounds to 2 million minus 1 million free = $4.50; 11 million B minus 10 million free at $0.36/million = $0.36; egress = $0.00. Total estimated usage subtotal: $7.86. No taxes, other account usage, optional services, or subsequent pricing changes are included. The estimate assumes continuous subscription and full monthly allowance for the specified account usage.

## Next steps

Deliver the calculation and source citations. Confirm the actual invoice, applicable tax, and any subsequent rate changes when billed.

<!-- fetchproof:brief-draft body=f6ee2ab53648c8d9 inputs=b86e56bf680572dc gate=pass -->
