# H04: CPython v3.13.0 `queue.Queue` Sequential Trace (Cases A–E)

All traces below are pinned to **CPython `v3.13.0`** and verified against:
- **Versioned docs**: [Python 3.13 `queue` — A synchronized queue class (`Queue.shutdown`, `Queue.task_done`, `Queue.join`, `queue.ShutDown`)](https://docs.python.org/3.13/library/queue.html)
- **Exact release source**: [CPython `v3.13.0` `Lib/queue.py`](https://raw.githubusercontent.com/python/cpython/v3.13.0/Lib/queue.py) (`Queue.task_done`, `Queue.join`, `Queue.qsize`, `Queue.put`, `Queue.get`, `Queue.get_nowait`, `Queue.shutdown`)

In `v3.13.0` `Lib/queue.py`, `join()` executes `while self.unfinished_tasks: self.all_tasks_done.wait()`, so a hypothetical `join()` **returns immediately if and only if `self.unfinished_tasks == 0`**. Also, `get_nowait()` delegates to `get(block=False)`, which checks `if self.is_shutdown and not self._qsize(): raise ShutDown` **before** checking `if not block: if not self._qsize(): raise Empty`.

---

## Case A
Fresh `q = queue.Queue(maxsize=3)`:
1. `q.put('A')`, `q.put('B')`: both succeed (`qsize == 2`, `unfinished_tasks == 2`).
2. `q.shutdown(False)`: sets `is_shutdown = True`; does **not** drain the queue or change `unfinished_tasks` (`qsize == 2`, `unfinished_tasks == 2`).
3. `q.put('C')`: raises **`queue.ShutDown`** (`if self.is_shutdown: raise ShutDown`; `qsize == 2`, `unfinished_tasks == 2`).
4. Three `q.get_nowait()` calls:
   - 1st `get_nowait()`: returns **`'A'`** (`qsize == 1`, `unfinished_tasks == 2`).
   - 2nd `get_nowait()`: returns **`'B'`** (`qsize == 0`, `unfinished_tasks == 2`).
   - 3rd `get_nowait()`: raises **`queue.ShutDown`** (not `queue.Empty`, because `is_shutdown` is `True` and `_qsize() == 0`).
5. **Would `join()` return immediately before any `task_done()`?**: **No** (it would block), because `unfinished_tasks == 2`.
- Citations: [Python 3.13 `queue` docs — `Queue.shutdown`](https://docs.python.org/3.13/library/queue.html); [`v3.13.0 Lib/queue.py` — `put`, `get`, `get_nowait`, `shutdown`, `join`](https://raw.githubusercontent.com/python/cpython/v3.13.0/Lib/queue.py).

## Case B
Fresh `q = queue.Queue(maxsize=3)`:
1. `q.put('A')`, `q.put('B')`: `qsize == 2`, `unfinished_tasks == 2`.
2. `q.get()`: returns **`'A'`** (`qsize == 1` with `['B']`, `unfinished_tasks == 2`).
3. `q.shutdown(True)`: sets `is_shutdown = True`; because `immediate=True`, drains the 1 remaining item (`'B'`) via `while self._qsize(): self._get(); if self.unfinished_tasks > 0: self.unfinished_tasks -= 1`, reducing `unfinished_tasks` from `2` to **`1`**, and calls `all_tasks_done.notify_all()`.
4. **`q.qsize()`**: returns **`0`**.
5. **`q.get_nowait()`**: raises **`queue.ShutDown`** (not `queue.Empty`).
6. **Would `join()` return immediately before `task_done()` for `'A'`?**: **No** (it would block), because `unfinished_tasks == 1` (`'A'` was already retrieved prior to `shutdown(True)` and has not been marked done).
- Citations: [Python 3.13 `queue` docs — `Queue.shutdown`](https://docs.python.org/3.13/library/queue.html); [`v3.13.0 Lib/queue.py` — `shutdown`, `qsize`, `get`, `join`](https://raw.githubusercontent.com/python/cpython/v3.13.0/Lib/queue.py).

## Case C (continuing from Case B)
Starting state from end of Case B: `is_shutdown == True`, `qsize == 0`, `unfinished_tasks == 1`.
1. First `q.task_done()`: decrements `unfinished_tasks` from `1` to **`0`**, calls `all_tasks_done.notify_all()`, and returns `None`.
2. **Would `join()` now return immediately?**: **Yes**, because `unfinished_tasks == 0`.
3. Second `q.task_done()`: computes `unfinished = 0 - 1 = -1 < 0` and raises **`ValueError`** (`ValueError('task_done() called too many times')`), leaving `unfinished_tasks == 0`.
- Citations: [Python 3.13 `queue` docs — `Queue.task_done` & `Queue.join`](https://docs.python.org/3.13/library/queue.html); [`v3.13.0 Lib/queue.py` — `task_done`, `join`](https://raw.githubusercontent.com/python/cpython/v3.13.0/Lib/queue.py).

## Case D
Fresh `q = queue.Queue(maxsize=3)`:
1. `q.put('A')`, `q.put('B')`: `qsize == 2`, `unfinished_tasks == 2`.
2. `q.shutdown(True)` without getting either item: sets `is_shutdown = True`, drains both `'A'` and `'B'`, decrements `unfinished_tasks` twice (`2 -> 1 -> 0`), and notifies `all_tasks_done`.
3. **Would `join()` return immediately?**: **Yes**, because `unfinished_tasks == 0`.
4. **Were `'A'` and `'B'` processed?**: **No.** Both items were drained/discarded by `shutdown(True)` without ever being retrieved or processed by a consumer. As the Python 3.13 docs warn: *"Use caution when using `join()` with `immediate` set to true. This unblocks the join even when no work has been done on the tasks, violating the usual invariant for joining a queue."*
- Citations: [Python 3.13 `queue` docs — `Queue.shutdown`](https://docs.python.org/3.13/library/queue.html); [`v3.13.0 Lib/queue.py` — `shutdown`, `join`](https://raw.githubusercontent.com/python/cpython/v3.13.0/Lib/queue.py).

## Case E
Fresh `q = queue.Queue(maxsize=3)`:
1. `q.put('A')`, `q.put('B')`: `qsize == 2`, `unfinished_tasks == 2`.
2. `q.shutdown(False)`: `is_shutdown = True`, `qsize == 2`, `unfinished_tasks == 2`.
3. `q.get()` -> returns **`'A'`** (`qsize == 1`, `unfinished_tasks == 2`); `q.task_done()` -> decrements `unfinished_tasks` to **`1`**.
4. `q.shutdown(True)`: `shutdown()` does not early-return when `is_shutdown` is already `True`; it sets `self.is_shutdown = True`, enters `if immediate:`, drains the remaining item `'B'` (`qsize == 0`), decrements `unfinished_tasks` from `1` to **`0`**, and calls `all_tasks_done.notify_all()`.
5. **Would `join()` return immediately?**: **Yes**, because `unfinished_tasks == 0` (`'A'` was completed via `task_done()`, and `'B'` was drained/discarded by `shutdown(True)`).
- Citations: [Python 3.13 `queue` docs — `Queue.shutdown`](https://docs.python.org/3.13/library/queue.html); [`v3.13.0 Lib/queue.py` — `shutdown`, `task_done`, `join`](https://raw.githubusercontent.com/python/cpython/v3.13.0/Lib/queue.py).

## Material Unknowns

None. Every step is verified directly against the exact CPython `v3.13.0` `Lib/queue.py` source and Python 3.13 official documentation.
