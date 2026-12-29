# H04: CPython queue

Pin CPython exactly v3.13.0. Each case starts with a fresh `queue.Queue(maxsize=3)` except C which continues B. Use a strictly sequential trace with no concurrent modifications. Report results/exception types and whether a hypothetical `join()` would return immediately (do not actually block the program).
A. Put A and B, call shutdown(False), attempt put C, perform three get_nowait() calls. Would join return before any task_done?
B. Put A and B, get A, call shutdown(True). What's qsize, what does get_nowait do, and would join return before task_done for A?
C. Continue B: call task_done once; would join now return? Call task_done again; what happens?
D. Put A and B, call shutdown(True) without getting either; would join return and were those items processed?
E. Put A and B, call shutdown(False), get A and call task_done; call shutdown(True); would join return?
Cite the versioned documentation and the exact release source.
