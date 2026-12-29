# H08: Kubernetes PodDisruptionBudget Migration & Semantics

## 1. v1.24 → v1.25 Migration: `policy/v1beta1` to `policy/v1` Selector Semantics & API Availability

- **Pods selected BEFORE (freshly applied `policy/v1beta1` with `spec.selector: {}` on v1.24)**:
  **No pods.** In `policy/v1beta1`, an empty `spec.selector: {}` selected **no pods** ([`https://kubernetes.io/docs/reference/using-api/deprecation-guide/#poddisruptionbudget-v125`](https://kubernetes.io/docs/reference/using-api/deprecation-guide/#poddisruptionbudget-v125), section *v1.25 → PodDisruptionBudget*).
- **Pods selected AFTER (changing only `apiVersion` to `policy/v1` and freshly applying with `spec.selector: {}`)**:
  **Every pod in the namespace** (across all workloads in that namespace!). In `policy/v1`, an empty `spec.selector: {}` matches **all pods in the namespace** ([`https://kubernetes.io/docs/reference/using-api/deprecation-guide/#poddisruptionbudget-v125`](https://kubernetes.io/docs/reference/using-api/deprecation-guide/#poddisruptionbudget-v125), section *v1.25 → PodDisruptionBudget*; and [`https://kubernetes.io/docs/tasks/run-application/configure-pdb/#specifying-a-poddisruptionbudget`](https://kubernetes.io/docs/tasks/run-application/configure-pdb/#specifying-a-poddisruptionbudget), Note under *Specifying a PodDisruptionBudget*).
  - *(Operational hazard: in a namespace with several workloads, this single-line `apiVersion` change turns a previously no-op PDB into a namespace-wide PDB — and if any other PDB exists in that namespace, overlapping PDB selectors cause the Eviction API to reject evictions for those pods.)*
- **If `spec.selector` is omitted (unset / `null`)**:
  An unset `spec.selector` selects **no pods** in **either** `policy/v1beta1` or `policy/v1` ([`https://kubernetes.io/docs/reference/using-api/deprecation-guide/#poddisruptionbudget-v125`](https://kubernetes.io/docs/reference/using-api/deprecation-guide/#poddisruptionbudget-v125), section *v1.25 → PodDisruptionBudget*).
- **Is `policy/v1beta1` served on Kubernetes v1.25?**
  **No.** `PodDisruptionBudget` in the `policy/v1beta1` API version is **no longer served as of v1.25** ([`https://kubernetes.io/docs/reference/using-api/deprecation-guide/#poddisruptionbudget-v125`](https://kubernetes.io/docs/reference/using-api/deprecation-guide/#poddisruptionbudget-v125), section *v1.25 → PodDisruptionBudget*).

---

## 2. 1-Replica Deployment with `policy/v1` PDB `maxUnavailable: "30%"`

**Yes — the Eviction API MAY permit that single replica's eviction.**

- For percentage `maxUnavailable`, Kubernetes computes the allowed number of unavailable pods by **rounding UP to the nearest integer**: `ceil(30% × 1) = ceil(0.3) = 1`.
- The official documentation states this exact case verbatim in **Example 4**: *"With a `maxUnavailable` of 30%, evictions are allowed as long as the number of unhealthy replicas does not exceed 30% of the total number of desired replica rounded up to the nearest integer. **If the total number of desired replicas is just one, that single replica is still allowed for disruption, leading to an effective unavailability of 100%.**"* ([`https://kubernetes.io/docs/tasks/run-application/configure-pdb/#specifying-a-poddisruptionbudget`](https://kubernetes.io/docs/tasks/run-application/configure-pdb/#specifying-a-poddisruptionbudget), section *Specifying a PodDisruptionBudget → Example 4*).
- With 1 healthy pod, 0 currently unavailable, and `disruptionsAllowed = 1`, the Eviction API permits evicting the sole replica. *(To forbid voluntary eviction of a 1-replica workload, `maxUnavailable: 0` / `0%` or `minAvailable: 1` / `100%` is required.)*

---

## 3. Kubernetes v1.36: Eviction of a `Running` but `NotReady` Pod (`currentHealthy=1`, `desiredHealthy=2`)

`spec.unhealthyPodEvictionPolicy` has been a stable feature since Kubernetes v1.31 (feature [redacted] removed; unchanged through v1.36) ([`https://kubernetes.io/docs/tasks/run-application/configure-pdb/#unhealthy-pod-eviction-policy`](https://kubernetes.io/docs/tasks/run-application/configure-pdb/#unhealthy-pod-eviction-policy), section *Unhealthy Pod Eviction Policy*; corroborated by v1.36 docs at [`https://v1-36.docs.kubernetes.io/docs/concepts/_print`](https://v1-36.docs.kubernetes.io/docs/concepts/_print)):

- **Omitted `unhealthyPodEvictionPolicy` (defaults to `IfHealthyBudget`)**:
  **Eviction is BLOCKED (denied).** Under `IfHealthyBudget`, pods in `.status.phase="Running"` that are not yet healthy (`NotReady`) can be evicted **only if the guarded application is not disrupted** (`.status.currentHealthy >= .status.desiredHealthy`). Because `currentHealthy (1) < desiredHealthy (2)`, the Eviction API rejects eviction of the `Running`-but-`NotReady` pod so it has a chance to become healthy.
- **`unhealthyPodEvictionPolicy: AlwaysAllow`**:
  **Eviction is PERMITTED (allowed).** Under `AlwaysAllow`, `Running`-but-`NotReady` pods are considered disrupted and **can be evicted regardless of whether the PDB's `currentHealthy >= desiredHealthy` criteria are met**.

---

## 4. Can PDBs Prevent Involuntary Node Failure or Restrict Deployment Rolling Updates?

- **Prevent involuntary node failure?** **No.** Physical/VM hardware failures, kernel panics, hypervisor losses, and network partitions are *involuntary disruptions*: *"Involuntary disruptions cannot be prevented by PDBs; however they do count against the budget."* ([`https://kubernetes.io/docs/concepts/workloads/pods/disruptions/#voluntary-and-involuntary-disruptions`](https://kubernetes.io/docs/concepts/workloads/pods/disruptions/#voluntary-and-involuntary-disruptions), section *Voluntary and involuntary disruptions*; and [`https://kubernetes.io/docs/concepts/workloads/pods/disruptions/#pod-disruption-budgets`](https://kubernetes.io/docs/concepts/workloads/pods/disruptions/#pod-disruption-budgets), section *Pod disruption budgets*).
- **Restrict a Deployment controller's rolling updates?** **No.** *"Pods which are deleted or unavailable due to a rolling upgrade to an application do count against the disruption budget, **but workload resources (such as Deployment and StatefulSet) are not limited by PDBs when doing rolling upgrades.**"* ([`https://kubernetes.io/docs/concepts/workloads/pods/disruptions/#pod-disruption-budgets`](https://kubernetes.io/docs/concepts/workloads/pods/disruptions/#pod-disruption-budgets), section *Pod disruption budgets*). Deployment controllers delete/replace pods directly according to the Deployment's own rollout strategy (`maxUnavailable` / `maxSurge`), bypassing the Eviction API.

## Material Unknowns
- None. Every rule is explicitly stated in the official Kubernetes documentation.
