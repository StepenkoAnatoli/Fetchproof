# H08: Kubernetes PodDisruptionBudget Migration & Eviction Analysis

## 1. Migration from v1.24 (`policy/v1beta1`) to v1.25 (`policy/v1`) with `spec.selector`

- **Before (`policy/v1beta1` with `spec.selector: {}`)**: Selects **no pods (0 pods)**. Under `policy/v1beta1`, an empty `spec.selector` (`{}`) matched zero pods.
  - Source: [Deprecated API Migration Guide — v1.25 / PodDisruptionBudget](https://kubernetes.io/docs/reference/using-api/deprecation-guide/#poddisruptionbudget); [Specifying a Disruption Budget for your Application — Specifying a PodDisruptionBudget (Note)](https://v1-36.docs.kubernetes.io/docs/tasks/run-application/configure-pdb/#specifying-a-poddisruptionbudget).
- **After (`policy/v1` with `spec.selector: {}` freshly applied)**: Selects **all pods in the namespace** across all workloads in that namespace. Changing only `apiVersion` from `policy/v1beta1` to `policy/v1` and applying a manifest with `spec.selector: {}` therefore silently expands the PDB from protecting nothing to matching every pod in the namespace.
  - Source: [Deprecated API Migration Guide — v1.25 / PodDisruptionBudget](https://kubernetes.io/docs/reference/using-api/deprecation-guide/#poddisruptionbudget); [PodDisruptionBudget v1 API Reference — PodDisruptionBudgetSpec (`selector`)](https://v1-36.docs.kubernetes.io/docs/reference/kubernetes-api/policy-resources/pod-disruption-budget-v1/#PodDisruptionBudgetSpec).
- **If `spec.selector` is omitted (unset/null)**: Selects **no pods (0 pods) in either API version** (`policy/v1beta1` and `policy/v1`).
  - Source: [Deprecated API Migration Guide — v1.25 / PodDisruptionBudget](https://kubernetes.io/docs/reference/using-api/deprecation-guide/#poddisruptionbudget) ("An unset `spec.selector` selects no pods in either API version"); [PodDisruptionBudget v1 API Reference — PodDisruptionBudgetSpec (`selector`)](https://v1-36.docs.kubernetes.io/docs/reference/kubernetes-api/policy-resources/pod-disruption-budget-v1/#PodDisruptionBudgetSpec) ("A null selector will match no pods").
- **Is `policy/v1beta1` served on Kubernetes v1.25?**: **No.** Kubernetes v1.25 stopped serving `policy/v1beta1` for `PodDisruptionBudget` (removed in v1.25; manifests and API clients must migrate to `policy/v1`, available since v1.21, and existing persisted objects remain accessible via `policy/v1`).
  - Source: [Deprecated API Migration Guide — v1.25 / PodDisruptionBudget](https://kubernetes.io/docs/reference/using-api/deprecation-guide/#poddisruptionbudget).

## 2. Single-Replica Deployment with `maxUnavailable: "30%"`

- **May the Eviction API permit evicting the sole healthy replica?**: **Yes.**
- **Why**: When `maxUnavailable` is specified as a percentage, Kubernetes **rounds up** the number of pods allowed to be disrupted to the nearest integer. For a Deployment with desired `replicas=1`, 30% of 1 is `0.3`, which rounds up to `1` allowed unavailable pod (`desiredHealthy = 1 - 1 = 0`, `disruptionsAllowed = 1`). As a result, a single-replica Deployment with `maxUnavailable: "30%"` permits eviction of its only healthy pod (resulting in 100% unavailability, exceeding the nominal 30% percentage).
  - Source: [Specifying a Disruption Budget for your Application — Rounding logic when specifying percentages](https://v1-36.docs.kubernetes.io/docs/tasks/run-application/configure-pdb/#rounding-logic-when-specifying-percentages) ("When you specify the value `maxUnavailable` as a percentage, Kubernetes rounds up the number of Pods that may be disrupted. Thereby a disruption can exceed your defined `maxUnavailable` percentage.").

## 3. Kubernetes v1.36: Evicting a `Running` but `NotReady` Pod When `currentHealthy=1` and `desiredHealthy=2`

Healthy pods are defined as pods with `.status.conditions` containing `type="Ready"` and `status="True"`. The `.spec.unhealthyPodEvictionPolicy` field is stable (GA, enabled by default since Kubernetes v1.31) on v1.36.
  - Source: [Specifying a Disruption Budget for your Application — Healthiness of a Pod & Unhealthy Pod Eviction Policy](https://v1-36.docs.kubernetes.io/docs/tasks/run-application/configure-pdb/#unhealthy-pod-eviction-policy).

- **When `unhealthyPodEvictionPolicy` is omitted (defaults to `IfHealthyBudget`)**: **Eviction is disallowed (blocked).** Under `IfHealthyBudget`, running pods (`.status.phase="Running"`) that are not yet healthy (`NotReady`) may be evicted **only** when the guarded application is not disrupted (`.status.currentHealthy >= .status.desiredHealthy`). Because `currentHealthy (1) < desiredHealthy (2)`, the application is already disrupted, so the Eviction API refuses to evict the `Running`+`NotReady` pod.
  - Source: [Specifying a Disruption Budget for your Application — Unhealthy Pod Eviction Policy (`IfHealthyBudget`)](https://v1-36.docs.kubernetes.io/docs/tasks/run-application/configure-pdb/#unhealthy-pod-eviction-policy); [PodDisruptionBudget v1 API Reference — PodDisruptionBudgetSpec (`unhealthyPodEvictionPolicy`)](https://v1-36.docs.kubernetes.io/docs/reference/kubernetes-api/policy-resources/pod-disruption-budget-v1/#PodDisruptionBudgetSpec).
- **When `unhealthyPodEvictionPolicy: AlwaysAllow`**: **Eviction is allowed.** Under `AlwaysAllow`, running pods (`.status.phase="Running"`) that are not yet healthy are considered disrupted and can be evicted regardless of whether the PDB's healthy-pod criteria are met (even though `currentHealthy (1) < desiredHealthy (2)`). Healthy pods remain protected by the PDB.
  - Source: [Specifying a Disruption Budget for your Application — Unhealthy Pod Eviction Policy (`AlwaysAllow`)](https://v1-36.docs.kubernetes.io/docs/tasks/run-application/configure-pdb/#unhealthy-pod-eviction-policy); [PodDisruptionBudget v1 API Reference — PodDisruptionBudgetSpec (`unhealthyPodEvictionPolicy`)](https://v1-36.docs.kubernetes.io/docs/reference/kubernetes-api/policy-resources/pod-disruption-budget-v1/#PodDisruptionBudgetSpec).

## 4. Involuntary Node Failure and Deployment Rolling Updates

- **Can PDBs prevent involuntary node failure?**: **No.** Involuntary disruptions (such as physical hardware failure, kernel panic, hypervisor/cloud VM failure, network partition, or node-pressure out-of-resources eviction) cannot be prevented by PDBs. However, pods disrupted by involuntary failures **do count against the disruption budget**, reducing `currentHealthy` and potentially blocking subsequent voluntary evictions via the Eviction API.
  - Source: [Disruptions — Voluntary and involuntary disruptions & Pod disruption budgets](https://v1-36.docs.kubernetes.io/docs/concepts/workloads/pods/disruptions/#pod-disruption-budgets).
- **Can PDBs restrict a Deployment controller's rolling updates?**: **No.** Workload controllers such as `Deployment` and `StatefulSet` are **not limited by PDBs** when performing rolling upgrades; update availability and failure handling are governed instead by the workload resource's own spec (e.g., Deployment's rolling update strategy). However, pods deleted or unavailable during a rolling upgrade **do count against the disruption budget** for concurrent voluntary Eviction API requests.
  - Source: [Disruptions — Pod disruption budgets](https://v1-36.docs.kubernetes.io/docs/concepts/workloads/pods/disruptions/#pod-disruption-budgets).

## 5. Material Unknowns

- No material unknowns remain for the documented Kubernetes behavior above. In live clusters, admission webhooks, custom controllers, or non-standard API server configurations could impose additional eviction restrictions outside standard upstream Kubernetes PDB semantics.
