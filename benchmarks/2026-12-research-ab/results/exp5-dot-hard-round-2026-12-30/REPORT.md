# Hard round — independent Dot A/C variant, 29–30 December 2026

## Outcome (provisional blind scoring; owner review pending)

**A: 39/40 (97.5%). C: 34/40 (85.0%). Delta −12.5 percentage points.** Both scored **34/35** on the seven tasks where C submitted. The only difference is H04-C, which stopped before obtaining either necessary source. Both lost H06 item 5 under the strict all-parts rubric. There is no observed C accuracy advantage in the completed pairs. This is not a definitive model-quality comparison: one repetition, shared account meter interference, and no observable serving-model ID or model-dollar ratio.

**Recommendation: drop the full Fetchproof workflow as the default; retain the lightweight gate/provenance only conditionally.** The full workflow misses the preregistered KEEP rule and time overhead exceeds 1.5× despite no completed-pair quality gain. Do not claim an intrinsic accuracy penalty from the missing H04 answer: the blocker was the benchmark credit guard, not a demonstrated Fetchproof defect. Gate-only controls work on copies and the owner previously reported a real hash mismatch catch; a matched minimal gate-only workflow has not yet established the preregistered ≤1.25× end-to-end threshold. Keep the mechanism pending that cheap validation, not full research doctrine.

## Scope and integrity

- Source pinned: Fetchproof c022e019e66544f37c7e5555a20e6582c7228adf, kit 0.10.0, Firecrawl 1.25.3, Linux Node v24.24.0. Both arms used the same Firecrawl backend: direct search/scrape for A, documented local CLI for C. No paid model calls, no OpenRouter spend, no additional research provider or fallback. Exact model/token usage and model cost ratio unavailable; this is the authorized no-OpenRouter variant, not the original metered $5 test.
- 16 fresh tasks in frozen order, one per task and arm, sequential. No answer key given to workers, local owner-only pack removed until all answers frozen, restored by matching original ZIP hash. No post-result rubric changes. Code tests were executed only after freezing outputs, under CPython 3.13.5. Partial mask of arm labels/tool-specific operational text; fresh grading workers scored from frozen key, without access to arm mapping. Human blind review is pending.
- Preflight rerun after freeze confirmed seven PASS, one FAIL. No actual production/host edit from gate control. All public research evidence is historical: raw third-party page bodies are omitted from public snapshot and hash manifest retained; complete raw corpus is private.

## Paired results

| Task | A correct+supported | C correct+supported | A seconds | C seconds | A in-call* | C in-call* | C final gate |
|---|---:|---:|---:|---:|---:|---:|---|
| H01 Pub/Sub | 5/5 | 5/5 | 85.6 | 222.5 | 6 | 7 | PASS, 6 warnings |
| H02 Azure Flex | 5/5 | 5/5 | 125.2 | 193.7 | 13 | 15 | PASS, 7 warnings |
| H03 SQLite importer | 5/5 | 5/5 | 135.9 | 190.8 | 14 | 14 | PASS, 4 warnings |
| H04 Queue shutdown | 5/5 | 0/5 | 108.4 | 165.8 | 3 | 15 | FAIL, 5 blockers |
| H05 Currency encoder | 5/5 | 5/5 | 110.7 | 200.1 | 6 | 17 | PASS, 3 warnings |
| H06 Android reminders | 4/5 | 4/5 | 209.3 | 250.8 | 12 | 15 | PASS, 4 warnings |
| H07 Play Console | 5/5 | 5/5 | 248.0 | 258.0 | 11 | 16 | PASS, 3 warnings |
| H08 Kubernetes PDB | 5/5 | 5/5 | 114.4 | 328.2 | 5 | 17 | PASS, 4 warnings |

Totals: A 1137.5s, C 1809.8s; paired median C/A 1.54×, total ratio 1.59×. Completed-pair median C/A 1.55×. Both code tasks passed all five hidden test groups in both arms (10/10 each; four candidate code modules, 20/20 groups). These were deterministic hidden groups, in addition to worker smoke tests.

* In-call values are account-balance changes measured immediately around a runner operation, not attributable endpoint billing receipts. A 70 and C 116; 186 combined. Per-session account changes total A 123 + C 175 = 298. Global balance 1,909 → 1,547 = **362** credits, of which 64 moved outside sessions and another 112 inside sessions but outside metered calls. Other-account activity and/or delayed provider debits is evident as measurement interference; do not label 362 or 186 as experiment consumption. Summed dry-run/conservative forecasts for calls are A 53, C 152; those are estimates, not charges. No exact cost ratio. All calls and balance deltas preserved.

## Actionable blocker: shared account credit meter (fix before a second decisive round)

H04-C began at 1,721 credits. Its four decomposition searches were forecast at up to 8 (runner conservative reservation 12). Immediately before the actual decompose call the balance was already 1,713; after it, 1,698 (15 decrease during call, 23 from session start). A subsequent dry run showed two required version-specific pages and zero searches, but the benchmark guard computed 23 + 2 > 24 and refused the paid call; subsequent balance changes increased the gap. Final gate correctly failed: U-1–U-4 open; missing ledger. End 1,689, account delta 32. No evidence could be collected. H02-C and H03-A also had session account deltas above cap despite bounded command reservations. This is **a harness/account-meter confound**, not evidence that the CLI mishandled the queue documentation.

**Proposed fix before later runs:** (1) use a dedicated isolated Firecrawl workspace/key whose team usage is not shared with others; a new key alone does not isolate a team balance. Alternatively use an attributable request-level debit/receipt if the provider exposes it. (2) enforce a separate per-session reservation ledger in the runner based on preview limits + actual attributable invoices, not raw shared-balance deltas; keep account balance only as global availability/billing safety check. (3) retain denied request record including remaining budget and preview; add a synthetic regression: an unrelated account debit between begin and collection must not eat the session reservation, but global unaffordability still refuses. (4) freeze this fix and test positive/negative controls before rerunning H04 and comparable A/C arms; never retry to replace this round’s record. No rerun or code fix authorized by these results.

## Gate-only mechanism check (no paid calls)

On disposable copies of H03-C, unchanged clean preflight PASS (1.106s); deleting only one cited capture produced the intended provenance/raw-missing failure (0.907s). Simulated PreToolUse Write on clean valid project returned no objection (1.140s); on unresearched fresh scaffold returned **ask** (0.375s) with contract/ledger blockers, under the installed default ask posture. No actual edit was performed; this is direct adapter behavior, not proof that Claude Code enforced it live. A previous real hash mismatch observed by the owner is separate evidence. The reported H05-C initial table/short-quote error was corrected before PASS; original gate stdout was not retained in its run folder, so this is an author receipt, not an independently verified material accuracy catch. These checks justify investigating a minimal provenance-only workflow; they are planted controls, not two actual catches, and their subsecond/one-second overhead is not a matched end-to-end gate-only measurement.

## Verdict against pre-registration

- Full KEEP: no (−12.5 pp all assigned; 0 pp completed pairs; no two material errors prevented; C elapsed overhead is real). Monetary cap/ratio was not measured in this local variant.
- Gate-only: conditional, not proved under the end-to-end threshold; two intended synthetic refusals and clean controls confirmed, plus owner-reported prior integrity catch.
- DROP full default workflow: recommended by its practical burden/no observed gain, but H04 credit interference invalidates a clean causal accuracy comparison. If a decisive general quality verdict is needed, fix the guard and run a second frozen matched repeat with isolated meter and genuinely metered model. Do not reinterpret this blocked result as Fetchproof-specific factual inaccuracy.

All underlying answers frozen and hash-verified, code outputs retained. No hidden grader tests, reference solutions, private key, credentials or third-party raw pages are published.
