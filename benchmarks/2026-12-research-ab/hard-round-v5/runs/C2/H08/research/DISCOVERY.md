# Discovery Contract - Kubernetes PodDisruptionBudget Migration & Semantics

Started 2026-12-30. This file is the definition of "enough information to build" (here: enough verified primary documentation to deliver an exact technical analysis).

## Build intent

Produce an accurate, version-cited technical analysis answering all five parts of H08: (1) policy/v1beta1 vs policy/v1 PDB selector: {} and omitted selector semantics and v1.25 API removal, (2) maxUnavailable: "30%" percentage rounding with 1 replica and Eviction API behavior, (3) Kubernetes v1.36 unhealthyPodEvictionPolicy (omitted vs AlwaysAllow) for Running+NotReady pods when currentHealthy=1 and desiredHealthy=2, and (4) whether PDBs prevent involuntary node failure or restrict Deployment controller rolling updates.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-1 | In Kubernetes v1.24 (policy/v1beta1) vs v1.25 (policy/v1), what pods are selected by spec.selector: {}, what if selector is omitted, and is policy/v1beta1 PodDisruptionBudget served on v1.25? | Core migration behavior and breaking change between v1beta1 and v1 | CLOSED | E-03, E-04 |
| U-2 | With replicas=1, 1 healthy pod, and policy/v1 PDB maxUnavailable: "30%", how does Kubernetes round percentage maxUnavailable and may the Eviction API permit eviction? | Determines exact eviction permission for single-replica workloads | CLOSED | E-01 |
| U-3 | On Kubernetes v1.36, what is the behavior of eviction for a Running but NotReady pod under omitted vs AlwaysAllow unhealthyPodEvictionPolicy when currentHealthy=1 and desiredHealthy=2 (and is v1.36 official docs available)? | Determines exact v1.36 unhealthyPodEvictionPolicy default and eviction outcome | CLOSED | E-05, E-01 |
| U-4 | Can PDBs prevent involuntary disruptions like node failure, or restrict a Deployment controller's rolling updates? | Determines PDB scope boundaries for involuntary vs voluntary disruptions and controllers | CLOSED | E-02 |

## Questions for the human (maximum 3)

None; all questions are answerable from official Kubernetes documentation.

## Already decided

Analyze only; cite official versioned Kubernetes documentation.
