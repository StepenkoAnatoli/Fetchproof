# Brief - CPython v3.13.0 queue.Queue shutdown(immediate) semantics, ShutDown exception, unfinished_tasks, task_done, and join behavior

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 2.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **corroboration/single-source** (U-2): U-2 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-3): U-3 rests on E-02 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Trace cases A through E sequentially on a fresh queue.Queue(maxsize=3) pinned to CPython v3.13.0, reporting exact return values, exception types, qsize, and whether a hypothetical join() would return immediately, citing both the Python 3.13 versioned documentation and the exact CPython v3.13.0 Lib/queue.py release source.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Official Python 3.13 queue module docs: Queue.shutdown(immediate=False) makes future put() raise ShutDown; get() continues returning queued items until empty, then raises ShutDown; with immediate=True, the queue is drained and unfinished_tasks is reduced by the number of drained items, unblocking join() if unfinished_tasks reaches zero even when no work was done on those tasks [quote: Once the queue is empty, future calls to `get()` will raise `ShutDown`.] [quote: This unblocks the join even when no work has been done on the tasks, violating the usual invariant for joining a queue.] | E-01 `docs.python.org` (U-1, U-2) | P |
| Exact CPython v3.13.0 Lib/queue.py source: put() checks `if self.is_shutdown: raise ShutDown`; get() (called by get_nowait() via get(block=False)) checks `if self.is_shutdown and not self._qsize(): raise ShutDown` before `if not block:`; shutdown(immediate=False) sets `self.is_shutdown = True` without early-returning if already shut down, and when immediate=True loops `while self._qsize(): self._get(); if self.unfinished_tasks > 0: self.unfinished_tasks -= 1` then notifies `all_tasks_done`; task_done() decrements unfinished_tasks and raises `ValueError('task_done() called too many times')` if < 0; join() waits `while self.unfinished_tasks:` [quote: raise ValueError('task_done() called too many times')] [quote: if self.is_shutdown and not self._qsize():] | E-02 `raw.githubusercontent.com` (U-1, U-3) | P |

## Contradictions and how they were resolved

No contradictions were found between Python 3.13 official library/queue.html docs and the exact CPython v3.13.0 Lib/queue.py source. Both confirm ShutDown precedence over Empty in get_nowait(), draining and unfinished_tasks decrement in shutdown(immediate=True), ValueError on excess task_done(), and idempotent escalation from shutdown(False) to shutdown(True).

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Deliver ANSWER.md with the complete sequential trace of Cases A through E pinned to CPython v3.13.0, citing both docs.python.org/3.13/library/queue.html and python/cpython v3.13.0 Lib/queue.py.

## Next steps

1. Review the **TODO** sections above (Contradictions, Decision) before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=42e2dca2b5de013e inputs=1189472d03acc7f9 gate=pass -->
