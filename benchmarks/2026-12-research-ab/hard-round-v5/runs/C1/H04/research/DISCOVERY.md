# Discovery Contract - CPython v3.13.0 queue.Queue shutdown, unfinished_tasks, task_done, and join semantics

Started 2026-12-30. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Trace five sequential scenarios (A–E) on `queue.Queue(maxsize=3)` pinned to CPython exactly v3.13.0, reporting exact return values, exception types, `qsize()`, `unfinished_tasks`, and whether `join()` would return immediately, citing both the versioned Python 3.13 documentation and the exact v3.13.0 `Lib/queue.py` source.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-01 | Exact CPython v3.13.0 `Queue.shutdown(immediate=False)` behavior for `put`, `get_nowait`, `ShutDown` exception, and `unfinished_tasks` / `join()` | Needed to trace Case A and the first half of Case E accurately | CLOSED | E-01, E-02 |
| U-02 | Exact CPython v3.13.0 `Queue.shutdown(immediate=True)` implementation: how it drains queued items, how it decrements `unfinished_tasks`, what `qsize()` and `get_nowait()` return, and whether `join()` returns immediately | Needed to trace Cases B, C, D, and E (especially whether un-gotten items are drained and whether `unfinished_tasks` is decremented for drained items vs already-gotten items) | CLOSED | E-01, E-02 |
| U-03 | Exact CPython v3.13.0 `task_done()` and `join()` behavior on `unfinished_tasks` (including ValueError when called too many times and interaction with `shutdown(True)`) | Needed to trace Case C (`task_done()` once then again) and `join()` return conditions in Cases A–E | CLOSED | E-01, E-02 |

## Questions for the human (maximum 3)

None — all required facts are in the official Python 3.13 docs and CPython v3.13.0 source.

## Already decided

Pinned strictly to CPython v3.13.0; strictly sequential trace with no concurrent modifications; do not block on `join()`.
