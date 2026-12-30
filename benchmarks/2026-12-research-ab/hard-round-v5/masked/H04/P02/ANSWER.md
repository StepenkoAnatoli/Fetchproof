# H04: CPython v3.13.0 `queue.Queue` Shutdown & `join()` Sequential Trace

## Primary Sources
- **Versioned documentation:** [Python 3.13 `queue` — A synchronized queue class](https://docs.python.org/3.13/library/queue.html) (sections: `Queue Objects`, `Queue.task_done()`, `Queue.join()`, `Queue.get()`, `Queue.put()`, and `Terminating queues` / `Queue.shutdown(immediate=False)`).
- **Exact release source (CPython `v3.13.0`):** [`Lib/queue.py` at tag `v3.13.0`](https://raw.githubusercontent.com/python/cpython/v3.13.0/Lib/queue.py) (lines 40–259: `Queue.task_done` L72–95, `Queue.join` L97–109, `Queue.put` L140–178, `Queue.get` L180–217, `Queue.get_nowait` L228–234, `Queue.shutdown` L236–259).

### Key Mechanics in CPython `v3.13.0`
- `put()` checks `if self.is_shutdown: raise ShutDown` first (L156–157), and on success increments `unfinished_tasks += 1` (L176).
- `get_nowait()` calls `get(block=False)`, which checks `if self.is_shutdown and not self._qsize(): raise ShutDown` **before** checking `Empty` (L197–201). Retrieving an item does **not** decrement `unfinished_tasks`.
- `shutdown(immediate=False)` sets `self.is_shutdown = True` (L249). When `immediate=True`, it drains all items currently remaining in the queue (`while self._qsize(): self._get()`), decrementing `unfinished_tasks` by 1 per drained item (while `unfinished_tasks > 0`), and notifies `all_tasks_done` (L250–256). Calling `shutdown(True)` after `shutdown(False)` still runs the `if immediate:` drain loop.
- `join()` returns immediately **if and only if `unfinished_tasks == 0`** (L107–109).

---

## Sequential Trace Results (`queue.Queue(maxsize=3)`)

### Case A
1. `put('A')`, `put('B')` -> succeed (`qsize=2`, `unfinished_tasks=2`).
2. `shutdown(False)` -> returns `None` (`is_shutdown=True`, `qsize=2`, `unfinished_tasks=2`).
3. `put('C')` -> raises **`queue.ShutDown`** (`Lib/queue.py` L156–157; [`Terminating queues`](https://docs.python.org/3.13/library/queue.html#queue.Queue.shutdown)).
4. Three `get_nowait()` calls:
   - 1st: returns **`'A'`** (`qsize=1`, `unfinished_tasks=2`).
   - 2nd: returns **`'B'`** (`qsize=0`, `unfinished_tasks=2`).
   - 3rd: raises **`queue.ShutDown`** (not `queue.Empty`, because `is_shutdown` is `True` and `_qsize() == 0`; `Lib/queue.py` L197–198).
5. **Would `join()` return immediately before any `task_done()`?** **No** (would block). `unfinished_tasks == 2`, because neither `get_nowait()` nor `shutdown(False)` decrements `unfinished_tasks`.

### Case B
1. `put('A')`, `put('B')` -> succeed (`qsize=2`, `unfinished_tasks=2`).
2. `get()` -> returns **`'A'`** (`qsize=1`, `unfinished_tasks=2`).
3. `shutdown(True)` -> drains the single remaining queued item (`'B'`) and decrements `unfinished_tasks` from `2` to `1` (`Lib/queue.py` L250–254).
4. **`qsize()`:** **`0`**.
5. **`get_nowait()`:** raises **`queue.ShutDown`** (`Lib/queue.py` L197–198).
6. **Would `join()` return immediately before `task_done()` for `'A'`?** **No** (would block). `unfinished_tasks == 1` because `'A'` was already dequeued before `shutdown(True)` and therefore was not drained by `shutdown(True)`.

### Case C (continuing B: `qsize=0`, `unfinished_tasks=1`, `is_shutdown=True`)
1. First `task_done()` -> returns `None`, decrements `unfinished_tasks` from `1` to `0`, and notifies `all_tasks_done` (`Lib/queue.py` L89–95).
   - **Would `join()` now return immediately?** **Yes** (`unfinished_tasks == 0`).
2. Second `task_done()` -> raises **`ValueError`** (`ValueError('task_done() called too many times')`) because `unfinished = 0 - 1 = -1 < 0` (`Lib/queue.py` L91–93; [`Queue.task_done()`](https://docs.python.org/3.13/library/queue.html#queue.Queue.task_done)); `unfinished_tasks` stays `0`.

### Case D
1. `put('A')`, `put('B')` -> succeed (`qsize=2`, `unfinished_tasks=2`).
2. `shutdown(True)` (without getting either) -> drains both `'A'` and `'B'`, decrementing `unfinished_tasks` from `2` to `0` (`Lib/queue.py` L250–256).
3. **Would `join()` return immediately?** **Yes** (`unfinished_tasks == 0`).
4. **Were those items processed?** **No.** Both items were discarded directly from the internal deque without ever being dequeued by a worker or processed. As [`Queue.shutdown()`](https://docs.python.org/3.13/library/queue.html#queue.Queue.shutdown) warns: *"This unblocks the join even when no work has been done on the tasks, violating the usual invariant for joining a queue."*

### Case E
1. `put('A')`, `put('B')` -> succeed (`qsize=2`, `unfinished_tasks=2`).
2. `shutdown(False)` -> `is_shutdown=True`, `qsize=2`, `unfinished_tasks=2`.
3. `get()` -> returns **`'A'`** (`qsize=1`, `unfinished_tasks=2`).
4. `task_done()` -> decrements `unfinished_tasks` from `2` to `1`.
5. `shutdown(True)` -> `is_shutdown` remains `True`; enters `if immediate:`, drains remaining item `'B'`, decrements `unfinished_tasks` from `1` to `0`, and notifies `all_tasks_done` (`Lib/queue.py` L249–256).
6. **Would `join()` return immediately?** **Yes** (`unfinished_tasks == 0`; `'A'` was completed via `task_done()` and `'B'` was drained and marked done—unprocessed—by `shutdown(True)`).

---

## Material Unknowns
None. All behaviors are deterministically defined by CPython `v3.13.0` `Lib/queue.py` and the Python 3.13 `queue` standard-library documentation.
