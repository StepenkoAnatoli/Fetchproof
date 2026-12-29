# Brief - Kubernetes PodDisruptionBudget v1beta1 to v1 migration, selector semantics, maxUnavailable rounding, unhealthyPodEvictionPolicy, and eviction scope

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

- **corroboration/one-voice** (U-1): U-1 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/single-source** (U-2): U-2 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/one-voice** (U-3): U-3 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/single-source** (U-4): U-4 rests on E-02 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Produce an accurate, version-cited technical analysis answering all five parts of H08: (1) policy/v1beta1 vs policy/v1 PDB selector: {} and omitted selector semantics and v1.25 API removal, (2) maxUnavailable: "30%" percentage rounding with 1 replica and Eviction API behavior, (3) Kubernetes v1.36 unhealthyPodEvictionPolicy (omitted vs AlwaysAllow) for Running+NotReady pods when currentHealthy=1 and desiredHealthy=2, and (4) whether PDBs prevent involuntary node failure or restrict Deployment controller rolling updates.

## What we verified

| Claim | Source | Type |
|---|---|---|
| policy/v1beta1 PodDisruptionBudget is no longer served as of v1.25 [quote: The **policy/v1beta1** API version of PodDisruptionBudget is no longer served as of v1.25.]; in policy/v1 an empty spec.selector ({}) selects all pods in the namespace whereas in policy/v1beta1 it selected no pods, and an unset spec.selector selects no pods in either API version [quote: An unset `spec.selector` selects no pods in either API version.]. | E-03 `kubernetes.io` (U-1) | P |
| Official policy/v1 PodDisruptionBudget API reference confirming spec.selector, spec.minAvailable, spec.maxUnavailable, and spec.unhealthyPodEvictionPolicy schema fields. _(partial capture)_ | E-04 `kubernetes.io` (U-1) | P |
| Percentage maxUnavailable rounds up to the nearest integer of disruptable pods, so 30% of 1 replica rounds up to 1 pod allowed to be disrupted [quote: When you specify the value `maxUnavailable` as a percentage, Kubernetes rounds up the number of Pods that may be disrupted.]; omitted unhealthyPodEvictionPolicy defaults to IfHealthyBudget. | E-01 `kubernetes.io` (U-2, U-3) | P |
| Kubernetes v1.36 official PDB task docs confirm unhealthyPodEvictionPolicy is stable since v1.31, defaults to IfHealthyBudget when omitted [quote: The default behavior when no policy is specified corresponds to the `IfHealthyBudget` policy.], blocks Running-but-unhealthy pod eviction when currentHealthy < desiredHealthy, and allows it unconditionally under AlwaysAllow [quote: Running pods (`.status.phase="Running"`), but not yet healthy are considered disrupted and can be evicted regardless of whether the criteria in a PDB is met.]. _(partial capture)_ | E-05 `v1-36.docs.kubernetes.io` (U-3) | P |
| PDBs cannot prevent involuntary disruptions such as node failure, though involuntary disruptions count against the budget [quote: cannot be prevented by PDBs; however they do count against the budget.]; Deployment rolling upgrades are not limited by PDBs though unavailable pods count against the budget [quote: workload resources (such as Deployment and StatefulSet) are not limited by PDBs when doing rolling upgrades.]. | E-02 `kubernetes.io` (U-4) | P |

## Contradictions and how they were resolved

No contradictions were found across the official Kubernetes documentation pages (deprecation guide, v1.36 and current configure-pdb task docs, disruptions concept doc, and policy/v1 API reference). All sources are official kubernetes.io documentation, so preflight issued single-source / one-voice corroboration warnings, which are expected for canonical Kubernetes specification questions.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Deliver ANSWER.md answering all five parts of H08 with exact versioned Kubernetes documentation URLs and section names. Analysis only; no code or cluster changes are in scope.

## Next steps

1. Review the **TODO** sections above (Contradictions, Decision) before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=c1b407fba2b4d0ed inputs=63425ba04b7d66c2 gate=pass -->
