# Discovery Contract - CPython v3.13.0 queue.Queue (H04)

Started 2026-12-30.

## Build intent

Trace cases A through E sequentially on a fresh queue.Queue(maxsize=3) pinned to CPython v3.13.0, reporting exact return values, exception types, qsize, and whether a hypothetical join() would return immediately, citing both the Python 3.13 versioned documentation and the exact CPython v3.13.0 Lib/queue.py release source.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-1 | Exact CPython v3.13.0 Lib/queue.py implementation of shutdown(immediate=False), put, get_nowait, qsize, task_done, and join (especially how shutdown(True) mutates self.queue and self.unfinished_tasks and notifies all_tasks_done) | Determines exact outcomes and unfinished_tasks counts in cases A–E | CLOSED | E-01, E-02 |
| U-2 | Official Python 3.13 library/queue.html documentation of Queue.shutdown(immediate=False), queue.ShutDown, Queue.task_done(), and Queue.join() | Required to cite versioned documentation alongside exact v3.13.0 source | CLOSED | E-01 |
| U-3 | Exact behavior when shutdown(True) is called after shutdown(False) (Case E) and when task_done() is called more times than unfinished_tasks (Case C) | Subtle edge cases in v3.13.0 implementation | CLOSED | E-02 |

## Questions for the human (maximum 3)

None.

## Already decided

Pin to CPython v3.13.0; sequential trace only; cite both versioned docs and exact release source.
