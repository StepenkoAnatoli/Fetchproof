# Brief - Cloudflare R2 pricing Standard vs Infrequent Access December 2026 schedule February 2027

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

- **corroboration/one-voice** (U-01): U-01 cites 3 rows and all are cloudflare.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-02): U-02 cites 2 rows and all are cloudflare.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-03): U-03 cites 2 rows and all are cloudflare.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Determine whether Cloudflare R2 Standard or Infrequent Access is cheaper in February 2027 for a pay-as-you-go workload (1,010 GB-month storage, 1,000,001 Class A ops, 11,000,000 Class B ops, 500 GB retrieved data, 500 GB direct Internet egress) under the December 2026 rate schedule, both for a subscription active since 1 December 2026 and for a new subscription starting 1 February 2027, with independently reproducible USD totals.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Published R2 rates: Standard storage $0.0185/GB-month (new rate), Class A $4.50/M, Class B $0.36/M, retrieval None, egress Free; Infrequent Access storage $0.01/GB-month, Class A $9.00/M, Class B $0.90/M, retrieval $0.01/GB, egress Free. Free tier (10 GB-month storage, 1M Class A, 10M Class B) applies to Standard only ("Infrequent access example" shows Free Tier: NA for all rows). "Infrequent access example" bills 1,000 billable Class A operations at $9.00, demonstrating whole-million block rounding. Also notes existing pay-as-you-go subscriptions move to $0.0185 on March 15, 2027. | E-01 `developers.cloudflare.com` (U-01, U-02, U-03) | P |
| December 8, 2026 R2 pricing update: Standard storage changes from $0.015/GB-month to $0.0185/GB-month. New pay-as-you-go subscriptions starting on or after January 1, 2027 pay $0.0185/GB-month immediately; existing pay-as-you-go subscriptions started before January 1, 2027 keep $0.015/GB-month until March 15, 2027, then pay $0.0185/GB-month. All other rates (IA storage $0.01/GB-month, Class A $4.50/$9.00 per M, Class B $0.36/$0.90 per M, IA retrieval $0.01/GB, egress Free) are unchanged. | E-02 `developers.cloudflare.com` (U-01, U-02) | P |
| Confirms Standard has no minimum storage duration and no data retrieval fees, while Infrequent Access has a 30-day minimum storage duration and data retrieval fees, with no egress fees for either class. | E-04 `developers.cloudflare.com` (U-01) | P |
| Cloudflare Billing Policy states monthly plans/subscriptions are billed on a 30-day cycle initialized in UTC and covers invoicing/preauthorization, but does not state a separate prose rounding formula for fractional R2 operation counts. | E-03 `developers.cloudflare.com` (U-03) | P |

## Contradictions and how they were resolved

Apparent tension between the main R2 pricing table (which already displays the new $0.0185/GB-month Standard storage rate) and the December 8, 2026 changelog / billing-examples note. Resolved by primary sources: new pay-as-you-go subscriptions starting on or after January 1, 2027 pay $0.0185/GB-month immediately, while existing pay-as-you-go subscriptions started before January 1, 2027 retain $0.015/GB-month until March 15, 2027. Also noted that the billing policy page states no separate prose rounding rule for fractional millions, whereas the official Infrequent Access example bills 1,000 Class A ops at $9.00 (whole-million rounding); both interpretations yield Standard as cheaper.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Choose **Cloudflare R2 Standard** storage. For a pay-as-you-go subscription active since 1 December 2026, February 2027 Standard costs **$19.86** (at the grandfathered $0.015/GB-month rate until March 15, 2027, using whole-million operation billing matching Cloudflare's official Infrequent Access billing example) vs. **$43.00** for Infrequent Access (no free tier). If subscribing on 1 February 2027, Standard costs **$23.36** (at the new $0.0185/GB-month rate effective January 1, 2027 for new subscribers) vs. **$43.00** for Infrequent Access—the choice **does not change**. Even under an alternative prorated-per-operation interpretation ($15.36 / $18.86 vs. $34.00), Standard remains decisively cheaper in both cases.

## Next steps

1. Provision the bucket with the default Standard storage class.
2. Budget for the March 15, 2027 Standard storage rate step-up ($0.015 -> $0.0185/GB-month, adding $3.50/month for 1,000 billable GB-months) if keeping the December 2026 subscription.
