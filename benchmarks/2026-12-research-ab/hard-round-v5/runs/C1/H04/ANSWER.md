# H04: CPython `v3.13.0` `queue.Queue` Shutdown & Join Trace

All traces are strictly sequential on a fresh `queue.Queue(maxsize=3)` (except Case C, which continues Case B), pinned to **CPython `v3.13.0`**.

**Primary sources cited throughout:**
- Versioned docs: [`https://docs.python.org/3.13/library/queue.html`](https://docs.python.org/3.13/library/queue.html) (sections *`queue.ShutDown`*, *`Queue.put`*, *`Queue.get`*, *`Queue.get_nowait`*, *`Queue.task_done`*, *`Queue.join`*, *`Queue.shutdown`*).
- Exact release source: [`https://raw.githubusercontent.com/python/cpython/v3.13.0/Lib/queue.py`](https://raw.githubusercontent.com/python/cpython/v3.13.0/Lib/queue.py) (class `Queue`: `task_done` L72–95, `join` L97–108, `qsize` L110–113, `put` L140–178, `get` L180–218, `get_nowait` L228–234, `shutdown` L236–257).

---

## Case A
**Steps:** `put('A')`, `put('B')`, `shutdown(False)`, attempt `put('C')`, three `get_nowait()` calls; check hypothetical `join()` before any `task_done()`.

1. **`put('A')`, `put('B')`**: Succeed; queue holds `['A', 'B']`, `unfinished_tasks = 2` (`Lib/queue.py` L176–177).
2. **`shutdown(False)`**: Sets `is_shutdown = True`. Because `immediate=False`, queued items are **not** drained and `unfinished_tasks` stays `2` (`Lib/queue.py` L247–248; docs *`Queue.shutdown`*).
3. **`put('C')`**: Raises **`queue.ShutDown`** immediately (`if self.is_shutdown: raise ShutDown`, `Lib/queue.py` L154–155; docs *`Queue.put`*). `unfinished_tasks` remains `2`.
4. **Three `get_nowait()` calls** (`get(block=False)`, `Lib/queue.py` L228–234, L194–218):
   - 1st `get_nowait()`: Returns **`'A'`** (queue non-empty, so `is_shutdown and not self._qsize()` at L195 is `False`).
   - 2nd `get_nowait()`: Returns **`'B'`** (queue now empty).
   - 3rd `get_nowait()`: Raises **`queue.ShutDown`** (NOT `queue.Empty`), because L195 checks `if self.is_shutdown and not self._qsize(): raise ShutDown` before the `Empty` check at L198 (docs *`Queue.get`* & *`Queue.shutdown`*).
5. **Would `join()` return immediately before any `task_done()`?** **No — it would block.** `unfinished_tasks == 2`, and `join()` waits `while self.unfinished_tasks:` (`Lib/queue.py` L107–108; docs *`Queue.join`* & *`Queue.shutdown`*).

---

## Case B
**Steps:** `put('A')`, `put('B')`, `get()` (returns `'A'`), `shutdown(True)`; check `qsize()`, `get_nowait()`, and hypothetical `join()` before `task_done()` for `'A'`.

1. **`put('A')`, `put('B')`**: Queue = `['A', 'B']`, `unfinished_tasks = 2`.
2. **`get()`**: Returns **`'A'`**; queue = `['B']`, `unfinished_tasks` remains **`2`** (`get()` does not decrement `unfinished_tasks`, `Lib/queue.py` L216–218).
3. **`shutdown(True)`**: Sets `is_shutdown = True` and runs `while self._qsize(): self._get()` (draining the 1 remaining item `'B'`) and decrements `unfinished_tasks` once (`2 → 1`) (`Lib/queue.py` L247–254; docs *`Queue.shutdown`*).
4. **`qsize()`**: Returns **`0`** (`Lib/queue.py` L110–113).
5. **`get_nowait()`**: Raises **`queue.ShutDown`** (`is_shutdown` is `True` and `_qsize() == 0`, `Lib/queue.py` L195–196; docs *`Queue.get`*).
6. **Would `join()` return immediately before `task_done()` for `'A'`?** **No — it would block.** `unfinished_tasks == 1` (item `'A'` was already gotten before `shutdown(True)`, so it was not drained and still awaits `task_done()`; `Lib/queue.py` L107–108).

---

## Case C (continuing Case B)
**Steps:** Call `task_done()` once; check hypothetical `join()`; call `task_done()` a second time.

1. **1st `task_done()`**: Decrements `unfinished_tasks` from `1 → 0` and calls `self.all_tasks_done.notify_all()` (`Lib/queue.py` L89–95). Returns `None`.
2. **Would `join()` now return immediately?** **Yes.** `unfinished_tasks == 0`, so `while self.unfinished_tasks:` does not block (`Lib/queue.py` L107–108; docs *`Queue.join`*).
3. **2nd `task_done()`**: Computes `unfinished = 0 - 1 = -1 < 0` and raises **`ValueError('task_done() called too many times')`** (`Lib/queue.py` L90–93; docs *`Queue.task_done`*). `unfinished_tasks` remains `0`.

---

## Case D
**Steps:** `put('A')`, `put('B')`, call `shutdown(True)` without getting either; check hypothetical `join()` and whether items were processed.

1. **`put('A')`, `put('B')`**: Queue = `['A', 'B']`, `unfinished_tasks = 2`.
2. **`shutdown(True)`**: Drains both `'A'` and `'B'` from `self.queue` and decrements `unfinished_tasks` twice (`2 → 1 → 0`), then notifies `all_tasks_done` (`Lib/queue.py` L248–254).
3. **Would `join()` return immediately?** **Yes.** `unfinished_tasks == 0` (`Lib/queue.py` L107–108; docs *`Queue.shutdown`*).
4. **Were `'A'` and `'B'` processed?** **No.** Neither item was ever retrieved by a consumer or worked on; `shutdown(True)` discarded them and artificially reduced `unfinished_tasks` by the number drained. The official docs explicitly warn: *"Use caution when using `join()` with `immediate` set to true. This unblocks the join even when no work has been done on the tasks, violating the usual invariant for joining a queue."* ([`https://docs.python.org/3.13/library/queue.html#queue.Queue.shutdown`](https://docs.python.org/3.13/library/queue.html#queue.Queue.shutdown), section *`Queue.shutdown`*).

---

## Case E
**Steps:** `put('A')`, `put('B')`, `shutdown(False)`, `get()` `'A'`, `task_done()`, `shutdown(True)`; check hypothetical `join()`.

1. **`put('A')`, `put('B')`**: Queue = `['A', 'B']`, `unfinished_tasks = 2`.
2. **`shutdown(False)`**: `is_shutdown = True`, queue unchanged (`['A', 'B']`), `unfinished_tasks = 2` (`Lib/queue.py` L247–248).
3. **`get()`**: Returns **`'A'`**; queue = `['B']`, `unfinished_tasks = 2`.
4. **`task_done()`**: Decrements `unfinished_tasks` from `2 → 1` (`Lib/queue.py` L89–95).
5. **`shutdown(True)`**: Calling `shutdown(True)` after `shutdown(False)` is allowed and effective — `shutdown()` has no guard against already-shut-down queues; it sets `self.is_shutdown = True` again and executes the `if immediate:` loop, draining remaining item `'B'` and decrementing `unfinished_tasks` from `1 → 0` (`Lib/queue.py` L246–254).
6. **Would `join()` return immediately?** **Yes.** `unfinished_tasks == 0`, so `join()` returns immediately (`Lib/queue.py` L107–108). *(Note: `'A'` was processed and `task_done()`'d, while `'B'` was discarded unprocessed by `shutdown(True)`.)*

## Material Unknowns
- None. Every step is verified directly against CPython `v3.13.0` `Lib/queue.py` and the versioned Python 3.13 documentation.
