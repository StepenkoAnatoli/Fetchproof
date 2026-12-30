# MAP - topic decomposition

## Topic

Kubernetes PodDisruptionBudget v1beta1 to v1 migration, selector semantics, maxUnavailable rounding, unhealthyPodEvictionPolicy, and eviction scope

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public official Kubernetes documentation | DISMISSED | Public versioned docs on kubernetes.io; no auth/API access needed for analysis-only task |
| D-2 | Auth and credentials | Accounts or keys required | DISMISSED | Analysis-only task using public Kubernetes docs |
| D-3 | Rate limits and quotas | API cadence caps | DISMISSED | Analysis-only task; no runtime API integration |
| D-4 | ToS, licensing, legality of the intended use | Licensing constraints | DISMISSED | Official Kubernetes documentation (CC-BY-4.0), analysis-only |
| D-5 | Data schema and its stability | PDB API schema changes between policy/v1beta1 and policy/v1 | COVERED | U-1, U-2, U-3 |
| D-6 | Freshness and staleness | Kubernetes version-specific behavior across v1.24, v1.25, and v1.36 | COVERED | U-1, U-3 |
| D-7 | Cost at expected volume | Usage economics | DISMISSED | Analysis-only task; no cloud spend model required |
| D-8 | Runtime and platform limits | Eviction API, PDB rounding, unhealthyPodEvictionPolicy, and controller scope | COVERED | U-2, U-3, U-4 |
| D-9 | Output obtainability | Official versioned docs for v1.24, v1.25, and v1.36 availability | COVERED | U-1, U-2, U-3, U-4 |

## Coverage notes (per dimension)

- D-1..D-4, D-7: Dismissed because this is an analysis-only Kubernetes specification review using public official documentation.
- D-5, D-6, D-8, D-9: Covered by U-1 through U-4.
