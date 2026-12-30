# Hard round v5: preregistered keep/drop benchmark

**Verdict: DROP the full Fetchproof research workflow as a default step.** The time criterion is borderline: under the per-task-averaged median time ratio (1.59x), the preregistered DROP rule applies; under the median of the 16 unaveraged pairs (1.40x), the result is **inconclusive**. Arm C (with Fetchproof) scored 79/80 correct and supported items, and Arm A (regular prompt) scored 76/80. This round is separate from the earlier experiments in this pull request and is not pooled with them.

## Design

- Eight hard tasks with five binary items each, and two replicates per arm: 32 sessions. Replicate 1 ran H01–H08; replicate 2 ran the tasks in reverse order.
- Both arms used fresh agents on the same Linux box, with the same underlying agent. This was not a pinned OpenRouter model. OpenRouter spend was **$0**.
- Both arms used only the Firecrawl CLI as transport, with a cap of 24 credits and 15 minutes per task.
- Each replicate was one agent session completing eight tasks sequentially in fresh folders, rather than a fully fresh session for every task.
- A blind LLM grader scored masked packets against the answer key. The owner approved this instead of the preregistered human grading. **The owner's spot-check is still pending.**
- Masking redacted only words identifying the tool, and that redaction matched only two files. Writing style or citations may still have revealed which arm produced an answer.
- Hidden code tests ran in a sandbox with `env -i`. The answer key was kept away from the task agents and is published here after scoring.

### Deviations from the preregistration

- Fresh box agents replaced the preregistered pinned OpenRouter model, and the 32-session design was used.
- The time cap was 15 minutes per task; the preregistration recommended 10. It was raised so that Arm C would not be squeezed.
- Each agent completed eight tasks in one session, and the two arms ran concurrently, instead of the planned sequential alternation with a fresh session per task.
- An owner-approved blind LLM grader replaced human grading.
- The private answer key, hidden tests, and reference implementations are now public because scoring has finished. Future reuse of these tasks should not treat them as a hidden test set.

## Scores

The decisive score requires an item to be both **correct and supported** by an applicable official source.

| Arm | Replicate 1 | Replicate 2 | Correct and supported | Correct only |
|---|---:|---:|---:|---:|
| A — regular prompt | 38/40 | 38/40 | **76/80 (95.0%)** | 78/80 |
| C — Fetchproof | 40/40 | 39/40 | **79/80 (98.75%)** | 80/80 |

C improved by **3 items, or +3.75 percentage points**.

| Task | A score /10 | C score /10 | A time, rep 1 / rep 2 (s) | C time, rep 1 / rep 2 (s) | C/A time ratio, reps averaged |
|---|---:|---:|---:|---:|---:|
| H01 — Pub/Sub accounting | 10 | 10 | 75 / 90 | 152 / 126 | 1.68 |
| H02 — Azure Flex Consumption | 10 | 10 | 89 / 99 | 155 / 145 | 1.60 |
| H03 — SQLite importer (code) | 8 | 9 | 115 / 105 | 112 / 112 | 1.02 |
| H04 — CPython queue | 10 | 10 | 59 / 71 | 128 / 93 | 1.70 |
| H05 — Cross-provider amounts (code) | 10 | 10 | 109 / 127 | 122 / 150 | 1.15 |
| H06 — Android exact reminders | 9 | 10 | 76 / 113 | 136 / 123 | 1.37 |
| H07 — Google Play analytics | 9 | 10 | 82 / 110 | 183 / 139 | 1.68 |
| H08 — Kubernetes disruption budgets | 10 | 10 | 79 / 105 | 143 / 148 | 1.58 |

C scored better on **3/8 tasks**, tied on 5/8, and scored worse on **0/8**.

Missed items:

- **H03.1:** A1, A2, and C2 correctly explained SQLite parameter binding but omitted the citation for Python `sqlite3` placeholders.
- **H06.4:** A2 omitted that revoking the exact-alarm permission kills the app process.
- **H07.5:** A1 omitted the Global "View app information" permission.

**Material errors (confidently stated wrong facts): 0 in both arms.** The deductions were missing citations or omitted details. **Hidden code tests: all 8 code submissions passed 5/5 groups.**

## Real-run gates

All **16/16** C runs ended with preflight PASS, reported as passing on the first attempt. No real integrity failure was caught in any real run.

A note on the receipts: every C1 receipt records `preflight_attempts: 1`, while every C2 receipt records `preflight_attempts: 2`. C2's H04 receipt says its first preflight passed despite recording two attempts. The receipts do not explain the second C2 attempt or record a preflight failure.

The original run folders did not save separate preflight logs. [Post-run offline preflight logs](post-run-preflight/) were generated afterward on sandbox copies; all **16/16** passed. These are supplementary verification, not the original logs.

## Time and usage

| Replicate | Total time (s) | Firecrawl use |
|---|---:|---|
| A1 | 684 | 36 commands: 15 search, 21 scrape |
| A2 | 820 | 41 commands: 16 search, 25 scrape |
| C1 | 1,131 | 9 searches, 37 fetches; about 55 credits estimated |
| C2 | 1,036 | 13 searches, 35 fetches; about 61 credits estimated |

- **Total time:** A **1,504 s**, C **2,167 s** (**1.44x**).
- **Median paired C/A ratio, replicates averaged within each task:** **1.59x**. The preregistration says to report paired task differences after averaging repetitions within a task.
- **Median over the 16 unaveraged pairs:** **1.40x**.
- **Model USD:** $0 for both arms.
- **Firecrawl:** C used an estimated **116 credits** (55 + 61). A's receipts record **77 commands**: 31 searches and 46 scrapes. These are command counts, not a credit measurement, and include two repeated scrapes by A2 on H01 after a session restart. The account-wide before/after credit balances in the receipts overlapped between concurrent arms, so they are not used as per-arm totals.

## Planted gate check

See [gatecheck/RESULTS.md](gatecheck/RESULTS.md) and [gatecheck/results.json](gatecheck/results.json). These tests used copies of C1 corpora. Planted cases are mechanism evidence only and do not count as real catches or accuracy gains.

| Case | Default gate result |
|---|---|
| Unchanged clean controls | **PASS** |
| One-byte change to a capture | **REFUSE**: `provenance/body-unmodified` |
| Deleted or renamed capture | **REFUSE**: `citations/raw-missing`, `provenance/raw-missing`, `corpus-shape/raw-dangling` |
| Version changed in a cited URL | **REFUSE**: `citations/url-mismatch` |
| Unresearched write or commit | **REFUSE**: `discovery-contract/build-intent`, `discovery-contract/no-unknowns`, `provenance/ledger-missing`. The default edit hook returns `ask`; hard-block mode returns `deny`. The Git commit hook refuses the commit. Direct shell writes are not intercepted by the edit hook. |
| **Gap:** stale version written only in EVIDENCE.md or BRIEF.md text | **PASS**, with at most a `hygiene/brief-stale` warning |
| Unsupported plain-text claim | **PASS** |
| Fabricated `[quote:]` | **REFUSE**: `citations/quote-not-found` |

The `[quote:]` check reads only `.md` captures, not cached `.source.html` files.

The gate-only check took a median of **0.43 s per task** (preflight plus handoff), compared with A's median task time of about **94 s**.

## Decision under the frozen rules

- **KEEP full workflow: not met.** The gain was +3.75 percentage points, below the required 15, and C improved only 3/8 tasks, below the required 5/8. C prevented 0 material errors. C did meet the submission requirement, with 16/16 valid gated submissions.
- **KEEP ONLY GATE/PROVENANCE: not met.** There were 0 real integrity failures in real runs. Most planted refusals hit the intended checks, but the planted text-version case did not.
- **DROP full Fetchproof: met under the per-task-averaged ratio.** The gain is at most 5 percentage points (yes, +3.75), and overhead exceeds 1.5x (yes, 1.59x). It is **not met** under the unaveraged median (1.40x), nor by the ratio of total times (1.44x). C did not repeatedly fail to submit.

**Conclusion:** drop the full Fetchproof research workflow as a default step. This decision is borderline on time and becomes inconclusive under the alternate pairing. The standalone gate is cheap and fast, but it has no demonstrated catches in these real runs and misses version changes made only in evidence or brief text. This is a practical product decision, not proof that Fetchproof has no effect on any task.

## Workflow friction observed in Arm C

- `plan.json` validation rejected `maxSearches: 0`, even when `queries` was empty.
- Plain-string URLs in `plan.json` triggered "names no unknown" notes; the object form `{url, type, why}` was needed.
- A second research pass re-runs earlier searches unless `queries[]` is cleared first.
- Localized and duplicate search results consumed the scraping budget.
- A benign redirect caused a complete capture to be flagged as partial.
- Markdown conversion dropped content inside collapsed accordions; the cached `.source.html` retained it.
- The quote check ignores `.source.html`.
- Canonical documentation produced single-source warnings.

## Positive findings

- The brief's **Contradictions** section surfaced a discrepancy within Stripe's own documentation about the Ugandan shilling (UGX), between the zero-decimal list and the special-cases description.
- A **KNOWN-UNKNOWN** entry formalized the Google Play count that could not be obtained.

## Limitations

- The agent was strong and already near the ceiling: 95% without the tool.
- Only eight distinct tasks were used; the 80 items per arm and the two replicates are correlated.
- Both arms used the same transport, so this does not compare Fetchproof against an agent's other built-in search tools.
- The underlying box agent was not a pinned model, and each replicate handled multiple tasks in one session.
- Grading was done by an LLM, and masking was limited.
- The owner's spot-check is pending.

## Contents

- [pack/](pack/) — preregistration, tasks, and arm instructions, with original checksums.
- [owner-key/](owner-key/) — answer key, hidden tests, reference implementations, and test receipt, published after scoring.
- [runs/](runs/) — all 32 answers and receipts, submitted code and tests, and C's research documents, ledgers, usage logs, and raw captures.
- [masked/](masked/) — the packets given to the blind grader, including [hidden test output](masked/HIDDEN_TESTS.txt).
- [grading/](grading/) — item scores, material-error notes, grading notes, and the [unmasking map](grading/unmask-map.json).
- [gatecheck/](gatecheck/) — planted gate-check results; copied test corpora are not included.
- [source-manifest.json](source-manifest.json) — byte lengths and SHA256 hashes of the 135 raw captures.
- [post-run-preflight/](post-run-preflight/) — supplementary offline preflight checks after the runs.
- [SHA256SUMS](SHA256SUMS) — checksums of the published files in this folder.

Raw captured pages and masked packets are excluded from the repository's own license by `REUSE.toml`; see the root `NOTICE`. Generated scaffold files (`AGENTS.md`, `START_HERE.md`, `.gitignore`, and `.gitattributes`) are preserved under each C run's `scaffold/generated-*` names so that archived runs do not change repository or agent behavior. Python bytecode caches are excluded. No raw capture exceeded 5 MB.

To rerun the hidden tests, copy a submitted module into an offline disposable sandbox with no secrets and bounded runtime and memory, then run:

```sh
env -i PATH=/usr/bin:/bin python3.13 hidden_tests.py H03 /sandbox/importer.py
env -i PATH=/usr/bin:/bin python3.13 hidden_tests.py H05 /sandbox/amounts.py
```

## Owner decision (2026-12-30)

Drop the full Fetchproof workflow. Archive the kit and salvage only a small provenance checker.

- **Why:** Across all rounds there is no demonstrated meaningful accuracy improvement. A +3.75pp gain does not justify about 44% more total time, and no material errors were prevented.
- **Time ratio:** The primary figure is the median over the 16 matched task/replicate pairs (1.40x). The prereg did not say how to aggregate replicates, so the per-task averaged median (1.59x) is reported as a sensitivity check. The formal DROP threshold is borderline, but the practical recommendation is unchanged.
- **Salvage:** A dependency-free checker that records source URLs, retrieval timestamps and SHA-256 hashes, and verifies that referenced captures exist and remain unchanged. It does not claim to verify factual correctness.
- **Keep bar for the checker:** Test it on 10 real paired research tasks. Keep it only if it catches at least one consequential real integrity error, refuses planted corruption, causes no false blocks, and adds no more than 25% end-to-end overhead.
- **Future:** Audit trails and reproducible research are legitimate use cases. Weaker models already struggled with the workflow, and high-stakes research still needs factual verification beyond hashes. No further spend on testing the full kit.
