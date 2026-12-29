# Brief - Kubernetes PodDisruptionBudget v1.24 to v1.25 migration, maxUnavailable rounding, v1.36 unhealthyPodEvictionPolicy, and disruption scope

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 4.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **corroboration/one-voice** (U-01): U-01 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/single-source** (U-02): U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/one-voice** (U-03): U-03 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-04): U-04 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Produce an accurate, fully cited Kubernetes PDB analysis covering: (1) v1.24→v1.25 migration of `policy/v1beta1` to `policy/v1` for `spec.selector: {}`, omitted `selector`, and whether `policy/v1beta1` is served on v1.25; (2) Eviction API behavior for a 1-replica Deployment with `maxUnavailable: "30%"`; (3) Kubernetes v1.36 eviction of a Running-but-NotReady pod when `currentHealthy=1, desiredHealthy=2` under omitted vs `AlwaysAllow` `unhealthyPodEvictionPolicy`; and (4) whether PDBs prevent involuntary node failure or restrict Deployment controller rolling updates.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Establishes: (1) Under "Specifying a PodDisruptionBudget", an empty selector `{}` in `policy/v1` matches every pod in the namespace; (2) Under Example 4, `maxUnavailable: 30%` rounds up to the nearest integer, so when desired replicas = 1, `ceil(0.30 * 1) = 1` and that single replica is allowed for disruption (100% effective unavailability); (3) Under "Unhealthy Pod Eviction Policy" (stable since v1.31, feature gate removed), omitted policy defaults to `IfHealthyBudget` (Running-but-NotReady pods can be evicted only if `currentHealthy >= desiredHealthy`), whereas `AlwaysAllow` permits evicting Running-but-NotReady pods regardless of whether the budget criteria are met. | E-01 `kubernetes.io` (U-01, U-02, U-03) | P |
| Establishes under v1.25 removals -> "PodDisruptionBudget": `policy/v1beta1` PodDisruptionBudget is no longer served as of Kubernetes v1.25; in `policy/v1`, an empty `spec.selector: {}` selects ALL pods in the namespace (whereas in `policy/v1beta1` an empty `spec.selector: {}` selected NO pods); an unset (omitted) `spec.selector` selects NO pods in either API version. | E-03 `kubernetes.io` (U-01) | P |
| Official Kubernetes v1.36 versioned Concepts print bundle confirming v1.36 documentation continuity for disruptions and PDBs (stable `unhealthyPodEvictionPolicy` since v1.31). _(partial capture)_ | E-04 `v1-36.docs.kubernetes.io` (U-03, U-04) | P |
| Establishes under "Voluntary and involuntary disruptions" and "Pod disruption budgets": (1) Involuntary disruptions (such as physical node/hardware failure, VM loss, kernel panic) cannot be prevented by PDBs, though they do count against the disruption budget; (2) Pods deleted/unavailable during a rolling upgrade count against the budget, but workload resources such as Deployment and StatefulSet are NOT limited by PDBs when performing rolling upgrades (they do not go through the Eviction API). | E-02 `kubernetes.io` (U-04) | P |

## Contradictions and how they were resolved

No contradictions were found across the official Kubernetes documentation pages (E-01, E-02, E-03, E-04). All four are authoritative first-party `kubernetes.io` sources (single project voice, appropriate for Kubernetes API contracts) and agree on the v1.25 `policy/v1beta1` removal and empty-selector change, `maxUnavailable` round-up semantics, `unhealthyPodEvictionPolicy` (`IfHealthyBudget` vs. `AlwaysAllow`, stable since v1.31 through v1.36+), and PDB non-enforcement against involuntary disruptions and Deployment rolling updates.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Deliver `ANSWER.md` addressing: (1) `policy/v1beta1` → `policy/v1` selector `{}` and omitted selector semantics plus v1.25 API removal, (2) 1-replica Deployment with `maxUnavailable: "30%"` rounding up to 1 (eviction permitted), (3) v1.36 `unhealthyPodEvictionPolicy` omitted (`IfHealthyBudget`, blocks eviction when 1 < 2) vs. `AlwaysAllow` (permits eviction), and (4) PDBs cannot prevent involuntary node failures or restrict Deployment controller rolling updates. Cluster changes and code are out of scope.

## Next steps

1. Review the **TODO** sections above (Contradictions, Decision) before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=59160c543a5ce8e7 inputs=af8f433e8d617669 gate=pass -->
