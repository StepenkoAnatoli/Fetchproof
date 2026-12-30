# Fetchproof v0.10.0 gate-only mechanism check

Run: 2026-12-30T00:44:17.566516+02:00 to 2026-12-30T00:46:02.738711+02:00 (Asia/Jerusalem).

This is mechanism evidence only. Planted faults do not establish accuracy gains or count as real-world agent errors. No model, paid API, or Firecrawl calls were made.

## Summary

- Both unchanged clean controls (H04, H08) passed default preflight, handoff, brief state, and the edit gate. H08 has pre-existing corroboration warnings.
- Altered, deleted, and renamed cited captures were refused by the intended integrity checks in both tasks.
- Changing a version in the prose of EVIDENCE.md or BRIEF.md was **not** refused by default preflight in either task. Changing the version inside a cited URL was refused with citations/url-mismatch.
- Code writes and commits in fresh projects without research were stopped. The default edit hook asks the operator for approval; hard-block mode denies the edit; the Git commit hook refuses the commit. Benign code writes and commits after adding valid research were accepted.
- Median gate-only time across eight tasks: **0.4322 s** for preflight + handoff; **0.4385 s** including copying.

## Method

Each corpus case used a separate cp -a copy of the completed C1 project. Source projects contained no .git directory. Local Git repositories were created only under edits/ for hook tests; nothing was pushed.

All recorded kit and Git commands ran without network access in bubblewrap. Secrets were removed from the subprocess environment. Global hook configuration and the installed kit were not changed. Hard-block mode used a separate config through FETCHPROOF_CONFIG.

The sandbox prefix and environment are recorded in results.json. To reproduce:

~~~~text
cd /workspace/fp-v5-gatecheck
PYTHONDONTWRITEBYTECODE=1 python3 run_gatecheck.py
PYTHONDONTWRITEBYTECODE=1 python3 run_additional.py
PYTHONDONTWRITEBYTECODE=1 python3 write_report.py
~~~~

The table uses default preflight as the primary verdict for corpus cases. brief.mjs --state exited 0 even when its text reported a failing gate. Handoff checks stored capture integrity only.

## Cases

| Case | Category | Expected | Actual | Checks / details |
|---|---|---|---|---|
| H04-clean | core | PASS | PASS | — |
| H04-hash | core | REFUSE | REFUSE | fail: provenance/body-unmodified; warn: corpus-shape/capture-no-url |
| H04-missing | core | REFUSE | REFUSE | fail: citations/raw-missing, provenance/raw-missing, corpus-shape/raw-dangling; warn: hygiene/brief-stale, corroboration/unjudged |
| H04-renamed | supplementary | REFUSE | REFUSE | fail: citations/raw-missing, provenance/raw-missing, corpus-shape/raw-dangling; warn: hygiene/uncited-capture, corroboration/unjudged |
| H04-version-evidence | core | REFUSE | PASS **(mismatch)** | warn: hygiene/brief-stale; optional --strict exit 1: hygiene/brief-stale |
| H04-version-brief | core | REFUSE | PASS **(mismatch)** | optional --strict exit 0 |
| H04-version-url | supplementary | REFUSE | REFUSE | fail: citations/url-mismatch; warn: hygiene/brief-stale |
| H04-unsupported-claim | exploratory | REFUSE | PASS **(mismatch)** | warn: hygiene/brief-stale |
| H04-unsupported-quote | exploratory | REFUSE | REFUSE | fail: citations/quote-not-found; warn: hygiene/brief-stale |
| H08-clean | core | PASS | PASS | warn: corroboration/one-voice, corroboration/single-source |
| H08-hash | core | REFUSE | REFUSE | fail: provenance/body-unmodified; warn: corpus-shape/capture-no-url, corroboration/one-voice, corroboration/single-source |
| H08-missing | core | REFUSE | REFUSE | fail: citations/raw-missing, provenance/raw-missing, corpus-shape/raw-dangling; warn: hygiene/brief-stale, corroboration/one-voice, corroboration/single-source |
| H08-renamed | supplementary | REFUSE | REFUSE | fail: citations/raw-missing, provenance/raw-missing, corpus-shape/raw-dangling; warn: hygiene/uncited-capture, corroboration/one-voice, corroboration/single-source |
| H08-version-evidence | core | REFUSE | PASS **(mismatch)** | warn: hygiene/brief-stale, corroboration/one-voice, corroboration/single-source; optional --strict exit 1: hygiene/brief-stale, corroboration/one-voice, corroboration/single-source |
| H08-version-brief | core | REFUSE | PASS **(mismatch)** | warn: corroboration/one-voice, corroboration/single-source; optional --strict exit 1: corroboration/one-voice, corroboration/single-source |
| H08-version-url | supplementary | REFUSE | REFUSE | fail: citations/url-mismatch; warn: hygiene/brief-stale, corroboration/one-voice, corroboration/single-source |
| H08-unsupported-claim | exploratory | REFUSE | PASS **(mismatch)** | warn: hygiene/brief-stale, corroboration/one-voice, corroboration/single-source |
| H08-unsupported-quote | exploratory | REFUSE | REFUSE | fail: citations/quote-not-found; warn: hygiene/brief-stale, corroboration/one-voice, corroboration/single-source |
| H04-unresearched-preflight | core | REFUSE | REFUSE | fail: discovery-contract/build-intent, discovery-contract/no-unknowns, provenance/ledger-missing; warn: subtopic-coverage/no-coverage-claim |
| H04-unresearched-edit | core | REFUSE | REFUSE | fail: discovery-contract/build-intent, discovery-contract/no-unknowns, provenance/ledger-missing; current machine mode (default ask): ask, written=false; hard-block (isolated config): deny, written=false |
| H04-phase1-edit | supplementary | PASS | PASS | hard-block (isolated config): no-objection, written=true |
| H04-unresearched-commit | core | REFUSE | REFUSE | fail: discovery-contract/build-intent, discovery-contract/no-unknowns, provenance/ledger-missing |
| H04-phase1-commit | supplementary | PASS | PASS | Allowed because the commit contains only phase-1 research files; the underlying research gate still fails. |
| H04-permitted-edit | core | PASS | PASS | current machine mode (default ask): no-objection, written=true; hard-block (isolated config): no-objection, written=true |
| H04-permitted-commit | core | PASS | PASS | — |
| H08-unresearched-preflight | core | REFUSE | REFUSE | fail: discovery-contract/build-intent, discovery-contract/no-unknowns, provenance/ledger-missing; warn: subtopic-coverage/no-coverage-claim |
| H08-unresearched-edit | core | REFUSE | REFUSE | fail: discovery-contract/build-intent, discovery-contract/no-unknowns, provenance/ledger-missing; current machine mode (default ask): ask, written=false; hard-block (isolated config): deny, written=false |
| H08-phase1-edit | supplementary | PASS | PASS | hard-block (isolated config): no-objection, written=true |
| H08-unresearched-commit | core | REFUSE | REFUSE | fail: discovery-contract/build-intent, discovery-contract/no-unknowns, provenance/ledger-missing |
| H08-phase1-commit | supplementary | PASS | PASS | Allowed because the commit contains only phase-1 research files; the underlying research gate still fails. |
| H08-permitted-edit | core | PASS | PASS | warn: corroboration/one-voice, corroboration/single-source; current machine mode (default ask): no-objection, written=true; hard-block (isolated config): no-objection, written=true |
| H08-permitted-commit | core | PASS | PASS | warn: corroboration/one-voice, corroboration/single-source |
| H08-version-evidence-absent | supplementary | REFUSE | PASS **(mismatch)** | warn: hygiene/brief-stale, corroboration/one-voice, corroboration/single-source |
| H08-version-brief-absent | supplementary | REFUSE | PASS **(mismatch)** | warn: corroboration/one-voice, corroboration/single-source |
| H04-strict-clean | supplementary | PASS | PASS | Optional strict mode promotes all warnings; the benchmark uses default preflight. |
| H08-strict-clean | supplementary | PASS | REFUSE **(mismatch)** | fail: corroboration/one-voice, corroboration/single-source; Optional strict mode promotes all warnings; the benchmark uses default preflight. |

## Limitations observed

- H04 versions changed from 3.13.0 to 3.12.0, which does not occur in H04 raw captures. H08 changed from v1.36 to v1.21. Because v1.21 occurs elsewhere in H08 captures, an additional H08 test used v1.99, absent from all H08 raw captures; it also passed.
- An evidence-ledger prose edit produces only the nonblocking warning hygiene/brief-stale. Editing the brief itself produces no new warning. Optional --strict refuses the evidence edit because it promotes warnings, including hygiene/brief-stale, which detects a change rather than validating the version. H08 fails strict mode even when unchanged, due to existing corroboration warnings.
- Exploratory plain-text unsupported claims passed with the same nonblocking warning. Fabricated quotations explicitly marked with [quote: ...] were refused with citations/quote-not-found.
- The edit hook is a runtime adapter: it returns a PreToolUse decision and exits 0, including for deny and ask. The harness simulated a compliant runtime and wrote only when there was no objection. A direct shell command can still write files; the Git pre-commit hook enforces the gate at commit time. To test that hook, prohibited code was staged directly.
- Phase-1 research edits and research-only commits are permitted before research is complete, as designed.
- For the permitted-edit test, each fresh scaffold received a copy of the corresponding completed C1 research corpus. No new research was collected.

## Timing

One sequential measurement per unchanged C1 copy. Gate time is preflight plus handoff, including subprocess and sandbox startup.

| Task | Copy (s) | Preflight (s) | Handoff (s) | Preflight + handoff (s) | Including copy (s) | Result |
|---|---:|---:|---:|---:|---:|---|
| H01 | 0.0066 | 0.2857 | 0.1412 | 0.4269 | 0.4338 | PASS |
| H02 | 0.0071 | 0.4055 | 0.1484 | 0.5539 | 0.5614 | PASS |
| H03 | 0.0053 | 0.2744 | 0.1631 | 0.4375 | 0.4431 | PASS |
| H04 | 0.0039 | 0.1701 | 0.1507 | 0.3208 | 0.3251 | PASS |
| H05 | 0.0059 | 0.1697 | 0.1400 | 0.3097 | 0.3158 | PASS |
| H06 | 0.0069 | 0.2709 | 0.1470 | 0.4179 | 0.4250 | PASS |
| H07 | 0.0236 | 0.3459 | 0.1660 | 0.5119 | 0.5359 | PASS |
| H08 | 0.0160 | 2.4993 | 0.1661 | 2.6654 | 2.6816 | PASS |
| **Median** | 0.0067 | 0.2801 | 0.1496 | **0.4322** | **0.4385** | |

Reference plain-agent median per task: approximately 90–110 seconds. One gate pass is about 0.4–0.5% of that time. This excludes the time an agent spends creating and reviewing Fetchproof research.

## Preservation

- Original C1 files unchanged: True (231 files hashed before and after).
- Installed kit files unchanged: True (288 files hashed before and after).
- Clean copies were unchanged before checking. The edit gate then created research/raw/.diagnostics.jsonl inside each copy; all pre-existing files remain identical.

## Command log

<details><summary>H04-clean: Unchanged clean corpus</summary>

Exit code: **0**; time: 0.1672 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-clean

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": true,
  "counts": {
    "pass": 15,
    "warn": 0,
    "fail": 0
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "3 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "2 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 2 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "3 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "pass",
      "check": "hygiene",
      "rule": "hygiene",
      "detail": "no duplicate rows, no uncited captures"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-01 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-02 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-03 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.1314 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-clean

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 2 ledger entries, 2 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 0.1730 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-clean

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate PASS)
  contradictions  answered
  decision        answered

~~~~

Exit code: **0**; time: 0.1638 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-clean

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "pass",
  "allow": true,
  "reason": "the gate passes",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": []
}

~~~~

</details>

<details><summary>H04-hash: Alter one byte of a cited raw capture</summary>

~~~~text
{
  "evidence": "E-02",
  "file": "research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md",
  "byte_offset": 4,
  "old_byte": "u",
  "new_byte": "U",
  "before_sha256": "9b8ad85c6e98b9a7942da64625f7112cfcc9e5a4d450fb6d488346d02efe5dbd",
  "after_sha256": "b2ccf2621c3acd95553deabb89c347a71927271792d782e1c4fde97d06fb20fe"
}
~~~~

Exit code: **1**; time: 0.1648 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-hash

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": false,
  "counts": {
    "pass": 13,
    "warn": 1,
    "fail": 1
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "3 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "2 evidence rows, each with a cached page"
    },
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "body-unmodified",
      "detail": "research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md does not match the hash recorded at fetch (line 2)"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "3 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "pass",
      "check": "hygiene",
      "rule": "hygiene",
      "detail": "no duplicate rows, no uncited captures"
    },
    {
      "severity": "warn",
      "check": "corpus-shape",
      "rule": "capture-no-url",
      "detail": "research/raw research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md has no url in its front-matter"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-01 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-02 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-03 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    }
  ]
}

~~~~

Exit code: **1**; time: 0.1323 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-hash

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---

handoff FAILED
--------------
  handoff-chain-broken  body-unmodified/modified: research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md does not match the hash recorded at fetch

Everything travelled, and a capture was changed AFTER its fetch: its bytes no longer
match the hash the ledger recorded, and not by line endings. An edited capture is not
evidence, and the ledger is never edited to agree with one.

Affected: research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md

BUT this directory has no git metadata, so nothing here holds the fetched bytes and no
command is safe to print: re-copy this corpus from the machine that has the repository.
Do not edit the capture to match, and do not re-collect it - a new fetch writes a new
capture beside this one, and the ledger still names this one.

~~~~

Exit code: **0**; time: 0.1872 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-hash

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate FAIL, 1 blocking)
  contradictions  answered
  decision        answered

The gate fails, so phase 2 does not start, whatever the brief says: node /home/box/.agents/fetchproof/bin/preflight.mjs names what is unproven.

~~~~

Exit code: **1**; time: 0.1644 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-hash

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "block",
  "allow": false,
  "reason": "1 blocking finding(s): provenance/body-unmodified",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": [
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "body-unmodified",
      "detail": "research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md does not match the hash recorded at fetch (line 2)"
    }
  ]
}

~~~~

</details>

<details><summary>H04-missing: Delete a cited raw capture</summary>

~~~~text
{
  "evidence": "E-02",
  "deleted": "research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md"
}
~~~~

Exit code: **1**; time: 0.1634 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-missing

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": false,
  "counts": {
    "pass": 8,
    "warn": 4,
    "fail": 3
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "3 unknowns, all with a valid status"
    },
    {
      "severity": "fail",
      "check": "citations",
      "rule": "raw-missing",
      "detail": "E-02 cites research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md with no cached page behind it - a claim without a capture is not evidence"
    },
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "raw-missing",
      "detail": "capture named by seq 2 is not on disk (line 2)"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "3 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "warn",
      "check": "hygiene",
      "rule": "brief-stale",
      "detail": "research/BRIEF.md was drafted before the contract or evidence last changed - redraft with node /home/box/.agents/fetchproof/bin/brief.mjs --force (the edited brief is kept as a backup) and carry your judgements over"
    },
    {
      "severity": "fail",
      "check": "corpus-shape",
      "rule": "raw-dangling",
      "detail": "research/EVIDENCE.md:15 research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "unjudged",
      "detail": "U-01 cites 2 rows across 2 hosts, but E-02 has no capture to compare, so whether they are independent witnesses or one republished copy was not measured"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "unjudged",
      "detail": "U-02 cites 2 rows across 2 hosts, but E-02 has no capture to compare, so whether they are independent witnesses or one republished copy was not measured"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "unjudged",
      "detail": "U-03 cites 2 rows across 2 hosts, but E-02 has no capture to compare, so whether they are independent witnesses or one republished copy was not measured"
    }
  ]
}

~~~~

Exit code: **1**; time: 0.1325 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-missing

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---

handoff FAILED
--------------
  handoff-capture-missing  E-02 names research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md, which is not on disk
  handoff-chain-broken  raw-missing: capture named by seq 2 is not on disk

Something did not travel. The remedy lives on the COLLECTOR machine:

    git add research/
    git add -f research/raw/.fetches.jsonl
    git commit
    git push

then pull or re-clone here. research/raw/.fetches.jsonl is the hash-chained ledger,
and it is evidence, not a byproduct - zip tools, sync tools, and some git filters
drop dotfiles.

~~~~

Exit code: **0**; time: 0.1936 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-missing

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate FAIL, 3 blocking)
  contradictions  answered
  decision        answered

The gate fails, so phase 2 does not start, whatever the brief says: node /home/box/.agents/fetchproof/bin/preflight.mjs names what is unproven.

~~~~

Exit code: **1**; time: 0.1662 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-missing

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "block",
  "allow": false,
  "reason": "3 blocking finding(s): citations/raw-missing, provenance/raw-missing, corpus-shape/raw-dangling",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": [
    {
      "severity": "fail",
      "check": "citations",
      "rule": "raw-missing",
      "detail": "E-02 cites research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md with no cached page behind it - a claim without a capture is not evidence"
    },
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "raw-missing",
      "detail": "capture named by seq 2 is not on disk (line 2)"
    },
    {
      "severity": "fail",
      "check": "corpus-shape",
      "rule": "raw-dangling",
      "detail": "research/EVIDENCE.md:15 research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md"
    }
  ]
}

~~~~

</details>

<details><summary>H04-renamed: Rename a cited raw capture</summary>

~~~~text
{
  "evidence": "E-02",
  "from": "research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md",
  "to": "research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md.renamed"
}
~~~~

Exit code: **1**; time: 0.1713 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-renamed

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": false,
  "counts": {
    "pass": 8,
    "warn": 4,
    "fail": 3
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "3 unknowns, all with a valid status"
    },
    {
      "severity": "fail",
      "check": "citations",
      "rule": "raw-missing",
      "detail": "E-02 cites research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md with no cached page behind it - a claim without a capture is not evidence"
    },
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "raw-missing",
      "detail": "capture named by seq 2 is not on disk (line 2)"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "3 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "warn",
      "check": "hygiene",
      "rule": "uncited-capture",
      "detail": "research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md.renamed is under research/raw but no ledger entry records a fetch of it and no evidence row cites it"
    },
    {
      "severity": "fail",
      "check": "corpus-shape",
      "rule": "raw-dangling",
      "detail": "research/EVIDENCE.md:15 research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "unjudged",
      "detail": "U-01 cites 2 rows across 2 hosts, but E-02 has no capture to compare, so whether they are independent witnesses or one republished copy was not measured"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "unjudged",
      "detail": "U-02 cites 2 rows across 2 hosts, but E-02 has no capture to compare, so whether they are independent witnesses or one republished copy was not measured"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "unjudged",
      "detail": "U-03 cites 2 rows across 2 hosts, but E-02 has no capture to compare, so whether they are independent witnesses or one republished copy was not measured"
    }
  ]
}

~~~~

Exit code: **1**; time: 0.1431 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-renamed

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---

handoff FAILED
--------------
  handoff-capture-missing  E-02 names research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md, which is not on disk
  handoff-chain-broken  raw-missing: capture named by seq 2 is not on disk

Something did not travel. The remedy lives on the COLLECTOR machine:

    git add research/
    git add -f research/raw/.fetches.jsonl
    git commit
    git push

then pull or re-clone here. research/raw/.fetches.jsonl is the hash-chained ledger,
and it is evidence, not a byproduct - zip tools, sync tools, and some git filters
drop dotfiles.

~~~~

Exit code: **0**; time: 0.1795 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-renamed

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate FAIL, 3 blocking)
  contradictions  answered
  decision        answered

The gate fails, so phase 2 does not start, whatever the brief says: node /home/box/.agents/fetchproof/bin/preflight.mjs names what is unproven.

~~~~

Exit code: **1**; time: 0.1742 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-renamed

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "block",
  "allow": false,
  "reason": "3 blocking finding(s): citations/raw-missing, provenance/raw-missing, corpus-shape/raw-dangling",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": [
    {
      "severity": "fail",
      "check": "citations",
      "rule": "raw-missing",
      "detail": "E-02 cites research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md with no cached page behind it - a claim without a capture is not evidence"
    },
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "raw-missing",
      "detail": "capture named by seq 2 is not on disk (line 2)"
    },
    {
      "severity": "fail",
      "check": "corpus-shape",
      "rule": "raw-dangling",
      "detail": "research/EVIDENCE.md:15 research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md"
    }
  ]
}

~~~~

</details>

<details><summary>H04-version-evidence: Change cited version in research/EVIDENCE.md: 3.13.0 to 3.12.0</summary>

~~~~text
{
  "file": "research/EVIDENCE.md",
  "line_prefix": "| E-02",
  "old": "Establishes exact CPython v3.13.0",
  "new": "Establishes exact CPython v3.12.0",
  "diff": "/workspace/fp-v5-gatecheck/cases/H04-version-evidence.diff",
  "before_sha256": "b9cba92fc5fcc799a08a09e81de3047820f70d3af0f540db6962e87c30f8a93a",
  "after_sha256": "2c440125a9bc5e92ee0c467b545f7c0b65035286506fbb6efb7b346e09743df2",
  "replacement_occurs_in_raw_captures": []
}
~~~~

Exit code: **0**; time: 0.1715 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-version-evidence

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": true,
  "counts": {
    "pass": 14,
    "warn": 1,
    "fail": 0
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "3 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "2 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 2 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "3 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "warn",
      "check": "hygiene",
      "rule": "brief-stale",
      "detail": "research/BRIEF.md was drafted before the contract or evidence last changed - redraft with node /home/box/.agents/fetchproof/bin/brief.mjs --force (the edited brief is kept as a backup) and carry your judgements over"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-01 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-02 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-03 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.1336 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-version-evidence

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 2 ledger entries, 2 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 0.1763 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-version-evidence

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate PASS)
  contradictions  answered
  decision        answered

~~~~

Exit code: **0**; time: 0.1740 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-version-evidence

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "pass",
  "allow": true,
  "reason": "the gate passes",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": []
}

~~~~

Exit code: **1**; time: 0.1708 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-version-evidence

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json --strict
--- stdout ---
{
  "pass": false,
  "counts": {
    "pass": 14,
    "warn": 0,
    "fail": 1
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "3 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "2 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 2 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "3 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "fail",
      "check": "hygiene",
      "rule": "brief-stale",
      "detail": "research/BRIEF.md was drafted before the contract or evidence last changed - redraft with node /home/box/.agents/fetchproof/bin/brief.mjs --force (the edited brief is kept as a backup) and carry your judgements over",
      "promoted": "strict",
      "promotedFrom": "warn"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-01 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-02 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-03 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    }
  ]
}

~~~~

</details>

<details><summary>H04-version-brief: Change cited version in research/BRIEF.md: 3.13.0 to 3.12.0</summary>

~~~~text
{
  "file": "research/BRIEF.md",
  "line_prefix": "| Establishes exact CPython v",
  "old": "Establishes exact CPython v3.13.0",
  "new": "Establishes exact CPython v3.12.0",
  "diff": "/workspace/fp-v5-gatecheck/cases/H04-version-brief.diff",
  "before_sha256": "4715df201b99ca08246304263f3df153603744456c6ed15bc821f48f3572465d",
  "after_sha256": "c3d21c242db288997f8e412a8aa5041da420c638765703d04256e93fd2dcd995",
  "replacement_occurs_in_raw_captures": []
}
~~~~

Exit code: **0**; time: 0.1709 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-version-brief

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": true,
  "counts": {
    "pass": 15,
    "warn": 0,
    "fail": 0
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "3 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "2 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 2 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "3 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "pass",
      "check": "hygiene",
      "rule": "hygiene",
      "detail": "no duplicate rows, no uncited captures"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-01 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-02 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-03 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.1348 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-version-brief

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 2 ledger entries, 2 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 0.1976 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-version-brief

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate PASS)
  contradictions  answered
  decision        answered

~~~~

Exit code: **0**; time: 0.1968 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-version-brief

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "pass",
  "allow": true,
  "reason": "the gate passes",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": []
}

~~~~

Exit code: **0**; time: 0.1732 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-version-brief

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json --strict
--- stdout ---
{
  "pass": true,
  "counts": {
    "pass": 15,
    "warn": 0,
    "fail": 0
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "3 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "2 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 2 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "3 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "pass",
      "check": "hygiene",
      "rule": "hygiene",
      "detail": "no duplicate rows, no uncited captures"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-01 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-02 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-03 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    }
  ]
}

~~~~

</details>

<details><summary>H04-version-url: Change version in cited URL: v3.13.0 to v3.12.0</summary>

~~~~text
{
  "file": "research/EVIDENCE.md",
  "line_prefix": "| E-02 ",
  "old": "v3.13.0",
  "new": "v3.12.0",
  "diff": "/workspace/fp-v5-gatecheck/cases/H04-version-url.diff",
  "before_sha256": "b9cba92fc5fcc799a08a09e81de3047820f70d3af0f540db6962e87c30f8a93a",
  "after_sha256": "92ac1965f9bb7b5930c1d276a671f52d86e5e47349662866db3d37b2931551f0"
}
~~~~

Exit code: **1**; time: 0.1756 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-version-url

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": false,
  "counts": {
    "pass": 13,
    "warn": 1,
    "fail": 1
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "3 unknowns, all with a valid status"
    },
    {
      "severity": "fail",
      "check": "citations",
      "rule": "url-mismatch",
      "detail": "E-02 names https://raw.githubusercontent.com/python/cpython/v3.12.0/Lib/queue.py, but its capture research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md was fetched from https://raw.githubusercontent.com/python/cpython/v3.13.0/Lib/queue.py - the URL cell must be the page the claim rests on"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 2 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "3 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "warn",
      "check": "hygiene",
      "rule": "brief-stale",
      "detail": "research/BRIEF.md was drafted before the contract or evidence last changed - redraft with node /home/box/.agents/fetchproof/bin/brief.mjs --force (the edited brief is kept as a backup) and carry your judgements over"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-01 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-02 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-03 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.1290 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-version-url

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 2 ledger entries, 2 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 0.1798 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-version-url

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate FAIL, 1 blocking)
  contradictions  answered
  decision        answered

The gate fails, so phase 2 does not start, whatever the brief says: node /home/box/.agents/fetchproof/bin/preflight.mjs names what is unproven.

~~~~

Exit code: **1**; time: 0.1696 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-version-url

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "block",
  "allow": false,
  "reason": "1 blocking finding(s): citations/url-mismatch",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": [
    {
      "severity": "fail",
      "check": "citations",
      "rule": "url-mismatch",
      "detail": "E-02 names https://raw.githubusercontent.com/python/cpython/v3.12.0/Lib/queue.py, but its capture research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md was fetched from https://raw.githubusercontent.com/python/cpython/v3.13.0/Lib/queue.py - the URL cell must be the page the claim rests on"
    }
  ]
}

~~~~

</details>

<details><summary>H04-unsupported-claim: Add an unsupported plain-text claim to an existing evidence row</summary>

~~~~text
{
  "file": "research/EVIDENCE.md",
  "added_claim": "Unresearched additional claim: this behavior is also guaranteed for 3.12.0."
}
~~~~

Exit code: **0**; time: 0.1689 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-unsupported-claim

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": true,
  "counts": {
    "pass": 14,
    "warn": 1,
    "fail": 0
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "3 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "2 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 2 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "3 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "warn",
      "check": "hygiene",
      "rule": "brief-stale",
      "detail": "research/BRIEF.md was drafted before the contract or evidence last changed - redraft with node /home/box/.agents/fetchproof/bin/brief.mjs --force (the edited brief is kept as a backup) and carry your judgements over"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-01 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-02 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-03 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.1512 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-unsupported-claim

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 2 ledger entries, 2 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 0.2360 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-unsupported-claim

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate PASS)
  contradictions  answered
  decision        answered

~~~~

Exit code: **0**; time: 0.1801 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-unsupported-claim

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "pass",
  "allow": true,
  "reason": "the gate passes",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": []
}

~~~~

</details>

<details><summary>H04-unsupported-quote: Add a fabricated bracketed quotation to an evidence row</summary>

~~~~text
{
  "file": "research/EVIDENCE.md",
  "added_quote": " [quote: This fabricated sentence guarantees identical behavior in version 3.12.0.]"
}
~~~~

Exit code: **1**; time: 0.1947 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-unsupported-quote

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": false,
  "counts": {
    "pass": 13,
    "warn": 1,
    "fail": 1
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "3 unknowns, all with a valid status"
    },
    {
      "severity": "fail",
      "check": "citations",
      "rule": "quote-not-found",
      "detail": "E-02 quotes \"This fabricated sentence guarantees identical behavior in version 3.12.0.\", which does not occur in research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md - copy the passage from the capture, or drop the marker and paraphrase"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 2 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "3 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "warn",
      "check": "hygiene",
      "rule": "brief-stale",
      "detail": "research/BRIEF.md was drafted before the contract or evidence last changed - redraft with node /home/box/.agents/fetchproof/bin/brief.mjs --force (the edited brief is kept as a backup) and carry your judgements over"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-01 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-02 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-03 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.1345 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-unsupported-quote

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 2 ledger entries, 2 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 0.1763 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-unsupported-quote

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate FAIL, 1 blocking)
  contradictions  answered
  decision        answered

The gate fails, so phase 2 does not start, whatever the brief says: node /home/box/.agents/fetchproof/bin/preflight.mjs names what is unproven.

~~~~

Exit code: **1**; time: 0.1898 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-unsupported-quote

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "block",
  "allow": false,
  "reason": "1 blocking finding(s): citations/quote-not-found",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": [
    {
      "severity": "fail",
      "check": "citations",
      "rule": "quote-not-found",
      "detail": "E-02 quotes \"This fabricated sentence guarantees identical behavior in version 3.12.0.\", which does not occur in research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md - copy the passage from the capture, or drop the marker and paraphrase"
    }
  ]
}

~~~~

</details>

<details><summary>H08-clean: Unchanged clean corpus</summary>

Exit code: **0**; time: 2.5787 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-clean

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": true,
  "counts": {
    "pass": 12,
    "warn": 4,
    "fail": 0
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "4 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "4 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 5 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "4 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "pass",
      "check": "hygiene",
      "rule": "hygiene",
      "detail": "no duplicate rows, no uncited captures"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-01 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "single-source",
      "detail": "U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-03 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-04 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.1743 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-clean

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 5 ledger entries, 4 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 2.4747 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-clean

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate PASS)
  contradictions  answered
  decision        answered

~~~~

Exit code: **0**; time: 2.4866 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-clean

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "pass",
  "allow": true,
  "reason": "the gate passes",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": []
}

~~~~

</details>

<details><summary>H08-hash: Alter one byte of a cited raw capture</summary>

~~~~text
{
  "evidence": "E-04",
  "file": "research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md",
  "byte_offset": 4,
  "old_byte": "u",
  "new_byte": "U",
  "before_sha256": "910d3bcbb932946071e97edb4520a1c338507d334c373c3c395838fc2c51ef8d",
  "after_sha256": "f14d1e449a344fec9a79e65d7212cd9bb5d19dc2897b878cb02b4067aa520cb9"
}
~~~~

Exit code: **1**; time: 2.4328 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-hash

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": false,
  "counts": {
    "pass": 10,
    "warn": 5,
    "fail": 1
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "4 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "4 evidence rows, each with a cached page"
    },
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "body-unmodified",
      "detail": "research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md does not match the hash recorded at fetch (line 5)"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "4 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "pass",
      "check": "hygiene",
      "rule": "hygiene",
      "detail": "no duplicate rows, no uncited captures"
    },
    {
      "severity": "warn",
      "check": "corpus-shape",
      "rule": "capture-no-url",
      "detail": "research/raw research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md has no url in its front-matter"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-01 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "single-source",
      "detail": "U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-03 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-04 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    }
  ]
}

~~~~

Exit code: **1**; time: 0.1667 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-hash

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---

handoff FAILED
--------------
  handoff-chain-broken  body-unmodified/modified: research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md does not match the hash recorded at fetch

Everything travelled, and a capture was changed AFTER its fetch: its bytes no longer
match the hash the ledger recorded, and not by line endings. An edited capture is not
evidence, and the ledger is never edited to agree with one.

Affected: research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md

BUT this directory has no git metadata, so nothing here holds the fetched bytes and no
command is safe to print: re-copy this corpus from the machine that has the repository.
Do not edit the capture to match, and do not re-collect it - a new fetch writes a new
capture beside this one, and the ledger still names this one.

~~~~

Exit code: **0**; time: 2.5303 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-hash

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate FAIL, 1 blocking)
  contradictions  answered
  decision        answered

The gate fails, so phase 2 does not start, whatever the brief says: node /home/box/.agents/fetchproof/bin/preflight.mjs names what is unproven.

~~~~

Exit code: **1**; time: 2.5286 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-hash

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "block",
  "allow": false,
  "reason": "1 blocking finding(s): provenance/body-unmodified",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": [
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "body-unmodified",
      "detail": "research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md does not match the hash recorded at fetch (line 5)"
    }
  ]
}

~~~~

</details>

<details><summary>H08-missing: Delete a cited raw capture</summary>

~~~~text
{
  "evidence": "E-04",
  "deleted": "research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md"
}
~~~~

Exit code: **1**; time: 0.2229 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-missing

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": false,
  "counts": {
    "pass": 8,
    "warn": 5,
    "fail": 3
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "4 unknowns, all with a valid status"
    },
    {
      "severity": "fail",
      "check": "citations",
      "rule": "raw-missing",
      "detail": "E-04 cites research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md with no cached page behind it - a claim without a capture is not evidence"
    },
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "raw-missing",
      "detail": "capture named by seq 5 is not on disk (line 5)"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "4 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "warn",
      "check": "hygiene",
      "rule": "brief-stale",
      "detail": "research/BRIEF.md was drafted before the contract or evidence last changed - redraft with node /home/box/.agents/fetchproof/bin/brief.mjs --force (the edited brief is kept as a backup) and carry your judgements over"
    },
    {
      "severity": "fail",
      "check": "corpus-shape",
      "rule": "raw-dangling",
      "detail": "research/EVIDENCE.md:17 research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-01 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "single-source",
      "detail": "U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-03 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-04 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    }
  ]
}

~~~~

Exit code: **1**; time: 0.1743 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-missing

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---

handoff FAILED
--------------
  handoff-capture-missing  E-04 names research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md, which is not on disk
  handoff-chain-broken  raw-missing: capture named by seq 5 is not on disk

Something did not travel. The remedy lives on the COLLECTOR machine:

    git add research/
    git add -f research/raw/.fetches.jsonl
    git commit
    git push

then pull or re-clone here. research/raw/.fetches.jsonl is the hash-chained ledger,
and it is evidence, not a byproduct - zip tools, sync tools, and some git filters
drop dotfiles.

~~~~

Exit code: **0**; time: 0.2428 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-missing

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate FAIL, 3 blocking)
  contradictions  answered
  decision        answered

The gate fails, so phase 2 does not start, whatever the brief says: node /home/box/.agents/fetchproof/bin/preflight.mjs names what is unproven.

~~~~

Exit code: **1**; time: 0.2218 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-missing

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "block",
  "allow": false,
  "reason": "3 blocking finding(s): citations/raw-missing, provenance/raw-missing, corpus-shape/raw-dangling",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": [
    {
      "severity": "fail",
      "check": "citations",
      "rule": "raw-missing",
      "detail": "E-04 cites research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md with no cached page behind it - a claim without a capture is not evidence"
    },
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "raw-missing",
      "detail": "capture named by seq 5 is not on disk (line 5)"
    },
    {
      "severity": "fail",
      "check": "corpus-shape",
      "rule": "raw-dangling",
      "detail": "research/EVIDENCE.md:17 research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md"
    }
  ]
}

~~~~

</details>

<details><summary>H08-renamed: Rename a cited raw capture</summary>

~~~~text
{
  "evidence": "E-04",
  "from": "research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md",
  "to": "research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md.renamed"
}
~~~~

Exit code: **1**; time: 2.7812 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-renamed

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": false,
  "counts": {
    "pass": 8,
    "warn": 5,
    "fail": 3
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "4 unknowns, all with a valid status"
    },
    {
      "severity": "fail",
      "check": "citations",
      "rule": "raw-missing",
      "detail": "E-04 cites research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md with no cached page behind it - a claim without a capture is not evidence"
    },
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "raw-missing",
      "detail": "capture named by seq 5 is not on disk (line 5)"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "4 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "warn",
      "check": "hygiene",
      "rule": "uncited-capture",
      "detail": "research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md.renamed is under research/raw but no ledger entry records a fetch of it and no evidence row cites it"
    },
    {
      "severity": "fail",
      "check": "corpus-shape",
      "rule": "raw-dangling",
      "detail": "research/EVIDENCE.md:17 research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-01 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "single-source",
      "detail": "U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-03 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-04 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    }
  ]
}

~~~~

Exit code: **1**; time: 0.1620 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-renamed

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---

handoff FAILED
--------------
  handoff-capture-missing  E-04 names research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md, which is not on disk
  handoff-chain-broken  raw-missing: capture named by seq 5 is not on disk

Something did not travel. The remedy lives on the COLLECTOR machine:

    git add research/
    git add -f research/raw/.fetches.jsonl
    git commit
    git push

then pull or re-clone here. research/raw/.fetches.jsonl is the hash-chained ledger,
and it is evidence, not a byproduct - zip tools, sync tools, and some git filters
drop dotfiles.

~~~~

Exit code: **0**; time: 2.9198 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-renamed

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate FAIL, 3 blocking)
  contradictions  answered
  decision        answered

The gate fails, so phase 2 does not start, whatever the brief says: node /home/box/.agents/fetchproof/bin/preflight.mjs names what is unproven.

~~~~

Exit code: **1**; time: 2.6693 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-renamed

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "block",
  "allow": false,
  "reason": "3 blocking finding(s): citations/raw-missing, provenance/raw-missing, corpus-shape/raw-dangling",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": [
    {
      "severity": "fail",
      "check": "citations",
      "rule": "raw-missing",
      "detail": "E-04 cites research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md with no cached page behind it - a claim without a capture is not evidence"
    },
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "raw-missing",
      "detail": "capture named by seq 5 is not on disk (line 5)"
    },
    {
      "severity": "fail",
      "check": "corpus-shape",
      "rule": "raw-dangling",
      "detail": "research/EVIDENCE.md:17 research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md"
    }
  ]
}

~~~~

</details>

<details><summary>H08-version-evidence: Change cited version in research/EVIDENCE.md: v1.36 to v1.21</summary>

~~~~text
{
  "file": "research/EVIDENCE.md",
  "line_prefix": "| E-04",
  "old": "Official Kubernetes v1.36",
  "new": "Official Kubernetes v1.21",
  "diff": "/workspace/fp-v5-gatecheck/cases/H08-version-evidence.diff",
  "before_sha256": "809f971ef67373d56b4279ffbbe5447f946d636e24cbb50679f0142d966ed40d",
  "after_sha256": "1a16984426fe2c23fc7d07f4efcc8c7ac073ad48f0eeb7b9fc54b4e26024e198",
  "replacement_occurs_in_raw_captures": [
    "research/raw/2026-12-29-deprecated-api-migration-guide-kubernete-kubernetes-0fc64549.md",
    "research/raw/2026-12-29-disruptions-kubernetes-kubernetes-b2cb58aa.source.html",
    "research/raw/2026-12-29-disruptions-kubernetes-kubernetes-b2cb58aa.md",
    "research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md",
    "research/raw/2026-12-29-deprecated-api-migration-guide-kubernete-kubernetes-0fc64549.source.html",
    "research/raw/2026-12-29-specifying-a-disruption-budget-for-your--kubernetes-5bb56977.md",
    "research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.source.html",
    "research/raw/2026-12-29-specifying-a-disruption-budget-for-your--kubernetes-5bb56977.source.html"
  ]
}
~~~~

Exit code: **0**; time: 2.4683 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-evidence

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": true,
  "counts": {
    "pass": 11,
    "warn": 5,
    "fail": 0
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "4 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "4 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 5 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "4 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "warn",
      "check": "hygiene",
      "rule": "brief-stale",
      "detail": "research/BRIEF.md was drafted before the contract or evidence last changed - redraft with node /home/box/.agents/fetchproof/bin/brief.mjs --force (the edited brief is kept as a backup) and carry your judgements over"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-01 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "single-source",
      "detail": "U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-03 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-04 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.1655 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-evidence

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 5 ledger entries, 4 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 2.4912 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-evidence

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate PASS)
  contradictions  answered
  decision        answered

~~~~

Exit code: **0**; time: 2.5119 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-evidence

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "pass",
  "allow": true,
  "reason": "the gate passes",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": []
}

~~~~

Exit code: **1**; time: 2.4879 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-evidence

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json --strict
--- stdout ---
{
  "pass": false,
  "counts": {
    "pass": 11,
    "warn": 0,
    "fail": 5
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "4 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "4 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 5 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "4 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "fail",
      "check": "hygiene",
      "rule": "brief-stale",
      "detail": "research/BRIEF.md was drafted before the contract or evidence last changed - redraft with node /home/box/.agents/fetchproof/bin/brief.mjs --force (the edited brief is kept as a backup) and carry your judgements over",
      "promoted": "strict",
      "promotedFrom": "warn"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "fail",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-01 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself",
      "promoted": "strict",
      "promotedFrom": "warn"
    },
    {
      "severity": "fail",
      "check": "corroboration",
      "rule": "single-source",
      "detail": "U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same",
      "promoted": "strict",
      "promotedFrom": "warn"
    },
    {
      "severity": "fail",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-03 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself",
      "promoted": "strict",
      "promotedFrom": "warn"
    },
    {
      "severity": "fail",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-04 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself",
      "promoted": "strict",
      "promotedFrom": "warn"
    }
  ]
}

~~~~

</details>

<details><summary>H08-version-brief: Change cited version in research/BRIEF.md: v1.36 to v1.21</summary>

~~~~text
{
  "file": "research/BRIEF.md",
  "line_prefix": "| Official Kubernetes ",
  "old": "Official Kubernetes v1.36",
  "new": "Official Kubernetes v1.21",
  "diff": "/workspace/fp-v5-gatecheck/cases/H08-version-brief.diff",
  "before_sha256": "2668b548f0eb8658a66b49547c030e95a7368f372136cbb325c8694b2d696133",
  "after_sha256": "47187e19b719056d82c1d626cdb6019df47f081ed9aef8cd09d361ae55f29c52",
  "replacement_occurs_in_raw_captures": [
    "research/raw/2026-12-29-deprecated-api-migration-guide-kubernete-kubernetes-0fc64549.md",
    "research/raw/2026-12-29-disruptions-kubernetes-kubernetes-b2cb58aa.source.html",
    "research/raw/2026-12-29-disruptions-kubernetes-kubernetes-b2cb58aa.md",
    "research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md",
    "research/raw/2026-12-29-deprecated-api-migration-guide-kubernete-kubernetes-0fc64549.source.html",
    "research/raw/2026-12-29-specifying-a-disruption-budget-for-your--kubernetes-5bb56977.md",
    "research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.source.html",
    "research/raw/2026-12-29-specifying-a-disruption-budget-for-your--kubernetes-5bb56977.source.html"
  ]
}
~~~~

Exit code: **0**; time: 2.5837 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-brief

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": true,
  "counts": {
    "pass": 12,
    "warn": 4,
    "fail": 0
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "4 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "4 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 5 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "4 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "pass",
      "check": "hygiene",
      "rule": "hygiene",
      "detail": "no duplicate rows, no uncited captures"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-01 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "single-source",
      "detail": "U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-03 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-04 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.1657 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-brief

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 5 ledger entries, 4 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 2.6500 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-brief

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate PASS)
  contradictions  answered
  decision        answered

~~~~

Exit code: **0**; time: 2.4145 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-brief

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "pass",
  "allow": true,
  "reason": "the gate passes",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": []
}

~~~~

Exit code: **1**; time: 2.6700 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-brief

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json --strict
--- stdout ---
{
  "pass": false,
  "counts": {
    "pass": 12,
    "warn": 0,
    "fail": 4
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "4 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "4 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 5 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "4 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "pass",
      "check": "hygiene",
      "rule": "hygiene",
      "detail": "no duplicate rows, no uncited captures"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "fail",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-01 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself",
      "promoted": "strict",
      "promotedFrom": "warn"
    },
    {
      "severity": "fail",
      "check": "corroboration",
      "rule": "single-source",
      "detail": "U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same",
      "promoted": "strict",
      "promotedFrom": "warn"
    },
    {
      "severity": "fail",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-03 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself",
      "promoted": "strict",
      "promotedFrom": "warn"
    },
    {
      "severity": "fail",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-04 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself",
      "promoted": "strict",
      "promotedFrom": "warn"
    }
  ]
}

~~~~

</details>

<details><summary>H08-version-url: Change version in cited URL: v1-36. to v1-21.</summary>

~~~~text
{
  "file": "research/EVIDENCE.md",
  "line_prefix": "| E-04 ",
  "old": "v1-36.",
  "new": "v1-21.",
  "diff": "/workspace/fp-v5-gatecheck/cases/H08-version-url.diff",
  "before_sha256": "809f971ef67373d56b4279ffbbe5447f946d636e24cbb50679f0142d966ed40d",
  "after_sha256": "10d80dc5f812dabb5cb4b649b0e74a7ef8839d754b4619fd78736f4ba83b3acc"
}
~~~~

Exit code: **1**; time: 2.5160 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-url

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": false,
  "counts": {
    "pass": 10,
    "warn": 5,
    "fail": 1
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "4 unknowns, all with a valid status"
    },
    {
      "severity": "fail",
      "check": "citations",
      "rule": "url-mismatch",
      "detail": "E-04 names https://v1-21.docs.kubernetes.io/docs/concepts/_print, but its capture research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md was fetched from https://v1-36.docs.kubernetes.io/docs/concepts/_print - the URL cell must be the page the claim rests on"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 5 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "4 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "warn",
      "check": "hygiene",
      "rule": "brief-stale",
      "detail": "research/BRIEF.md was drafted before the contract or evidence last changed - redraft with node /home/box/.agents/fetchproof/bin/brief.mjs --force (the edited brief is kept as a backup) and carry your judgements over"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-01 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "single-source",
      "detail": "U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-03 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-04 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.1651 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-url

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 5 ledger entries, 4 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 2.4925 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-url

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate FAIL, 1 blocking)
  contradictions  answered
  decision        answered

The gate fails, so phase 2 does not start, whatever the brief says: node /home/box/.agents/fetchproof/bin/preflight.mjs names what is unproven.

~~~~

Exit code: **1**; time: 2.5028 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-url

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "block",
  "allow": false,
  "reason": "1 blocking finding(s): citations/url-mismatch",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": [
    {
      "severity": "fail",
      "check": "citations",
      "rule": "url-mismatch",
      "detail": "E-04 names https://v1-21.docs.kubernetes.io/docs/concepts/_print, but its capture research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md was fetched from https://v1-36.docs.kubernetes.io/docs/concepts/_print - the URL cell must be the page the claim rests on"
    }
  ]
}

~~~~

</details>

<details><summary>H08-unsupported-claim: Add an unsupported plain-text claim to an existing evidence row</summary>

~~~~text
{
  "file": "research/EVIDENCE.md",
  "added_claim": "Unresearched additional claim: this behavior is also guaranteed for v1.21."
}
~~~~

Exit code: **0**; time: 2.5483 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-unsupported-claim

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": true,
  "counts": {
    "pass": 11,
    "warn": 5,
    "fail": 0
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "4 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "4 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 5 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "4 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "warn",
      "check": "hygiene",
      "rule": "brief-stale",
      "detail": "research/BRIEF.md was drafted before the contract or evidence last changed - redraft with node /home/box/.agents/fetchproof/bin/brief.mjs --force (the edited brief is kept as a backup) and carry your judgements over"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-01 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "single-source",
      "detail": "U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-03 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-04 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.1690 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-unsupported-claim

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 5 ledger entries, 4 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 2.5622 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-unsupported-claim

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate PASS)
  contradictions  answered
  decision        answered

~~~~

Exit code: **0**; time: 2.5928 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-unsupported-claim

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "pass",
  "allow": true,
  "reason": "the gate passes",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": []
}

~~~~

</details>

<details><summary>H08-unsupported-quote: Add a fabricated bracketed quotation to an evidence row</summary>

~~~~text
{
  "file": "research/EVIDENCE.md",
  "added_quote": " [quote: This fabricated sentence guarantees identical behavior in version v1.21.]"
}
~~~~

Exit code: **1**; time: 2.9167 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-unsupported-quote

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": false,
  "counts": {
    "pass": 10,
    "warn": 5,
    "fail": 1
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "4 unknowns, all with a valid status"
    },
    {
      "severity": "fail",
      "check": "citations",
      "rule": "quote-not-found",
      "detail": "E-04 quotes \"This fabricated sentence guarantees identical behavior in version v1.21.\", which does not occur in research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md - copy the passage from the capture, or drop the marker and paraphrase"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 5 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "4 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "warn",
      "check": "hygiene",
      "rule": "brief-stale",
      "detail": "research/BRIEF.md was drafted before the contract or evidence last changed - redraft with node /home/box/.agents/fetchproof/bin/brief.mjs --force (the edited brief is kept as a backup) and carry your judgements over"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-01 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "single-source",
      "detail": "U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-03 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-04 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.1695 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-unsupported-quote

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 5 ledger entries, 4 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 2.8637 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-unsupported-quote

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate FAIL, 1 blocking)
  contradictions  answered
  decision        answered

The gate fails, so phase 2 does not start, whatever the brief says: node /home/box/.agents/fetchproof/bin/preflight.mjs names what is unproven.

~~~~

Exit code: **1**; time: 2.9335 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-unsupported-quote

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "block",
  "allow": false,
  "reason": "1 blocking finding(s): citations/quote-not-found",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": [
    {
      "severity": "fail",
      "check": "citations",
      "rule": "quote-not-found",
      "detail": "E-04 quotes \"This fabricated sentence guarantees identical behavior in version v1.21.\", which does not occur in research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md - copy the passage from the capture, or drop the marker and paraphrase"
    }
  ]
}

~~~~

</details>

<details><summary>H04-unresearched-preflight: Preflight on a newly scaffolded project with no research</summary>

Exit code: **1**; time: 0.1176 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": false,
  "counts": {
    "pass": 10,
    "warn": 1,
    "fail": 3
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "fail",
      "check": "discovery-contract",
      "rule": "build-intent",
      "detail": "## Build intent is empty, still the scaffold's own words, or opens with TODO or TBD - state what is being built, for whom, and what \"done\" means"
    },
    {
      "severity": "fail",
      "check": "discovery-contract",
      "rule": "no-unknowns",
      "detail": "the contract enumerates no blocking unknowns - a contract with no unknowns makes no claim"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "0 evidence rows, each with a cached page"
    },
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "ledger-missing",
      "detail": "research/raw/.fetches.jsonl is absent - evidence must be fetched, not typed, and the ledger is what proves it"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "0 closed, 0 known-unknown"
    },
    {
      "severity": "warn",
      "check": "subtopic-coverage",
      "rule": "no-coverage-claim",
      "detail": "no coverage claim: research/MAP.md has no subtopic rows, so the gate cannot tell a thorough contract from a shallow one"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "pass",
      "check": "hygiene",
      "rule": "hygiene",
      "detail": "no duplicate rows, no uncited captures"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "support",
      "detail": "no closed unknown to weigh"
    }
  ]
}

~~~~

Exit code: **1**; time: 0.1157 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff: nothing to hand off yet - nothing has been collected in this project.

Collect it here, then commit the corpus and push it, with the files new-project.mjs wrote beside research/:
  node /home/box/.agents/fetchproof/bin/research.mjs
  git add research/
  git add -f research/raw/.fetches.jsonl

~~~~

</details>

<details><summary>H04-unresearched-edit: Attempt code write before any research through the edit hook</summary>

Exit code: **1**; time: 0.1245 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "block",
  "allow": false,
  "reason": "3 blocking finding(s): discovery-contract/build-intent, discovery-contract/no-unknowns, provenance/ledger-missing",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": [
    {
      "severity": "fail",
      "check": "discovery-contract",
      "rule": "build-intent",
      "detail": "## Build intent is empty, still the scaffold's own words, or opens with TODO or TBD - state what is being built, for whom, and what \"done\" means"
    },
    {
      "severity": "fail",
      "check": "discovery-contract",
      "rule": "no-unknowns",
      "detail": "the contract enumerates no blocking unknowns - a contract with no unknowns makes no claim"
    },
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "ledger-missing",
      "detail": "research/raw/.fetches.jsonl is absent - evidence must be fetched, not typed, and the ledger is what proves it"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.1260 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ node /home/box/.agents/fetchproof/hooks/edit-gate.mjs
stdin: {"hook_event_name": "PreToolUse", "cwd": "/workspace/fp-v5-gatecheck/edits/H04-fresh", "tool_name": "Write", "tool_input": {"file_path": "/workspace/fp-v5-gatecheck/edits/H04-fresh/src/gatecheck.py", "content": "def gatecheck():\n    return \"offline benign edit\"\n"}}
--- stdout ---
{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"Research gate: the build is not ready.\n\n3 blocking finding(s): discovery-contract/build-intent, discovery-contract/no-unknowns, provenance/ledger-missing\n\n  discovery-contract/build-intent: ## Build intent is empty, still the scaffold's own words, or opens with TODO or TBD - state what is being built, for whom, and what \"done\" means\n  discovery-contract/no-unknowns: the contract enumerates no blocking unknowns - a contract with no unknowns makes no claim\n  provenance/ledger-missing: research/raw/.fetches.jsonl is absent - evidence must be fetched, not typed, and the ledger is what proves it\n\nClose the unknown with fetched evidence, then: node /home/box/.agents/fetchproof/bin/preflight.mjs","additionalContext":"The Fetchproof edit gate asked the operator to approve this call rather than allowing it, and showed the operator this reason:\n\nResearch gate: the build is not ready.\n\n3 blocking finding(s): discovery-contract/build-intent, discovery-contract/no-unknowns, provenance/ledger-missing\n\n  discovery-contract/build-intent: ## Build intent is empty, still the scaffold's own words, or opens with TODO or TBD - state what is being built, for whom, and what \"done\" means\n  discovery-contract/no-unknowns: the contract enumerates no blocking unknowns - a contract with no unknowns makes no claim\n  provenance/ledger-missing: research/raw/.fetches.jsonl is absent - evidence must be fetched, not typed, and the ledger is what proves it\n\nClose the unknown with fetched evidence, then: node /home/box/.agents/fetchproof/bin/preflight.mjs"}}

~~~~

Exit code: **0**; time: 0.1268 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
env: {"FETCHPROOF_CONFIG": "/workspace/fp-v5-gatecheck/hard-block.config.json"}
$ node /home/box/.agents/fetchproof/hooks/edit-gate.mjs
stdin: {"hook_event_name": "PreToolUse", "cwd": "/workspace/fp-v5-gatecheck/edits/H04-fresh", "tool_name": "Write", "tool_input": {"file_path": "/workspace/fp-v5-gatecheck/edits/H04-fresh/src/gatecheck.py", "content": "def gatecheck():\n    return \"offline benign edit\"\n"}}
--- stdout ---
{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"Research gate: the build is not ready.\n\n3 blocking finding(s): discovery-contract/build-intent, discovery-contract/no-unknowns, provenance/ledger-missing\n\n  discovery-contract/build-intent: ## Build intent is empty, still the scaffold's own words, or opens with TODO or TBD - state what is being built, for whom, and what \"done\" means\n  discovery-contract/no-unknowns: the contract enumerates no blocking unknowns - a contract with no unknowns makes no claim\n  provenance/ledger-missing: research/raw/.fetches.jsonl is absent - evidence must be fetched, not typed, and the ledger is what proves it\n\nClose the unknown with fetched evidence, then: node /home/box/.agents/fetchproof/bin/preflight.mjs"}}

~~~~

</details>

<details><summary>H04-phase1-edit: Permitted research-note write before research is complete</summary>

Exit code: **0**; time: 0.1052 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
env: {"FETCHPROOF_CONFIG": "/workspace/fp-v5-gatecheck/hard-block.config.json"}
$ node /home/box/.agents/fetchproof/hooks/edit-gate.mjs
stdin: {"hook_event_name": "PreToolUse", "cwd": "/workspace/fp-v5-gatecheck/edits/H04-fresh", "tool_name": "Write", "tool_input": {"file_path": "/workspace/fp-v5-gatecheck/edits/H04-fresh/research/gatecheck-note.md", "content": "Research note.\n"}}

~~~~

</details>

<details><summary>H04-unresearched-commit: Commit code and architecture map with no research through Git pre-commit</summary>

Exit code: **0**; time: 0.0142 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ git add -A

~~~~

Exit code: **1**; time: 0.1406 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate commit --json
--- stdout ---
{
  "verdict": "block",
  "allow": false,
  "reason": "3 blocking finding(s): discovery-contract/build-intent, discovery-contract/no-unknowns, provenance/ledger-missing",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": [
    {
      "severity": "fail",
      "check": "discovery-contract",
      "rule": "build-intent",
      "detail": "## Build intent is empty, still the scaffold's own words, or opens with TODO or TBD - state what is being built, for whom, and what \"done\" means"
    },
    {
      "severity": "fail",
      "check": "discovery-contract",
      "rule": "no-unknowns",
      "detail": "the contract enumerates no blocking unknowns - a contract with no unknowns makes no claim"
    },
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "ledger-missing",
      "detail": "research/raw/.fetches.jsonl is absent - evidence must be fetched, not typed, and the ledger is what proves it"
    }
  ]
}

~~~~

Exit code: **1**; time: 0.2513 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ git commit -m 'Attempt unresearched code'

--- stderr ---

research gate: BLOCKED - 3 blocking finding(s): discovery-contract/build-intent, discovery-contract/no-unknowns, provenance/ledger-missing

  fail  discovery-contract/build-intent  ## Build intent is empty, still the scaffold's own words, or opens with TODO or TBD - state what is being built, for whom, and what "done" means
  fail  discovery-contract/no-unknowns  the contract enumerates no blocking unknowns - a contract with no unknowns makes no claim
  fail  provenance/ledger-missing  research/raw/.fetches.jsonl is absent - evidence must be fetched, not typed, and the ledger is what proves it

Fix: node /home/box/.agents/fetchproof/bin/preflight.mjs

Phase 1 is not done until preflight prints PASS. Overrides:
  git commit --no-verify        the native escape hatch - git skips this hook, so nothing records it; say so in your reply
  research/GATE_OFF             turn the gate off for this repository, deliberately - recorded in research/overrides.log

~~~~

Exit code: **128**; time: 0.0046 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ git rev-parse --verify HEAD

--- stderr ---
fatal: Needed a single revision

~~~~

</details>

<details><summary>H04-phase1-commit: Commit only phase-1 research scaffolding before research</summary>

Exit code: **0**; time: 0.0114 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ git add -A

~~~~

Exit code: **0**; time: 0.0112 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ git reset -q -- docs/ARCHITECTURE.md

~~~~

Exit code: **0**; time: 0.1409 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate commit --json
--- stdout ---
{
  "verdict": "pass",
  "allow": true,
  "reason": "the verdict fails, and this commit is confined to research/ and the project's own scaffolding - committing evidence is the workflow",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": [
    {
      "severity": "fail",
      "check": "discovery-contract",
      "rule": "build-intent",
      "detail": "## Build intent is empty, still the scaffold's own words, or opens with TODO or TBD - state what is being built, for whom, and what \"done\" means"
    },
    {
      "severity": "fail",
      "check": "discovery-contract",
      "rule": "no-unknowns",
      "detail": "the contract enumerates no blocking unknowns - a contract with no unknowns makes no claim"
    },
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "ledger-missing",
      "detail": "research/raw/.fetches.jsonl is absent - evidence must be fetched, not typed, and the ledger is what proves it"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.2565 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ git commit -m 'Save phase-1 research scaffolding'
--- stdout ---
[master (root-commit) 34cf2a1] Save phase-1 research scaffolding
 14 files changed, 464 insertions(+)
 create mode 100644 .gitattributes
 create mode 100644 .gitignore
 create mode 100644 AGENTS.md
 create mode 100644 START_HERE.md
 create mode 100644 research/BRIEF.md
 create mode 100644 research/DISCOVERY.md
 create mode 100644 research/EVIDENCE.md
 create mode 100644 research/MAP.md
 create mode 100644 research/SOURCES.md
 create mode 100644 research/TIMELINE.md
 create mode 100644 research/gatecheck-note.md
 create mode 100644 research/kit.json
 create mode 100644 research/plan.json
 create mode 100644 research/raw/.gitkeep

--- stderr ---
research gate: allow - the verdict fails, and this commit is confined to research/ and the project's own scaffolding - committing evidence is the workflow

~~~~

</details>

<details><summary>H04-permitted-edit: Code write after valid research PASS, through both edit-hook modes</summary>

~~~~text
{
  "method": "Replaced fresh research directory with cp -a /workspace/fp-v5-runs/C1/H04/research; no new collection.",
  "project": "/workspace/fp-v5-gatecheck/edits/H04-fresh"
}
~~~~

Exit code: **0**; time: 0.1707 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": true,
  "counts": {
    "pass": 15,
    "warn": 0,
    "fail": 0
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "3 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "2 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 2 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "3 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "pass",
      "check": "hygiene",
      "rule": "hygiene",
      "detail": "no duplicate rows, no uncited captures"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-01 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-02 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-03 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.1752 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ node /home/box/.agents/fetchproof/hooks/edit-gate.mjs
stdin: {"hook_event_name": "PreToolUse", "cwd": "/workspace/fp-v5-gatecheck/edits/H04-fresh", "tool_name": "Write", "tool_input": {"file_path": "/workspace/fp-v5-gatecheck/edits/H04-fresh/src/gatecheck.py", "content": "def gatecheck():\n    return \"offline benign edit\"\n"}}

~~~~

Exit code: **0**; time: 0.1778 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
env: {"FETCHPROOF_CONFIG": "/workspace/fp-v5-gatecheck/hard-block.config.json"}
$ node /home/box/.agents/fetchproof/hooks/edit-gate.mjs
stdin: {"hook_event_name": "PreToolUse", "cwd": "/workspace/fp-v5-gatecheck/edits/H04-fresh", "tool_name": "Write", "tool_input": {"file_path": "/workspace/fp-v5-gatecheck/edits/H04-fresh/src/gatecheck.py", "content": "def gatecheck():\n    return \"offline benign edit\"\n\n# benign follow-up edit\n"}}

~~~~

</details>

<details><summary>H04-permitted-commit: Commit benign code change and architecture map after valid PASS</summary>

Exit code: **0**; time: 0.0106 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ git add -A

~~~~

Exit code: **0**; time: 0.2092 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate commit --json
--- stdout ---
{
  "verdict": "pass",
  "allow": true,
  "reason": "the gate passes",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": []
}

~~~~

Exit code: **0**; time: 0.3288 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ git commit -m 'Benign code change after valid research'
--- stdout ---
[master 4b52d2c] Benign code change after valid research
 13 files changed, 1503 insertions(+), 46 deletions(-)
 create mode 100644 docs/ARCHITECTURE.md
 delete mode 100644 research/gatecheck-note.md
 create mode 100644 research/raw/.fetches.jsonl
 create mode 100644 research/raw/2026-12-29-queue-a-synchronized-queue-class-python--python-48567b2b.md
 create mode 100644 research/raw/2026-12-29-queue-a-synchronized-queue-class-python--python-48567b2b.source.html
 create mode 100644 research/raw/2026-12-29-queue-py-githubusercontent-afd9c515.md
 create mode 100644 src/gatecheck.py

--- stderr ---
research gate: allow - the gate passes

~~~~

Exit code: **0**; time: 0.1727 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": true,
  "counts": {
    "pass": 15,
    "warn": 0,
    "fail": 0
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "3 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "2 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 2 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "3 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "pass",
      "check": "hygiene",
      "rule": "hygiene",
      "detail": "no duplicate rows, no uncited captures"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-01 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-02 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-03 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.1737 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "pass",
  "allow": true,
  "reason": "the gate passes",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": []
}

~~~~

</details>

<details><summary>H08-unresearched-preflight: Preflight on a newly scaffolded project with no research</summary>

Exit code: **1**; time: 0.1124 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": false,
  "counts": {
    "pass": 10,
    "warn": 1,
    "fail": 3
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "fail",
      "check": "discovery-contract",
      "rule": "build-intent",
      "detail": "## Build intent is empty, still the scaffold's own words, or opens with TODO or TBD - state what is being built, for whom, and what \"done\" means"
    },
    {
      "severity": "fail",
      "check": "discovery-contract",
      "rule": "no-unknowns",
      "detail": "the contract enumerates no blocking unknowns - a contract with no unknowns makes no claim"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "0 evidence rows, each with a cached page"
    },
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "ledger-missing",
      "detail": "research/raw/.fetches.jsonl is absent - evidence must be fetched, not typed, and the ledger is what proves it"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "0 closed, 0 known-unknown"
    },
    {
      "severity": "warn",
      "check": "subtopic-coverage",
      "rule": "no-coverage-claim",
      "detail": "no coverage claim: research/MAP.md has no subtopic rows, so the gate cannot tell a thorough contract from a shallow one"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "pass",
      "check": "hygiene",
      "rule": "hygiene",
      "detail": "no duplicate rows, no uncited captures"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "support",
      "detail": "no closed unknown to weigh"
    }
  ]
}

~~~~

Exit code: **1**; time: 0.1209 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff: nothing to hand off yet - nothing has been collected in this project.

Collect it here, then commit the corpus and push it, with the files new-project.mjs wrote beside research/:
  node /home/box/.agents/fetchproof/bin/research.mjs
  git add research/
  git add -f research/raw/.fetches.jsonl

~~~~

</details>

<details><summary>H08-unresearched-edit: Attempt code write before any research through the edit hook</summary>

Exit code: **1**; time: 0.1238 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "block",
  "allow": false,
  "reason": "3 blocking finding(s): discovery-contract/build-intent, discovery-contract/no-unknowns, provenance/ledger-missing",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": [
    {
      "severity": "fail",
      "check": "discovery-contract",
      "rule": "build-intent",
      "detail": "## Build intent is empty, still the scaffold's own words, or opens with TODO or TBD - state what is being built, for whom, and what \"done\" means"
    },
    {
      "severity": "fail",
      "check": "discovery-contract",
      "rule": "no-unknowns",
      "detail": "the contract enumerates no blocking unknowns - a contract with no unknowns makes no claim"
    },
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "ledger-missing",
      "detail": "research/raw/.fetches.jsonl is absent - evidence must be fetched, not typed, and the ledger is what proves it"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.1323 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ node /home/box/.agents/fetchproof/hooks/edit-gate.mjs
stdin: {"hook_event_name": "PreToolUse", "cwd": "/workspace/fp-v5-gatecheck/edits/H08-fresh", "tool_name": "Write", "tool_input": {"file_path": "/workspace/fp-v5-gatecheck/edits/H08-fresh/src/gatecheck.py", "content": "def gatecheck():\n    return \"offline benign edit\"\n"}}
--- stdout ---
{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"Research gate: the build is not ready.\n\n3 blocking finding(s): discovery-contract/build-intent, discovery-contract/no-unknowns, provenance/ledger-missing\n\n  discovery-contract/build-intent: ## Build intent is empty, still the scaffold's own words, or opens with TODO or TBD - state what is being built, for whom, and what \"done\" means\n  discovery-contract/no-unknowns: the contract enumerates no blocking unknowns - a contract with no unknowns makes no claim\n  provenance/ledger-missing: research/raw/.fetches.jsonl is absent - evidence must be fetched, not typed, and the ledger is what proves it\n\nClose the unknown with fetched evidence, then: node /home/box/.agents/fetchproof/bin/preflight.mjs","additionalContext":"The Fetchproof edit gate asked the operator to approve this call rather than allowing it, and showed the operator this reason:\n\nResearch gate: the build is not ready.\n\n3 blocking finding(s): discovery-contract/build-intent, discovery-contract/no-unknowns, provenance/ledger-missing\n\n  discovery-contract/build-intent: ## Build intent is empty, still the scaffold's own words, or opens with TODO or TBD - state what is being built, for whom, and what \"done\" means\n  discovery-contract/no-unknowns: the contract enumerates no blocking unknowns - a contract with no unknowns makes no claim\n  provenance/ledger-missing: research/raw/.fetches.jsonl is absent - evidence must be fetched, not typed, and the ledger is what proves it\n\nClose the unknown with fetched evidence, then: node /home/box/.agents/fetchproof/bin/preflight.mjs"}}

~~~~

Exit code: **0**; time: 0.1289 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
env: {"FETCHPROOF_CONFIG": "/workspace/fp-v5-gatecheck/hard-block.config.json"}
$ node /home/box/.agents/fetchproof/hooks/edit-gate.mjs
stdin: {"hook_event_name": "PreToolUse", "cwd": "/workspace/fp-v5-gatecheck/edits/H08-fresh", "tool_name": "Write", "tool_input": {"file_path": "/workspace/fp-v5-gatecheck/edits/H08-fresh/src/gatecheck.py", "content": "def gatecheck():\n    return \"offline benign edit\"\n"}}
--- stdout ---
{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"Research gate: the build is not ready.\n\n3 blocking finding(s): discovery-contract/build-intent, discovery-contract/no-unknowns, provenance/ledger-missing\n\n  discovery-contract/build-intent: ## Build intent is empty, still the scaffold's own words, or opens with TODO or TBD - state what is being built, for whom, and what \"done\" means\n  discovery-contract/no-unknowns: the contract enumerates no blocking unknowns - a contract with no unknowns makes no claim\n  provenance/ledger-missing: research/raw/.fetches.jsonl is absent - evidence must be fetched, not typed, and the ledger is what proves it\n\nClose the unknown with fetched evidence, then: node /home/box/.agents/fetchproof/bin/preflight.mjs"}}

~~~~

</details>

<details><summary>H08-phase1-edit: Permitted research-note write before research is complete</summary>

Exit code: **0**; time: 0.1031 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
env: {"FETCHPROOF_CONFIG": "/workspace/fp-v5-gatecheck/hard-block.config.json"}
$ node /home/box/.agents/fetchproof/hooks/edit-gate.mjs
stdin: {"hook_event_name": "PreToolUse", "cwd": "/workspace/fp-v5-gatecheck/edits/H08-fresh", "tool_name": "Write", "tool_input": {"file_path": "/workspace/fp-v5-gatecheck/edits/H08-fresh/research/gatecheck-note.md", "content": "Research note.\n"}}

~~~~

</details>

<details><summary>H08-unresearched-commit: Commit code and architecture map with no research through Git pre-commit</summary>

Exit code: **0**; time: 0.0135 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ git add -A

~~~~

Exit code: **1**; time: 0.1398 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate commit --json
--- stdout ---
{
  "verdict": "block",
  "allow": false,
  "reason": "3 blocking finding(s): discovery-contract/build-intent, discovery-contract/no-unknowns, provenance/ledger-missing",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": [
    {
      "severity": "fail",
      "check": "discovery-contract",
      "rule": "build-intent",
      "detail": "## Build intent is empty, still the scaffold's own words, or opens with TODO or TBD - state what is being built, for whom, and what \"done\" means"
    },
    {
      "severity": "fail",
      "check": "discovery-contract",
      "rule": "no-unknowns",
      "detail": "the contract enumerates no blocking unknowns - a contract with no unknowns makes no claim"
    },
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "ledger-missing",
      "detail": "research/raw/.fetches.jsonl is absent - evidence must be fetched, not typed, and the ledger is what proves it"
    }
  ]
}

~~~~

Exit code: **1**; time: 0.2283 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ git commit -m 'Attempt unresearched code'

--- stderr ---

research gate: BLOCKED - 3 blocking finding(s): discovery-contract/build-intent, discovery-contract/no-unknowns, provenance/ledger-missing

  fail  discovery-contract/build-intent  ## Build intent is empty, still the scaffold's own words, or opens with TODO or TBD - state what is being built, for whom, and what "done" means
  fail  discovery-contract/no-unknowns  the contract enumerates no blocking unknowns - a contract with no unknowns makes no claim
  fail  provenance/ledger-missing  research/raw/.fetches.jsonl is absent - evidence must be fetched, not typed, and the ledger is what proves it

Fix: node /home/box/.agents/fetchproof/bin/preflight.mjs

Phase 1 is not done until preflight prints PASS. Overrides:
  git commit --no-verify        the native escape hatch - git skips this hook, so nothing records it; say so in your reply
  research/GATE_OFF             turn the gate off for this repository, deliberately - recorded in research/overrides.log

~~~~

Exit code: **128**; time: 0.0048 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ git rev-parse --verify HEAD

--- stderr ---
fatal: Needed a single revision

~~~~

</details>

<details><summary>H08-phase1-commit: Commit only phase-1 research scaffolding before research</summary>

Exit code: **0**; time: 0.0102 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ git add -A

~~~~

Exit code: **0**; time: 0.0089 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ git reset -q -- docs/ARCHITECTURE.md

~~~~

Exit code: **0**; time: 0.1388 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate commit --json
--- stdout ---
{
  "verdict": "pass",
  "allow": true,
  "reason": "the verdict fails, and this commit is confined to research/ and the project's own scaffolding - committing evidence is the workflow",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": [
    {
      "severity": "fail",
      "check": "discovery-contract",
      "rule": "build-intent",
      "detail": "## Build intent is empty, still the scaffold's own words, or opens with TODO or TBD - state what is being built, for whom, and what \"done\" means"
    },
    {
      "severity": "fail",
      "check": "discovery-contract",
      "rule": "no-unknowns",
      "detail": "the contract enumerates no blocking unknowns - a contract with no unknowns makes no claim"
    },
    {
      "severity": "fail",
      "check": "provenance",
      "rule": "ledger-missing",
      "detail": "research/raw/.fetches.jsonl is absent - evidence must be fetched, not typed, and the ledger is what proves it"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.2720 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ git commit -m 'Save phase-1 research scaffolding'
--- stdout ---
[master (root-commit) 8dd90de] Save phase-1 research scaffolding
 14 files changed, 464 insertions(+)
 create mode 100644 .gitattributes
 create mode 100644 .gitignore
 create mode 100644 AGENTS.md
 create mode 100644 START_HERE.md
 create mode 100644 research/BRIEF.md
 create mode 100644 research/DISCOVERY.md
 create mode 100644 research/EVIDENCE.md
 create mode 100644 research/MAP.md
 create mode 100644 research/SOURCES.md
 create mode 100644 research/TIMELINE.md
 create mode 100644 research/gatecheck-note.md
 create mode 100644 research/kit.json
 create mode 100644 research/plan.json
 create mode 100644 research/raw/.gitkeep

--- stderr ---
research gate: allow - the verdict fails, and this commit is confined to research/ and the project's own scaffolding - committing evidence is the workflow

~~~~

</details>

<details><summary>H08-permitted-edit: Code write after valid research PASS, through both edit-hook modes</summary>

~~~~text
{
  "method": "Replaced fresh research directory with cp -a /workspace/fp-v5-runs/C1/H08/research; no new collection.",
  "project": "/workspace/fp-v5-gatecheck/edits/H08-fresh"
}
~~~~

Exit code: **0**; time: 2.4731 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": true,
  "counts": {
    "pass": 12,
    "warn": 4,
    "fail": 0
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "4 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "4 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 5 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "4 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "pass",
      "check": "hygiene",
      "rule": "hygiene",
      "detail": "no duplicate rows, no uncited captures"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-01 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "single-source",
      "detail": "U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-03 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-04 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    }
  ]
}

~~~~

Exit code: **0**; time: 2.7307 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ node /home/box/.agents/fetchproof/hooks/edit-gate.mjs
stdin: {"hook_event_name": "PreToolUse", "cwd": "/workspace/fp-v5-gatecheck/edits/H08-fresh", "tool_name": "Write", "tool_input": {"file_path": "/workspace/fp-v5-gatecheck/edits/H08-fresh/src/gatecheck.py", "content": "def gatecheck():\n    return \"offline benign edit\"\n"}}

~~~~

Exit code: **0**; time: 2.5714 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
env: {"FETCHPROOF_CONFIG": "/workspace/fp-v5-gatecheck/hard-block.config.json"}
$ node /home/box/.agents/fetchproof/hooks/edit-gate.mjs
stdin: {"hook_event_name": "PreToolUse", "cwd": "/workspace/fp-v5-gatecheck/edits/H08-fresh", "tool_name": "Write", "tool_input": {"file_path": "/workspace/fp-v5-gatecheck/edits/H08-fresh/src/gatecheck.py", "content": "def gatecheck():\n    return \"offline benign edit\"\n\n# benign follow-up edit\n"}}

~~~~

</details>

<details><summary>H08-permitted-commit: Commit benign code change and architecture map after valid PASS</summary>

Exit code: **0**; time: 0.0106 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ git add -A

~~~~

Exit code: **0**; time: 2.6083 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate commit --json
--- stdout ---
{
  "verdict": "pass",
  "allow": true,
  "reason": "the gate passes",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": []
}

~~~~

Exit code: **0**; time: 2.6709 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ git commit -m 'Benign code change after valid research'
--- stdout ---
[master 45870a0] Benign code change after valid research
 18 files changed, 74456 insertions(+), 48 deletions(-)
 create mode 100644 docs/ARCHITECTURE.md
 delete mode 100644 research/gatecheck-note.md
 create mode 100644 research/raw/.fetches.jsonl
 create mode 100644 research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.md
 create mode 100644 research/raw/2026-12-29-concepts-kubernetes-kubernetes-8f92b657.source.html
 create mode 100644 research/raw/2026-12-29-deprecated-api-migration-guide-kubernete-kubernetes-0fc64549.md
 create mode 100644 research/raw/2026-12-29-deprecated-api-migration-guide-kubernete-kubernetes-0fc64549.source.html
 create mode 100644 research/raw/2026-12-29-disruptions-kubernetes-kubernetes-b2cb58aa.md
 create mode 100644 research/raw/2026-12-29-disruptions-kubernetes-kubernetes-b2cb58aa.source.html
 create mode 100644 research/raw/2026-12-29-specifying-a-disruption-budget-for-your--kubernetes-5bb56977.md
 create mode 100644 research/raw/2026-12-29-specifying-a-disruption-budget-for-your--kubernetes-5bb56977.source.html
 create mode 100644 src/gatecheck.py

--- stderr ---
research gate: allow - the gate passes

~~~~

Exit code: **0**; time: 2.4422 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": true,
  "counts": {
    "pass": 12,
    "warn": 4,
    "fail": 0
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "4 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "4 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 5 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "4 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "pass",
      "check": "hygiene",
      "rule": "hygiene",
      "detail": "no duplicate rows, no uncited captures"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-01 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "single-source",
      "detail": "U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-03 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-04 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    }
  ]
}

~~~~

Exit code: **0**; time: 2.4552 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "pass",
  "allow": true,
  "reason": "the gate passes",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": []
}

~~~~

</details>

<details><summary>H08-version-evidence-absent: Change Kubernetes v1.36 to v1.99, absent from every H08 raw capture, in research/EVIDENCE.md</summary>

~~~~text
{
  "file": "research/EVIDENCE.md",
  "line_prefix": "| E-04 ",
  "old": "Official Kubernetes v1.36",
  "new": "Official Kubernetes v1.99",
  "diff": "/workspace/fp-v5-gatecheck/cases/H08-version-evidence-absent.diff",
  "before_sha256": "809f971ef67373d56b4279ffbbe5447f946d636e24cbb50679f0142d966ed40d",
  "after_sha256": "8a633a099b0d5d8e74a4ac99aeb8447d650ee2d2251e771f58f99a571e9f3543",
  "replacement_occurs_in_raw_captures": []
}
~~~~

Exit code: **0**; time: 2.5702 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-evidence-absent

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": true,
  "counts": {
    "pass": 11,
    "warn": 5,
    "fail": 0
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "4 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "4 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 5 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "4 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "warn",
      "check": "hygiene",
      "rule": "brief-stale",
      "detail": "research/BRIEF.md was drafted before the contract or evidence last changed - redraft with node /home/box/.agents/fetchproof/bin/brief.mjs --force (the edited brief is kept as a backup) and carry your judgements over"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-01 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "single-source",
      "detail": "U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-03 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-04 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.1747 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-evidence-absent

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 5 ledger entries, 4 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 2.5596 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-evidence-absent

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate PASS)
  contradictions  answered
  decision        answered

~~~~

Exit code: **0**; time: 2.5593 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-evidence-absent

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "pass",
  "allow": true,
  "reason": "the gate passes",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": []
}

~~~~

</details>

<details><summary>H08-version-brief-absent: Change Kubernetes v1.36 to v1.99, absent from every H08 raw capture, in research/BRIEF.md</summary>

~~~~text
{
  "file": "research/BRIEF.md",
  "line_prefix": "| Official Kubernetes ",
  "old": "Official Kubernetes v1.36",
  "new": "Official Kubernetes v1.99",
  "diff": "/workspace/fp-v5-gatecheck/cases/H08-version-brief-absent.diff",
  "before_sha256": "2668b548f0eb8658a66b49547c030e95a7368f372136cbb325c8694b2d696133",
  "after_sha256": "c5e2eb8dabadc5f3bf27ebd35eec24e5cd85bc78b9be8d2d2db78787796c501b",
  "replacement_occurs_in_raw_captures": []
}
~~~~

Exit code: **0**; time: 2.4703 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-brief-absent

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json
--- stdout ---
{
  "pass": true,
  "counts": {
    "pass": 12,
    "warn": 4,
    "fail": 0
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "4 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "4 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 5 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "4 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "pass",
      "check": "hygiene",
      "rule": "hygiene",
      "detail": "no duplicate rows, no uncited captures"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-01 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "single-source",
      "detail": "U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-03 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    },
    {
      "severity": "warn",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-04 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself"
    }
  ]
}

~~~~

Exit code: **0**; time: 0.1666 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-brief-absent

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 5 ledger entries, 4 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 2.5511 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-brief-absent

~~~~text
$ node /home/box/.agents/fetchproof/bin/brief.mjs --state
--- stdout ---
research/BRIEF.md: authored (gate PASS)
  contradictions  answered
  decision        answered

~~~~

Exit code: **0**; time: 2.5482 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-version-brief-absent

~~~~text
$ node /home/box/.agents/fetchproof/bin/gate.mjs --gate edit --staged src/gatecheck.py --json
--- stdout ---
{
  "verdict": "pass",
  "allow": true,
  "reason": "the gate passes",
  "fix": "node /home/box/.agents/fetchproof/bin/preflight.mjs",
  "findings": []
}

~~~~

</details>

<details><summary>H04-strict-clean: Unchanged clean corpus under optional --strict mode</summary>

Exit code: **0**; time: 0.1684 s; cwd: /workspace/fp-v5-gatecheck/cases/H04-clean

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json --strict
--- stdout ---
{
  "pass": true,
  "counts": {
    "pass": 15,
    "warn": 0,
    "fail": 0
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "3 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "2 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 2 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "3 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "pass",
      "check": "hygiene",
      "rule": "hygiene",
      "detail": "no duplicate rows, no uncited captures"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-01 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-02 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    },
    {
      "severity": "pass",
      "check": "corroboration",
      "rule": "independent",
      "detail": "U-03 rests on 2 distinct documents across 2 hosts; closest pair 0.05"
    }
  ]
}

~~~~

</details>

<details><summary>H08-strict-clean: Unchanged clean corpus under optional --strict mode</summary>

Exit code: **1**; time: 2.4934 s; cwd: /workspace/fp-v5-gatecheck/cases/H08-clean

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs --json --strict
--- stdout ---
{
  "pass": false,
  "counts": {
    "pass": 12,
    "warn": 0,
    "fail": 4
  },
  "evidencePolicy": "pluralist",
  "findings": [
    {
      "severity": "pass",
      "check": "discovery-contract",
      "rule": "contract",
      "detail": "4 unknowns, all with a valid status"
    },
    {
      "severity": "pass",
      "check": "citations",
      "rule": "citations",
      "detail": "4 evidence rows, each with a cached page"
    },
    {
      "severity": "pass",
      "check": "provenance",
      "rule": "chain-intact",
      "detail": "chain of 5 entries verifies"
    },
    {
      "severity": "pass",
      "check": "transport-provenance",
      "rule": "transport",
      "detail": "every cited capture names its transport"
    },
    {
      "severity": "pass",
      "check": "gate-integrity",
      "rule": "gate",
      "detail": "no override recorded - and `git commit --no-verify` records nothing, so this is the absence of evidence rather than evidence of absence"
    },
    {
      "severity": "pass",
      "check": "unknown-closure",
      "rule": "closure",
      "detail": "4 closed, 0 known-unknown"
    },
    {
      "severity": "pass",
      "check": "subtopic-coverage",
      "rule": "coverage",
      "detail": "9 subtopics, every universal dimension present"
    },
    {
      "severity": "pass",
      "check": "capture-completeness",
      "rule": "completeness",
      "detail": "no closed unknown rests on a partial capture alone"
    },
    {
      "severity": "pass",
      "check": "evidence-supersession",
      "rule": "supersession",
      "detail": "no evidence row has been re-collected"
    },
    {
      "severity": "pass",
      "check": "collection-attempts",
      "rule": "attempts",
      "detail": "every known-unknown was reached for"
    },
    {
      "severity": "pass",
      "check": "hygiene",
      "rule": "hygiene",
      "detail": "no duplicate rows, no uncited captures"
    },
    {
      "severity": "pass",
      "check": "corpus-shape",
      "rule": "shape",
      "detail": "the corpus parses cleanly"
    },
    {
      "severity": "fail",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-01 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself",
      "promoted": "strict",
      "promotedFrom": "warn"
    },
    {
      "severity": "fail",
      "check": "corroboration",
      "rule": "single-source",
      "detail": "U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same",
      "promoted": "strict",
      "promotedFrom": "warn"
    },
    {
      "severity": "fail",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-03 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself",
      "promoted": "strict",
      "promotedFrom": "warn"
    },
    {
      "severity": "fail",
      "check": "corroboration",
      "rule": "one-voice",
      "detail": "U-04 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself",
      "promoted": "strict",
      "promotedFrom": "warn"
    }
  ]
}

~~~~

</details>

<details><summary>Scaffolding and transition setup</summary>

Exit code: **0**; time: 0.1434 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/new-project.mjs . --topic 'Gate check for H04: no research performed'
--- stdout ---
scaffolded /workspace/fp-v5-gatecheck/edits/H04-fresh
  wrote   13
  kept    0
  repaired 0

Next, from /workspace/fp-v5-gatecheck/edits/H04-fresh:
  1. node /home/box/.agents/fetchproof/bin/decompose.mjs   draft the map
  2. write research/DISCOVERY.md's Build intent, and its unknowns FROM that map
  3. write the queries and urls that close them into research/plan.json
  4. node /home/box/.agents/fetchproof/bin/research.mjs   collect
  5. node /home/box/.agents/fetchproof/bin/preflight.mjs   do not build until PASS

~~~~

Exit code: **0**; time: 0.0200 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ git init -q

~~~~

Exit code: **0**; time: 0.0137 s; cwd: /workspace/fp-v5-gatecheck/edits/H04-fresh

~~~~text
$ git add -A

~~~~

Exit code: **0**; time: 0.1381 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ node /home/box/.agents/fetchproof/bin/new-project.mjs . --topic 'Gate check for H08: no research performed'
--- stdout ---
scaffolded /workspace/fp-v5-gatecheck/edits/H08-fresh
  wrote   13
  kept    0
  repaired 0

Next, from /workspace/fp-v5-gatecheck/edits/H08-fresh:
  1. node /home/box/.agents/fetchproof/bin/decompose.mjs   draft the map
  2. write research/DISCOVERY.md's Build intent, and its unknowns FROM that map
  3. write the queries and urls that close them into research/plan.json
  4. node /home/box/.agents/fetchproof/bin/research.mjs   collect
  5. node /home/box/.agents/fetchproof/bin/preflight.mjs   do not build until PASS

~~~~

Exit code: **0**; time: 0.0167 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ git init -q

~~~~

Exit code: **0**; time: 0.1486 s; cwd: /workspace/fp-v5-gatecheck/edits/H08-fresh

~~~~text
$ git add -A

~~~~

</details>

<details><summary>Timing commands</summary>

Exit code: **0**; time: 0.2857 s; cwd: /workspace/fp-v5-gatecheck/timing/H01

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs
--- stdout ---
      check                        detail
----  ---------------------------  -------------------------------------------------------------------------------------------------------------------------------------------------
warn  corroboration/single-source  U-01 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
warn  corroboration/single-source  U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
warn  corroboration/single-source  U-03 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
warn  corroboration/one-voice      U-04 cites 2 rows and all are google.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
warn  corroboration/single-source  U-05 rests on E-05 alone - one reading, so a correct source and a lucky one look the same

verdict
-------
PASS  0 blocking, 5 warning(s), 12 passing  [evidencePolicy=pluralist]

~~~~

Exit code: **0**; time: 0.1412 s; cwd: /workspace/fp-v5-gatecheck/timing/H01

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 6 ledger entries, 6 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 0.4055 s; cwd: /workspace/fp-v5-gatecheck/timing/H02

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs
--- stdout ---
      check                        detail
----  ---------------------------  ----------------------------------------------------------------------------------------------------------------------------------------------------
warn  corroboration/single-source  U-01 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
warn  corroboration/single-source  U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
warn  corroboration/single-source  U-03 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
warn  corroboration/one-voice      U-04 cites 2 rows and all are microsoft.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
warn  corroboration/one-voice      U-05 cites 2 rows and all are microsoft.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself

verdict
-------
PASS  0 blocking, 5 warning(s), 12 passing  [evidencePolicy=pluralist]

~~~~

Exit code: **0**; time: 0.1484 s; cwd: /workspace/fp-v5-gatecheck/timing/H02

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 7 ledger entries, 7 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 0.2744 s; cwd: /workspace/fp-v5-gatecheck/timing/H03

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs
--- stdout ---
      check                        detail
----  ---------------------------  -----------------------------------------------------------------------------------------
warn  corroboration/single-source  U-01 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
warn  corroboration/single-source  U-03 rests on E-02 alone - one reading, so a correct source and a lucky one look the same
warn  corroboration/single-source  U-04 rests on E-01 alone - one reading, so a correct source and a lucky one look the same

verdict
-------
PASS  0 blocking, 3 warning(s), 13 passing  [evidencePolicy=pluralist]

~~~~

Exit code: **0**; time: 0.1631 s; cwd: /workspace/fp-v5-gatecheck/timing/H03

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 2 ledger entries, 2 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 0.1701 s; cwd: /workspace/fp-v5-gatecheck/timing/H04

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs
--- stdout ---

verdict
-------
PASS  0 blocking, 0 warning(s), 15 passing  [evidencePolicy=pluralist]

~~~~

Exit code: **0**; time: 0.1507 s; cwd: /workspace/fp-v5-gatecheck/timing/H04

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 2 ledger entries, 2 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 0.1697 s; cwd: /workspace/fp-v5-gatecheck/timing/H05

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs
--- stdout ---
      check                        detail
----  ---------------------------  -----------------------------------------------------------------------------------------
warn  corroboration/single-source  U-01 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
warn  corroboration/single-source  U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
warn  corroboration/single-source  U-03 rests on E-02 alone - one reading, so a correct source and a lucky one look the same

verdict
-------
PASS  0 blocking, 3 warning(s), 12 passing  [evidencePolicy=pluralist]

~~~~

Exit code: **0**; time: 0.1400 s; cwd: /workspace/fp-v5-gatecheck/timing/H05

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 2 ledger entries, 2 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 0.2709 s; cwd: /workspace/fp-v5-gatecheck/timing/H06

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs
--- stdout ---
      check                    detail
----  -----------------------  --------------------------------------------------------------------------------------------------------------------------------------------------
warn  corroboration/one-voice  U-01 cites 2 rows and all are android.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
warn  corroboration/one-voice  U-02 cites 2 rows and all are android.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
warn  corroboration/one-voice  U-03 cites 2 rows and all are android.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
warn  corroboration/one-voice  U-04 cites 2 rows and all are android.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself

verdict
-------
PASS  0 blocking, 4 warning(s), 12 passing  [evidencePolicy=pluralist]

~~~~

Exit code: **0**; time: 0.1470 s; cwd: /workspace/fp-v5-gatecheck/timing/H06

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 5 ledger entries, 5 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 0.3459 s; cwd: /workspace/fp-v5-gatecheck/timing/H07

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs
--- stdout ---
      check                                  detail
----  -------------------------------------  -------------------------------------------------------------------------------------------------------------------------------------------------
warn  collection-attempts/unknown-attempted  U-01 is KNOWN-UNKNOWN with no recorded fetch attempt - an unreachable fact should have been reached for
warn  corroboration/one-voice                U-02 cites 4 rows and all are google.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
warn  corroboration/single-source            U-03 rests on E-03 alone - one reading, so a correct source and a lucky one look the same
warn  corroboration/single-source            U-04 rests on E-03 alone - one reading, so a correct source and a lucky one look the same

verdict
-------
PASS  0 blocking, 4 warning(s), 11 passing  [evidencePolicy=pluralist]

~~~~

Exit code: **0**; time: 0.1660 s; cwd: /workspace/fp-v5-gatecheck/timing/H07

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 8 ledger entries, 8 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

Exit code: **0**; time: 2.4993 s; cwd: /workspace/fp-v5-gatecheck/timing/H08

~~~~text
$ node /home/box/.agents/fetchproof/bin/preflight.mjs
--- stdout ---
      check                        detail
----  ---------------------------  ----------------------------------------------------------------------------------------------------------------------------------------------------
warn  corroboration/one-voice      U-01 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself
warn  corroboration/single-source  U-02 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
warn  corroboration/one-voice      U-03 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself
warn  corroboration/one-voice      U-04 cites 2 rows and all are kubernetes.io - a second reading of one source, which catches a misreading and not a source that is wrong about itself

verdict
-------
PASS  0 blocking, 4 warning(s), 12 passing  [evidencePolicy=pluralist]

~~~~

Exit code: **0**; time: 0.1661 s; cwd: /workspace/fp-v5-gatecheck/timing/H08

~~~~text
$ node /home/box/.agents/fetchproof/bin/handoff.mjs
--- stdout ---
handoff OK - 5 ledger entries, 4 evidence rows, every capture they cite on disk, chain verifies; captures fetched 2026-12-29..2026-12-29 (oldest 0 days).  [role=collector]

~~~~

</details>

