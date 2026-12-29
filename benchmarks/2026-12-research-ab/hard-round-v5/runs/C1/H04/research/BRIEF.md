# Brief - CPython v3.13.0 queue.Queue shutdown, unfinished_tasks, task_done, and join semantics

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 0.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Trace five sequential scenarios (A–E) on `queue.Queue(maxsize=3)` pinned to CPython exactly v3.13.0, reporting exact return values, exception types, `qsize()`, `unfinished_tasks`, and whether `join()` would return immediately, citing both the versioned Python 3.13 documentation and the exact v3.13.0 `Lib/queue.py` source.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Establishes under `queue.ShutDown`, `Queue.put`, `Queue.get`, `Queue.task_done`, `Queue.join`, and `Queue.shutdown(immediate=False)`: (1) `put()` on a shut-down queue raises `queue.ShutDown`; (2) `get()`/`get_nowait()` raises `queue.ShutDown` once empty after `shutdown(False)` or immediately after `shutdown(True)`; (3) `shutdown(True)` drains remaining queued items and reduces `unfinished_tasks` by the number drained, unblocking `join()` if `unfinished_tasks == 0` even when no work was done on drained tasks; (4) `task_done()` raises `ValueError` if called more times than items placed in the queue (accounting for `shutdown(True)` decrements). | E-01 `docs.python.org` (U-01, U-02, U-03) | P |
| Establishes exact CPython v3.13.0 implementation in `Queue`: `task_done()` (L72–95) decrements `unfinished_tasks` and raises `ValueError('task_done() called too many times')` if `unfinished < 0`; `join()` (L97–108) waits `while self.unfinished_tasks:`; `put()` (L140–178) raises `ShutDown` if `self.is_shutdown` (L154–155) else increments `unfinished_tasks`; `get()` (L180–218) raises `ShutDown` if `self.is_shutdown and not self._qsize()` (L195–196) before checking `Empty`; `shutdown(immediate=False)` (L236–257) sets `self.is_shutdown = True` and if `immediate` drains `while self._qsize(): self._get()` decrementing `unfinished_tasks` while `> 0` (even if already shut down with `immediate=False`). | E-02 `raw.githubusercontent.com` (U-01, U-02, U-03) | P |

## Contradictions and how they were resolved

No contradictions were found between the versioned Python 3.13 `queue` documentation (E-01) and the exact CPython `v3.13.0` release source `Lib/queue.py` (E-02). Minor note: the docstring on `task_done()` (L83) says `shutdown(immediate=True) calls task_done() for each remaining item in the queue`, whereas the actual implementation in `shutdown()` (L249–254) directly decrements `self.unfinished_tasks` while `> 0` and calls `self.all_tasks_done.notify_all()` under `self.mutex`, which has the same net effect on `unfinished_tasks` and `join()` in all sequential cases. Both sources agree completely on all five cases A–E.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Deliver `ANSWER.md` with the strictly sequential trace of Cases A–E for CPython `v3.13.0` `queue.Queue(maxsize=3)`, reporting return values, exact exception types, `qsize()`, `unfinished_tasks`, and whether `join()` would return immediately, citing both `docs.python.org/3.13/library/queue.html` and exact line ranges in `python/cpython` tag `v3.13.0` `Lib/queue.py`. Concurrent execution and blocking `join()` calls are out of scope.

## Next steps

1. Review the **TODO** sections above (Contradictions, Decision) before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=c73c53dfdec6cb73 inputs=f9d34dafbd843362 gate=pass -->
