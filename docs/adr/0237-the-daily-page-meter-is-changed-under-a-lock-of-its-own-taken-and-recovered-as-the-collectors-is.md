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

## Amendment, 2026-11-09 - what a run spent outlives a refused meter write, a meter the kit cannot read is never written, and a lock this process left is its own

The phase-2 review of the locks and the daily page meter (2026-11-09, F1 to F6) found six gaps in
this decision as built, each driven by a probe on the operator's host. Each held on this ADR's
commit, and none holds after the change below. F1 and F3 came with the lock; F2, F4, F5 and F6 were
older, and the lock made F4 the outcome of every two overlapping reservations.

1. **A meter write refused after the research child ran loses nothing** (F1). The consequence
   above, "the cycle stops before its research child starts, as on any failed meter write", held
   for the reservation only. A settlement or a trusted-result record refused once the child had run
   and spent - the lock held past its wait, or a meter the kit cannot read (2) - was thrown: the
   cycle stopped before the run's result was written, recorded or committed, and after a restart,
   Resume and a commit of research/ the request was collected again, its searches paid again.
   Neither is thrown now: the run writes its result and commits it, and the panel notes what the
   meter refused.
   - A refused settlement is kept in the panel's memory, as ADR-0152's reservation token is, and
     tried again at each later check, before its pull. Until it is written, the reservation's full
     charge and its in-flight pause stand: ADR-0152's answer for a run it cannot settle.
   - A trusted-result record is written first beside the meter, as a file of its own -
     `fetchproof.autocollect.trust-<the first 16 hex digits of the SHA-256 of its key>.json`, one
     for each request, holding `{ "<key>": { "requestHash": ..., "resultHash": ... } }` - and then
     taken into the meter. `isTrustedResult` reads it in either place. Every meter write takes in
     each record waiting beside the meter and then removes its file, unless a later record replaced
     it meanwhile. A record that cannot be written even there is kept in memory and written again
     at each check, and its request is held back, waiting, until it is.
   - After one refusal, the check's later meter writes skip the lock's wait - a settlement is kept,
     a record written beside the meter only - so a check holds the panel for one 10 s wait, not one
     for each write.

   A restart forgets a kept settlement: the charge then stands, and the pause until the operator's
   Resume, as for a collector that was terminated (ADR-0152 decision 5). It forgets too a record
   that could be written nowhere, and that request is collected again.
2. **A meter the kit cannot read is never written over** (F2). `readAutoCollect` read a meter that
   is there but cannot be read - a syntax error left by a hand edit, a read another program refused,
   a directory at its path, JSON that is not an object - as the defaults, and the next write saved
   them: today's spend and the cap back to the defaults, the pause gone, every trusted result
   dropped, and each request the collector had answered processed again. Now every writer refuses
   such a meter, `METER_UNREADABLE` with status 409, and changes nothing. The refusal names the file
   and why it cannot be read, says "The meter was not changed.", and gives the remedy: for a read
   refused, that nothing in it is lost and the next write tries again; otherwise, repair it - one
   JSON object, as the panel saves it - or delete it, which forgets today's spend, the pause and
   which results this collector wrote, so that those requests are collected again. Readers do not
   throw: `readAutoCollect` returns the defaults with the problem, the panel's BLOCKED line shows
   it, a check notes it and starts nothing, and a panel started on such a meter keeps a timer at the
   default interval, so the first check after the repair runs as the file says.
3. **A lock this process provably left is its own to recover** (F3). Decision 5's tries gave up
   after about 100 ms - and at once when the other program's handle refused reads too, since a
   refused reading returned before any removal - and the lock then named the live panel: every
   later meter write waited 10 s on it and was refused, naming the panel's own pid as one to look up
   as reused, until a restart. Now:
   - a refused reading is a refused removal, tried again; EACCES is tried again beside EBUSY and
     EPERM; and the waits double from 20 ms, about 0.6 s in all, as a held rename's do;
   - a release that still cannot confirm the lock gone records its acquisition's nonce in this
     module's memory. The next acquisition of that lock file takes a lock naming this process, this
     host and that nonce for one whose pid is gone, recovered at once inside the recovery claim
     (ADR-0226). A lock naming this pid with any other nonce - another worker thread's, another copy
     of the module in this process, an earlier process with the same number - is judged as any live
     holder is;
   - a refusal naming this process says so - the holder is this process itself, and the lock is not
     this step's - and gives the remedy: restart the process, or delete the lock (for a claim, the
     claim and not the lock), with the command.

   A recorded leftover that the other program still holds when it is recovered is `LOCK_STUCK` at
   once (ADR-0226 decision 3), and the next write tries the recovery again.
4. **The reservation comes before the first write** (F4). `collect()` scaffolded a topic request
   (new-project, then decompose) and wrote a plain one's contract row and plans before it reserved,
   so a reservation refused after them - another panel's in-flight pause, a lowered cap, the meter's
   lock - left them behind: the topic request was refused for good as a folder that "already
   exists", the collector's own, and a plain project waited on "uncommitted changes" in research/
   that were the collector's too. Now the checks that only read come first - a topic's folder; a
   plain request's plan and contract, its table and header checks and a resumed request's plan -
   then the reservation, then the writes. Any failure between the reservation and the research
   child's start settles it at 0 pages, which refunds the pages and clears its pause. A topic's
   table and header checks run after its scaffold, which makes the target. The reservation's two
   refusals carry status 409, so Check now shows their words, where it answered "the panel hit an
   error". This narrows ADR-0152 decision 1, last sentence: a validation failure still acquires no
   reservation; a scaffolding or preparation failure acquires one and settles it at 0 at once. The
   in-flight pause now also covers a topic's scaffold, decompose's searches included.
5. **A refusal before the first provider call is a measured 0** (F5). research.mjs refused - the
   collection policy, the plan, the transport, a search provider that cannot run, an incompatible
   Firecrawl CLI, a ledger that cannot record a fetch, a table or header the writer would refuse -
   and exited with no accounting, which auto-collect reads as an unmeasured run: the request's
   pages charged, the queue paused, and the request failed as "collection accounting unavailable".
   Each of those refusals now sends a measured 0 on the private channel before it exits - ADR-0149's
   one report, sent where none was - so nothing is charged or paused, and the request is failed in
   research.mjs's own words. A report that cannot be sent leaves the run unmeasured, as before; the
   parent's validation is unchanged.
6. **Each reservation's pause is its own** (F6). Two reservations given the same words - a request
   of one id and page count in two projects, collected by two panels on one machine config while
   the operator pressed Resume - set the same in-flight pause, and the first to settle cleared the
   other's while that run went on. The pause now ends with "(reservation <8 hex digits>)", a nonce
   of its own, and auto-collect's words name the project's folder.

Rejected alternatives:

- **Waiting longer, or trying the post-child writes again in the background** (F1). A restart still
  loses what waits, a longer wait holds a panel that waits synchronously, and a kept settlement is
  tried again at each check anyway.
- **A durable journal of unsettled reservations** (F1). ADR-0152 rejected a reservation file; a
  journal that outlived its settlement could refund it twice; and a restart already leaves the
  conservative charge and pause.
- **An in-flight entry in the meter** (F1): a meter key, which ADR-0152 rejected, written by a meter
  write like the one refused.
- **A result signed with a machine-local key** (F1): a new secret to keep and a new result field,
  for what a record beside the meter proves.
- **Adopting the result a restarted collector finds** (F1). The result arrives over git, where a
  builder can write one; trusting it unrecorded is the hole the trusted-result record closes
  (ADR-0148).
- **Writing the result before the meter, and nothing more** (F1). Trust is still a meter write, and
  an untrusted result is collected again after a restart.
- **Trying a refused read of the meter again, or reading it as the defaults with a warning** (F2).
  The next write is the next try; a warning still lets that write save the defaults.
- **Any lock naming this pid and host that this thread does not hold is this process's own, with
  the thread id in the lock** (F3, the review's sketch). A second copy of the module in one process -
  a test harness, a bundle beside the installed kit - keeps its own memory of what it holds and has
  the same thread id, so it would break that copy's live lock; and the lock's format changes.
- **Trying the recovery's removal of a recorded leftover again** (F3). It changes ADR-0226 decision
  3 for one case, and the next write tries the recovery again anyway.
- **Undoing the writes when the reservation is refused** (F4, the review's other fix). Removing a
  topic's folder throws away decompose's searches, paid on the provider, which the next cycle pays
  again; restoring DISCOVERY.md and plan.json is two more writes that can fail halfway.
- **Asking `assertAppendable` before the reservation, beside the table checks** (F5, the review's
  first half). With the measured 0 it changes only the request's word, failed or refused; and it
  would refuse the queue's test fixtures, whose stand-in research writes ledger lines that are no
  chain.
- **A reservation id kept beside the pause** (F6): a meter key, which ADR-0152 rejected; a nonce in
  the pause's words serves the comparison a settlement makes.

**Freeze (ADR-0117).** Two items are new: the refusal `METER_UNREADABLE` (2), and the record
waiting beside the meter (1), a machine-local file in a new format. For each, the freeze is lifted
by the owner's instruction of 2026-11-06 to do every fix the audits found and review the work (the
brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of
2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per
item). The rest are bug fixes in what the kit already has: the words of `LOCK_HELD` for a holder
that is this process, status 409 on the reservation's two refusals, a nonce in the pause's words,
and ADR-0149's report sent on a refusal. No flag, configuration key or command is added.

Consequences, in place of two above:

- "Until then a write is refused `LOCK_HELD` after 10 s: the cycle stops before its research child
  starts, as on any failed meter write" holds for the reservation; a write refused after the child
  ran is kept and tried again (1). A check whose meter write is refused holds the panel for one
  10 s wait.
- "A release refused five times still leaves a lock naming the live process that took it; its next
  write is refused naming its own pid, and a restart of that process recovers it": such a release
  records the lock, and the next acquisition recovers it (3). Decision 5's tries are on EBUSY, EPERM
  and EACCES, on the reading too, with doubling waits.
- A meter the kit cannot read stops every check, and refuses every write, until it is repaired or
  deleted (2).
- Tests: ten new and three changed, offline. In `auto-reservation.test.mjs`: a settlement and a
  record refused after the run, then a restart, and the request not collected again; a refused
  settlement written by the next check, once; a meter that does not parse; a reading refused once
  at a release; a leftover recovered, and a lock naming this pid that it never left refused; another
  panel's reservation, and nothing left behind; the real research child refusing before a provider
  call, settled at 0; two reservations given the same words. In `auto-accounting.test.mjs`, the
  real CLI's measured 0 for a provider with no key and for a torn ledger. In `requests.test.mjs`,
  every writer refusing a meter that does not parse, holds an array or is a directory. Changed: the
  failed admission write is now a refused rename, a directory at the meter's path being (2)'s
  refusal; the two-process test reads the pause's nonce; the writers test reads a refused record as
  trusted. No test asserts a time.

Triggers, added:

- A restart seen to lose a kept settlement or record that mattered - a charge Resume could not undo,
  a request collected twice: a durable journal, guarded against a second refund.
- The owner deciding that a refusal research.mjs makes before spending, for a condition on the
  collector's side, holds the request back rather than failing it (ADR-0173's rule for the
  collector's own conditions).
- A recorded leftover seen `LOCK_STUCK` for a holder that let go within seconds.
