# Brief - Stripe and Adyen API currency minor-unit encoding rules for charges, manual payouts, and Checkout payments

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
- **corroboration/single-source** (U-03): U-03 rests on E-02 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Implement `amounts.py` exporting `encode(provider, operation, currency, amount)` (Python 3.13 stdlib only, offline) returning the exact integer API amount or raising `ValueError` without silent rounding for: Stripe `charge` (USD, JPY, CLP, CVE, IDR, ISK, UGX, HUF, TWD), Stripe `manual_payout` (HUF, TWD), and Adyen Checkout `payment` (USD, JPY, CLP, CVE, IDR, ISK, UGX, HUF, TWD, BHD), with local offline tests and a fully cited `ANSWER.md`.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Establishes Stripe API minor-unit rules: (1) Standard currencies (USD, CVE, IDR) use 2 decimals (`× 100`); (2) Under "Zero-decimal currencies", JPY and CLP use 0 decimals (`× 1`, whole integers only; UGX also appears in this bullet list but is explicitly overridden in "Special cases"); (3) Under "Special cases", ISK and UGX require whole-unit amounts represented as 2-decimal values ending in `00` (e.g., 5 ISK -> `500`, 5 UGX -> `500`; fractions cannot be charged); (4) Under "Special cases", HUF and TWD allow 2-decimal amounts for charges (`× 100`), but for manual payouts must be whole-unit amounts evenly divisible by 100 (e.g., HUF 10 -> `1000`, TWD 800 -> `80000`; HUF 10.45 / TWD 800.45 rejected). | E-01 `docs.stripe.com` (U-01, U-02) | P |
| Establishes Adyen Checkout (non-Terminal) API minor-unit decimals under "Currency codes", "Minor units", and "Different number of decimals": JPY=0, CVE=0 (differs from ISO 4217), IDR=0 (differs from ISO 4217), UGX=0; USD=2, CLP=2 (differs from ISO 4217), ISK=2 (differs from ISO 4217), HUF=2, TWD=2; BHD=3. Explicitly states the decimals in Adyen's table are leading over ISO 4217. | E-02 `docs.adyen.com` (U-03) | P |

## Contradictions and how they were resolved

One internal contradiction was identified inside Stripe's official currency documentation (E-01): `UGX` appears as a bullet under *Zero-decimal currencies* (`× 1`) AND under *Special cases*, which explicitly states that backward compatibility requires representing `UGX` as a two-decimal value ending in `00` (giving the concrete API example `5 UGX -> 500` and stating fractions cannot be charged). We trust the *Special cases* rule because it explicitly explains the backward-compatibility API representation with a concrete example. Across providers, Stripe and Adyen intentionally differ on several currencies (CLP: Stripe 0 vs Adyen 2; CVE: Stripe 2 vs Adyen 0; IDR: Stripe 2 vs Adyen 0; ISK: Stripe whole-unit `× 100` vs Adyen 2-decimal `× 100`; UGX: Stripe whole-unit `× 100` vs Adyen 0-decimal `× 1`), and both providers' official tables are authoritative for their respective APIs.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Implement `amounts.py` exporting `encode(provider, operation, currency, amount)` using `decimal.Decimal` and strict lookup tables for Stripe `charge`, Stripe `manual_payout`, and Adyen `payment`, rejecting any fractional value that cannot be represented without rounding by raising `ValueError`. Verify with offline `python3.13` unit tests in `test_amounts.py` and document all rules and citations in `ANSWER.md`. Transaction min/max limits, FX, balances, taxes, and Terminal API are out of scope.

## Next steps

1. Review the **TODO** sections above (Contradictions, Decision) before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=75cea2bef678fa06 inputs=5d8c3ae5d8008a5d gate=pass -->
