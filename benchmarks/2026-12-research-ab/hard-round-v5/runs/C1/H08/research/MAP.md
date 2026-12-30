# MAP - topic decomposition

## Topic

Kubernetes PodDisruptionBudget v1.24 to v1.25 migration, maxUnavailable rounding, v1.36 unhealthyPodEvictionPolicy, and disruption scope

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design | DISMISSED | Official Kubernetes documentation on kubernetes.io is publicly accessible without authentication. |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them | DISMISSED | Pure Kubernetes API specification analysis; no cluster credentials involved. |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself | DISMISSED | No external API rate limits apply to PDB semantics analysis. |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project | DISMISSED | Analysis of open-source Kubernetes official documentation only. |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking | COVERED | U-01, U-02, U-03 |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it | COVERED | U-01, U-03 |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability | DISMISSED | No cloud billing or cost estimation is part of this task. |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid | COVERED | U-01, U-02, U-03, U-04 |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 | COVERED | U-01, U-02, U-03, U-04 |

## Coverage notes (per dimension)

- **D-1**: Dismissed because kubernetes.io docs are public.
- **D-2**: Dismissed because no cluster auth is required.
- **D-3**: Dismissed because no remote rate limits apply.
- **D-4**: Dismissed because no ToS/licensing restriction applies.
- **D-5**: Covered by U-01..U-03 (policy/v1beta1 vs policy/v1 selector semantics, maxUnavailable percentage rounding, unhealthyPodEvictionPolicy schema).
- **D-6**: Covered by U-01 and U-03 (exact v1.24→v1.25 API removal and v1.36 unhealthyPodEvictionPolicy behavior).
- **D-7**: Dismissed because no cost estimate is requested.
- **D-8**: Covered by U-01..U-04 (selector matching, Eviction API behavior, unhealthy pod policy, voluntary vs involuntary & Deployment rolling updates).
- **D-9**: Covered by U-01..U-04; all official Kubernetes versioned docs are obtainable.

## Candidate material

Gathered 2026-12-30.
