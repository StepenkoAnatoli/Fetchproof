# ADR-0237 — The daily page meter is changed under a lock of its own beside it, taken and recovered as the collector's lock is

- **Date:** 2026-11-09
- **Status:** accepted
- **Area:** `fetchproof/lib/requests.mjs` (every writer of `fetchproof.autocollect.json` -
  `saveAutoCollect`, `recordTrustedResult`, `recordSpend`, `reserveCollection`, `settleCollection`,
  `setPaused` - through `changeMeter`, new), `fetchproof/lib/provenance.mjs` (`withLockFile`, new;
  the lock's refusals take the lock's own words; `release` tries a refused removal again)
- **Prompted by:** the independent audit 2026-11-04, FP-052 (E-9): the panel's daily meter is a
  read-modify-write of one JSON file with no cross-process lock, so a second process holding the
  meter can spend one reservation twice; reasoned, not reproduced, and its roadmap's P3 item asks
  for a cross-process lock on the meter. ADR-0226's trigger "a second lock adopts
  `recoverStaleLock` (the page meter's)" fires with it.
- **Extends:** ADR-0148 (the settings and the meter beside the machine config), ADR-0152 (the
  reservation saved before the child starts, and its in-flight pause), ADR-0025 (liveness, not
  age: its four rules judge the meter lock's holders as they judge the collector's) and ADR-0226
  (the recovery claim, reused for this lock as its decision 4 expected).
- **Freeze (ADR-0117):** a bug fix. The lock is a new machine-local file beside the meter, in the
  collector's lock format; read as a new file format, the freeze is lifted for that one item by the
  owner's instruction of 2026-11-06 to do every fix the audits found (the brief
  `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of
  2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per
  item). Its refusals are `LOCK_HELD` and `LOCK_STUCK`, codes the kit already has. No flag,
  configuration key or command is added. Unrelated work stays frozen.

## Context

The daily page meter is `fetchproof.autocollect.json`, beside the machine config: the auto-collect
settings, today's pages used or reserved, the pause, and the hashes of the results the collector
wrote (ADR-0148, ADR-0152). Six functions write it, and each read the file, changed it and wrote it
back with nothing held between. The only serialisation was the panel's `running`, which one process
holds while it runs a command or a cycle - and nothing at all between processes: two panels on one
machine config (one per project), or a panel and another process using the library.

`reserveCollection` is the admission: it refuses when the queue is paused or today's cap has no room,
then adds the pages and sets an in-flight pause, which is what holds a second collection back while
one runs. Two processes that both read the meter before either wrote both found it clear, and both
were admitted. Driven on the operator's host (Windows 11, NTFS, Node 24.20.0) against 739d7ff:

- with barriers - the first writer paused at its write by a stub in its own process, the second run
  meanwhile - against a cap with room for one page, both reservations were admitted and the meter
  counted one page and the first's pause: two collections, one charge;
- without barriers, three processes released together on that meter were all admitted in six rounds
  of six;
- two settlements of two runs (the operator had pressed Resume while the first ran) ended at 4 pages
  and the second run's in-flight pause, where the runs had used 3: the second settlement was written
  away, refund and all, and the queue stayed paused.

The cap is a spend bound, so a race costs pages past it, not without limit. But every writer takes
part in it: a settings save, a Resume or a trusted-result record that read the meter before a
reservation and wrote after it put the meter back without the reservation and its pause, as surely
as a second reservation does; a trusted result written away makes the collector process its own
request again.

## Decision

1. **One lock for every writer of the meter's file.** The meter is read, changed and written back as
   one step under `fetchproof.autocollect.lock`, beside it in the machine config's folder. All six
   writers go through `changeMeter(env, change)`, which is `writeAutoCollect`'s only caller. Readers
   take no lock: `writeText` replaces the file whole, so a reader sees the meter before a change or
   after it. `reserveCollection` still refuses on the pause and on the cap, now with both read under
   the lock, so its check and its set are one step against every other process.
2. **Taken and recovered as the collector's lock.** `withLockFile(file, fn, { words, waitMs })` in
   `provenance.mjs` is `withLock` for a lock file of any name: the same `wx` acquisition and
   reentrancy, ADR-0025's four rules for a holder (a live pid on this host is never broken, a gone one
   is recovered at once, another host's after 15 minutes, one naming no pid after 30 seconds),
   ADR-0226's recovery claim (`fetchproof.autocollect.lock.recover-<nonce>`, judged by the same rules),
   the refusal at once of a lock path that is not a file, and a release only of the acquisition this
   process made. The holders and claims of the two locks are judged alike; only the words and the
   wait differ (3).
3. **The lock's own words, and a 10 s wait.** The three refusals take their words from the caller:
   the collector's are unchanged, and the meter's name "the daily page meter's lock" and say "The
   meter was not changed." A meter write waits 10 s, not 120 s: its holder reads and writes one small
   file, so contention ends in milliseconds and a long wait is a symptom, and the panel waits
   synchronously, with its page unanswered for the whole wait. A refusal carries HTTP status 409, so
   every panel route shows its words - the holder, the pid check, the remedy - where Resume and Check
   now answer an error without a status only with "the panel hit an error".
4. **Held for one synchronous step, never across an await or a collection.** The in-flight pause
   (ADR-0152) stays what holds a second collection back while one runs; the lock is held only while
   the meter is read and written. So the panel's own process cannot wait on itself: `running` is held
   across a whole collection and only inside the panel, the meter's lock never is, and nothing that
   holds the meter's lock waits for `running`.
5. **A release refused for a moment is tried again.** `release` removes the lock with up to five
   tries on EBUSY and EPERM, as a claim's removal is (ADR-0226 decision 2), for both locks. The panel
   takes the meter's lock again and again and runs for days: a lock its release left - Windows
   refusing a removal while another program holds the file - would name a pid that is alive, and
   every later write would wait on it and be refused. Each try reads the lock again first and goes on
   only while it still names this acquisition: a claim's name is its writer's alone, but a lock's path
   is anyone's, and between two tries a contender on another host may have recovered the lock as
   stale (ADR-0025's bound for a host it cannot ask) and taken its own.
6. **Machine-local where the meter is.** The lock and any claim sit in the machine config's folder,
   outside every project by default, as the meter does; no ignore rule and no never-packaged entry
   names them.

## Rejected alternatives

- **Refuse a second meter holder with a pid file.** One holder for the life of a process: the panel,
  which runs for days, holds it; a crash leaves it to the reuse of its pid, which ADR-0025 can only
  diagnose; and a second panel or process on one machine config - one per project - is refused
  outright, where serialising its few writes keeps both exact.
- **Lock reserve and settle only** (the two functions the finding names). A writer outside the lock
  reads before a reservation and writes after it, and the reservation and its pause are gone: one
  lock, every writer (ADR-0020: an unlocked writer is the operation with the guarantee removed).
- **Hold the lock from the reservation to the settlement.** The in-flight pause already holds a
  second collection back; a lock held for the minutes of a run would hold the settings save and
  Resume for as long, in a process that waits synchronously.
- **An append-only meter** (reservations and settlements as lines, summed when read). The cap check
  is still a read before an append, so two can both be admitted; and the file's format changes.
- **A new meter file per change, created with `wx`** (a compare-and-set with no lock to recover). The
  file's format changes, and the old files must be removed, with the races a removal brings.
- **An operating-system lock**: not in plain Node on every host the kit supports (ADR-0025, ADR-0226).
- **A second acquisition loop in `requests.mjs`**, calling `recoverStaleLock`, `lockRecoverable` and
  `lockKind` (the shape ADR-0226's decision 4 sketched). Every fix to the loop - the claim, the
  refusal of a non-file - would be owed twice; one loop given the caller's words keeps that
  decision's "the caller words its own refusals".
- **The collector's 120 s wait.** ADR-0025 raised it because a collection holds its section for
  minutes; the meter's step takes milliseconds, and the panel would not answer for two minutes behind
  a holder that cannot finish.
- **An ignore rule for the meter's lock in the template.** Its folder is the machine config's, never a
  project's by default; a config placed inside a repository already puts the config and the meter
  there, which no rule names, and a template line makes every older project warn
  `shape-kit-rules-missing`.
- **A test seam for the meter's wait** (a parameter of each writer, or a variable). The tests end the
  wait with the waiting process's own clock instead, and none asserts a time.
- **Each try on the first reading of the lock**, as a claim's removal tries. A single removal never
  acted on a reading older than a moment; tries 20 ms apart would delete a lock another host's
  recovery took between them, and admit a third holder beside it.

## Consequences

- Measured on the same host against this change: with barriers, the second reservation waits on the
  first's live lock and is then refused by its in-flight pause - one admission, one page, its pause -
  and the two settlements end at 3 pages and no pause; released together, three processes are
  admitted once in each of six rounds. No lock or claim is left.
- A meter write costs a lock's create, write and removal; a reader nothing.
- A meter lock left by a crash is recovered by the next write at once when its pid is gone; one naming
  no pid after 30 s, another host's after 15 minutes. Until then a write is refused `LOCK_HELD` after
  10 s: the cycle stops before its research child starts, as on any failed meter write, the settings
  save and Resume answer 409 with the refusal, and a timer cycle's note carries it. A pid reused after
  such a crash holds the meter until the lock is deleted by hand, and the refusal says how to tell.
- A release refused five times still leaves a lock naming the live process that took it; its next
  write is refused naming its own pid, and a restart of that process recovers it.
- A kit of an earlier version takes no meter lock, so two versions on one machine config keep the old
  window between them.
- A network filesystem stays unpromised (ADR-0020's `wx` caveat), for this lock as for the collector's.
- The collector's refusals keep their words byte for byte; its release tries a refused removal again.
- Tests: eight new. In `auto-reservation.test.mjs`, two processes reserving against a meter with room
  for one page and two settlements in two processes, each scheduled by flag files, with the first
  writer paused at its write by a stub in its own process and the second's liveness probe of the
  first as its signal; a lock left by a dead process; a live holder refused when the wait runs out, the
  waiting process's clock moving a minute at every reading; a release refused twice. In
  `requests.test.mjs`, each of the six writers refused by a lock path that is a directory, the
  readers not. In `panel.test.mjs`, a lock the panel cannot take refused with 409 and its words, and
  a guard, green before this change by design: while the panel's own cycle collects, the meter's lock
  is free, the settings save and Resume answer, and the run settles exactly. No test asserts a time.

## Trigger to revisit

- Node gains a portable advisory lock, or the kit takes a native dependency (ADR-0226's trigger).
- A meter step that does more than read and write the one file: the 10 s wait is sized for that.
- A meter lock seen refused for a holder that would have finished, or left by its own live process.
- A third kit lock: its words beside these two, or the three read from one table.
