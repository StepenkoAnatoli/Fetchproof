# H04: CPython v3.13.0 `queue.Queue` Shutdown & `join()` Trace

**Pinned sources**:
- CPython `v3.13.0` release source: [`Lib/queue.py` (tag `v3.13.0`)](https://github.com/python/cpython/blob/v3.13.0/Lib/queue.py) (raw: `https://raw.githubusercontent.com/python/cpython/v3.13.0/Lib/queue.py`)
- Versioned Python 3.13 documentation: [`queue` — A synchronized queue class (Python 3.13)](https://docs.python.org/3.13/library/queue.html)

## Governing `v3.13.0` Mechanics (`Lib/queue.py`)
- `put()` (lines 154–178): Checks `if self.is_shutdown: raise ShutDown` first; otherwise appends and increments `unfinished_tasks += 1`.
- `get()` / `get_nowait()` (lines 195–218, 228–234): Checks `if self.is_shutdown and not self._qsize(): raise ShutDown` **before** checking `if not block: ... raise Empty`. Dequeuing does not decrement `unfinished_tasks`.
- `shutdown(immediate=False)` (lines 236–257): Sets `self.is_shutdown = True`. When `immediate=True`, drains every item currently in `self.queue` (`while self._qsize(): self._get()`), decrementing `unfinished_tasks` by 1 per drained item (while `> 0`), and calls `all_tasks_done.notify_all()`. It does **not** decrement `unfinished_tasks` for items already dequeued before `shutdown(True)`. Calling `shutdown(True)` after `shutdown(False)` still runs the `if immediate:` drain.
- `task_done()` (lines 72–95): Decrements `unfinished_tasks` by 1; raises `ValueError('task_done() called too many times')` if the result would be `< 0`.
- `join()` (lines 97–108): Loops `while self.unfinished_tasks: self.all_tasks_done.wait()`, so `join()` returns immediately **if and only if** `unfinished_tasks == 0`.

---

## Case-by-Case Sequential Trace (`queue.Queue(maxsize=3)`)

### Case A
1. `put('A')`, `put('B')` → succeed (`qsize=2`, `unfinished_tasks=2`).
2. `shutdown(False)` → succeeds (`is_shutdown=True`, `qsize=2`, `unfinished_tasks=2`).
3. `put('C')` → raises **`queue.ShutDown`** (`Lib/queue.py` L154–155; [`Queue.put`](https://docs.python.org/3.13/library/queue.html#queue.Queue.put)).
4. Three `get_nowait()` calls:
   - 1st: returns **`'A'`** (`qsize=1`, `unfinished_tasks=2`).
   - 2nd: returns **`'B'`** (`qsize=0`, `unfinished_tasks=2`).
   - 3rd: raises **`queue.ShutDown`** (not `queue.Empty`; `Lib/queue.py` L195–196; [`Queue.get`](https://docs.python.org/3.13/library/queue.html#queue.Queue.get)).
5. **Would `join()` return immediately before any `task_done()`?** → **No** (it would block), because `unfinished_tasks == 2`.

### Case B
1. `put('A')`, `put('B')` → succeed (`qsize=2`, `unfinished_tasks=2`).
2. `get()` → returns **`'A'`** (`qsize=1`, `unfinished_tasks=2`).
3. `shutdown(True)` → drains the 1 remaining item (`'B'`) and decrements `unfinished_tasks` by 1 (`qsize=0`, `unfinished_tasks=1`; `Lib/queue.py` L248–254; [`Queue.shutdown`](https://docs.python.org/3.13/library/queue.html#queue.Queue.shutdown)).
4. **`qsize()`** → **`0`**.
5. **`get_nowait()`** → raises **`queue.ShutDown`** (not `queue.Empty`; `Lib/queue.py` L195–196).
6. **Would `join()` return immediately before `task_done()` for `'A'`?** → **No** (it would block), because `unfinished_tasks == 1` (`'A'` was already dequeued before `shutdown(True)` and still awaits `task_done()`).

### Case C (continues B)
Starting state: `is_shutdown=True`, `qsize=0`, `unfinished_tasks=1`.
1. First `task_done()` → succeeds (returns `None`), decrements `unfinished_tasks` from `1` to `0`, notifies `all_tasks_done` (`Lib/queue.py` L89–95; [`Queue.task_done`](https://docs.python.org/3.13/library/queue.html#queue.Queue.task_done)).
2. **Would `join()` now return immediately?** → **Yes**, because `unfinished_tasks == 0` (`Lib/queue.py` L106–108; [`Queue.join`](https://docs.python.org/3.13/library/queue.html#queue.Queue.join)).
3. Second `task_done()` → raises **`ValueError`** (`ValueError('task_done() called too many times')`; `Lib/queue.py` L90–93; `unfinished_tasks` remains `0`).

### Case D
1. `put('A')`, `put('B')` → succeed (`qsize=2`, `unfinished_tasks=2`).
2. `shutdown(True)` without getting either → drains both `'A'` and `'B'`, decrementing `unfinished_tasks` twice (`2 → 1 → 0`) and notifying `all_tasks_done` (`Lib/queue.py` L248–254; [`Queue.shutdown`](https://docs.python.org/3.13/library/queue.html#queue.Queue.shutdown)).
3. **Would `join()` return immediately?** → **Yes**, because `unfinished_tasks == 0`.
4. **Were `'A'` and `'B'` processed?** → **No.** Neither item was ever retrieved by a consumer or processed; `shutdown(True)` discarded them from the internal deque and marked their tasks done solely to drain the queue and unblock `join()`.

### Case E
1. `put('A')`, `put('B')` → succeed (`qsize=2`, `unfinished_tasks=2`).
2. `shutdown(False)` → `is_shutdown=True`, `qsize=2`, `unfinished_tasks=2`.
3. `get()` → returns **`'A'`** (`qsize=1`, `unfinished_tasks=2`).
4. `task_done()` → succeeds, `unfinished_tasks` becomes `1`.
5. `shutdown(True)` → drains the remaining item `'B'` and decrements `unfinished_tasks` from `1` to `0`, notifying `all_tasks_done` (`Lib/queue.py` L246–254).
6. **Would `join()` return immediately?** → **Yes**, because `unfinished_tasks == 0` (`'A'` was completed via `task_done()`, and `'B'` was discarded and decremented by `shutdown(True)`).

## Material Unknowns
- None; all behavior is directly verified from the exact CPython `v3.13.0` `Lib/queue.py` implementation and Python 3.13 documentation.
