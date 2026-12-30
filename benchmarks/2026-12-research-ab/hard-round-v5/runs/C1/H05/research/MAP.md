# MAP - topic decomposition

## Topic

Stripe and Adyen API currency minor-unit encoding rules for charges, manual payouts, and Checkout payments

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design | DISMISSED | Official Stripe and Adyen currency reference docs are publicly accessible. |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them | DISMISSED | Pure offline amount encoder using Python stdlib; no network or credentials. |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself | DISMISSED | No API calls are made by the local encoder. |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project | DISMISSED | Pure currency minor-unit encoding specification; no licensing restriction. |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking | COVERED | U-01, U-02, U-03 |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it | COVERED | U-01, U-02, U-03 |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability | DISMISSED | FX, fees, balances, and taxes are explicitly out of scope. |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid | COVERED | U-01, U-02, U-03 |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 | COVERED | U-01, U-02, U-03 |

## Coverage notes (per dimension)

- **D-1**: Dismissed because docs.stripe.com and docs.adyen.com are public.
- **D-2**: Dismissed because the module is offline with no credentials.
- **D-3**: Dismissed because no API requests are sent.
- **D-4**: Dismissed because no ToS/licensing issue applies.
- **D-5**: Covered by U-01..U-03 (exact integer API amount representations per provider, operation, and currency).
- **D-6**: Covered by U-01..U-03 (current published Stripe and Adyen currency minor-unit tables and special-case rules).
- **D-7**: Dismissed because FX/fees/taxes are excluded by the prompt.
- **D-8**: Covered by U-01..U-03 (no silent rounding; raise ValueError when unrepresentable).
- **D-9**: Covered by U-01..U-03; both official currency tables are publicly obtainable.

## Candidate material

Gathered 2026-12-30.
