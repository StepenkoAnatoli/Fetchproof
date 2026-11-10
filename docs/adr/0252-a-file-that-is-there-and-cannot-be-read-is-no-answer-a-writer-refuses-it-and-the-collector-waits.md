# ADR-0252 — A file that is there and cannot be read is no answer: a writer refuses it, and the collector waits on it

- **Date:** 2026-11-10
- **Status:** accepted
- **Area:** `fetchproof/lib/core.mjs` (`readFileState`, `readTextOrAbsent`, `fileUnreadable`, `FILE_UNREADABLE` in
  `NAMED_RUN_REFUSALS`), `fetchproof/lib/corpus.mjs` (`appendRow`, `upsertRow`, `assertTablesWritable`, `readLedger`'s
  `strict`, `ledgerOf`), `fetchproof/lib/provenance.mjs` (`assertAppendable`, `repairLedgerTail`, `rebuildLedger`),
  `fetchproof/lib/collect.mjs` (`collectOne`, `assertHeadersWritable`, `recentlyGone`'s `entries`),
  `fetchproof/lib/requests.mjs` (`applyRequest`, `contractUnknownStatus`; `listRequests` and `resultState` read through
  `readFileState`), `fetchproof/lib/auto-collect.mjs` (the cycle's waits, `runOutcome`, the stopped run's plan),
  `fetchproof/lib/research-run.mjs` (`planFrom`), `fetchproof/lib/decompose.mjs` (the map it redrafts),
  `fetchproof/bin/research.mjs` (its plan, read once)
- **Prompted by:** round 4 of the phase-2 review of the locks and the daily page meter (2026-11-10, fresh eyes on round
  3's fixes), F1 to F3: a table, a plan or the ledger whose reading another program refused for a moment was taken by a
  writer or by the collector for a file that is empty or not there. Two candidate findings of round 3, found while its
  fixes were written: a run stopped by the credits wrote its plan over with `{ maxScrapes }` alone, and a resumed request
  was refused for good on a plan reading refused once. And the sweep of the class this ADR decides, which found the same
  in `assertAppendable`, in `collectOne`'s reading of the ledger, in decompose's map, in `rebuildLedger` and in
  `repairLedgerTail`.
- **Extends:** ADR-0237's amendment of 2026-11-10 (round 3: a request or a result that is there and cannot be read
  waits, named), from the request and its result to every file the collector reads and then writes or acts on; ADR-0235
  (a research/ the kit cannot look at is named, not read as no project), the same rule for the files the kit writes;
  ADR-0204 (the refusals asked before a collection); ADR-0122 (`assertAppendable`); ADR-0152 (the reservation before the
  first write, settled at 0 while the research child has not run). ADR-0237 is amended the same day for what changes in
  the collector's records.
- **Freeze (ADR-0117):** one new refusal, `FILE_UNREADABLE`, a named run refusal (its message and exit 2, no stack, in
  the entrypoints that name the kit's refusals), where such a reading was the empty text or no file. The freeze is
  lifted for this item by the owner's instruction of 2026-11-06 to do every fix the audits found and review the work
  (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
  (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item). The collector's waiting
  rows, research.mjs's words for a plan it cannot read and the library's new readers are bug fixes in what the kit
  already has: no command, flag, configuration key, file format or check is added. Unrelated work stays frozen.

## Context

`readText(p, fallback)` and `readJson` (core.mjs) answer their fallback for every failure alike: no file there
(ENOENT), something other than a file in its place, and a reading the system refused - another program holding the file
without sharing reads (EBUSY on Windows: a scanner or a sync client opening a file just written, ADR-0237's premise of
round 3), or a permission (EACCES, EPERM). A report that reads such a file as one that is not there writes nothing. A
reader that then writes the file, or decides what to write elsewhere, took the fallback for an answer about the file.
Measured on `5fbf75c` with probes, each against the code before this ADR (readings refused by a stubbed
`fs.readFileSync` throwing EBUSY, as the existing tests refuse them, and in round 4 also by a real handle opened with
FileShare.None):

- **The tables (F1).** `appendRow` and `upsertRow` read their file with `readText(file, '')`. The empty text holds no
  table, so the header, its separator and the one new row were written as the whole file: EVIDENCE.md from 14 lines and
  3 rows to 4 lines and 1 row, SOURCES.md from 11 lines to 4, for every page collected - and each page reads the file
  the page before it wrote. `applyRequest` read the contract three times: all three refused, DISCOVERY.md went from 38
  lines, two unknowns and its Build intent to 4 lines and one row, and the collector committed it and pushed it to the
  builder; the second alone refused, the request was given a second U-1 row.
- **The plans (F2, and the two candidate findings of round 3).** `applyRequest`'s reading of research/plan.json refused
  was "research/plan.json is missing", and the request was refused for good, its refusal pushed. research.mjs read its
  plan three times - its text judged, then the checks, then the run: refused, it was "does not exist - nothing to
  collect", or the default plan, "has no queries and no urls", or a run of nothing that exited 0 and was recorded
  collected. A run stopped by the credits read its plan back with `readJson(..., {})` and wrote `{"maxScrapes":1}` over
  it, its searches and pages gone. A resumed request whose plan or contract reading was refused was "partial request
  plan is invalid", or "U-1 is not a row of research/DISCOVERY.md", refused for good, its partial result rewritten.
- **The ledger (F3, and the class).** `runOutcome`'s reading refused as the child ended had no entry of the run's, so a
  run whose one fetch failed was recorded collected, its builder told to read captures never written. `assertAppendable`
  read as no ledger made the next entry seq 1 with the genesis `prev`, appended after the entries already there - seqs
  1, 2, 1, a chain the kit broke itself, which handoff and preflight refuse - whenever the program let the append
  through. `collectOne`'s reading refused made every capture a stray, the page paid for again and its entry chained the
  same way. `rebuildLedger` verified the chain from one reading and rebuilt it from a second, and a second reading
  refused held no entries: the ledger was written over with the migration boundary alone. `repairLedgerTail` read back
  the ledger it had just written, and a refused reading was a chain with nothing to break: a repair that a chain broken
  before the tail refuses was kept.
- **The map (the class).** decompose read MAP.md with `readText(file, '')`. The empty text holds no judged rows, so the
  redraft went over a judged map without `--force` and kept no backup - a dry run too, which writes where there is no
  map.

## Decision

1. **One reader tells the answers apart** (core.mjs). `readFileState(p, { retry, maxBytes })` reads a file once and
   answers `{ text, size }`; `{ absent: true }` for ENOENT and nothing else; `{ unreadable, code }` for a look or a
   reading the system refused, `code` the system's; `{ unreadable, notFile: true }` for something other than a file in
   its place, never opened (a fifo would hang the read, which `readText` guards against too); or `{ oversized: true,
   size }` for a file larger than `maxBytes`, no byte of it read. The private reader requests.mjs had for the request
   and its result (ADR-0237, round 3) is now this one. `retry` tries a look or a reading refused with EPERM, EBUSY or
   EACCES again on Windows, as a held rename is (`renameRetrying`: 20 ms doubling, about 0.6 s in all); anywhere else,
   and for every other code, the answer stands at once.
2. **Where the kit reads a file and then writes it or acts on what it holds, a file that is there and cannot be read
   is refused** (`readTextOrAbsent(p, absent)`): the text; `absent` for a file that is not there; otherwise, once the
   retries are spent, `FILE_UNREADABLE`, naming the file as the working folder shows it and why ("cannot be read
   (EBUSY) - another program may be holding it, or this account may not be allowed to read it"), and saying that
   nothing was written to it. Its readers: the row writers and the checks before them (`appendRow`, `upsertRow`,
   `assertTablesWritable`, `assertHeadersWritable`); the ledger where the kit chains onto it, rebuilds it or decides
   from it (`assertAppendable`, `rebuildLedger`, and `readLedger(root, { strict: true })` in `collectOne`, in
   `runOutcome` and for the cycle's starting point); `applyRequest`'s plan.json and contract, `contractUnknownStatus`,
   and a resumed request's plan; decompose's map; the usage lines `runOutcome` reads. `readText`, `readJson` and
   `readLedger` without `strict` are unchanged, and so is every reader that only reports.
3. **Each file is read once, before the first write, and what is written comes from that reading.** `applyRequest`
   reads plan.json and the contract before it writes anything, judges the contract's table, numbers the new row and
   appends it from the one text (`assertTablesWritable`'s third element, `appendRow`'s `text`), and takes the run's
   settings from the plan it wrote, not read back (`planFrom`); it returns that run's plan. `collectOne` numbers the
   evidence row and appends it from one reading of EVIDENCE.md, and asks `recentlyGone` with the ledger it read under
   the lock. `assertAppendable` asks its three questions of one reading. `rebuildLedger` verifies and rebuilds from one
   strict reading, and `repairLedgerTail` judges the chain on the text it wrote. research.mjs reads its plan once,
   judges that text and runs the plan it judged. A run stopped by the credits writes the plan the collector wrote for
   it with the pages left. The cycle's starting point in the ledger is read before `applyRequest`'s writes.
4. **What each caller does with the refusal.**
   - A writer refuses and writes nothing: no row, no appended entry, no rebuilt ledger, no map - decompose before it
     searches, a dry run too.
   - The research run refuses, before the fetch, a ledger or a table `collectOne` cannot read under its lock, so no
     page is paid for; a table it can read then and cannot read after the fetch is the residual named under
     Consequences. `runResearch`'s checks before the first fetch carry `beforeSpending`, so research.mjs exits 2 with
     the message and reports a measured 0 to auto-collect, as for its other refusals before spending (ADR-0237's
     amendment of 2026-11-09). research.mjs names a plan it cannot read as one it cannot read, before spending, where
     it said "does not exist".
   - The collector waits, as the request and its result do since round 3: a request whose contract, plan.json, tables,
     ledger or resumed plan cannot be read - before its reservation, or after it and before the research child, settled
     at 0 - waits, its row naming the file and why; nothing is collected or written for it until a check can read the
     file, and the check that can collects it. A new topic cannot wait once its folder is scaffolded - the next check
     would find the folder and refuse the request as one that "already exists" - so a file of its new folder that cannot
     be read then refuses it, in words that name the file and say that another program may have been holding it.
   - After the research child has run, a ledger or usage lines that cannot be read leave the run settled at what it
     measured, and no result is written or committed: the request waits, its row saying that what the run's fetches came
     to is not known. research/ keeps what the run wrote, uncommitted; once it is committed, a later check collects the
     request again, a page the run captured a cache hit, and records it by its evidence.
5. **This is not the trigger ADR-0237 left the owner** - a refusal research.mjs makes before its first provider call
   held back rather than failed. A file the research child cannot read is still a refusal of the child's, failed in its
   words with the queue paused, as the amendment of 2026-11-10 (round 2) has it. What waits here is what the collector
   reads itself, before it writes, as the request and its result already wait.

## Rejected alternatives

- **Changing `readText` and `readJson` to throw for a file that is there and cannot be read.** About ninety callers, most
  of them reports that read such a file as one that is not there and write nothing - the gate among them, whose own
  unknowns ADR-0235 decided apart. A throw in each moves verdicts and exit codes the class does not reach, and turns
  reports into crashes. The reader that tells the answers apart is used where the kit writes or acts.
- **Retrying without refusing.** A program that holds the file past the retries leaves the same overwrite.
- **Refusing without retrying.** A scanner's hold of a few milliseconds, the common case, would stop a page's row writes
  and a collection that about 0.6 s of retries rides out, as the kit's renames onto the same files already do.
- **Longer retries.** Every wait blocks a run under the lock and the panel's event loop (the readings are synchronous),
  and the rename that ends each of these writes gives up after the same 0.6 s anyway.
- **Holding back a request whose research child refused a reading, rather than failing it.** ADR-0237's trigger left to
  the owner, not a bug fix: it changes what the builder is told, and the contract row and the plans written before the
  child ran would have to be dealt with.
- **For a new topic, undoing its scaffold, or remembering it in the panel's memory.** A removal of the folder
  new-project and decompose wrote is a removal the kit makes nowhere else, and another program can refuse it the same
  way; a memory is lost at a restart, and the next check meets the folder again. Refused in words, the builder asks
  again.
- **Judging the run at the next check from starting points kept in memory, or writing an outcome after a ledger that
  cannot be read.** A memory is lost at a restart, and an operator's run in a terminal adds entries meanwhile; an outcome
  decided without the run's entries is F3 itself - "collected" over failed fetches - or "failed" over pages the builder
  could read.
- **Reading the tables before the fetch and writing the rows from that reading.** The fetch takes seconds, and an edit
  made meanwhile - an operator's editor, a sync - would be written over by a row written from the older text. The ids
  are taken from the table on disk as the row is written, and so is the text.
- **The cycle's starting point in the ledger as a size taken with `stat`.** `runOutcome` compares entries, not bytes,
  and one reading before the writes refuses before anything is written.
- **A code per file** (`TABLE_UNREADABLE`, `LEDGER_UNREADABLE`, ...). One condition with one remedy - let the other
  program go, or fix the permission - and the message names the file.
- **The system's code as the refusal** (EBUSY passed on). `writeFailure` answers those codes as "could not write
  <file>", which a reading is not, and a code the entrypoints do not name prints a stack under exit 1.

## Consequences

- A file another program holds for longer than about 0.6 s stops the run that would have written it, named, with
  nothing written to it; a collection waits on it, named, and the next check collects. A file that stays unreadable - a
  permission, a directory in its place - refuses each run and keeps its request waiting, named, until it is fixed.
- A run refused this way after its first fetch exits 2, as for the kit's other refusals after spending; under the
  panel such a run is charged at its reservation, unmeasured (ADR-0237's amendment of 2026-11-09). A row whose
  table the checks before the fetch could read and the writer, after the fetch, could not, is not written: the capture
  and its ledger entry stand without the row, and the next run takes the capture for a cache hit. That window is the
  fetch's length, where every reading refused in it wrote the table over.
- Fewer readings: the contract is read once where it was read three times, research.mjs's plan once where it was read
  three times before the run and again after it, the ledger once in `assertAppendable` and in `rebuildLedger` where
  twice.
- A run whose outcome the collector cannot read leaves research/ uncommitted, and the cycle waits on it, as on any
  uncommitted change there, until it is committed: the collector never commits a run it could not judge.
- Not covered: readers outside the collector, the research run and the writers of the tables and the ledger - among
  them new-project's merge of a file it shares with the operator and the backups `--force` keeps, the edit-time hook's
  installer reading the settings it adds its hook to, the brief's draft over an authored brief, and `registerPrior`'s
  courtesy refusal (the gate judges the prior's order itself). Each reads with `readText` as before; the trigger below
  names them.
- Tests: twelve new, offline; none changed. In `corpus.test.mjs`: `appendRow` and `upsertRow` with their reading
  refused, both files unchanged byte for byte. In `collect.test.mjs`: a research run whose evidence table, sources table
  or ledger cannot be read fetches nothing and writes nothing. In `provenance.test.mjs`: an entry is never chained onto a
  ledger the writer cannot read; a rebuild whose later readings are refused keeps every entry, and a repair that a chain
  broken before the tail refuses is not kept. In `decompose.test.mjs`: a judged map that cannot be read is not redrafted
  over, by a run or a dry run. In `requests.test.mjs`: `applyRequest` with plan.json or the contract refused writes
  nothing, and with only the contract's second reading refused gives the next id; a request over the size cap is
  refused by its size and never read. In `auto-reservation.test.mjs`: a request whose contract or plan.json cannot be
  read waits and the next check collects it, and a new topic is refused naming the file; a run stopped by the credits
  keeps its plan whole; a resumed request whose plan or contract cannot be read waits and the next check resumes it; a
  run whose ledger cannot be read as the child ends is not recorded collected, and a later check fails it by its
  evidence. In `cli.test.mjs`: research.mjs names a plan it cannot read, and runs the plan its one reading judged. No
  test asserts a time.

## Trigger to revisit

- A request seen waiting or failed for good on a file another program held for longer than the retries: then a longer
  wait, with the rename's, or the owner's trigger of ADR-0237 for the child's refusals.
- A capture seen left without its row by a table refused after the fetch: then the row written at the next run's cache
  hit.
- A report found to act on a reading it could not make - a verdict that moves, a file it writes: then that reader moves
  to `readTextOrAbsent`.
- The readers named under Not covered, when their commands are next changed: the same reader, a refusal, nothing
  written.
