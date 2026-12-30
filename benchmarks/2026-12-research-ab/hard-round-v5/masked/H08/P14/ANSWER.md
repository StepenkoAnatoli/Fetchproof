# H08: Kubernetes PodDisruptionBudget Migration, Rounding, Unhealthy Eviction Policy, and Scope

## 1. v1.24 -> v1.25 Migration: `policy/v1beta1` vs. `policy/v1` Selector Semantics & API Removal

From [Kubernetes Deprecated API Migration Guide — v1.25 > PodDisruptionBudget](https://kubernetes.io/docs/reference/using-api/deprecation-guide/#poddisruptionbudget-v125):

- **Before (`policy/v1beta1` with `spec.selector: {}`):** Selected **no pods**.
- **After (freshly applying `policy/v1` with `spec.selector: {}`):** Selects **all pods in the namespace** across all workloads in that namespace. Simply changing `apiVersion` from `policy/v1beta1` to `policy/v1` without fixing `spec.selector: {}` therefore unintentionally expands the PDB to cover every pod in the namespace (and can also cause overlapping-PDB eviction rejections if other PDBs exist in that namespace).
- **If `spec.selector` is omitted (unset / `null`):** Selects **no pods** in **either** `policy/v1beta1` or `policy/v1`.
- **Is `policy/v1beta1` served on Kubernetes v1.25?** **No.** The `policy/v1beta1` API version of `PodDisruptionBudget` stopped being served in **v1.25** (existing persisted objects remain accessible via `policy/v1`).

---

## 2. Deployment (`replicas=1`, 1 Healthy Pod) with `policy/v1` PDB `maxUnavailable: "30%"`

**Yes — the Eviction API permits evicting that sole replica.**

From [Kubernetes v1.36 — Specifying a Disruption Budget for your Application (Rounding logic when specifying percentages; Specifying a PodDisruptionBudget — Example 4)](https://v1-36.docs.kubernetes.io/docs/tasks/run-application/configure-pdb/#rounding-logic-when-specifying-percentages):

- When `maxUnavailable` is specified as a percentage, Kubernetes **rounds up** the number of pods that may be disrupted to the nearest integer.
- For `replicas = 1` and `maxUnavailable = "30%"`: `ceil(0.30 × 1) = ceil(0.3) = 1` pod allowed to be unavailable (`desiredHealthy = 0`, `disruptionsAllowed = 1`).
- As the documentation notes, rounding up means an allowed disruption can exceed the specified percentage—here permitting 100% (1 of 1) eviction.

---

## 3. Kubernetes v1.36: Evicting a `Running` / `NotReady` Pod (`currentHealthy=1`, `desiredHealthy=2`)

From [Kubernetes v1.36 — Specifying a Disruption Budget for your Application (Unhealthy Pod Eviction Policy)](https://v1-36.docs.kubernetes.io/docs/tasks/run-application/configure-pdb/#unhealthy-pod-eviction-policy) (feature stable since Kubernetes v1.31):

- **Omitted `spec.unhealthyPodEvictionPolicy` (defaults to `IfHealthyBudget`):** **Eviction is blocked (rejected).** Under `IfHealthyBudget`, `Running` (`.status.phase="Running"`) but unhealthy (`NotReady`) pods may be evicted **only if** the guarded application is not disrupted (`.status.currentHealthy >= .status.desiredHealthy`). Because `currentHealthy (1) < desiredHealthy (2)`, the budget is disrupted and eviction of the `Running`/`NotReady` pod is denied.
- **`spec.unhealthyPodEvictionPolicy: AlwaysAllow`:** **Eviction is allowed (permitted).** Under `AlwaysAllow`, `Running` but unhealthy (`NotReady`) pods are treated as disrupted and can be evicted regardless of whether the PDB criteria (`currentHealthy >= desiredHealthy`) are met.

---

## 4. Involuntary Node Failure and Deployment Rolling Updates

From [Kubernetes Concepts — Disruptions (Voluntary and involuntary disruptions; Pod disruption budgets)](https://kubernetes.io/docs/concepts/workloads/pods/disruptions/#pod-disruption-budgets):

- **Prevent involuntary node failure?** **No.** PDBs only constrain voluntary disruptions submitted through the Eviction API; they cannot prevent involuntary disruptions (such as hardware/node failure, VM deletion, kernel panic, network partition, or node-pressure eviction). However, involuntary disruptions **do count against the budget** (reducing available budget for subsequent voluntary evictions).
- **Restrict a Deployment controller's rolling updates?** **No.** Workload controllers such as `Deployment` and `StatefulSet` are **not limited by PDBs** during rolling updates; rolling-update availability is governed by the workload's own update strategy spec (e.g., `Deployment.spec.strategy.rollingUpdate.maxUnavailable`). However, pods deleted or unavailable during a rolling update **do count against the PDB** for concurrent Eviction API requests.

---

## Material Unknowns
None. All behaviors are explicitly defined in the cited official Kubernetes documentation.
