# Fetchproof v0.4 · Start here

**Runner only.** Six pairs A/C, one unscored C smoke, one run per slot. No spending to install dependencies. This is a supervised pilot, not an autonomous public study. The only participant inputs are the selected common and arm prompts, task text and exposed tool schemas/results. Never mount this folder, key, scores, earlier contexts or another workspace into an agent shell. No model shell is exposed. Code is submitted as text and tested separately.

## 1 · Freeze and budget

- Linux, Python 3.11+ and Node 22.17+ (prefer 24). No npm or pip dependencies for the harness. Supply a clean [Fetchproof v0.10.0](https://github.com/StepenkoAnatoli/Fetchproof/tree/v0.10.0) checkout, mounted read-only, isolated HOME, no prior agent settings or hook overrides. Use the inner fetchproof/ containing bin and lib. Record git rev-parse HEAD and verify it matches the tag. Keep the parent directory writable for out/. Restrict network to public web and approved providers. No production credentials. Keep logs private.
- **$5 total across everything.** Require a new dedicated non-resetting [OpenRouter key](https://openrouter.ai/docs/api/reference/limits) capped at $3.95 or less, no BYOK, no auto-reload, no other clients. Check balance, route prices and external caps independently. No automatic paid retries. Use existing funds only. The script checks the key limit and remaining credit, not actual provider settlement, extra fees or outside accounts. Operator must reconcile costs after each call batch and stop before a further maximum call can exceed the remaining envelope. Do not count savings twice. Do not launch concurrent jobs.
- Allocation: $3.25 target for 13 participant sessions including smoke, $0.35 for grading, $0.35 for API estimation error, $0.60 maximum for ALL Firecrawl including snapshots and retries, $0.45 for all other costs and settlement margin. Unused envelopes stay unused. Reference is zero incremental cost only. No additional paid search. If no binding provider-side caps or if an outside cost cannot be bounded, do not start paid work.
- Pin [Sonnet 4.6](https://openrouter.ai/anthropic/claude-sonnet-4.6), Anthropic only, temperature 0, required tools and no fallback. At $3/$15 per million, 48k cumulative input and 7k output cost $0.249. Runner targets $0.25 per attempt and stops before an estimated overrun, 30 rounds or 900 seconds. Estimates are soft, a call can overshoot. Check overrun flags. At $0.25/$1.50 per million [Gemini 3.1 Flash Lite](https://openrouter.ai/google/gemini-3.1-flash-lite) with 42k input bytes plus rubric and 5k output tokens costs roughly $0.02/card or less under normal tokenization. Verify provider identifiers, prices and availability first. No silent substitutions.
- **Choose one transport for the whole batch.** Default http-keyless uses Fetchproof's own HTTP extractor and DuckDuckGo Lite for both groups. Zero Firecrawl credits then says nothing about adoption. Check search for refusals. For a Firecrawl comparison choose firecrawl-cli before freezing, supply the CLI supported by the pinned kit and FIRECRAWL_API_KEY from an isolated account with a hard quota worth at most $0.60 total, no overages or top-up. Confirm with FIRECRAWL_BOUNDED=YES. Never enable a paid route without an external bound. C's decompose may itself search. Both arms have direct search and fetch via identical underlying adapters. Log provider usage separately. Do not compare route changes within a batch.
- Use a fresh extraction. Set private variables via the machine's normal credential manager. No keys in this ZIP. Run commands from the extracted root. Disable shell tracing.

~~~sh
export PACK="$PWD"
export FP_KIT=/absolute/path/Fetchproof/fetchproof
export ROUTE=http-keyless
python3 -B selftest.py
python3 -B simulated.py
# Before a paid route freeze, confirm its independent spending bound.
python3 -B pilot.py freeze
cat out/order.json
~~~

Freeze captures ten official pages as readable Markdown with UTC epoch timestamps and hashes. Review out/sources/ manually against private/key.md before any scored runs. Check especially R2 effective dates, Node globSync sections, and Apache §4. If an adapter omits text, save the independent full readable snapshot as the same numbered JSON with url, utc and text BEFORE the manifest is finalized. A failed capture stops freeze; rerun freeze only after correcting the cause. If a completed freeze is wrong, archive the entire out/ directory, correct the issue and freeze anew before any model run. No rewriting grades or backdating evidence. Block a task if material evidence cannot be established. Snapshots are for adjudication, never feed target URLs to participants.

## 2 · Smoke then paired runs

~~~sh
# OPENROUTER_API_KEY must already be exported privately.
export PILOT_LIVE=YES
python3 -B pilot.py run S00-C
python3 -B grade.py costs
~~~

Review out/S00-C/trace.jsonl, api.jsonl, answer.json, work/research, summary.json. The smoke should find a Buffer without encoding and a UTF-8 string with utf8. Require a real collection and valid PASS followed by brief and submission. Verify no not-gated verdict, override, stale state or missing relevant capture. If the smoke fails, stop. Preserve failure and diagnose the interface before allocating any new money. No selective retry.

~~~sh
export SMOKE_REVIEWED=YES
# Substitute the next ID in out/order.json, one at a time.
python3 -B pilot.py run T01-A
python3 -B grade.py costs
~~~

Do not blindly run the example ID first. Use the frozen shuffled order. Keep each pair close in time on one day. After each execution check remaining bounds, model/provider ID, search failures, logs and billing. Each ID creates a fresh directory exactly once. Preserve all failed slots. On incomplete schedule report completed pairs, never invent zeroes for unstarted sessions. A crashed slot with no summary requires manual audit and a marked runner-failure summary before grading. Never overwrite the raw record.

## 3 · Wrapper contract and verification

The actual tool definitions are FIELDS/DESC in pilot.py. Both groups can search(query), fetch(url), read(id,needle,offset) and submit(answer,code). No answer-key hints, automatic repair or independent semantic verifier. Tool history is compacted identically after several turns. Full observations stay in runner logs. C also gets the following restricted wrappers.

| Tool | Runner action |
|---|---|
| fp_init | new-project.mjs in fresh project |
| fp_decompose | decompose.mjs, automatic mapping search, no outline scrapes |
| fp_contract | model supplies complete MAP.md, DISCOVERY.md and URL plan |
| fp_collect | research.mjs with chosen transport, verify appended successful capture |
| fp_claims | model supplies complete revised discovery and evidence |
| fp_preflight | verifyLedger then preflight.mjs --json, bind verdict to research hashes |
| fp_brief | brief.mjs after PASS, preserve research state |

No unrestricted file writes. Look for trace evidence of actual invocation and rc, changed raw/.fetches.jsonl with a new non-failure capture, validated provenance, current contract, matching evidence, full gate before delivery, no override and a brief after PASS. The project ledger is self-attested. External traces corroborate use, not truth. Inspect for off-topic captures, empty/template contracts, staging anomalies and early implementation. If invalid, retain original automatic summary and record a documented correction before reporting. If a model submits calls in parallel, inspect ordering: code already supplied in the same response as the first PASS is premature. The controlled experiment tests an enforced workflow; it does not measure spontaneous adoption or native commit hooks.

Operation and termination are independent. VALID_PASS and VALID_BLOCK require verified operation. A meaningful evidence refusal is a valid block. A configuration error or broken contract is OPERATION_FAILURE, even if a CLI returns exit 1. SKIPPED means no meaningful attempt. COLLECTION_FAILURE means no usable fresh evidence. Mark external failures INFRA_FAILURE separately and mark budget/time stops regardless of operation. The runner's automatic labels are provisional. Save reviewed annotations separately. No dropping bad results. Minimum readiness target 5/6 verified C operations, all logs usable, no kit edits. Record baseline ceiling and grader quality independently.

## 4 · Grade and report

1. For T05 copy ONLY private/tests.mjs and one submitted pagination.mjs into a clean disposable isolated Node container with networking disabled, no secrets, resource limits and no host mounts. Run node tests.mjs ./pagination.mjs inside it. Record all 14 cases and binary all-pass. Missing code scores 0. Do not run untrusted modules on the runner host. See private/tests.mjs for fixture spec. Each case uses injected fetch, virtual clock starting at 1,000,000 ms, ordered request and sleep assertions and 5-second timeout.
2. Run python3 -B grade.py mask then python3 -B prepare_cards.py. Review masked copies for workflow leaks and citation windows. Remove only identifying metadata. Preserve facts and URLs. Fill missing cited passages from logs or independently captured pages, including alternative authoritative sources. Label inaccessible evidence unavailable. Do not add hints or substitute the gold source for an uncited claim. Node pages are large, so check that excerpts contain the target signature and release history. Keep cards below 42,000 UTF-8 bytes without losing material context. Record changes.
3. Give the human only out/masked/, out/blind.csv and private/grader.txt. Enter 0/1 for correctness and support on 34 random items from 100 before seeing model grades. Keep out/lookup.json private. Run python3 -B grade.py grade CARD_ID once for each opaque filename stem, then grade.py costs. No automatic retry. Review malformed grades manually against saved raw responses. Record disagreements and flagged rows separately. Never present human repairs as original model agreement.
4. Run python3 -B grade.py report for joint and separate totals, paired differences and audit agreement. Report both all assigned and the descriptive verified-use subset with denominators. Unsubmitted runs count zero delivered items. For a terminated session with recoverable final prose, retain that separately as a sensitivity check. Report valid blocks and whether withholding was justified. No causal claim from the selected subset.
5. Complete REPORT.md manually. The script cannot infer critical decisions beyond key labels, research intent, citation quality, external fees or final operational validity. Do not pool reference results or smoke with scored pairs. No publication or larger study authorized.
