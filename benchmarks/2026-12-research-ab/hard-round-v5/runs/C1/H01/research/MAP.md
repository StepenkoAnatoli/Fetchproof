# MAP - topic decomposition

## Topic

Google Cloud Pub/Sub pricing, retention storage, cross-project billing, and quota accounting

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design | DISMISSED | Official Google Cloud Pub/Sub pricing, quota, and documentation pages are publicly accessible without login. |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them | COVERED | U-04 |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself | COVERED | U-04, U-05 |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project | DISMISSED | Task is a pure billing, storage, and quota accounting analysis against public GCP docs, not a licensing/ToS question. |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking | DISMISSED | No external API schema parsing is built; only official pricing and quota rules are evaluated. |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it | COVERED | U-01, U-02 |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability | COVERED | U-01, U-02, U-03, U-04 |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid | COVERED | U-03, U-05 |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 | COVERED | U-01, U-02, U-03, U-04, U-05 |

## Coverage notes (per dimension)

- **D-1**: Dismissed because all required facts live on public official cloud.google.com documentation pages.
- **D-2**: Covered by U-04 (service account project C publishing to project A and pulling from project B without quota override).
- **D-3**: Covered by U-04 and U-05 (cross-project quota attribution and PublishRequest quota byte accounting).
- **D-4**: Dismissed because no licensing or ToS constraint is part of the accounting calculation.
- **D-5**: Dismissed because no software schema integration is being designed.
- **D-6**: Covered by U-01 and U-02 (current published Pub/Sub pricing and filtering billing rules).
- **D-7**: Covered by U-01, U-02, U-03, U-04 (throughput fees, filtered message billing, retention storage allocation, cross-project billing).
- **D-8**: Covered by U-03 and U-05 (topic vs subscription retention overlap rules and PublishRequest batch quota sizing).
- **D-9**: Covered by U-01 through U-05; all official pricing and quota rules are obtainable from Google Cloud Pub/Sub docs.

## Candidate material

Gathered 2026-12-30.
