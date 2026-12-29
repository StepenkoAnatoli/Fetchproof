# Brief - Stripe charge and manual payout currency units, Adyen Checkout payment currency units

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
- **corroboration/one-voice** (U-02): U-02 cites 2 rows and all are stripe.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-03): U-03 cites 2 rows and all are adyen.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Build a pure Python standard-library encode(provider, operation, currency, amount) function returning an exact positive integer wire amount or ValueError if not representable, for the specified Stripe charges, Stripe manual HUF/TWD payouts, and Adyen Checkout payments. Accept bounded positive decimal strings with no exponent. No network, balances, minimum/maximum limits, FX, taxes or credentials. Test both precise and nonrepresentable inputs locally.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Specify amounts in API requests: USD, CVE, IDR, HUF and TWD use two-place charge units; JPY and CLP use whole-unit charge amounts. Special cases override the general list for UGX: ISK and UGX require two-place wire units and whole currency values. HUF and TWD manual payouts require two-place wire units divisible by 100. [quote: Currencies are two-decimal currencies unless otherwise specified.] [quote: You can’t charge fractions of ISK.] [quote: You can’t charge fractions of UGX.] [quote: When you create a manual payout in HUF, you must provide integer amounts that are evenly divisible by 100.] [quote: When you create a manual payout in TWD, you must provide integer amounts that are evenly divisible by 100.] | E-01 `docs.stripe.com` (U-01, U-02) | P |
| Manual payouts may be explicitly created by the merchant via the Dashboard or API; no extra precision rule in this section. Currency-specific amount restrictions come from E-01. [quote: If you turn off automatic payouts, you must manually send funds to your bank account through the] | E-03 `docs.stripe.com` (U-02) | P |
| Currency codes table: USD 2, JPY 0, CLP 2, CVE 0, IDR 0, ISK 2, UGX 0, HUF 2, TWD 2, BHD 3. Minor units excludes Terminal API; use Adyen table, not ISO, for CLP, CVE, IDR, ISK. [quote: When submitting amounts in minor units, the decimals in the table on this page are leading.] | E-02 `docs.adyen.com` (U-03) | P |
| Make a payment: Checkout POST /payments expects an amount object with currency code and value expressed in minor units, referring to E-02 for precision. [quote: The value of the payment in minor units] _(partial capture)_ | E-04 `docs.adyen.com` (U-03) | P |

## Contradictions and how they were resolved

Stripe lists UGX among zero-decimal currencies but its narrower Special cases section explicitly requires two-place integer wire representation and disallows fractions for charges; that rule controls. Its invoice rounding behavior is out of scope. HUF and TWD charges accept fractions at two decimal places but manual payouts require multiples of 100 wire units. Adyen's table controls even when ISO or Stripe differs: CLP, CVE, IDR and ISK specifically differ from ISO. Adyen Checkout identifies minor-unit amounts, excluding Terminal API. No independent corroboration: the providers are authoritative about their own API; keep all three warnings and the partial E-04 capture disclosure.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Use exact integer arithmetic on the decimal string. Store wire scale and divisibility per provider-operation-currency. Stripe charge: scale 0 for CLP and JPY, scale 2 for USD, CVE, IDR, HUF, TWD, ISK, UGX; ISK and UGX must additionally divide by 100. Stripe manual payout: HUF and TWD scale 2, divide by 100. Adyen payment: scale 0 for JPY, CVE, IDR, UGX; scale 2 for USD, CLP, ISK, HUF, TWD; scale 3 for BHD. For each scaled amount reject any nonzero remainder when converting to an integer, then reject required divisibility failures. No limits, FX, balances, taxes, invoicing or provider calls; test exact and inexact values offline, including trailing zeroes and high precision.

## Next steps

1. Contradictions and Decision reviewed; retain the source warnings.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=08506f44698c9610 inputs=f6f1063443a51f84 gate=pass -->
