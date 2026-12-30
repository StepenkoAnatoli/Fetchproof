# MAP - topic decomposition

## Topic

Android 14 target SDK 34 SCHEDULE_EXACT_ALARM, USE_EXACT_ALARM, backup restore vs OTA upgrade, and OnAlarmListener

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design | DISMISSED | Official Android Developers and Google Play Help documentation pages are public. |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them | DISMISSED | No remote authentication or credentials are involved in Android local alarm scheduling. |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself | DISMISSED | No remote API quotas apply; Android platform alarm limits are covered under D-8. |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project | COVERED | U-01 |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking | DISMISSED | No external data schema is consumed. |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it | COVERED | U-01, U-02 |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability | DISMISSED | No paid service or usage billing applies. |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid | COVERED | U-01, U-02, U-03, U-04 |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 | COVERED | U-01, U-02, U-03, U-04 |

## Coverage notes (per dimension)

- **D-1**: Dismissed because developer.android.com and support.google.com are public.
- **D-2**: Dismissed because no auth/credentials are involved.
- **D-3**: Dismissed because no external API rate limits apply.
- **D-4**: Covered by U-01 (Google Play policy eligibility for USE_EXACT_ALARM vs SCHEDULE_EXACT_ALARM).
- **D-5**: Dismissed because no external data schema is parsed.
- **D-6**: Covered by U-01 and U-02 (Android 14 / target SDK 34 behavior changes).
- **D-7**: Dismissed because no financial cost is involved.
- **D-8**: Covered by U-01..U-04 (fresh install vs restore vs OTA upgrade, revocation/next-launch/grant lifecycle, housekeeping scheduling, and OnAlarmListener process/permission limits).
- **D-9**: Covered by U-01..U-04; all official Android 14 docs are publicly obtainable.

## Candidate material

Gathered 2026-12-30.
