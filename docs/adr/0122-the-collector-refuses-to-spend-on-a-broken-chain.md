# ADR-0122 — The collector refuses to spend on a broken chain

- **Date:** 2026-10-02
- **Status:** accepted
- **Area:** `lib/provenance.mjs` (`assertAppendable`, `chainProblems`), `lib/research-run.mjs`
  (the refusal before the first fetch), `lib/core.mjs` (`NAMED_RUN_REFUSALS`)
- **Refines:** the F12 residual rule, "never append onto a damaged chain"
- **Lifts the freeze (ADR-0117)** for one item: the `LEDGER_CHAIN_BROKEN` refusal.

## Context

`appendFetch` has refused to write onto a ledger it could not record into since the F12
residual: an unparsed line (`LEDGER_DAMAGED`) or a torn last line (`LEDGER_TORN_TAIL`) is
named with its repair before any entry is added, on the rule stated beside it: *never spend
before establishing that the result can be recorded*.

That rule had a hole the width of the chain itself. A ledger whose every line parses but
whose hashes no longer link - an entry edited after the fact, a line dropped, a `prev` that
points nowhere - passed both checks, so the collector fetched, paid, and appended `seq 4`
onto the break. `handoff` then refused the whole corpus as `handoff-chain-broken`, and
`preflight` failed `chain-intact`: the new fetch was as unusable as the old entries, and it
had cost credits. The arena break-test reproduced it twice (PR #198, F-1-2, 2026-10-02:
append at exit 0, then `handoff-chain-broken` at exit 1).

The refusals also ran at the record, after the first fetch: the F12 test pins "the adapter
ran once". The vendor-CLI and search-provider refusals in `runResearch` run earlier, "before
anything is spent", and that is where a ledger refusal belongs too.

## Decision

- `assertAppendable(root)` is the one function that establishes a ledger can be appended to:
  unparsed lines, a torn tail, and now **a broken chain** - `seq`, `prev` and `entrySha256`
  over the parsed entries, through `chainProblems`, which `verifyLedger` shares. A broken
  chain throws `LEDGER_CHAIN_BROKEN`, naming the first break by line and rule, how many
  more there are, and the remedy.
- `appendFetch` asks it under the lock, as before. `runResearch` asks it **before the first
  fetch**, beside the vendor-CLI and search-provider refusals, in a dry run too: a preview
  that says "this will collect" onto a chain that cannot record it is worse than no preview.
- The remedy is not a repair. The chain is tamper-evidence, and a kit that rewrote hashes to
  make a broken chain verify would be forging the evidence it exists to protect. The
  operator restores the ledger that verified (`git checkout -- research/raw/.fetches.jsonl`)
  or starts the corpus again.
- `LEDGER_CHAIN_BROKEN` joins `NAMED_RUN_REFUSALS`, so `research.mjs` prints it as a
  sentence with exit 2, as it prints the other three.

## Alternatives rejected

- **Leave it to handoff and preflight.** They refuse the corpus after the credits are spent;
  the rule is about spending.
- **Repair the chain** (recompute the hashes from the break onward). That is exactly the
  forgery the chain detects; a ledger the kit can mend is a ledger that proves nothing.
- **Refuse only at the record** (the state before this ADR, extended). The fetch is already
  paid for by then; the F12 test's "the adapter ran once" is the cost this ADR removes for a
  whole run.
- **Verify the captures' bodies before the run too.** `verifyLedger` reads every capture;
  that is preflight's job and its cost, and a body edited after the fact does not stop the
  chain recording a new entry. The chain's own links are what an append depends on.

## Consequences

- A run on a broken chain costs nothing and says why at once, in the same words `handoff`
  would have used later.
- A ledger damaged in any of the three ways is now refused by one function, so a fourth way
  has one place to go.
- The F12 "adapter ran once" test stands: `collectOne` is still refused at the record, which
  is where a caller that bypasses `runResearch` can still be stopped (corrected in place,
  2026-11-27, by the amendment below: `collectOne` asks the chain before each fetch too, so
  such a caller is stopped before it pays, and that test asserts the adapter never ran).

## Amendment, 2026-11-27 - the chain is asked before each page's fetch, and its refusal says what it did not do

Round 10 of the phase-2 review of the locks (2026-11-27, F3, low, money; older than `ba70b9c`, which changed none of
these lines) found the rule above kept for a run's first page only. `runResearch` asks `assertAppendable` before its
first fetch and `appendFetch` asks it at the record, so a chain broken during a run - the ledger edited by hand or by
an agent between two pages, or a second writer where `wx` is not exclusive, the caveat provenance names - was met only
by the record of the next page, after that page was paid for: the run was refused with it measured, its capture left
for a later run to take for a stray and pay for again, and the refusal said "Nothing was collected." beside the pages
the run had collected and kept. A ledger damaged during a run - a line cut short, conflict markers - cost the same page
in other words. Confirmed by run by the review's reviewer and verifier, and driven again on this change.

Decided:

1. `collectOne` asks `assertAppendable` under the lock before each fetch, after the tables and their headers, as
   `appendFetch` asks it at the record: a chain broken between two pages is refused before the next page is paid for,
   and the refusal is measured at the pages before it. A page answered from the cache, or gone, pays nothing and is
   not asked. `appendFetch` keeps its check, for a ledger broken during the fetch.
2. The refusal ends "Nothing was appended to the ledger.", true for each caller: research's and decompose's checks
   before the spend, `collectOne` before the fetch, `appendFetch` after it - where the collector's words go on to say
   the page was fetched and its capture written - and a prior's registration.

**Freeze (ADR-0117).** No new refusal, code or command: `LEDGER_CHAIN_BROKEN`, this ADR's item, is met at one more
place, and its last sentence changes. The freeze is lifted for this by the owner's instruction of 2026-11-06 to do every
fix the audits and the reviews found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and
the owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift
per item).

Rejected alternatives:

- **The lock's words, "Nothing more was collected; what this run collected before is kept."** The refusal's own remedy
  restores the ledger from git, which drops this run's entries not yet committed, so "kept" would be untrue once the
  remedy is followed.
- **"Nothing was appended to it."** Its "it" reads as the corpus of the sentence before.
- **A check in `runResearch`'s page loop, outside the lock.** It misses a chain broken while the run waits for the lock,
  and leaves decompose's pages unasked; asked in the section, the reading is the one the record makes.

Consequences:

- This ADR's last consequence above pinned the old behaviour (corrected in place): a caller that bypasses `runResearch`
  is refused before the fetch now. The F12 test asserts the adapter never ran; FP-019's test tears the ledger during the
  fetch, which the record still refuses, leaving a capture the next fetch writes again under its name.
- A ledger made read-only between two pages is refused before the next fetch too, as before the first (`assertWritable`,
  ADR-0252, amended 2026-11-15), where the record refused it after the page was paid for.
- The cost: one more reading of the ledger and its chain for each page fetched - about 0.16 s at 1,000 entries, 0.3 s at
  5,000, 2.9 s at 25,000, as the review's verifier measured; `appendFetch` already pays the same once a page.
- Tests: offline. New, in `collect.test.mjs`: a chain broken between two pages of a run refused before the second fetch,
  measured at the first, its words free of "Nothing was collected". Changed, in `concurrency.test.mjs`: the F12 test
  asserts the adapter never ran, and FP-019's test breaks the ledger during the fetch.

Trigger to revisit: a ledger seen so large that the second reading costs a run - then the reading the decision makes is
handed to the check, one reading a page.
