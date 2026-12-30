# Brief - Google Cloud Pub/Sub throughput pricing, retention storage billing, project attribution and quota request sizing

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 6.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **capture-completeness/partial-only** (U-05): U-05 rests solely on partial captures (omitted: Firecrawl reports the page ended at https://docs.cloud.google.com/pubsub/quotas, so the capture may be that page, not the one asked for)
- **corroboration/single-source** (U-01): U-01 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/one-voice** (U-02): U-02 cites 2 rows and all are google.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/single-source** (U-03): U-03 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/one-voice** (U-04): U-04 cites 2 rows and all are google.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/single-source** (U-05): U-05 rests on E-02 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Prepare a documented answer to the frozen Pub/Sub accounting scenario, separating ordinary and BigQuery metered throughput, filtered message fees, data transfer, retention storage and cross-project billing from quota allocation and request rounding. Done means all calculations and rules are tied to official captures, excluding storage and transfer dollar costs and identifying genuine uncertainty.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Official regular Pub/Sub pricing: monthly Basic billing-account 10 GiB free, $40/TiB thereafter; BigQuery subscription $50/TiB without free 10 GiB or extra ingestion fee. Ordinary message volume includes encoded body, attributes, timestamp, message ID and additional fields; 1 KB request minimum except automatically acknowledged filtered messages (their full actual bytes; no filtered transfer fee). [quote: There are no data transfer fees for filtered messages.] Topic retention charges all retained messages up to duration; subscription backlog older than one day incurs storage only outside topic retention, e.g. after day 4. Publishing billed to topic project, subscribing to subscription project. Transfer ingress is free to Pub/Sub, no zone transfer fee, region crossing or internet delivery may be charged. | E-01 `cloud.google.com` (U-01, U-02, U-03, U-04) | P |
| Official filter guide confirms nonmatching messages automatically acknowledged by Pub/Sub and not delivered; no outbound message fees, but message delivery and seek-related storage fees apply. [quote: automatically acknowledges the messages that don't match the filter.] _(partial capture)_ | E-03 `cloud.google.com` (U-02) | P |
| Official quota attribution: push quota goes to push subscription project, other quota to credential project without override; billing always resource project. [quote: 1 kB is 1000 bytes.] Throughput quota request rounds up whole decimal kB with minimum 1 kB: batch 1,650 bytes uses 2 kB; 15 separate requests use 15 kB. _(partial capture)_ | E-02 `cloud.google.com` (U-04, U-05) | P |

## Contradictions and how they were resolved

The pricing and quota documents distinguish fees from quota attribution; no contradiction. The filter guide refers to outbound fees and delivery fees separately, in agreement with the pricing exception. Distinguish the ordinary 1 KB request minimum from the filter exception and the separate decimal 1 kB quota rounding rule. The pricing page owns prices; quota page owns measurement and project allocation. All captures are Google sources; independent corroboration was not obtained. The quota and filter pages redirected to docs.cloud.google.com, and an optional canonical recapture was declined by the session cap; their captured text contains the relevant sections and consistent official links. All gate warnings stand.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Produce the accounting answer using the scenario inputs unchanged. Basic: combine 512, 256 and 5 GiB; subtract the one 10 GiB allowance; divide by 1024 and multiply by 40. BigQuery: divide 20 GiB by 1024 and multiply by 50 with no free allowance. Explain why filtered bytes are not rounded up, and that filtered transfer is free. Allocate day 0–4 to topic storage and day 4–6 to subscription storage; no overlap. Distinguish credential project C quota attribution from A publishing bill and B pull bill. For the separate quota test use ceil(1650/1000) versus 15 × ceil(110/1000). Exclude storage and transfer dollar costs and Lite rates.

## Next steps

1. Use the brief and captures for the answer, keeping the official section URLs beside the rules and disclosing the redirect warning.
2. The handoff command checks the corpus on disk.

<!-- fetchproof:brief-draft body=9b2446618387fe83 inputs=424ea0c79fe75fbf gate=pass -->
