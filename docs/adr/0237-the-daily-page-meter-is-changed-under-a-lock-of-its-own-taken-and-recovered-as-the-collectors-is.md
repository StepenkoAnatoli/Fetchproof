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

## Amendment, 2026-11-10 - a refusal before the first provider call pauses the queue, a record written late binds what the collector wrote, and a check waits on the meter's lock once

Round 2 of the phase-2 review of the locks and the daily page meter (2026-11-10, fresh eyes on the
amendment above as built, F1 to F3) found three gaps in it, each driven by a probe on the operator's
host against the code before this section, and none holds after it. F1 is a regression of the
amendment above; F2 and F3 came with it.

1. **A refusal before the first provider call pauses the queue in research.mjs's words** (F1). The
   amendment above, decision 5, settled such a refusal at 0, "so nothing is charged or paused". That
   held for one request. But the conditions it covers are the collector's - a search provider that
   cannot run, a Firecrawl CLI of another major, a ledger missing its last newline, a transport that
   cannot be selected - and every queued request meets them. With nothing paused and research/
   committed clean, the same check went on to the next request and failed it the same way: three
   queued requests, three research children, three failed results, each final until the builder
   edits the request (ADR-0173), and Resume after the repair found nothing to collect. Before the
   amendment above, the first was failed as unmeasured and the queue paused, and Resume collected
   the rest. Now a valid report of 0 with a failed exit, nothing stopped and nothing interrupted, is
   read as that refusal: it is still settled at 0, so nothing is charged; the request is still
   failed in research.mjs's words; and the queue pauses, in words that say so and end with
   research.mjs's last line:
   `research.mjs refused before its first provider call during request <id> in <project>; nothing was charged, and the requests after it wait. Fix the cause, then press Resume. research.mjs said: ...`
   *(Amended by ADR-0252, 2026-11-13: the words begin "research.mjs refused before it paid for a page during request
   <id>". research.mjs reports a measured 0 too for a refusal met on a page before any page was paid for, which may
   come after the run's searches, where "before its first provider call" would not be true.)*
   A failed exit that measured a page pauses nothing, as before (ADR-0149 decision 4, ADR-0152
   decision 3).
   *(Amended below, 2026-11-13: it pauses too - since `5e8af0b` such an exit is research.mjs's refusal after a paid
   page, which the next request meets.)*
2. **A record written at a later check binds what the collector wrote** (F2). A trusted-result
   record that could be written nowhere - the meter's lock held past its wait, and its file beside
   the meter refused - was kept as the request's name alone, and a later check wrote it by hashing
   the request and the result as they were then, after the pulls since: a request the builder had
   changed was recorded with the old result and never collected again; a result the builder wrote
   was recorded as the collector's, the line ADR-0148 draws; and a result the builder deleted held
   the request back until a restart. Now the collector takes the two hashes as it writes the result
   (`resultHashes`, in `requests.mjs`), keeps them with the request, and writes exactly those
   (`recordTrustedResult`'s `hashes`). A check that finds the request or the result hashing
   otherwise drops the record, and the cycle takes the request as one with no result of the
   collector's: a changed request, a builder's result and a deleted one are processed again, as they
   are without the refusal. A file that is there but whose reading another program refuses for a
   moment is no change: the record waits for the next check, as it did before; dropped for it, the
   request would be collected again and its searches paid again.
3. **A check waits on the meter's lock once** (F3). The amendment above, decision 1, promised in its
   last point that after one refusal a check's later meter writes skip the lock's wait, so that a
   check holds the panel for one 10 s wait. The settlement and the record skipped it; the
   reservation did not. With the lock held by a holder that is not inside a step - another host's
   lock on a shared folder, a reused pid, a program holding the file - a request refused by
   validation and a valid one after it held the panel about 20 s, and the second refusal rejected
   the check. Now a request the check would collect after a refused meter write waits, "the daily
   page meter refused a write in this check; the next check tries again", and its reservation is not
   asked for.

Rejected alternatives:

- **Holding the refused request back, waiting, with no result** (F1, the review's further step, and
  ADR-0173's rule for the collector's own conditions). It is the trigger the amendment above left
  the owner, not a bug fix: it changes what the builder is told, and it needs the contract row and
  plan written before research.mjs ran dealt with, the class of F4 above. The pause stops the
  cascade with what the kit already has.
- **Asking research.mjs's conditions in auto-collect before the reservation** - the search
  provider's readiness, the CLI's major, `assertAppendable`. The amendment above rejected it for the
  ledger; a second copy of research.mjs's checks drifts from the first, and research.mjs refuses
  them anyway.
- **Pausing on every failed exit** (F1). A failed run that measured its pages is the request's own
  outcome, and ADR-0149 decision 4 keeps it out of the queue's way.
- **Telling the refusal by research.mjs's words or its exit code** (F1). Words are diagnostics,
  never accounting (ADR-0149), and exit 2 is a credit stop too; the measured 0 is the one received
  fact.
- **Re-hashing at the retry and writing only when the files still match** (F2): the files at the
  retry are not the ones the collector wrote, and nothing then says which they were.
- **Recording the kept hashes whatever the files now hold** (F2): such a record matches nothing on
  disk, so the request would stay held back at every check.
- **A reservation kept for a later check, as a settlement is** (F3): the reservation is the
  admission (ADR-0152), and no run starts without it.
- **A shorter wait for the reservation after a refusal** (F3): any wait holds a panel that waits
  synchronously, and the holder that refused one write a moment ago refuses the next.

**Freeze (ADR-0117).** Bug fixes in what the kit already has: a pause the meter already holds, in
new words; a record in the format the amendment above lifted the freeze for, binding hashes taken
earlier; a waiting row's detail. A library export (`resultHashes`) and an option of a library
function (`recordTrustedResult`'s `hashes`) are no command, flag, configuration key, file format or
check. No freeze is lifted.

Consequences:

- The amendment above, decision 5: "so nothing is charged or paused" now reads: nothing is charged,
  the request is failed in research.mjs's words, and the queue pauses in them until the operator
  presses Resume. Resume without the repair lets the next request meet the same refusal and fail,
  one request for each Resume, as before the amendment above.
- For a topic request, decompose runs before research.mjs and refuses a search provider that cannot
  run, or a transport that cannot be selected, itself. The amendment above, decision 4, settles that
  failure at 0 and pauses nothing, so one check still fails every queued topic request on such a
  condition, each for good, and leaves each one's scaffolded folder, as it did before the amendment
  above, where the failure came before any reservation (driven offline against the parent of that
  amendment and against this change alike). It is named here, not changed: decompose sends no
  report, so nothing tells its refusal from a failure after its searches, and pausing on its
  failures is a decision of its own. A Firecrawl CLI of another major passes decompose and is
  refused by research.mjs, so it pauses as above.
- "A check whose meter write is refused holds the panel for one 10 s wait" now holds for every
  check, the reservation's included.
- Tests: three new and one changed, offline, in `auto-reservation.test.mjs`. New: a record written
  nowhere, then a pull that changes the request, replaces the result or deletes it, and each request
  collected again, the builder's result never trusted; such a record through a reading of the result
  refused for a whole check, the request held back and not collected again, and the record written
  by the next check - green before this change by design, as the old retry waited the same way; a
  check with the meter's lock held, a refused request and a valid one, waiting on the lock once -
  its `wx` opens counted on a clock that ends each wait at its first look - the valid request
  waiting, and collected by the next check. Changed: the real research child refusing before its
  first provider call is still settled at 0, and now pauses the queue in its words, a second request
  waiting until the repair and Resume collect it, where the test asserted that nothing paused. No
  test asserts a time.

Triggers, added:

- A refusal before the first provider call seen to pause the queue for a condition of the request's
  own, not the collector's: then tell them apart in the report research.mjs sends, not in its words.
- The owner's trigger of 2026-11-09 above - such a request held back rather than failed - would end
  the one request each Resume without the repair still costs.

## Amendment, 2026-11-10 - a reading refused is no answer, a meter field the kit never writes is refused, and a lock a release left is removed by its own process

Round 3 of the phase-2 review of the locks and the daily page meter (2026-11-10, fresh eyes on both
amendments above as built, F1 to F3) found three gaps, each driven by a probe on the operator's host
against the code before this section, and none holds after it. Part of F1 is a regression of the
amendment above, decision 2; the rest of F1, and F2 and F3, are older.

1. **A reading refused is no answer** (F1). Three readings took a failure for an answer. The
   collector hashed its own result by reading it back just after writing it, and a reading another
   program refused for a moment - a scanner or a sync client opening the file just written - left
   no record of it: the next check took the collector's result for a builder's and collected the
   request again, its searches paid again. After a meter write refused in the same check, the
   amendment above dropped such a request where the one before it had held it back. The cycle's
   trust check hashed both files through a reader that answers null for any failure, and a missing
   hash was "not trusted": the answered request was collected again. And `listRequests` read a
   result it could not read as no result, and a request it could not read as one that "does not
   parse as JSON": the collector wrote a refusal over its own collected result and pushed it to the
   builder. Now:
   - the record binds the request as the check read it (`listRequests` gives its `requestHash`) and
     the result as `writeResult` wrote it (its `resultHash`); neither is read back. These replace
     `resultHashes` as the source of the hashes the amendment above keeps, and a later check still
     compares the files with them. A request changed after the check read it no longer matches its
     record, and is processed again;
   - a request or a result that is there and cannot be read - a reading refused, a permission,
     something other than a file in its place - is listed `unreadable`, and the trust check
     (`resultTrust`) answers "not known" for a request, a result, a meter or a record beside it that
     is there and cannot be read. Either way the request waits, its row naming the file and why, and
     nothing is collected or written for it until a check can read it. Only a file that is not
     there is no record;
   - a record kept in the panel's memory whose files cannot be read waits, as the amendment above
     already had it, and the check now names the file.
2. **A meter field the kit never writes is refused** (F2). The amendment of 2026-11-09, decision 2,
   refused a meter that is not one JSON object; a field of one that the kit never writes was still
   read as that field's default, and the next write - a Resume, a reservation - saved the default.
   A cap the operator lowered by hand and typed as text (`"dailyPages": "5"`) came back as 20, and
   today's spend typed so as 0, which the cap then admitted again. Now such a meter is
   `METER_UNREADABLE`, as one that does not parse is, naming each such field and what the kit writes
   there: a setting the panel would not save (`settingsProblem`: its type and its range), a `spent`
   that is not a `YYYY-MM-DD` day and a whole number of pages from 0, a `paused` that is not text,
   and a `trustedResults` that is not an object of records each holding a `requestHash` and a
   `resultHash` of text. A field that is not there is still its default, as a meter that is not
   there is: a meter an older kit wrote has no `trustedResults`. `recordSpend` adds whole pages only,
   and `recordTrustedResult` writes no record whose hashes are not text, so the kit never writes a
   meter it would refuse.
3. **A lock a release left is removed by its own process** (F3). The amendment of 2026-11-09,
   decision 3, let the next acquisition of the process whose release left a lock recover it, and
   only that one: a live pid on this host is never broken (ADR-0025). A panel with nothing to
   collect makes no meter write, so while it idled every meter write of another panel on the
   machine config waited out its 10 s and was refused - its checks, its Resume, its settings save -
   and the refusal named the idle panel's pid as possibly reused, with the deletion as the remedy.
   Now:
   - a release that leaves its lock tries the removal again itself, once its event loop is free:
     after half a second, the waits doubling to five seconds, half the meter's wait, for as long as
     the lock names that acquisition, with the reading and the nonce check a release makes. A write
     another process starts once the other program has let go of the file finds the lock gone
     within its own wait. The timer keeps no process alive; a process whose event loop is never
     free, as a collection run's is, ends, and its gone pid is recovered at once (ADR-0025);
   - a meter write refused by a live holder on this host says that the holder is alive; that a
     meter write holds the lock for milliseconds, so one held this long is most likely another
     panel's, left when another program refused its removal, which that panel removes itself; and
     to wait and try again, or restart that process. Then it gives the command that shows which
     process the pid is and, if it is not a fetchproof process, says that the one that took the
     lock has ended and its number now belongs to another program: delete the lock file. ADR-0025's
     check for a reused pid stays, after the likelier case. The collector's words are unchanged.

   This is not the retry the amendment of 2026-11-09 rejected - the removal of a recorded leftover
   tried again inside its recovery, against ADR-0226 decision 3, "and the next write tries the
   recovery again anyway": the recovery is unchanged, and the next write of the process that left
   the lock may never come while other processes wait on it.

Rejected alternatives:

- **Holding the request back when the reading back is refused, and hashing the files at the next
  check** (F1, the review's fix at the write). That check hashes before its pull, but a reading
  refused again there leaves only files a pull may have changed, and the amendment above rejected
  binding those.
- **Reading back with retries** (F1): a program holding the file past the tries leaves the same
  gap, and each try blocks a panel that waits synchronously.
- **Taking a reading refused for an untrusted result** (F1): the request's searches are paid again
  for a moment's refusal, the outcome the record exists to prevent.
- **Refusing a request that cannot be read** (F1): a result is written beside it and pushed, the
  rewrite this decision ends, for a file that may read the next moment.
- **Refusing only a field of the wrong JSON type, and reading one out of the panel's range as the
  default** (F2, the review's line, for an older kit's limit): a cap below zero or over the
  panel's limit was read as 20 and saved, the overwrite this decision ends, and no kit has written
  another range - the limits stand as ADR-0148's first commit set them.
- **Refusing a field that is not there** (F2): a meter an older kit wrote lacks `trustedResults`,
  and every panel would stop at an upgrade.
- **Another process recovering a live holder's lock older than a meter step** (F3): a live pid on
  this host is never broken (ADR-0025), and age cannot tell a lock left behind from a holder that
  is slow.
- **Removing the leftover from the check, at each `catchUp` or by a meter step that changes
  nothing** (F3, the review's sketches): a panel whose mode is off runs no check, and a check comes
  every `intervalMinutes`, up to a day apart.
- **Dropping the check for a reused pid from the meter's words** (F3): a lock a crash left whose
  pid was reused would then be waited on with nothing that says to delete it, which ADR-0025 and
  this ADR's consequences promise.

**Freeze (ADR-0117).** Bug fixes in what the kit already has: `METER_UNREADABLE`, lifted by the
amendment of 2026-11-09, refusing more meters the kit cannot take as they are; a waiting row's
detail; the words of `LOCK_HELD`; a release tried again. Library changes: `writeResult` returns
`{ file, resultHash }`, `listRequests` gives `requestHash` and `unreadable`, and `resultState` and
`resultTrust` are new exports. No command, flag, configuration key, file format or check is added;
no freeze is lifted.

Consequences:

- A request whose file or result another program holds is neither collected, refused nor
  rewritten until a check can read it; its row waits and names the file. One that stays
  unreadable - a permission, a directory in its place - waits, named, until it is fixed.
- A meter repaired by hand must hold what the panel saves: anything else stops every check and
  refuses every write, named, until it is repaired or deleted (decision 2 of the amendment of
  2026-11-09). A meter a newer kit wrote with a setting outside this kit's ranges is refused by this
  kit, where it was written over.
- A lock a release left stands until its own process removes it, within about five seconds of the
  other program letting go, or until that process's next acquisition recovers it. Another panel's
  write that meets it still waits 10 s and is refused while the other program holds the file, in
  the words above.
- Tests: five new, offline, and one changed. In `auto-reservation.test.mjs`: every reading of the
  result refused through the check that writes it, with the meter free and with its write refused,
  and the request not collected again; a check with the result's readings refused, and one with the
  request's, the request waiting and named and its result unchanged; a release refused in another
  process, which then idles, and its lock gone without a meter write of its own, this process's
  write going ahead; the same lock still held, and this process's refusal naming that process
  alive, waiting or its restart, and no reused pid. In `requests.test.mjs`: a meter holding a field
  the kit never writes, nine ways, refused by every writer and left unchanged, and the kit's own
  meter and an older kit's read and written. Changed: `panel.test.mjs` takes `writeResult`'s file
  from its new return. No test asserts a time.

Triggers, added:

- A request seen waiting for good on a file it cannot read through no fault of the collector's.
- A meter another version of the kit wrote seen refused for a setting outside this kit's range:
  then the versions' ranges, or a version in the meter.
- A leftover seen to outlive its other program's hold by more than the retry's longest wait, or
  the timer seen to keep a process up.

## Amendment, 2026-11-10 - a reading refused is no answer wherever the collector writes, and a request over the cap is never read

Round 4 of the phase-2 review of the locks and the daily page meter (2026-11-10, fresh eyes on the amendment above as
built, F1 to F4) found that the amendment above stopped at the request and its result. The files the collector reads
and then writes or acts on - the contract, research/plan.json, the request's plan, the evidence and sources tables, the
ledger - were still read through readers that answer "nothing there" for a reading another program refused for a
moment (F1 to F3, older than this ADR's amendments and the same before them). ADR-0252 decides that class for the kit;
this section records what changes in the collector's cycle and its records. F4 is the amendment above's own: a request
of any size was read and hashed whole at every listing, before the 16 KB cap was checked. Each was driven by a probe
against the code before this section, and none holds after it.

1. **The collector waits on every file it reads before it writes** (F1, F2; ADR-0252). A request whose contract,
   plan.json, tables or ledger is there and cannot be read waits, its row naming the file and why, as a request or a
   result that cannot be read waits since the amendment above. Before its reservation nothing is reserved; after it,
   before the research child, the reservation is settled at 0 and nothing has been written, since `applyRequest` reads
   both its files before its first write. A new topic, whose folder is scaffolded before its files are read, is refused
   naming the file: the next check would refuse it as a folder that already exists. A resumed request whose plan or
   contract row cannot be read waits, its partial result kept, where it was refused for good and its partial result
   rewritten (a candidate finding of round 3).
2. **After the child, an outcome that cannot be read is not written** (F3). The ledger entries and the usage lines that
   say what the run's fetches came to are read through the reader that refuses (ADR-0252), and the run's starting point
   in the ledger is read before `applyRequest`'s writes. When they cannot be read, the run is settled at what research.mjs
   measured, no result is written or committed, and the request waits with research/ uncommitted, the change the cycle
   already waits on. A run whose every fetch failed was recorded collected, final, its builder told to read captures
   never written.
3. **A stopped run keeps its plan whole** (a candidate finding of round 3). When the credits run out, the request's plan
   is written from the plan the collector wrote for the run, which `applyRequest` now returns, with the pages left.
   Read back with a reader whose fallback was `{}`, a refused reading wrote `{ maxScrapes }` over it, its searches and
   pages gone, which the resume and an operator's run in a terminal then collect from.
4. **A request over the cap is never read** (F4). `listRequests` and `resultState` look at a request's size first and
   read no byte of one larger than `MAX_REQUEST_BYTES`; it is refused for its size, as it was. The amendment above read
   it whole - 50 MB in 1.8 s at every check and every 15 s status poll of the panel, its event loop blocked meanwhile -
   where the code before it had read none of it. The trusted-result record of its refusal binds a hash of its size
   alone: such a request is refused for its size whatever it holds, so its size is all that answer rests on. A request
   whose size changes is processed again; one of the cap exactly is read as before.

Rejected alternatives:

- **Binding a hash of the oversized request's bytes, read in fixed chunks** (F4, the review's fix). Every byte is still
  read at every listing - the cost F4 measured - for an answer its bytes do not decide.
- **Binding its first bytes with its size.** A reading every listing pays for, which the answer does not use either.
- **Recording no trust for an oversized request's refusal.** Its result would read as a builder's, and the request would
  be refused again, committed and pushed at every check.
- **Keeping the reservation of a request that waits before the child.** Nothing was spent, and its in-flight pause
  would hold every other request back until Resume.

**Freeze (ADR-0117).** The waits are bug fixes, in a waiting row's words; `FILE_UNREADABLE`, the one new refusal, is
lifted in ADR-0252. Library changes: `applyRequest` returns the run's `plan`, and `readFileState` (core.mjs) replaces
the private reader of the request and its result. No command, flag, configuration key, file format or check is added
here.

Consequences:

- A trusted-result record an earlier kit wrote for a request over the cap bound a hash of its whole text, and no longer
  matches: after the upgrade such a request is processed once more, refused for its size again, and that refusal
  recorded, committed and pushed.
- A request waits through a hold of any length, named; one that stays unreadable waits until it is fixed, as the
  amendment above has it.
- A run that waits after the child leaves research/ uncommitted, and the cycle waits on it, until the operator commits
  it; a later check then collects the request again, a page the run captured costing nothing.
- Tests: those of ADR-0252's list in `auto-reservation.test.mjs` and `requests.test.mjs` - four in the cycle, two in
  `applyRequest` and the size cap. No test asserts a time.

Triggers, added:

- An oversized request seen to change at the same size into one whose answer would differ: then a hash of its bytes.
- A run seen left uncommitted after the child for want of a ledger reading more than once: then its outcome judged at
  a later check from a record of its starting points written beside the request.

## Amendment, 2026-11-13 - a refusal after a paid page pauses the queue too

Round 7 of the phase-2 review of the locks (2026-11-13, F2, a regression of `5e8af0b`) found the cascade the amendment of
2026-11-10 above stopped for a refusal before the first page, back for a refusal after one. `5e8af0b` taught
research.mjs to report what a refusal met on a page had measured (ADR-0252, amended 2026-11-13, item 4): such a run, a
page paid for and its ledger's append refused, reported 1 and exited 2, and the queue read it as the request's own
outcome - settled, failed, nothing paused - so one check ran every queued request into the same refusal, each paying
its page, each failed for good, and Resume after the repair found nothing left to collect. Measured offline with three
queued requests and a read-only ledger: three children, three pages, three failures; before `5e8af0b` the run sent no
report, and the queue paused on it as unmeasured.

Decided: **a failed exit that reports, nothing stopped and nothing interrupted, pauses the queue whatever it
measured.** It is settled at what it measured and failed in research.mjs's words, and the pause says what was charged:
"research.mjs refused after it paid for 1 page(s) during request <id> in <project>; 1 page(s) were charged, and the
requests after it wait. Fix the cause, then press Resume. research.mjs said: ..." - its cause line, the last line that
begins "research: " (ADR-0252, amended 2026-11-13, items 1 and 2). A measured 0 pauses in the words of the amendment of
2026-11-10.

The rejected alternative of 2026-11-10, **"Pausing on every failed exit"**, was set aside because "a failed run that
measured its pages is the request's own outcome". `5e8af0b` made that untrue: research.mjs exits 0 for a run whose
pages failed, and a failed exit only for its refusals and a credit stop, which the report names (`stoppedOn`), so every
failed exit that reports a page is now such a refusal. It is taken up for that reason; the other rejected alternative,
telling the refusal by research.mjs's words or its exit code, stands - the pause is decided on the report and the
exit's being a failure, not on a code or a word.

**Freeze (ADR-0117).** The queue's existing pause on one more exit, in new words; nothing is added. The freeze is lifted
for it by the owner's instruction of 2026-11-06 to do every fix the audits found (the brief
`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item).

Consequences:

- A refusal after a paid page holds the queue until Resume, the page charged and the request failed; Resume without
  the repair lets the next request meet it, one request for each Resume.
- Tests: in `auto-reservation.test.mjs`, the real research child refused once it paid for a page, offline, pausing the
  queue with the next request collected after the repair and Resume; changed, the three tests that asserted no pause
  after a failed exit that measured pages (`auto-reservation.test.mjs`, `panel.test.mjs`, `requests.test.mjs`).

Trigger, added: a refusal after a paid page seen to pause the queue for a condition of the request's own - then
research.mjs says which in its report.

## Amendment, 2026-11-15 - the trigger above, met: a page's own capture refusal is that page's outcome, and pauses nothing

Round 8 of the phase-2 review of the locks (2026-11-15, F5, a regression of `063a9f6`) met the trigger above: a fresh
capture on record that another program held past the retries, or that this account could not read, refused research.mjs
once a page of the request was paid for, and the queue paused on every panel of the machine for a condition of that one
page's own; each Resume met it again until the capture could be read.

Decided: **such a capture is that page's outcome, not a refusal** (ADR-0252, amended 2026-11-15, item 1). The page is
skipped and named, nothing fetched or paid, the run goes on and exits 0, and the request settles at what it measured;
nothing pauses. The trigger's answer - research.mjs saying in its report which refusal is the request's own - is not
taken: the report stays ADR-0149's three fields, and this condition is no refusal now. The pause of the amendment above
stays for every failed exit that reports: a refusal that is the collector's - a read-only ledger, a full disk, a table's
rename - still meets the next request.

**Freeze (ADR-0117).** One refusal fewer; nothing is added. The freeze is lifted for it by the owner's instruction of
2026-11-06 to do every fix the audits found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words")
and the owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the
lift per item).

Rejected: **the report field.** A format change for a condition that needs no refusal; ADR-0252's amendment of
2026-11-13 set the field aside for the same reason.

Consequences: under auto-collect a request one of whose pages has a capture on record another program holds is
collected without that page, and the next request is collected in the same check. Tests: in
`auto-reservation.test.mjs`, two queued requests, one page's capture held: both collected in one check, nothing paused;
changed, the research child meeting a held capture expects the skip and no pause.

Trigger to revisit, kept: a pause seen for a condition of the request's own that is still a refusal - then research.mjs
says which in its report.

## Amendment, 2026-12-24 - the meter counts paid searches too

`spent` holds `searches` beside its day and pages, and `dailySearches` stands beside `dailyPages` (ADR-0300). Both are
written in the writes there were, under the same lock; nothing of the lock, of its recovery or of what a refused write
keeps is changed. A meter without the count reads as 0 searches, and one whose count is no whole number from 0 is
refused, as one whose pages are not is. A kept settlement holds the searches too.
