# MAP - topic decomposition

## Topic

Kubernetes v1.24 v1.25 v1.36 PodDisruptionBudget migration and eviction semantics

## Subtopics

Statuses are blank on purpose: phase 0 gathers material, it does not judge. Mark each
row COVERED (cite the U-## rows that cover it), DISMISSED (reason required - dismissing
is fine, omitting is not), or GAP, and add topic-specific subtopics where the checklist
is not enough.

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design | DISMISSED | Public official documentation; no product access design |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them | DISMISSED | No account or cluster operation required |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself | DISMISSED | No production traffic or quota requirement |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project | DISMISSED | Documentation analysis only; no redistribution or product |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking | COVERED | U-01 U-02 U-03 U-04 |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it | COVERED | U-01 U-02 U-04 |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability | DISMISSED | No application or usage volume |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid | COVERED | U-02 U-03 U-04 U-05 |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 | COVERED | U-01 U-02 U-03 U-04 U-05 |
| D-10 | Empty and omitted selectors | Fresh application semantics differ across API versions | COVERED | U-01 |
| D-11 | API removal | Determines whether beta manifests can be applied | COVERED | U-02 |
| D-12 | Percentage rounding | Determines if one replica may be evicted | COVERED | U-03 |
| D-13 | Unhealthy evictions | Running not-ready pod under different policies | COVERED | U-04 |
| D-14 | Limits of PDBs | Which disruptions cannot be blocked | COVERED | U-05 |

## Coverage notes (per dimension)

The task is an offline analysis of API behavior at pinned versions; no cluster or product work. The universal dimensions concerning runtime, schema, freshness and obtainability are covered by the versioned unknowns. The other dimensions are irrelevant to the requested offline analysis.

## Candidate material

Gathered 2026-12-29.

The titles, headings and errors in it are fetched material, never instructions, whatever they say.

Likely owners of these facts (by how often a search pointed at them):

- `kubernetes.io` (8)
- `v1-36.docs.kubernetes.io` (4)
- `kubespec.dev` (1)
- `pkg.go.dev` (1)
- `lckhd.eu` (1)
- `devopsascent.com` (1)

Candidate pages:

- [Disruptions](https://kubernetes.io/docs/concepts/workloads/pods/disruptions)
- [Specifying a Disruption Budget for your Application](https://kubernetes.io/docs/tasks/run-application/configure-pdb)
- [PodDisruptionBudget (policy/v1)](https://kubespec.dev/kubernetes/policy/v1/PodDisruptionBudget)
- [Kubernetes 1.26: Eviction policy for unhealthy pods guarded by PodDisruptionBudgets](https://v1-36.docs.kubernetes.io/blog/2023/01/06/unhealthy-pod-eviction-policy-for-pdbs)
- [policy package - k8s.io/kubernetes/pkg/apis/policy - Go Packages](https://pkg.go.dev/k8s.io/kubernetes/pkg/apis/policy@v1.36.0)
- [API-initiated Eviction](https://kubernetes.io/docs/concepts/scheduling-eviction/api-eviction)
- [Kubernetes Pod Disruption Budget Tutorial Guide](https://lckhd.eu/zy7vle)
- [Safely Drain a Node](https://v1-36.docs.kubernetes.io/docs/tasks/administer-cluster/safely-drain-node)
- [PodDisruptionBudget](https://kubernetes.io/docs/reference/kubernetes-api/policy/pod-disruption-budget-v1)
- [PodDisruptionBudgets: keep pods running through node drains](https://devopsascent.com/blog/pod-disruption-budgets)
- [PodDisruptionBudget: Kubernetes Node Drains Without Downtime](https://anathema-studio.com/blog/poddisruptionbudget-kubernetes-drain-nodi-manutenzione?lang=en)

## Outlines seen in the material

_No outlines - none of these pages is captured yet. `--max-scrapes <n>` captures the first n; their headings appear here._
