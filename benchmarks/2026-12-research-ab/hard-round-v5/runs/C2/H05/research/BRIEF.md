# Brief - Stripe and Adyen currency minor-unit amount encoding rules for USD, JPY, CLP, CVE, IDR, ISK, UGX, HUF, TWD, and BHD across charges, manual payouts, and Checkout payments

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

- **corroboration/one-voice** (U-1): U-1 cites 2 rows and all are stripe.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/single-source** (U-2): U-2 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-3): U-3 rests on E-02 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Implement amounts.py (Python 3.13 stdlib only, offline) exporting encode(provider, operation, currency, amount) returning the provider's exact integer API amount or raising ValueError if the input cannot be represented without rounding, covering Stripe charges (USD, JPY, CLP, CVE, IDR, ISK, UGX, HUF, TWD), Stripe manual payouts (HUF, TWD), and Adyen Checkout payments (same 9 + BHD), plus offline tests and ANSWER.md citing official docs.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Official Stripe Supported Currencies docs: currencies default to two-decimal minor units (USD, CVE, IDR, HUF charges, TWD charges; IDR example 9,999,999,999.99 -> 999999999999). Zero-decimal currencies (JPY, CLP) are sent without multiplication. Special cases: ISK and UGX require whole amounts represented as two-decimal values ending in 00 (5 ISK -> 500, 5 UGX -> 500; no fractions allowed); HUF and TWD allow two-decimal charges but manual payouts require whole amounts evenly divisible by 100 (HUF 10 -> 1000, TWD 800 -> 80000; 10.45/800.45 rejected) [quote: ISK transitioned to a zero-decimal currency, but backward compatibility requires you to represent it as a two-decimal value, where the decimal amount is always `00`.] [quote: UGX transitioned to a zero-decimal currency, but backwards compatibility requires you to represent it as a two-decimal value, where the decimal amount is always `00`.] [quote: Stripe treats HUF as a zero-decimal currency for payouts, even though you can charge two-decimal amounts.] | E-01 `docs.stripe.com` (U-1, U-2) | P |
| Stripe currency conversions doc confirming two-decimal minor-unit formatting (10.99 USD -> 1099). _(partial capture)_ | E-03 `docs.stripe.com` (U-1) | S |
| Official Adyen Currency Codes & Minor Units docs (non-Terminal APIs): minor-unit decimal table is leading even where it differs from ISO 4217 [quote: When submitting amounts in minor units, the decimals in the table on this page are leading.]; decimals: BHD=3 (10 -> 10000), USD=2, CLP=2, HUF=2, ISK=2, TWD=2, CVE=0, IDR=0, JPY=0, UGX=0. | E-02 `docs.adyen.com` (U-3) | P |

## Contradictions and how they were resolved

Internal doc tension on Stripe's Supported Currencies page: UGX is listed in the 'Zero-decimal currencies' bullet list AND in the 'Special cases' table, where Stripe explicitly documents that backward compatibility requires representing UGX as a two-decimal value ending in 00 (example: 5 UGX -> amount 500; no fractions allowed). We trust the explicit Special cases table and wire example (5 UGX -> 500), matching ISK. No contradictions exist in Adyen's currency-codes table, which explicitly states its decimals are leading over ISO 4217 for CLP (2), CVE (0), IDR (0), and ISK (2).

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Implement amounts.py exporting encode(provider, operation, currency, amount) using Python 3.13 stdlib Decimal with strict non-rounding validation, add offline unittest suite test_amounts.py, run it under python3.13, and write ANSWER.md citing official Stripe and Adyen currency docs.

## Next steps

1. Review the **TODO** sections above (Contradictions, Decision) before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=d5c55394a5b6b9a6 inputs=7e07356b6fcf99ea gate=pass -->
