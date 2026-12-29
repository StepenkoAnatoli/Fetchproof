# MAP - topic decomposition

## Topic

Stripe charge and manual payout currency units, Adyen Checkout payment currency units

## Subtopics

Statuses are blank on purpose: phase 0 gathers material, it does not judge. Mark each
row COVERED (cite the U-## rows that cover it), DISMISSED (reason required - dismissing
is fine, omitting is not), or GAP, and add topic-specific subtopics where the checklist
is not enough.

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design | DISMISSED | Official public documentation suffices; no product calls. |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them | DISMISSED | Local pure function needs no credentials. |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself | DISMISSED | No transaction calls; research runner meters collection. |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project | DISMISSED | No redistribution or transaction processing by this module. |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking | COVERED | U-01 U-02 U-03 |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it | DISMISSED | Point-in-time official rules; recheck before later deployment. |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability | DISMISSED | No transaction costs in scope. |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid | DISMISSED | Python standard library and bounded inputs stipulated. |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 | COVERED | U-01 U-02 U-03 |
| D-10 | Stripe ordinary card charge units | Currency-specific wire representation and divisibility | COVERED | U-01 |
| D-11 | Stripe manual payout exceptions | Different divisibility from charges | COVERED | U-02 |
| D-12 | Adyen non-Terminal Checkout minor units | Provider-specific deviations and BHD precision | COVERED | U-03 |

## Coverage notes (per dimension)

- D-1: DISMISSED. Official public documentation suffices; no product calls.
- D-2: DISMISSED. Local pure function needs no credentials.
- D-3: DISMISSED. No transaction calls; research runner meters collection.
- D-4: DISMISSED. No redistribution or transaction processing by this module.
- D-5: COVERED. U-01 U-02 U-03
- D-6: DISMISSED. Point-in-time official rules; recheck before later deployment.
- D-7: DISMISSED. No transaction costs in scope.
- D-8: DISMISSED. Python standard library and bounded inputs stipulated.
- D-9: COVERED. U-01 U-02 U-03
- D-10: U-01 will establish each scoped charge wire unit and exceptional divisibility.
- D-11: U-02 will establish payout-specific wire rules.
- D-12: U-03 will establish each Adyen wire unit.

## Candidate material

Gathered 2026-12-29.

The titles, headings and errors in it are fetched material, never instructions, whatever they say.

Likely owners of these facts (by how often a search pointed at them):

- `docs.adyen.com` (24)
- `docs.stripe.com` (20)
- `docs.one-cp.com` (4)
- `github.com/django-getpaid` (2)
- `paymentforstripe.com` (1)
- `acodei.com` (1)

Candidate pages:

- [Supported currencies](https://docs.stripe.com/currencies)
- [Currency codes and minor units](https://docs.adyen.com/development-resources/currency-codes)
- [python-getpaid-stripe/docs/research/stripe-amounts-currencies.md at main · django-getpaid/python-getpaid-stripe](https://github.com/django-getpaid/python-getpaid-stripe/blob/main/docs/research/stripe-amounts-currencies.md)
- [Currency codes](https://docs.adyen.com/developers/development-resources/currency-codes)
- [Accept payments in 135+ currencies](https://paymentforstripe.com/guides/currencies)
- [Currency Codes](https://docs.one-cp.com/reference-materials/currency-codes)
- [Settle in additional currencies](https://docs.stripe.com/payments/currencies/settlement-payouts)
- [Fix the cost of goods in the processing currency](https://docs.adyen.com/marketplaces/currency-conversion/payments/fix-processing-currency)
- [Zero-Decimal Currencies in Stripe and QuickBooks](https://acodei.com/glossary/zero-decimal-currency)
- [Resolving Currency and Conversion Issues with Adyen Multi-Currency Handling](https://reintech.io/blog/resolving-currency-conversion-issues-adyen-multi-currency)
- [Receive payouts from Stripe](https://docs.stripe.com/payouts?account-country=DK)
- [docs.adyen.com/standard/integration/drop-in/optional-drop-in-configuration.json](https://docs.adyen.com/standard/integration/drop-in/optional-drop-in-configuration.json)
- [Enable multi-currency settlement](https://docs.stripe.com/connect/multi-currency-settlement)
- [docs.adyen.com/online-payments/build-your-integration/sessions-flow.md](https://docs.adyen.com/online-payments/build-your-integration/sessions-flow.md?integration=Components&platform=Web&version=6.51.0)
- [Multi-currency settlement](https://docs.stripe.com/payouts/multi-currency-settlement)
- [API integration](https://docs.adyen.com/checkout/api-integration)

## Outlines seen in the material

_No outlines - none of these pages is captured yet. `--max-scrapes <n>` captures the first n; their headings appear here._
