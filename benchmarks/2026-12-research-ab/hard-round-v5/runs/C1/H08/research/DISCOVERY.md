# Discovery Contract - Kubernetes PodDisruptionBudget v1.24 to v1.25 migration, maxUnavailable rounding, v1.36 unhealthyPodEvictionPolicy, and disruption scope

Started 2026-12-30. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Produce an accurate, fully cited Kubernetes PDB analysis covering: (1) v1.24→v1.25 migration of `policy/v1beta1` to `policy/v1` for `spec.selector: {}`, omitted `selector`, and whether `policy/v1beta1` is served on v1.25; (2) Eviction API behavior for a 1-replica Deployment with `maxUnavailable: "30%"`; (3) Kubernetes v1.36 eviction of a Running-but-NotReady pod when `currentHealthy=1, desiredHealthy=2` under omitted vs `AlwaysAllow` `unhealthyPodEvictionPolicy`; and (4) whether PDBs prevent involuntary node failure or restrict Deployment controller rolling updates.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-01 | In Kubernetes v1.24→v1.25, what pods `spec.selector: {}` selects in `policy/v1beta1` vs `policy/v1`, what an omitted `selector` selects, and whether `policy/v1beta1` PDB is served on v1.25 | Determines exact before/after pod selection and API removal status on v1.25 | CLOSED | E-01, E-03 |
| U-02 | How `policy/v1` PDB rounds percentage `maxUnavailable: "30%"` for a 1-replica Deployment (1 healthy pod) and whether the Eviction API permits evicting that pod | Determines whether the sole replica can be evicted | CLOSED | E-01 |
| U-03 | On Kubernetes v1.36, exact behavior of `unhealthyPodEvictionPolicy` (omitted/default vs `AlwaysAllow`) when `currentHealthy=1, desiredHealthy=2` for a Running-but-NotReady pod | Determines whether eviction is blocked or permitted under each policy setting | CLOSED | E-01, E-04 |
| U-04 | Whether PDBs prevent involuntary node failures or restrict a Deployment controller's rolling updates | Determines exact scope boundaries of PDB protection | CLOSED | E-02, E-04 |

## Questions for the human (maximum 3)

None — all required facts are in official Kubernetes documentation.

## Already decided

Analysis only, no cluster commands or code execution, cite official versioned Kubernetes docs.
