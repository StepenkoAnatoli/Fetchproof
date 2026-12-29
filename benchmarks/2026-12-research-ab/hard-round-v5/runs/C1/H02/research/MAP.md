# MAP - topic decomposition

## Topic

Azure Functions Flex Consumption scaling groups, regional quota, zone redundancy, free grants, and execution rounding

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design | DISMISSED | Official Microsoft Learn Azure Functions documentation pages are publicly accessible without authentication. |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them | DISMISSED | No credentials or auth model are needed for this quota and billing accounting analysis. |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself | COVERED | U-01, U-02 |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project | DISMISSED | Task evaluates technical scaling quotas and billing rules, not licensing or ToS. |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking | DISMISSED | No API schema or data pipeline is being implemented. |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it | COVERED | U-02, U-04 |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability | COVERED | U-04, U-05 |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid | COVERED | U-01, U-02, U-03, U-05 |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 | COVERED | U-01, U-02, U-03, U-04, U-05 |

## Coverage notes (per dimension)

- **D-1**: Dismissed because Microsoft Learn documentation is public.
- **D-2**: Dismissed because no authentication design is involved.
- **D-3**: Covered by U-01 and U-02 (per-function scaling groups, max instance count, and regional memory quota).
- **D-4**: Dismissed because licensing/ToS does not affect scaling or billing math.
- **D-5**: Dismissed because no data schema is parsed.
- **D-6**: Covered by U-02 and U-04 (current regional quota and free grant numbers on Flex Consumption).
- **D-7**: Covered by U-04 and U-05 (monthly on-demand free grants, always-ready grant eligibility, and GB-s duration rounding).
- **D-8**: Covered by U-01, U-02, U-03, U-05 (scaling units, regional quota ceiling, zone redundancy always-ready minimum, and execution rounding).
- **D-9**: Covered by U-01..U-05; all rules are documented on learn.microsoft.com.

## Candidate material

Gathered 2026-12-30.
