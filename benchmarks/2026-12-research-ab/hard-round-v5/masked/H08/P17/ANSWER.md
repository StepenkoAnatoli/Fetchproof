# H08: Kubernetes PodDisruptionBudget Migration & Semantics Analysis

## 1. `policy/v1beta1` to `policy/v1` Migration (v1.24 → v1.25): `spec.selector: {}`, Omitted Selector, and v1.25 API Removal

- **Before (`policy/v1beta1` on v1.24) with `spec.selector: {}`**: An empty `spec.selector: {}` selected **no pods** in the namespace.
  - Source: [Deprecated API Migration Guide — v1.25 → PodDisruptionBudget](https://kubernetes.io/docs/reference/using-api/deprecation-guide/) (*"in `policy/v1beta1` an empty `spec.selector` selected no pods"*).
- **After (`policy/v1` on v1.25) with `spec.selector: {}`**: Changing only `apiVersion` to `policy/v1` and freshly applying the manifest causes the empty `spec.selector: {}` to select **all pods in the namespace** across all workloads in that namespace. Because `minAvailable: 1` is set, this single PDB now applies to every pod in the namespace (and may overlap with other PDBs in the namespace, which is unsupported for ongoing protection and can block evictions).
  - Source: [Deprecated API Migration Guide — v1.25 → PodDisruptionBudget](https://kubernetes.io/docs/reference/using-api/deprecation-guide/) (*"an empty `spec.selector` (`{}`) written to a `policy/v1` PodDisruptionBudget selects all pods in the namespace"*); [Disruptions — Pod disruption budgets](https://kubernetes.io/docs/concepts/workloads/pods/disruptions/).
- **If `spec.selector` is omitted (unset)**: An unset `spec.selector` selects **no pods in either API version** (`policy/v1beta1` or `policy/v1`).
  - Source: [Deprecated API Migration Guide — v1.25 → PodDisruptionBudget](https://kubernetes.io/docs/reference/using-api/deprecation-guide/) (*"An unset `spec.selector` selects no pods in either API version."*).
- **Is `policy/v1beta1` PodDisruptionBudget served on v1.25?**: **No.** Kubernetes v1.25 stopped serving `policy/v1beta1` PodDisruptionBudget; manifests and API clients must use `policy/v1` (available since v1.21; existing persisted objects remain accessible via `policy/v1`).
  - Source: [Deprecated API Migration Guide — v1.25 → PodDisruptionBudget](https://kubernetes.io/docs/reference/using-api/deprecation-guide/) (*"The **policy/v1beta1** API version of PodDisruptionBudget is no longer served as of v1.25."*).

## 2. Single-Replica Deployment (`replicas=1`, 1 Healthy Pod) with `policy/v1` `maxUnavailable: "30%"`

- **May the Eviction API permit eviction of that replica?**: **Yes.**
- **Rounding logic**: When `maxUnavailable` is specified as a percentage, Kubernetes **rounds up** to the nearest integer the number of pods that may be disrupted. For `replicas = 1`, `30%` of `1` is `0.3`, which rounds up (`ceil(0.3)`) to **`1`** pod allowed to be unavailable/disrupted. Consequently, `desiredHealthy = 1 - 1 = 0` and `disruptionsAllowed = 1`, so a voluntary eviction request via the Eviction API is permitted even though disrupting the sole replica exceeds 30% (100% unavailability).
  - Source: [Specifying a Disruption Budget for your Application — Rounding logic when specifying percentages](https://kubernetes.io/docs/tasks/run-application/configure-pdb/) (*"When you specify the value `maxUnavailable` as a percentage, Kubernetes rounds up the number of Pods that may be disrupted. Thereby a disruption can exceed your defined `maxUnavailable` percentage."*).

## 3. Kubernetes v1.36: Eviction of a `Running` but `NotReady` Pod (`currentHealthy=1`, `desiredHealthy=2`)

`spec.unhealthyPodEvictionPolicy` is stable since Kubernetes v1.31 and enabled by default in v1.36.

- **When `unhealthyPodEvictionPolicy` is omitted**: The default behavior corresponds to **`IfHealthyBudget`**. Under `IfHealthyBudget`, pods with `.status.phase="Running"` that are not yet healthy (e.g., failing to report the `Ready` condition / `NotReady`) can be evicted **only** when the guarded application is not disrupted (`.status.currentHealthy >= .status.desiredHealthy`). Because `currentHealthy=1 < desiredHealthy=2`, the application is already disrupted, so eviction of the `Running`-but-`NotReady` pod is **blocked (disallowed)** by the PDB.
  - Source: [Kubernetes v1.36 Docs — Specifying a Disruption Budget for your Application — Unhealthy Pod Eviction Policy](https://v1-36.docs.kubernetes.io/docs/tasks/run-application/configure-pdb) (*"The default behavior when no policy is specified corresponds to the `IfHealthyBudget` policy."* / *"Running pods (`.status.phase="Running"`), but not yet healthy can be evicted only if the guarded application is not disrupted (`.status.currentHealthy` is at least equal to `.status.desiredHealthy`)."*).
- **When `unhealthyPodEvictionPolicy: AlwaysAllow`**: Pods with `.status.phase="Running"` that are not yet healthy (`NotReady`) are considered disrupted and **can be evicted regardless of whether the PDB criteria are met**. Even with `currentHealthy=1 < desiredHealthy=2`, eviction of that `Running`-but-`NotReady` pod is **permitted (allowed)**.
  - Source: [Kubernetes v1.36 Docs — Specifying a Disruption Budget for your Application — Unhealthy Pod Eviction Policy](https://v1-36.docs.kubernetes.io/docs/tasks/run-application/configure-pdb) (*"Running pods (`.status.phase="Running"`), but not yet healthy are considered disrupted and can be evicted regardless of whether the criteria in a PDB is met."*).

## 4. Involuntary Node Failure and Deployment Controller Rolling Updates

- **Can PDBs prevent involuntary node failure?**: **No.** Involuntary disruptions (such as physical hardware failure, VM deletion/disappearance, kernel panic, network partition, or node-pressure out-of-resources eviction) **cannot be prevented by PDBs**. However, pods lost to involuntary disruptions **do count against the disruption budget** (reducing `currentHealthy` and therefore constraining concurrent voluntary evictions).
  - Source: [Disruptions — Voluntary and involuntary disruptions & Pod disruption budgets](https://kubernetes.io/docs/concepts/workloads/pods/disruptions/) (*"Involuntary disruptions cannot be prevented by PDBs; however they do count against the budget."*).
- **Can PDBs restrict a Deployment controller's rolling updates?**: **No.** Workload controllers such as `Deployment` and `StatefulSet` are **not limited by PDBs** when performing rolling upgrades; availability during rollouts is controlled by the workload resource's own spec (e.g., `Deployment.spec.strategy.rollingUpdate`). However, pods deleted or unavailable due to a rolling upgrade **do count against the PDB**, which can block concurrent voluntary evictions (such as `kubectl drain`).
  - Source: [Disruptions — Pod disruption budgets](https://kubernetes.io/docs/concepts/workloads/pods/disruptions/) (*"Pods which are deleted or unavailable due to a rolling upgrade to an application do count against the disruption budget, but workload resources (such as Deployment and StatefulSet) are not limited by PDBs when doing rolling upgrades. Instead, the handling of failures during application updates is configured in the spec for the specific workload resource."*).

## Material Unknowns

None. All sub-questions are directly answered by official Kubernetes documentation, including the versioned v1.36 documentation.
