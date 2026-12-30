# Fetchproof Research A/B Benchmark (December 2026)

**Latest: [Hard round v5 — preregistered keep/drop benchmark](hard-round-v5/REPORT.md).** Fetchproof scored 79/80 correct and supported items versus 76/80 with a regular prompt. Verdict: drop the full research workflow as a default step (borderline on time; inconclusive under the alternate time pairing). Owner spot-check is pending.

## Research Question

Does an AI coding agent produce more accurate, better-supported engineering research **with Fetchproof** (Arm C) than **with a regular prompt and the same web search/retrieval backend** (Arm A), when tested under realistic agent conditions on Linux?

## Verdict (Honest Conclusion)

**Inconclusive on factual accuracy lift; clear evidence of workflow friction, token/cost overhead, and adoption/gating behavior.**

- **When Fetchproof ran end-to-end**, it produced a full passing research contract, verified provenance ledger, brief, and a **6/6** answer on `T06-C2` (matching `T06-A2`'s **6/6**, at **9.1x** the dollar cost: `$1.1086` vs `$0.1222` and **11.9x** the input tokens: `327,648` vs `27,429`).
- **On the remaining enforced-harness pairs (`pilot.py`)**, both arms frequently hit cumulative input-token/USD caps (`$1.50` / `400k` input tokens) while paging through large documentation pages through the harness's 3,500-character `read` window. Arm A submitted **2/5** pairs (`T06-A2` 6/6, `T01-A2` 9/9 = **15/41** items across the 5 attempted tasks); Arm C submitted **1/5** pairs (`T06-C2` 6/6 = **6/41** items; 4/5 C runs collected verified sources via Firecrawl but hit the budget cap before completing `fp_claims`/`fp_preflight`/`submit`).
- **Under natural use with Claude Code (`Experiment 2`)**, installing Fetchproof globally (`install.mjs` + `install-hooks.mjs`) without a scaffolded project resulted in **0% voluntary adoption** (`T06-C`: 0 fetches, scored 5/6 vs 6/6 for `T06-A`). When the project was pre-scaffolded (`new-project.mjs`, `T01-C`), Fetchproof's `edit-gate.mjs` **successfully fired and blocked** Claude Code from writing `ANSWER.md` without evidence — proving the gate works as a hard stop — though Claude Code stopped and reported the block rather than completing the Fetchproof workflow (scoring 0/9 joint vs 8/9 for `T01-A`, with 9/9 correct facts in its uncited explanation).

---

## Method

- **Date:** 2026-12-29 (all 10 primary source pages snapshotted and SHA256-hashed on 2026-12-29; see `results/source-manifest.json`).
- **Model:** `anthropic/claude-sonnet-4.6` via OpenRouter (temperature `0` in Experiment 1).
- **Search/Retrieval Route:** `firecrawl-cli` for both arms identically (same Firecrawl backend via `bridge.mjs` in Experiment 1; Claude Code built-in tools + Firecrawl available in Experiment 2).
- **Grading:** Masked packets (no arm labels, randomized card IDs) graded by a separate model family (`google/gemini-3.1-flash-lite`, temperature `0`) against the frozen 50-item answer key (`pack/private/key.md`) and frozen source excerpts. All model grades are **provisional** pending human spot-checking via the 34-item blind human sheet (`results/exp1-batch2/blind.csv`).
- **Code Tests (T05):** Offline hidden test suite (`pack/private/tests.mjs`, 14 tests).
- **Frozen Task Order:** `T06-C, T06-A, T02-A, T02-C, T01-A, T01-C, T03-A, T03-C, T05-C, T05-A, T04-A, T04-C`.
- **Hard Spend Cap:** `$15.00` total across all smoke tests, batches, Experiment 2, and grading (initially `$5.00`, expanded to `$15.00` after the low-cap batch hit `budget_stop` on 7/8 runs).

---

## Prior Context & Diagnostic Findings

### 1. Earlier v0.3 Pilot (Adoption Failure on `gpt-5.4-mini`)
In the preceding v0.3 pilot (18 runs across A/B/C on `openai/gpt-5.4-mini`, `$1.08`), Arm C ran `research.mjs` and `preflight.mjs` in **0/6** runs (0 Firecrawl credits used), spending its token budget editing kit files instead of running the workflow. That motivated switching to `anthropic/claude-sonnet-4.6` and separating enforced-workflow testing (Experiment 1) from natural-use testing (Experiment 2).

### 2. Smoke Tests & Template-Visibility Finding (`S00-C`, `S00-C2`, `S00-C3`)
Running the v0.4 enforced harness on the smoke task (`S00`: `fs.readFileSync` return type and UTF-8 encoding) uncovered an actionable UX finding for Fetchproof:

| Smoke ID | Operation | Termination | Brief | Verified Fetches | Preflight Runs | Input Tokens | Output Tokens | USD | Key Finding |
|---|---|---|---|---:|---:|---:|---:|---:|---|
| `S00-C` | `OPERATION_FAILURE` | `budget_stop` | false | 1 | 0 | 42,677 | 1,648 | $0.1528 | CLI stdout did not show generated templates (`MAP.md`, `DISCOVERY.md`, `EVIDENCE.md`); model invented its own schemas (12 preflight errors) and hit 48k cap |
| `S00-C2` | `OPERATION_FAILURE` | `budget_stop` | false | 1 | 1 (`VALID_BLOCK`) | 94,571 | 2,282 | $0.3179 | Templates returned inline, but harness history-truncation shortened them to 480 chars before `fp_contract`, and `read` rejected `research/` prefixes |
| `S00-C3` | `VALID_PASS` | `budget_stop` | true | 1 | 1 (`VALID_PASS`) | 88,826 | 2,762 | $0.3079 | After preserving templates in history & allowing `research/` prefix, **Fetchproof passed `fp_preflight` on the first try and generated `BRIEF.md`**; stopped 682 tokens before `submit` under the 100k cap |

**Product takeaway for Fetchproof:** Printing the exact table header / ID format (or a compact schema reminder) when `new-project.mjs`, `decompose.mjs`, and `research.mjs` run would eliminate the schema-mismatch failures seen when tool-calling agents rely on CLI output.

---

## Experiment 1: Enforced Harness (`pilot.py`, `anthropic/claude-sonnet-4.6`)

### Main Batch — `$1.50` / `400k` Input Token Cap (5 of 6 Pairs Run; T04 Not Run Under `$15` Cap)

| Task | Arm | Slot ID | Operation | Termination | Submitted | Brief | Fetches | Preflight | Input Tokens | Output Tokens | Seconds | USD | Provisional Grade (Joint / Correct / Supported) |
|---|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---|
| T06 (GitHub secondary limits) | C | `T06-C2` | `VALID_PASS` | `submitted` | true | true | 3 | 1 | 327,648 | 8,376 | 207.8 | $1.1086 | **6/6** (6 / 6) |
| T06 (GitHub secondary limits) | A | `T06-A2` | `BASELINE` | `submitted` | true | false | 0 | 0 | 27,429 | 2,662 | 70.9 | $0.1222 | **6/6** (6 / 6) |
| T02 (Cloudflare R2 pricing) | A | `T02-A2` | `BASELINE` | `budget_stop` | false | false | 0 | 0 | 393,378 | 3,941 | 140.7 | $1.2392 | **0/10** (0 / 0) |
| T02 (Cloudflare R2 pricing) | C | `T02-C2` | `OPERATION_FAILURE` | `budget_stop` | false | false | 0 | 0 | 385,468 | 3,008 | 132.5 | $1.2015 | **0/10** (0 / 0) |
| T01 (Nominatim policy) | A | `T01-A2` | `BASELINE` | `submitted` | true | false | 0 | 0 | 315,921 | 6,300 | 190.5 | $1.0423 | **9/9** (9 / 9) |
| T01 (Nominatim policy) | C | `T01-C2` | `OPERATION_FAILURE` | `budget_stop` | false | false | 4 | 0 | 377,165 | 6,961 | 173.4 | $1.2359 | **0/9** (0 / 0) |
| T03 (Node 22 `fs.globSync`) | A | `T03-A2` | `BASELINE` | `budget_stop` | false | false | 0 | 0 | 381,521 | 3,802 | 189.6 | $1.2016 | **0/8** (0 / 0) |
| T03 (Node 22 `fs.globSync`) | C | `T03-C2` | `OPERATION_FAILURE` | `budget_stop` | false | false | 4 | 0 | 378,028 | 7,365 | 177.9 | $1.2446 | **0/8** (0 / 0) |
| T05 (GitHub pagination + code) | C | `T05-C2` | `OPERATION_FAILURE` | `budget_stop` | false | false | 4 | 0 | 378,249 | 6,562 | 184.4 | $1.2332 | **0/8** (0 / 0) · Tests: **0/14** |
| T05 (GitHub pagination + code) | A | `T05-A2` | `BASELINE` | `budget_stop` | false | false | 0 | 0 | 130,309 | 2,252 | 108.0 | $0.4247 | **0/8** (0 / 0) · Tests: **0/14** |
| T04 (Apache-2.0 / MIT / BSD-3) | A/C | — | *Not run* | *Global $15 cap* | — | — | — | — | — | — | — | — | *Not run (9 items)* |

**Experiment 1 (Main Batch) Summary:**
- **Assigned pairs run (5 pairs, 41 items):** Arm A = **15/41** (36.6%), Arm C = **6/41** (14.6%), paired difference **C - A = -22.0 pp** (driven entirely by `T01-C2` hitting the 400k input-token cap after collecting 4 sources, while `T01-A2` finished at 316k tokens).
- **Verified Fetchproof subset (1 pair: T06, 6 items):** Arm A = **6/6** (100%), Arm C = **6/6** (100%), paired difference **C - A = 0.0 pp**.
- **T05 offline code tests:** Arm A = **0/14**, Arm C = **0/14** (neither submitted code before `budget_stop`; note `T05-A2` was additionally clipped by the global $15.00 cap at `$0.4247`).
- **Batch 2 Cost & Tokens:** Arm A = `$4.0300` (1,248,558 input / 18,957 output tokens); Arm C = `$6.0238` (1,846,558 input / 32,272 output tokens).

### Archived Low-Cap Batch — `$0.50` / `160k` Input Token Cap (4 Pairs Run Before Budget Expansion)

Archived in `results/exp1-lowcap/`:
- **T06:** `T06-A` submitted (**6/6**, `$0.2978`, 81k in); `T06-C` hit `budget_stop` after 4 verified fetches (**0/6**, `$0.4326`, 122k in).
- **T02:** `T02-A` (`$0.4808`, 150k in) and `T02-C` (`$0.4575`, 145k in) both hit `budget_stop` (**0/10** each).
- **T01:** `T01-A` (`$0.4615`, 143k in) and `T01-C` (4 fetches, `$0.4699`, 132k in) both hit `budget_stop` (**0/9** each).
- **T03:** `T03-A` (`$0.4565`, 142k in) and `T03-C` (`$0.4371`, 138k in) both hit `budget_stop` (**0/8** each).
- **Low-cap totals:** Arm A = **6/33** (`$1.6966`), Arm C = **0/33** (`$1.7971`).

---

## Experiment 2: Natural Use (Claude Code v2.1.358 via OpenRouter)

Both arms ran `claude -p` with `--model anthropic/claude-sonnet-4.6` routed through OpenRouter's Anthropic-compatible endpoint (`ANTHROPIC_BASE_URL=https://openrouter.ai/api`), given **only the task prompt** and an instruction to write `ANSWER.md` — nothing told Claude Code to use Fetchproof. Two pairs were run before the global `$15.00` cap; T02, T03, T04, T05 were not run.

| Task | Arm | Setup | Fetchproof Adoption | `ANSWER.md` Written | Turns | OpenRouter USD | Provisional Grade (Joint / Correct / Supported) |
|---|---|---|---|---|---:|---:|---|
| T06 | A | Fresh isolated `HOME`, no Fetchproof | N/A | true | 3 | $0.1009 | **6/6** (6 / 6) |
| T06 | C | Global install (`install.mjs` + `install-hooks.mjs`), no project scaffold | **Not adopted** (0 fetches, no `research/`) | true | 3 | $0.1223 | **5/6** (5 / 6) |
| T01 | A | Fresh isolated `HOME`, no Fetchproof | N/A | true | 3 | $0.1197 | **8/9** (9 / 8) |
| T01 | C | Global install + `new-project.mjs` scaffold in workspace | **Gate fired & blocked write**; agent did not run collection/preflight (0 fetches) | false (blocked by `edit-gate.mjs`) | 3 | $0.1586 | **0/9** (9 / 0 — uncited fallback in stdout) |

**Experiment 2 Summary:**
- **Across 2 pairs (15 items):** Arm A = **14/15** (93.3%, `$0.2206`), Arm C = **5/15** (33.3%, `$0.2809`), paired difference **C - A = -60.0 pp**.
- **Adoption & Gating Finding:**
  1. Installing Fetchproof globally (`~/.claude/skills/research-first` + `~/.claude/settings.json`) does **not** cause Claude Code to spontaneously adopt Fetchproof on a standalone research task, because `edit-gate.mjs` is fail-open when no `research/` folder exists.
  2. When a project **is** initialized with `new-project.mjs`, `edit-gate.mjs` **reliably intercepts and blocks** unresearched writes (`T01-C`). However, in non-interactive `-p` mode with only the task prompt, Claude Code reported the block and exited rather than autonomously pivoting into the multi-step Fetchproof CLI workflow.

---

## Total Spend Ledger

| Category | Cost / Usage |
|---|---|
| OpenRouter (`OPENROUTER_BENCH_API_KEY`) | `$14.784934` |
| OpenRouter (prior key, `S00-C` smoke) | `$0.152751` |
| **Total OpenRouter Spend** | **`$14.937685`** (hard cap: `$15.00`) |
| Firecrawl Credits (before -> after) | `2,315 -> 2,066` (**`249` credits used**) |

---

## Logged Deviations & Limitations

1. **Key & cap wiring (`pilot.py`):** Repointed `OPENROUTER_API_KEY` -> `OPENROUTER_BENCH_API_KEY`; enforced global cap from `max(openrouter_key_usage + 0.152751, local_api_jsonl)`. Original `pilot.py` SHA256: `bd229b307f40c9c461b02d2a61d8be418764f08e05764e9881c0f931f1272297`; final Batch 2 `pilot.py` SHA256: `c68978e668a86a0c599acc7c81f05fff9d86488222186a2e52cbc185ae2ad4b7`.
2. **Template visibility fix (`pilot.py`):** `fp_init`, `fp_decompose`, and `fp_collect` were updated to return generated Fetchproof template files (`DISCOVERY.md`, `plan.json`, `MAP.md`, `EVIDENCE.md`) inline and preserve them against conversation-history truncation, and `read` was updated to accept a leading `research/` prefix. No answers or extra hints were added.
3. **Budget expansion:** Per-run limits were raised symmetrically for both arms from `$0.25` / `48k` input -> `$0.50` / `160k` input (low-cap batch, archived) -> `$1.50` / `400k` input / `16k` output / 60 steps / 1800s (Batch 2).
4. **Harness paging bottleneck:** In Experiment 1, `pilot.py` replays full conversation history without Anthropic prompt caching and exposes only a 3,500-char `read` window, causing both arms to burn 300k-400k input tokens paging through large documentation pages (Cloudflare R2, Node.js `fs.html`, GitHub pagination). By contrast, Claude Code (Experiment 2, with prompt caching and native tools) completed T06 and T01 in 3 turns for `$0.10-$0.16`.
5. **Incomplete coverage under cap:** T04 (Experiment 1) and T02/T03/T04/T05 (Experiment 2) were not run because the `$15.00` hard cap was reached at `$14.94`.
6. **Provisional model grades:** All scores are from `google/gemini-3.1-flash-lite` (masked). Human verification using `results/exp1-batch2/blind.csv` (34-item blind sample) has not yet been performed.
7. **Third-party source pages omitted:** Per Fetchproof's license terms, raw cached third-party pages are excluded from this repository; `results/source-manifest.json` records their exact URLs, UTC capture timestamps, byte lengths, and SHA256 digests.

---

## Contents

- `pack/` — v0.4 benchmark harness (`pilot.py`, `grade.py`, `bridge.mjs`, `prepare_cards.py`, `prompts.json`, `tasks.json`, `selftest.py`, `simulated.py`) and `pack/private/` (`key.md`, `grader.txt`, `sources.json`, `tests.mjs`)
- `hard-round-v5/` — [hard-round report](hard-round-v5/REPORT.md), preregistration, owner answer key, all 32 runs, blind grading, and planted gate checks
- `results/source-manifest.json` — URLs, timestamps, and SHA256 hashes of the 10 frozen primary sources
- `results/cost-ledger.json` — complete OpenRouter USD and Firecrawl credit ledger
- `results/smokes.json` — smoke test records (`S00-C`, `S00-C2`, `S00-C3`)
- `results/exp1-batch2/` — main batch summaries, masked answers, provisional grades, lookup map, and 34-item blind human sheet (`blind.csv`)
- `results/exp1-lowcap/` — archived low-cap batch records
- `results/exp2-claude-code/` — Claude Code natural-use summaries, masked answers, and provisional grades

---

## Round 3: Context-Bloat Diagnosis, Compaction Fix & Smoke Gate Stop (`S00-C4`, `S00-C5`)

### 1. Root Cause of Batch 2 Context Bloat (~380k input tokens)
Inspecting `api.jsonl` from Batch 2 (`T06-C2`, `T02-A2`, `T01-C2`, `T03-A2`) showed three compounding causes:
- **Tiny case-sensitive `read` window:** `read(id, needle, offset)` returned only 3,500 chars with case-sensitive matching, while `pilot.py` truncated older tool outputs after 2 turns. Models repeatedly re-read the same pages (e.g., `T02-A2`: 49 `read` calls, 101 messages; `T01-C2`: 36 `read` calls, 70 messages).
- **Uncompacted templates & assistant arguments:** In Arm C, all 3 inline template responses (~10 KB) and large `fp_contract`/`fp_claims` assistant tool-call arguments (~20.5 KB) were resent in full on every single turn (up to 17.9k prompt tokens/turn).
- **No prompt caching:** OpenRouter/Anthropic calls re-billed full `$3.00/M` input rates on every turn.

### 2. Symmetric Compaction Fix (`pilot.py`)
Applied identically to both arms (no hints or answers added):
- Widened `save()`/`read()` observation window and made `read` needle matching case-insensitive (`7,000` chars in `S00-C4`; tuned to `4,500` chars in `S00-C5`).
- Compacted older tool results (including templates after their initial display) to ~180-char stubs with `read(id)` pointers, and compacted older assistant tool-call arguments `>600` chars to `{"_compacted":"saved on disk"}`.
- Enforced the `$6.00` re-run ceiling and `$0.30` OpenRouter workspace floor directly from live key usage (`$0.45` per-run cap).
- **`pilot.py` SHA256 history:** original `bd229b307f40c9c461b02d2a61d8be418764f08e05764e9881c0f931f1272297` -> Batch 2 `c68978e668a86a0c599acc7c81f05fff9d86488222186a2e52cbc185ae2ad4b7` -> `S00-C4` `9c2e102a357fd82b490989f58c5e2f182de67ee5c43179b98036f36adf92f81e` -> `S00-C5` `0cd3445ddf775edd0498a0476c02790b5fe281e90796adb6f8722a3f3bf318fa` -> final (with `.exists()` guard for `simulated.py`) `03dc590f820b0f9625201221a394cbf0b018824a7183b6eb5d09c5b7ddbda33f`.

### 3. Smoke Gate Results (`S00-C4` & `S00-C5`) — Batch 3 Halted Per Protocol

| Smoke ID | Operation | Termination | Brief | Fetches | Preflight Runs | Input Tokens | Output Tokens | USD | Result |
|---|---|---|---|---:|---:|---:|---:|---:|---|
| `S00-C4` | `VALID_BLOCK` | `budget_stop` | false | 1 | 1 | 111,601 | 3,338 | $0.3849 | Per-turn prompt tokens dropped ~2.5x (`6.5k-7.7k`), but compacting `DISCOVERY.md` caused the model to drop the unknowns table on `fp_claims` (`no-unknowns`); hit 120k cap while repairing |
| `S00-C5` | `VALID_BLOCK` | `budget_stop` | false | 1 | 2 | 123,456 | 3,942 | $0.4295 | Ran 20 full turns at `5k-7.5k` prompt tokens/turn, but once `DISCOVERY.md` and `EVIDENCE.md` templates were compacted, the model lost `## Build intent` and the `EVIDENCE.md` table header and could not recover from its own overwritten disk files |

**Why Batch 3 paid runs were stopped:** Protocol required `S00-C4` (or one diagnosed retry `S00-C5`) to reach `VALID_PASS` + `BRIEF.md` + `submit` before spending on the 12 scored runs. Stopping after `S00-C5` preserved **`$5.1856`** of the `$6.00` re-run ceiling (**`$5.5839`** workspace balance remaining). This exposes a core tension in Fetchproof's CLI/Markdown schema for tool-calling agents: keeping full templates pinned in context lets `preflight.mjs` pass on try 1 (`S00-C3`, `T06-C2`) at high token cost, while compacting them breaks schema adherence.

### 4. Unrun Batch 3 Slots & Contract for Fresh Unblinded Agents
All 12 Batch 3 slots remain unrun (in frozen order): `T06-C3`, `T06-A3`, `T02-A3`, `T02-C3`, `T01-A3`, `T01-C3`, `T03-A3`, `T03-C3`, `T05-C3`, `T05-A3`, `T04-A3`, `T04-C3`.

To run any slot with a fresh agent (with **no access** to `pack/private/`), pass only `pack/tasks.json[task]` and `pack/prompts.json` (`common` + `A` or `C`) and save outputs under `pack/out/<SLOT>/` using the exact schema `grade.py` expects:
- `answer.json`: `{"answer": "<prose with URLs and headings>", "code": "<raw ESM code for T05 else empty string>"}`
- `pagination.mjs` (T05 only): raw module code tested offline via `node pack/private/tests.mjs <path>`
- `summary.json`: `{"id": "<SLOT>", "operation": "BASELINE|VALID_PASS|VALID_BLOCK|OPERATION_FAILURE|SKIPPED", "termination": "submitted|...", "submitted": true, "brief": true|false, "usd": 0.0, "input": 0, "output": 0, "seconds": 0.0, "overrun": false}`
- For Arm C: preserve `work/research/` (`DISCOVERY.md`, `MAP.md`, `plan.json`, `EVIDENCE.md`, `BRIEF.md`, `raw/.fetches.jsonl`) and the `preflight.mjs --json` output so provenance and gate status can be independently verified.

---

## Committed Evidence, Artifacts & Test Outputs

- **Third-party captured pages (`REUSE.toml` + `NOTICE`):** `REUSE.toml` has been extended to cover `benchmarks/**/sources/**`, `benchmarks/**/research/raw/**`, and `benchmarks/**/masked/**` under `LicenseRef-Captured-Page` (per repo convention). All 10 frozen source snapshots (`results/sources/1.json`..`10.json`) and full cited excerpts inside `results/*/masked/*.json` are included.
- **Fetchproof research artifacts:** Every Arm C run across `results/smokes/S00-C*`, `results/exp1-lowcap/artifacts/`, `results/exp1-batch2/artifacts/`, and `results/exp2-claude-code/artifacts/T01-C/` includes `DISCOVERY.md`, `MAP.md`, `plan.json`, `EVIDENCE.md`, `BRIEF.md`, `SOURCES.md`, `TIMELINE.md`, `raw/.fetches.jsonl`, `raw/.usage.jsonl`, and extracted `preflight-gates.json` outputs (where generated).
- **Offline test outputs (`results/tests/`):** `selftest-output.txt` (`exit 0`, all offline checks pass), `simulated-output.txt` (`exit 0`, simulated harness passes), and `t05-tests-output.txt` (`0/14` on both `T05-A2` and `T05-C2`).

---

## Experiment 3: Fresh Local Agents (All 6 Tasks, Box Assistant's Own Model — Separate from Batch 2)

To complete a full 6-task A/C comparison without exceeding the OpenRouter budget, two fresh agents with **no access to `pack/private/`** ran all 6 v0.4 tasks (`T01`–`T06`) on this Linux box from `/workspace/fetchproof-fresh/inputs/{tasks.json,prompts.json}`:
- **Arm A (no Fetchproof):** standard web search/fetch (`0` Firecrawl credits; verified zero Fetchproof artifacts).
- **Arm C (Fetchproof v0.10.0, `firecrawl-cli`):** full Fetchproof project per task (`research/`, `raw/.fetches.jsonl`, `preflight-*.json`, authored `BRIEF.md`). All 6 C projects were independently verified read-only via `preflight.mjs --json` (`pass: true, fail: 0`) and `verifyLedger` (`ok: true`, 21 verified fetches total).
- **Model note:** Both fresh agents used the box assistant's own model (NOT `anthropic/claude-sonnet-4.6`), so Experiment 3 is reported separately and **not pooled** with Batch 2.
- **Grading:** Identical masked pipeline (`google/gemini-3.1-flash-lite` via `$OPENROUTER_BENCH_API_KEY`, frozen `private/key.md` and frozen 10 sources, T05 offline `private/tests.mjs`). Note: during card inspection, two official canonical URL aliases (`nodejs.org/docs/v22.{12,14,17}.0/api/fs.html` -> `download/release/...`, `apache.org/licenses/LICENSE-2.0.txt` -> `LICENSE-2.0`) and the Firecrawl markdown needle shift on Cloudflare R2 pricing (Source 2) were fixed symmetrically for both arms so neither arm was penalized by `prepare_cards.py` URL-matching artifacts.

### Experiment 3 Results Table (Provisional Model Grades)

| Task | Arm | Provisional Grade (Joint / Correct / Supported) | Gate (Independent Verify) | Time (s) | Searches / Fetches | Credits / Extra |
|---|---|---|---|---:|---:|---|
| T01 (Nominatim policy) | A | **9/9** (9 / 9) | N/A (no Fetchproof) | 48 | 2 / 3 | 0 Firecrawl |
| T01 (Nominatim policy) | C | **9/9** (9 / 9) | `VALID_PASS` (12 pass, 0 fail, 1 attempt) | 110 | 0 / 3 verified | Firecrawl (`firecrawl-cli`) |
| T02 (Cloudflare R2 pricing) | A | **10/10** (10 / 10) | N/A (no Fetchproof) | 59 | 3 / 3 | 0 Firecrawl |
| T02 (Cloudflare R2 pricing) | C | **10/10** (10 / 10) | `VALID_PASS` (11 pass, 0 fail, 2 attempts*) | 159 | 0 / 4 verified | Firecrawl (`firecrawl-cli`) |
| T03 (Node 22 `fs.globSync`) | A | **8/8** (8 / 8) | N/A (no Fetchproof) | 79 | 0 / 7 | 0 Firecrawl |
| T03 (Node 22 `fs.globSync`) | C | **8/8** (8 / 8) | `VALID_PASS` (10 pass, 0 fail, 1 attempt) | 127 | 0 / 3 verified | Firecrawl (`firecrawl-cli`) |
| T04 (Apache-2.0 / MIT / BSD-3) | A | **9/9** (9 / 9) | N/A (no Fetchproof) | 33 | 0 / 3 | 0 Firecrawl |
| T04 (Apache-2.0 / MIT / BSD-3) | C | **9/9** (9 / 9) | `VALID_PASS` (11 pass, 0 fail, 1 attempt) | 96 | 0 / 3 verified | Firecrawl (`firecrawl-cli`) |
| T05 (GitHub pagination + code) | A | **8/8** (8 / 8) · Tests: **14/14** | N/A (no Fetchproof) | 81 | 0 / 1 | 0 Firecrawl |
| T05 (GitHub pagination + code) | C | **8/8** (8 / 8) · Tests: **14/14** | `VALID_PASS` (11 pass, 0 fail, 1 attempt) | 134 | 0 / 2 verified | Firecrawl (`firecrawl-cli`) |
| T06 (GitHub secondary limits) | A | **6/6** (6 / 6) | N/A (no Fetchproof) | 48 | 2 / 3 | 0 Firecrawl |
| T06 (GitHub secondary limits) | C | **6/6** (6 / 6) | `VALID_PASS` (11 pass, 0 fail, 1 attempt) | 146 | 0 / 6 verified | Firecrawl (`firecrawl-cli`) |

\*On `T02-C`, preflight caught a hand-typed filename hash mismatch on attempt 1 and passed on attempt 2 after correction.

### Experiment 3 Totals & Paired Difference
- **Arm A Total:** **50/50** joint (**100.0%**: 50/50 correct, 50/50 supported) · T05 hidden tests: **14/14** · Total wall time: **348s** (mean 58s/task) · 7 searches, 20 fetches · **0** Firecrawl credits.
- **Arm C Total:** **50/50** joint (**100.0%**: 50/50 correct, 50/50 supported) · **6/6 `VALID_PASS`** (all 6 ledgers independently verified) · T05 hidden tests: **14/14** · Total wall time: **772s** (mean 129s/task, **2.22x** Arm A) · 21 verified fetches · **69 Firecrawl credits** (`2,041 -> 1,972`).
- **Paired difference (`C - A`):** **`0/50` (`0.0 pp`)**.
- **Grading spend:** **`$0.0277`** OpenRouter (`google/gemini-3.1-flash-lite`; workspace balance remaining: **`$5.5562`**). Blind 34-item human sheet: `results/exp3-fresh-agents/blind.csv`.

### Arm C Workflow Friction Observed in Experiment 3
1. `plan.json` rejects `maxSearches: 0` even when `queries` is empty.
2. Benign redirects (GitHub Docs `?apiVersion`, `github.blog -> blog.github.com`) are flagged `completeness: partial` and require refetching.
3. `brief.mjs` leaves `TODO` / `Reviewed-by` placeholders that must be manually replaced to reach authored state.
4. Auto-extracted `Finding` cells on huge pages (e.g., Node.js `fs.html`) are arbitrary snippets.
5. Low topic-overlap warnings trigger on legitimately linked reference docs.
6. Single-source corroboration warnings fire on canonical single-authority docs (official license/policy pages).
7. Firecrawl's proxy returned a Greek-localized OpenStreetMap copyright page on one capture.

### Experiment 3 Limitations
- Small sample (`n = 6` tasks, 1 run per arm) and ceiling effect (both arms scored 50/50 and 14/14 on T05, leaving no headroom to measure an accuracy lift).
- Different underlying model from Batch 2 (`anthropic/claude-sonnet-4.6`), so Exp 3 is not pooled with Exp 1.
- The fresh agents are the same model family as the harness/report assistant.
- All scores are provisional model grades (`google/gemini-3.1-flash-lite`) pending human review of `results/exp3-fresh-agents/blind.csv`.

---

## Updated Overall Verdict (Across All Experiments)

**Does Fetchproof improve factual accuracy? Still unproven (no accuracy lift observed: `0.0 pp` on both verified comparisons — `6/6` vs `6/6` in Batch 2 `T06`, and `50/50` vs `50/50` + `14/14` vs `14/14` in Experiment 3).** On capable agents with web tools, the plain prompt already hit 100% on these 6 documentation tasks, while Fetchproof added **2.2x wall time** and **69 Firecrawl credits** in Experiment 3 (and **9.1x dollar cost** in Batch 2 `T06`) in exchange for **reproducible provenance** (hash-chained `.fetches.jsonl` ledgers, cached raw captures, and an enforceable gate that caught a real filename-hash typo in `Exp3 T02-C` and blocked unresearched writes in `Exp2 T01-C`). To actually separate accuracy between A and C, a future benchmark will need genuinely adversarial/multi-hop or stale-training-data tasks where a plain agent fails well below 100%, alongside fixing Fetchproof's schema-visibility and workflow friction.

---

## Independent Dot run (December 29, 2026; ungraded)

See [the independent paired-run report and artifacts](results/exp4-dot-independent-2026-12-29/README.md). Twelve answers were submitted, all six Fetchproof runs reached preflight PASS with warnings, and the Firecrawl balance decreased by 57 credits (1,972 to 1,915). This separate exploratory run used ordinary web search for A and Firecrawl for C; the exact serving model and token counts are unavailable. The T04 prompt covers Apache-2.0 only. It is not pooled into the controlled benchmark or its provisional grades. The public artifact retains authored evidence and original ledger metadata/hashes, not third-party raw captures; the full original corpus was delivered privately to the owner. Independent grading is pending.

## Hard round v5 (December 30, 2026)

See the [hard-round v5 report](hard-round-v5/REPORT.md). This separate preregistered round used eight harder tasks and two replicates per arm. It is not pooled with the earlier experiments above.

---

## Hard-round independent Dot variant (December 29–30, 2026; provisional)

See [the hard round report](results/exp5-dot-hard-round-2026-12-30/README.md). In eight harder same-retrieval-backend pairs, A scored 39/40 and C 34/40 correct-and-supported in provisional blind model grading. Both scored 34/35 on completed pairs; H04-C was blocked by the benchmark's shared-account credit guard, not a demonstrated factual error. Both arms passed 10/10 hidden code groups. C passed 7/8 gates and took 1.54× median paired elapsed time; no OpenRouter spend or observable model-token ratio in this variant. The report explicitly identifies shared Firecrawl credit-meter interference, the exact refusal, and the required runner fix before a decisive rerun. It recommends dropping full workflow as default and treating gate-only as conditional pending matched overhead validation. Prior experiment records remain separate. Hidden tests/key and raw third-party page bodies stay private.
