# Brief - Kubernetes v1.24 v1.25 v1.36 PodDisruptionBudget migration and eviction semantics

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 5.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **hygiene/brief-stale**: research/BRIEF.md was drafted before the contract or evidence last changed - redraft with node <benchmark-workspace>/home/.agents/fetchproof/bin/brief.mjs
- **corroboration/one-voice** (U-01): U-01 cites 5 rows across 2 hosts, but after grouping republished copies only github.com remains - one voice
- **corroboration/mirror** (U-02): U-02 cites 2 rows across 2 hosts but they are the same document - a republished copy is one witness, and the copy may be the stale one
- **corroboration/single-source** (U-04): U-04 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/one-voice** (U-05): U-05 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Produce an offline, version-specific answer to the Kubernetes migration and eviction question, with official sections for each factual assertion and no live cluster actions.

## What we verified

| Claim | Source | Type |
|---|---|---|
| The v1.25 release documentation says beta PDB serving ends in v1.25, v1 exists since v1.21, empty v1beta1 selects none and empty v1 selects the entire namespace; omitted selects none in both. [quote: An unset `spec.selector` selects no pods in either API version.] | E-03 `github.com` (U-01, U-02) | P |
| The v1.24 task docs confirm the empty selector difference between API versions, and illustrate percentages without explicitly describing maxUnavailable rounding. [quote: an empty selector matches zero pods] | E-04 `github.com` (U-01, U-03) | P |
| The v1.25 task docs confirm the empty selector semantics, and illustrate maxUnavailable 30% against desired replicas but omit the rounding details for maxUnavailable. [quote: for policy/v1 an empty selector matches every pod in the namespace.] | E-05 `github.com` (U-01, U-03) | P |
| The current official migration guide likewise describes the beta API removal and the distinction between omitted and empty selectors. [quote: An unset `spec.selector` selects no pods in either API version.] | E-06 `kubernetes.io` (U-01, U-02) | P |
| The v1.25.0 API structure has an optional selector, and comments distinguish null (none) from empty (all in namespace). [quote: A null selector will match no pods] | E-07 `github.com` (U-01) | P |
| v1.36 PDB task documentation confirms the empty-selector difference, rounds maxUnavailable upward (single replica can be disrupted), and states omitted unhealthy eviction policy defaults to IfHealthyBudget (requires currentHealthy at least desiredHealthy); AlwaysAllow permits Running unhealthy pods independent of that threshold. [quote: that single replica] | E-01 `v1-36.docs.kubernetes.io` (U-03, U-04, U-05) | P |
| v1.25.0 disruption controller getExpectedPodCount requests upward scaling for maxUnavailable and computes desiredHealthy as expected minus maxUnavailable; updatePdbStatus computes available disruptions as current minus desired healthy. [quote: desiredHealthy = expectedCount - int32(maxUnavailable)] | E-08 `github.com` (U-03) | P |
| v1.25.0 EvictionREST checkAndDecrement refuses when allowed disruptions are zero and decrements a positive allowance on permitted eviction. [quote: checkAndDecrement checks if the provided PodDisruptionBudget allows any disruption.] | E-09 `github.com` (U-03) | P |
| Involuntary disruptions and rolling-update unavailable pods count against the PDB but PDB cannot prevent involuntary disruption or limit workload controller rolling upgrades. [quote: are not limited by PDBs when doing rolling upgrades.] | E-02 `v1-36.docs.kubernetes.io` (U-05) | P |

## Contradictions and how they were resolved

v1.24 and v1.25 task documentation describes maxUnavailable as a percentage of desired replicas but does not explicitly address upward rounding. The v1.36 task documentation gives the exact 30%, single-replica example; the v1.25.0 controller implementation requests rounded-up percentage scaling and computes the desired and allowed amounts, and EvictionREST enforces the allowance. Thus the older general description is not a strict percentage cap. The earlier and later PDB selector documentation agree on the fresh-apply empty versus omitted distinction. U-02 is corroborated only by mirrored official docs (not an independent witness); U-04 relies on official v1.36 task docs; U-01 and U-05 have multiple official readings but not independent organizational corroboration. No live test was performed. Archive hosts for v1.24 and v1.25 failed TLS validation, so the official website release branches and exact tagged source were used instead; no validation bypass or fallback. One requested v1.36 API reference and one beta source file failed socket connection; remaining sources directly cover all unknowns.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Write ANSWER.md now that the gate passed. Clearly separate the freshly applied selector scenarios (not conversion of existing objects), removal of beta serving, the independent one-replica case (ceil(0.30 × 1) = 1; allowance permits the eviction), v1.36 Running NotReady policy contrast (1 < 2), and what the PDB cannot prevent. Cite sections of official versioned docs plus tagged source for the old rounding behavior. No implementation, live cluster action, or guarantee of eviction independent of other API conditions.

## Next steps

1. Contradictions and Decision reviewed.
2. Hand this reviewed file to the answer author (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=ff5b2f2136ab35fe inputs=653c56a5655dcc69 gate=pass -->
