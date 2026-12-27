# ADR-0252 — A file that is there and cannot be read is no answer: a writer refuses it, and the collector waits on it

- **Date:** 2026-11-10
- **Status:** accepted; amended, the last time 2026-12-26 (a refused write is waited on too); superseded in part by ADR-0303 (a
  save over a config that does not parse is refused, whatever the snapshot holds)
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

## Amendment, 2026-11-10 - the readers named not covered refuse too, and the audit manifest, the install state and the machine config

The Consequences above named readers not covered - new-project's merge of a file it shares with the operator, the
backups `--force` keeps, the installer's reading of the settings it adds its hook to, the brief's draft, and
`registerPrior`'s courtesy refusal - and the sweep that found them found two more of words: an audit already at its
name, and the tail repair's first reading. They are changed here, with three found by sweeping the class again: every
`readText` or `readJson` with a fallback followed by a write of the same file, or by a decision of what to write.
Measured on `39ca53f` with probes, each reading refused by a stubbed `fs.readFileSync` throwing EBUSY, as the tests
above refuse them:

- **The edit-time hook's settings** (`readSettings`, installer.mjs). The refused reading was `{}` and readable:
  `install-hooks` wrote the runtime's settings file back holding the kit's hook alone - the operator's other settings
  and hooks gone - beside a dated backup written empty, and `--uninstall`, finding nothing left once the kit's hook was
  taken out, deleted the file.
- **The brief** (`renderBrief`). The empty text is the template, so an authored brief was drafted over without
  `--force`, its answers gone and no backup kept.
- **The scaffold** (`scaffoldProject`). The merge read a shared file twice: with the second reading refused it wrote
  .gitignore as the kit's lines alone, the operator's rules gone, and with every reading refused it skipped the file as
  kept, the kit's rules not added. `--force` kept no backup of a file it replaced, and its guard of a collected corpus
  counted no ledger entries and wrote templates around the corpus.
- **An audit already at its name** (`writeAudit`). Refused as "these bytes differ" (`IMMUTABLE_AUDIT`), which a reading
  that was never made cannot say.
- **The prior** (`registerPrior`). A collected corpus's refusal said the ledger "records no collection" and told the
  operator to restore it with `git checkout`, which drops every entry not yet committed, or to remove a capture, which
  is evidence; and with no capture beside the scrapes the ledger recorded, its two readings refused and the append's
  let through, the prior was chained after them - a late prior the gate fails and the ledger keeps.
- **The tail repair's first reading** (`repairLedgerTail`) answered `ledger-missing` of a ledger on disk, and
  `doctor --fix-arity` printed it.
- **The audit manifest** (`readManifestState`, found sweeping). Read as `{}`, readable and empty, the render started
  the topic at v0.1 again - a second v0.1 - and wrote index.json back holding that one version, v0.1 to v0.3 gone; and
  so with only the later of the render's four readings refused.
- **The install state** (`readInstallState`, machine.mjs, found sweeping). Read as none, a re-install of the commit gate
  recorded no hooks folder it had replaced, in the state and in git - every kit update runs `install-hooks` right after
  `deploy` writes the state - so the operator's own hooks no longer ran, and `--uninstall` left `core.hooksPath` unset
  instead of restoring it. `deploy` read the state five times and wrote it back from the last reading.
- **The machine config** (`saveConfig`, found sweeping). The empty text does not parse, so the save was written from
  the last-good snapshot, losing what the operator had written since a reader last refreshed it; and with no snapshot,
  or the snapshot refused too, `install-hooks --role` - the remedy `CONFIG-UNREADABLE` gives, "does not parse", of a
  file that may parse - wrote the role alone over every other setting.

Decided, as items 2 to 4 above decide for the collector:

1. **Each reads through `readFileState` or `readTextOrAbsent`, once, before its first write, and refuses a file that is
   there and cannot be read, `FILE_UNREADABLE`, with nothing written.**
   - `readSettings` answers `unreadable`, and `installEditGate` and `removeEditGate` refuse it, `{ ok: false, reason }`,
     before a backup, a removal or a dry run's answer.
   - `readInstallState(env, { strict: true })` refuses a state it cannot read. `installCommitGate` and
     `removeCommitGate` read it before `git config` or a dry run's answer and refuse, "The commit gate was not
     installed." or "... was not removed."; `deploy` reads it once, before anything is written, refuses with "No
     deployment files were changed.", and writes the state back from that reading.
   - `saveConfig` reads the config, and the last-good snapshot where the config does not parse, with
     `readTextOrAbsent`; a config that does not parse with no snapshot is `CONFIG-UNREADABLE` as before.
   - `renderBrief` reads the brief it would replace, with `--force` too.
   - `scaffoldProject` reads, before its first write, the ledger `--force` guards, each file it merges the kit's rules
     into or `--force` replaces, and each template it writes; the merge and the backup are written from that reading.
   - `writeAudit` reads the manifest once under the lock, and the slug it continues, the version and the manifest it
     writes back come from that reading (`readManifestState` answers `unreadable`). Every audit already at its name is
     read before the first is written: other bytes are still `IMMUTABLE_AUDIT`, now refused before anything is written
     and named by `audit` (ADR-0250's amendment of this date), where the main audit had been written first and the
     command printed a stack.
   - `registerPrior` reads the ledger with `readLedger(root, { strict: true })` both times, and `repairLedgerTail` with
     `readTextOrAbsent`.
2. **The commands name it.** `brief`, `new-project` ("Nothing was scaffolded."), `audit`, `doctor --fix-arity` ("No
   repair was made.") and `install-hooks` print the message and exit 2, as research.mjs does, and the panel answers a
   key save it refuses with 409 and its words. The commands name the whole of `NAMED_RUN_REFUSALS`, so a lock another
   run holds is named too where `audit` and `doctor --fix-arity` printed a stack under exit 1. The installer's
   refusals are values, which `install` and `install-hooks` already print.
3. **The reports stay reports.** `settingsState` (doctor) answers a settings file it cannot read as before, no
   registration, and the installer its remedy names refuses that file by name. `readInstallState` without `strict`
   (doctor, the drift report), `readMachineConfig` (fail-closed, as decided before), `readAuditFile` and the manifest's
   readers for `--list`, `--show` and `--zip`, `missingKitLines` and new-project's hints read as before: they write
   nothing from what they read. (Not quite of `readMachineConfig`: from a good read it still refreshes the last-good
   snapshot, ADR-0221; it writes nothing over one it could not read.)

**Freeze (ADR-0117).** The refusals are `FILE_UNREADABLE`'s, decided above, at more readers, and the installer's
`{ ok: false }`; no command, flag, configuration key, error code or file format is added. The freeze is lifted for them
by the owner's instruction of 2026-11-06 to do every fix the audits found (the brief
`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item).

Rejected alternatives:

- **The installer throwing, as the library's writers do.** Its refusals are values its callers print - `install` the
  deploy's `refused`, `install-hooks` each gate's `reason` - and a throw would end the command with a stack where it
  reported.
- **`settingsState` refusing too.** It is doctor's report; a throw there turns a report into a crash, as the first
  alternative set aside above says of `readText`.
- **Judging each audit as it is written**, as before. A later audit refused left the main audit written and no manifest
  naming it: a version on disk the manifest does not hold.
- **One reading of the manifest, before the lock.** Another render can write it before the lock is taken; the reading
  under the lock is the one the render writes back, and the reading before it, kept, refuses a corrupt manifest before
  the gate is run.
- **Saving from the snapshot when the config cannot be read.** The snapshot is as old as the last reader that refreshed
  it, and a setting written by hand since is lost without a word.

Consequences:

- A settings file, an install state, a machine config, a brief, a scaffolded file, an audit, a manifest or a ledger
  another program holds for longer than about 0.6 s stops the command that would have written it, named, with nothing
  written; one that stays unreadable - a permission, a directory in its place - refuses it each time until it is fixed.
  A directory where new-project merges .gitignore, skipped as kept before, is refused by name; a directory at
  research/BRIEF.md is refused at the reading, where `brief --force` named the write it could not make.
- Fewer readings: the install state once in `deploy` where five times, the manifest twice in a render where four times.
- Tests: ten new, offline, and one changed. In `doctor.test.mjs`: the installer refuses a settings file it cannot read -
  install and uninstall, their dry runs too - and an install state it cannot read - install, uninstall and deploy, and
  their dry runs - keeping the hooks folder it records. In `brief.test.mjs`: an authored brief the drafter cannot read
  is never drafted over, `--force` too. In `scaffold.test.mjs`: `--force` over a collected corpus, its backup and the
  merge refuse a file they cannot read with nothing written, and the merge read once keeps the operator's lines. In
  `audit.test.mjs`: a render refuses an audit or a manifest it cannot read, and never writes the manifest back without
  its versions. In `prior.test.mjs`: `registerPrior` offers no restore and chains no prior late. In
  `provenance.test.mjs`: the tail repair refuses a ledger it cannot read and repairs it once it can. In
  `machine.test.mjs`: a save refuses a config or a snapshot it cannot read - a snapshot older than the config, none, a
  config that does not parse - and `install-hooks --role` names it. In `panel.test.mjs`: a key save refuses it, 409, in
  its words. In `cli.test.mjs`: brief, new-project, audit, doctor --fix-arity and prior name a file they cannot read,
  exit 2, no stack, nothing written; the test of `brief --force` over a directory at research/BRIEF.md now expects the
  reading's refusal, as decompose's map does. No test asserts a time.

Trigger to revisit: the trigger above stands for readers not yet found. Left as reports, by name: `handOnState`'s
reading of the replaced hooks folder's pre-commit, whose refused reading is recorded as another program's hook, which
doctor names; `readAuditFile` in `continuedSlug`, whose refused reading of an old record's topic starts a new chain,
nothing lost, and the command says "started a NEW topic"; and `collectedOnDisk`'s reading of EVIDENCE.md in prior.mjs,
which counts only rows with no capture beside a ledger with no scrape. A loss seen through one of them moves it to
`readTextOrAbsent`.

## Amendment, 2026-11-13 - an install state that does not parse, the topic guard's plan, a capture on record held, the mode saved first, the words after a fetch, and install-hooks' exits

Round 5 of the phase-2 review of the locks (2026-11-13) ran this ADR's class again against `8657276`, the amendment
above, and found four readers the sweeps had not reached, one ordering the amendment introduced, and words it wrote.
Each was measured on `8657276` with probes - a stubbed `fs.readFileSync` throwing EBUSY, as the tests refuse a reading,
and on Windows a .NET handle opened without sharing:

- **F1 (data). An install state that does not parse.** The installer's reading (`readInstallState`'s `strict`) refused
  a state it could not read, but one that is there and does not parse - a hand edit, a sync's merge, a file a fault cut
  short or to nothing - was read as none and written back: a re-install recorded no hooks folder replaced, in the state
  and in git, so the operator's own hooks no longer ran, and the uninstall left the kit's gate in place.
- **F2. The topic guard's plan.** decompose's `resolveTopic` read plan.json through `readCorpus`, without the retry, and
  a refused reading was "this project has no topic yet": without `--topic` the help was printed after it, and
  auto-collect recorded the help's last line as the topic request's failure, for good; with a `--topic` naming another
  project, the guard accepted it.
- **F3 (security). The mode saved last.** `install-hooks --mode` saved the mode in `installEditGate`, after the settings
  file was written: a config another program would not let the save read refused the run halfway - the commit gate
  installed, the settings file rewritten for the new mode, the config keeping the old one - under "Nothing was written
  to it".
- **F4 (money). A capture on record held.** A fresh capture of the page, held by another program when the run read the
  captures and again when it read them under its lock, was no capture to the cache decision: "not collected", and the
  page was paid for again, under a second capture and a second row.
- **F5. An old record's audit** (`readAuditFile` in `continuedSlug`, left as a report by the trigger above): ADR-0250,
  amended the same day.
- **F6 (words). A refusal after the fetch.** A table refused once the page was fetched - the window the Consequences
  above name - said "run again"; the next run takes the capture for a cache hit and writes no row for it. *(Since 2026-12-25
  that run writes the rows, and the refusal says so: ADR-0240, amended.)*
- **F7 (words). The prior's read-back.** `prior` judged the registration it had just made from the ledger read back
  after it, not strictly: a reading refused there was no ledger, and a prior on record before every page was "the gate
  will fail it", exit 1.
- **F8 (words). A directory in a file's place** was told to "put the file back" where no file had ever been - a folder
  named research/BRIEF.md in a project with no brief yet.
- **F9 (docs). install-hooks' exit.** Item 2 of the amendment above, and the CHANGELOG, said install-hooks names a file
  it cannot read and exits 2; for the install state and the settings file it exits 1.

Decided, as item 1 of the amendment above decides for the readers it names:

1. **An install state that does not parse to an object is refused as one that cannot be read** - an empty file too, and
   JSON that is not an object - by the installer's reading: install, uninstall and deploy, dry runs too, before
   anything is written, in words naming the file and what it records: "install.json does not parse (...). It is
   the installer's record - the hooks folder the commit gate replaced and hands on to, the projects bound, the skill
   hashes - and each install writes it back: read as no record, they would be lost. Nothing was written to it; repair
   it - or move it aside, which forgets what it records - then run again." The code, `INSTALL_STATE_UNPARSED`, is the
   library's: the installer answers it as a value, `{ ok: false, reason }`, as it answers `FILE_UNREADABLE`. Doctor's
   reading reports, as before.
2. **`resolveTopic` reads plan.json once, through `readFileState` with the retry**, and a reading refused past it
   answers `FILE_UNREADABLE`'s words with `unreadable`; `decompose` prints them alone and exits 2, with or without
   `--topic`, so the refusal is the last line printed. A duplicate key is refused from that reading, in its words as
   before; a plan.json that does not parse still holds no topic, and the gate names it.
3. **`install-hooks` saves the role, the posture and the mode in one save, before anything else is written**, and
   `installEditGate` writes the settings file and its backup alone. The dry run asks the save's question and writes
   nothing (`saveConfig`'s `dryRun`), so it refuses what the run would refuse. The mode is saved where the edit gate is
   installed, as before.
4. **A capture on record that the index lacks is read again, as a writer reads** (`heldCaptures`, collect.mjs): when the
   cache decision finds no capture for the page, each capture the ledger's scrapes or the evidence rows name for it, in
   any spelling of its URL or the URL it was asked for, that `readCaptures` would read and did not, is read through
   `readTextOrAbsent`. One still held, or one this account may not read, refuses the run before the fetch,
   `FILE_UNREADABLE`, nothing paid or written; one read is indexed and the decision asked again; one gone is left as
   the index left it. The common case, every capture on record indexed, reads nothing.
5. **A named refusal met after the fetch says what it leaves** (`afterFetch`): "The page was fetched before this refusal:
   its capture <file> and its ledger entry are kept, and the next run takes the capture for a cache hit and writes no
   row for it - add its row to research/EVIDENCE.md by hand, with the page's URL, the capture's date and <file> in the
   Raw cell", and the page's row to research/SOURCES.md where that was not written either.
6. **`registerPrior` returns what it read under its lock** - the ledger's entries with the entry it chained, and the
   captures and rows on disk it counted - and `prior` judges the registration from them, reading nothing again.
7. **A directory in a file's place**: "Nothing was written to it; move it out of the way - putting back the file it
   replaced, if it replaced one - then run again."
8. **install-hooks exits 2 for a machine config it cannot read or save, and 1 for a gate the installer refused** - an
   install state or a settings file it cannot read among the reasons - as for the installer's other refusals. The code
   stays, the words are corrected: the installer's refusals are values its commands print as a gate not installed,
   exit 1, and a second exit for two of their reasons would split one vocabulary. Item 2 of the amendment above is to
   be read so; the CHANGELOG's entry is corrected.

**Freeze (ADR-0117).** Item 1 is a new refusal, with a new code the commands never print; items 2 and 4 are
`FILE_UNREADABLE`'s refusal at two more readers. The freeze is lifted for them by the owner's instruction of 2026-11-06
to do every fix the audits found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the
owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per
item). Items 3 and 6 change an order and a return value, items 5, 7 and 8 words. No command, flag, configuration key or
file format is added.

Rejected alternatives:

- **Keeping git's `fetchproof.previousHooksPath` as the record when the state does not parse** (the review's "at the
  least"). It changes which record wins, on paths no finding reached; refused, both records stay as they are, and the
  operator repairs the one that is damaged.
- **Reading an empty install state as none**, as an empty config is read. The kit never writes an empty state, and a
  re-install over one unset git's record of the hooks folder it had replaced.
- **Saving the mode after the settings file, from a strict reading of the config in `installEditGate`** (the review's
  fix). A second reading of a file the run may just have saved, and still a write after the settings file: refused
  there, the settings file stays written for a mode the config does not hold.
- **Reading every capture strictly when the index lacks one.** Every capture of the corpus would be read again for one
  page, and the run refused for a capture of another page; the capture the decision needs is the page's.
- **Writing the row at the next run's cache hit** (the trigger above). A cache hit that writes a row is a change beyond
  the finding - a row for a fetch the run did not make, and a second writer of rows; the words name the row to add.
- **Reading the ledger again, strictly, after the registration.** That reading can be refused too, and the lock's
  reading is the one the entry was chained from.
- **install-hooks exiting 2 for the install state and the settings file**, as the words said. The installer answers
  every refusal as a value; a code for two of them would make `install-hooks` tell apart what `install` and doctor do
  not.

Consequences:

- An install state left empty, cut short or not an object stops install-hooks, its `--uninstall` and `deploy`, named,
  until it is repaired or moved aside; moved aside, the next install records what it finds, as on a fresh machine.
- The role, the posture and the mode are saved before the gates are installed: a gate refused after the save, exit 1,
  leaves them saved, as the role and the posture were before; running install-hooks again once the reason is fixed
  writes the gate for them.
- A capture on record that the index lacks is read once more for its page; a capture held past the retry stops the
  run, named, where it was fetched again.
- A run refused after the fetch still leaves the capture without its row - the window is the fetch's length, as the
  Consequences above say - and now names the row to add.
- Tests: eight new and two changed, offline. In `doctor.test.mjs`: an install state cut short, empty or an array is
  never written back - install, uninstall and deploy refuse it, their dry runs too, naming the file. In
  `machine.test.mjs`: the installer's reading refuses a state that does not parse to an object and reads none as none;
  `install-hooks --mode` over a config another program will not let it read writes nothing, its dry run refusing too.
  In `decompose.test.mjs`: a plan.json another program will not let decompose read refuses its topic guard, with or
  without `--topic`, the command's refusal its first line and its last. In `collect.test.mjs`: a fresh capture of the
  page another program holds pays for nothing and writes nothing; a table refused after the fetch names the capture it
  leaves and the row to add, and the next run is the cache hit the words say. In `prior.test.mjs`: a registration whose
  ledger another program holds once it is appended is reported as made before any page was collected. In
  `hardening.test.mjs`: a reading or a look refused with EPERM, EBUSY or EACCES is tried again on Windows - read on the
  third try, refused after the sixth - and refused at once elsewhere or for another code, which the review found no test
  proved. Changed: `prior.test.mjs`'s first test reads `registerPrior`'s new return; `cli.test.mjs`'s test of `brief
  --force` over a directory at research/BRIEF.md asserts the new remedy. No test asserts a time.

Trigger to revisit: a capture seen held past the retry at its page's fetch - then a longer wait for captures; an empty
install state found written by the kit - then an empty one read as none; and the readers this ADR's triggers name, as
before.

## Amendment, 2026-11-13 - between a fetch and its ledger entry the run waits and the page is recorded, a page's refusal is measured, the render reads its corpus as a writer, and an install state moved aside keeps git's record

Round 6 of the phase-2 review of the locks (2026-11-13, fresh eyes on `364f88c`, the amendment above as built) found
five gaps, each measured on `364f88c` with probes: stubs throwing EBUSY or EPERM, and on Windows a .NET handle opened
with FileShare.Read, which shares reads and refuses writes, as a sync or backup client reading a file does.

- **F1 (money). Between the fetch and the ledger entry.** Once a page was fetched, `collectOne` read the ledger again to
  chain the entry (`assertAppendable`), appended the entry once (`appendLine`, one `fs.appendFileSync`), and read the
  capture it had just written back once for its hash (`bodyHashOf`, one `fs.readFileSync`) - the source sibling too,
  outside `writeSource`'s try. A moment's hold on either file stopped the run with the page paid for and no entry
  recording it, and the run again took the capture for a stray (ADR-0240) and paid for the page again: a sync client
  reading the ledger for 1.5 s refused the append 19 ms into its hold. The words said "Nothing was written to it; run
  again", or "could not write" of a capture the kit had only read.
- **F2 (data). An install state moved aside.** The amendment above refused a state cut to nothing and offered "move it
  aside, which forgets what it records", the one remedy an empty file has. Moved aside, the next install took
  core.hooksPath, the kit's own gate, for the folder it replaced, recorded none, and unset git's
  `fetchproof.previousHooksPath`, the record the hooks hand on to; an uninstall in its place left the kit's gate. The
  amendment's first rejected alternative said "both records stay as they are"; the next install unset one of them.
- **F3 (data). The audit render's corpus.** `writeAudit` read the corpus with `readCorpus`, whose readers answer "no
  table" for a reading another program refused: an EVIDENCE.md held for one reading was a corpus with no evidence, and
  `audit --force` wrote it as a new immutable version with a failing gate, recorded as the latest; without `--force` the
  render was refused as "the gate fails", which was not the cause.
- **F4 (task). A page's refusal under auto-collect.** A refusal met on a page - a capture on record held past the retry
  (item 4 of the amendment above), a table or the ledger another program holds - comes after `runResearch`'s checks
  before the first fetch, the only refusals marked `beforeSpending`, so research.mjs exited 2 and reported nothing on
  the private channel. auto-collect read the run as unmeasured: the request failed for the builder as "collection
  accounting unavailable", its whole reservation charged and the queue paused, though no page had been fetched.
- **F5 (words). A table's write refused after the fetch.** A table whose reading is shared and whose write is not let
  the kit read it once the page was fetched, and refused the rename onto it, EPERM. `afterFetch` added its words to the
  kit's own refusals alone, so the refusal said "could not write research/EVIDENCE.md" and named neither the capture it
  left nor the row to add.

Decided:

1. **Between the fetch and the entry, the ledger's reading, the append and the capture's reading wait out another
   program's hold, and the page is recorded** (F1). Each is tried again as a held rename is - the ledger's reading
   through `readTextOrAbsent` (`assertAppendable`), the append through `appendLine`'s `retry`, the capture's reading
   for its hash through `readFileState`, as bytes (`bodyHashOf`) - and for an entry recording a fetch already paid for
   (`appendFetch`'s `fetched`), a sharing violation (EBUSY) past those tries is waited out, half a second at a time, for
   as long as a collector waits on another's lock (`LOCK_WAIT_MS`, 120 s): the run waits under its lock, and the page
   is recorded. A permission or a read-only file (EPERM, EACCES) does not pass by waiting, and stands after the first
   0.6 s; an append that wrote a part of its line is not tried again, so no whole line is welded onto a torn one. The
   entry is chained from the ledger as it stands at the append, as before. The source sibling's hash is read inside
   `writeSource`'s try: refused, the source is not kept (`sourceOmitted`), and the page is still recorded.
2. **A refusal still standing between the fetch and the entry says what it leaves** (F1): "The page was fetched before
   this refusal and its capture <file> written, but no ledger entry records the fetch: a later run takes the capture
   for a stray and fetches the page again" - ADR-0240's cost, said where it is paid. The hash's reading is said as a
   reading: "<file> cannot be read (EBUSY) for its hash - another program may be holding it, or this account may not be
   allowed to read it."
3. **A write the system refused after the fetch is told what it leaves** (F5). `afterFetch` takes `writeFailure`'s codes
   too, and its sentence follows `writeFailure`'s words (`err.leaves`): "could not write research/EVIDENCE.md: EPERM
   (...). The page was fetched before this refusal: its capture <file> and its ledger entry are kept, ... add its row
   to research/EVIDENCE.md by hand, ...".
4. **A page's refusal carries what the run had paid for when it came, and research.mjs reports it** (F4). A refusal
   thrown after a page's fetch is marked `spent: 1` (`collectOne`), and `runResearch`'s page loop marks each refusal it
   meets with `measured`: the pages paid for before it, and that page where it was fetched first. research.mjs sends
   `measured` on auto-collect's private channel before it exits 2, for a refusal of the kit's own or a write the system
   refused, as it sends 0 for its refusals before spending; a crash is thrown on, unmeasured, as before. auto-collect
   settles the request at what the run measured and fails it in research.mjs's words. A measured 0 with a failed exit
   is read as the amendment of 2026-11-10 to ADR-0237 reads a refusal before the first provider call - nothing charged,
   the queue paused in research.mjs's words - and the pause now says "research.mjs refused before it paid for a page",
   true of both, where "before its first provider call" is not true of a refusal met after the run's searches. A
   measured page or more pauses nothing, as before (ADR-0149, decision 4). *(Amended below, 2026-11-13, item 1: it
   pauses too, the page charged - with no pause, one check ran every queued request into the same refusal.)* Item 4 of this ADR's Decision covers the
   page's refusals so, and its Consequences' "charged at its reservation, unmeasured" no longer holds: such a run is
   charged what it measured.
5. **The audit render reads its corpus as a writer reads** (F3). `readCorpus(root, { strict: true })` reads the
   contract, the tables, the map, the brief, the plan, kit.json and the ledger through `readTextOrAbsent`, and
   `writeAudit` reads so: one that is there and cannot be read refuses the render, `FILE_UNREADABLE`, `--force` too,
   with nothing written, and `audit` names it, exit 2. `readCorpus` without `strict` is unchanged, and the captures are
   read as `readCaptures` reads them.
6. **An install state moved aside keeps git's record of the hooks folder** (F2). With no record of the kit's gate in the
   state - moved aside, as the refusal offers, or deleted - and core.hooksPath already this kit's own gate, the folder
   the gate replaced is the one git records, `fetchproof.previousHooksPath`, which the hooks hand on to, judged as the
   install judges every hand-on (ADR-0141): `installCommitGate` keeps it, in git and in the state, and
   `removeCommitGate` restores it, knowing the gate by its path (`kitHome`'s githooks, the folder the install sets). A
   state that does not parse is still refused, as the amendment above decides. The refusal's words: "move it aside,
   which forgets the projects bound and the skill hashes it records and keeps the hooks folder git records itself (git
   config --global fetchproof.previousHooksPath)". The amendment's first rejected alternative stands for a state that
   does not parse; its reason, "on paths no finding reached", no longer holds for a state that is not there, which F2
   reached; and with this item its "both records stay as they are" is so.

**Freeze (ADR-0117).** No command, flag, configuration key, error code, check or file format is added: item 5 is
`FILE_UNREADABLE`'s refusal at one more writer, item 4 the existing accounting message sent on one more exit, items 1
and 6 change what is read and what is kept, and items 2 and 3 and the pause change words. The freeze is lifted for them
by the owner's instruction of 2026-11-06 to do every fix the audits found (the brief
`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item).

Rejected alternatives:

- **The readers' 0.6 s alone, for the append and the hash's reading** (part of the review's smallest fix). The review's
  sync client held the ledger for 1.5 s, and the page was paid for again. This ADR set "longer retries" aside for its
  readers: a wait under the lock and in the panel's event loop, before a rename that gives up after 0.6 s anyway. These
  two waits come after a fetch already paid for, in the research child - auto-collect runs research.mjs as a child, and
  no panel process calls `collectOne` - and neither ends in a rename. This ADR's first trigger, a file held past the
  retries, names the longer wait.
- **An unbounded wait.** A holder that never lets go would hang the run, and every collector waiting on its lock;
  bounded at that lock's own wait, two minutes, counted from the fetch's return, while a collector waiting on the lock
  counts its two minutes from when it began to wait - so it can give up first, and the holder then records its page
  (corrected in place, 2026-11-15, by the amendment below: this said a collector waiting on this one gives up when this
  one does).
- **Waiting out EPERM and EACCES too.** A permission or a read-only file does not pass by waiting, and the run would
  wait two minutes for a refusal it can name at once.
- **Hashing the bytes the kit wrote instead of reading them back.** The entry would vouch for bytes no reading
  confirmed: a capture a scanner removed meanwhile would be recorded as on disk - an entry naming a file not there, the
  worse state ADR-0240 sets aside.
- **Recording the fetch at the next run, or a marker of a fetch in flight.** ADR-0240 set both aside: a capture no entry
  records is a stray, and its page is fetched again.
- **Chaining the entry from the ledger read before the fetch** (part of the review's smallest fix, as `registerPrior`
  chains from its lock's reading). The fetch takes seconds, and a ledger another writer changed meanwhile - a pull, an
  editor, a tool that takes no lock - would be appended to as it stood before the fetch: the chain broken, or a whole
  line welded onto a torn one, which `assertAppendable` refuses when it asks of the ledger as it stands. `registerPrior`
  fetches nothing between its reading and its append.
- **Marking a page's refusal `beforeSpending` when no page was fetched** (the review's smallest fix's other half).
  `measured` says it, 0, and one mark for both keeps research.mjs's catch to one branch.
- **Reading the captures strictly for the render too.** A capture the render cannot read is already the gate's blocking
  finding (`capture-unreadable`), named in the verdict; `readCaptures`' readers are many, and the finding was the
  tables'.
- **Taking git's record whenever the state holds none.** Where core.hooksPath is not the kit's gate, the install
  replaces that folder, and it is the folder the gate hands on to; git's record is taken only where the kit's own gate
  stands in core.hooksPath and the state cannot say what it replaced.

Consequences:

- A file another program holds between a page's fetch and its entry - the ledger, the new capture - is waited out for up
  to two minutes, the run holding its lock; a collector waiting on that lock waits two minutes too, from when it began
  to wait, and can give up first (corrected in place, 2026-11-15, by the amendment below). A hold past that, or a
  permission, stops the run with the page paid for and unrecorded, named, and the run again pays for it - as before, now
  said.
- A request whose run met a page's refusal is charged what the run measured, not its reservation, and is failed in
  research.mjs's words; one refused before any page was paid for pauses the queue in them, as a refusal before the first
  fetch does. research.mjs still writes no usage row for the pages a run paid before a refusal - the row is written
  after the loop - so `research.mjs --status` does not count them.
- `audit` and `audit --force` refuse while a file of the corpus is held, named, exit 2, where the render wrote an empty
  table into an immutable audit.
- An install state moved aside forgets the projects bound and the skill hashes; the next install keeps the hooks folder
  git records, and an uninstall restores it.
- Tests: nine new and two changed, offline. In `collect.test.mjs`: a page whose ledger or new capture another program
  holds between the fetch and the entry - the ledger's reading, its append, the capture's reading for its hash - is
  recorded and not paid for again; a hold that outlasts the wait says what it leaves, and the run again fetches the
  page; a table write the system refuses after the fetch names the capture and the row to add; a refusal met on a page
  carries what the run had paid for. In `hardening.test.mjs`: a held append is tried again and waited out, never after a
  part of its line was written; a held reading is waited out, and a file read as its bytes. In `audit.test.mjs`: a
  render whose corpus another program will not let it read refuses, `--force` too, and writes nothing. In
  `doctor.test.mjs`: an install state moved aside keeps git's record - the install hands on to it, the uninstall
  restores it. In `auto-reservation.test.mjs`: a real research child stopped by a held capture reports what it measured,
  and the request fails in its words with nothing charged. Changed: `doctor.test.mjs`'s test of a state that does not
  parse expects the new words, and `auto-reservation.test.mjs`'s test of a refusal before the first provider call the
  new pause. No test reads a clock: the waits go through a `sleep` the test passes.

Trigger to revisit: a hold seen to outlast the two minutes between a fetch and its entry - then the fetch recorded from
the capture at the next run, which ADR-0240 decides against today; a capture the render could not read seen in an
immutable audit's verdict - then the render reads the captures strictly; the pages a refused run paid seen missing from
`research.mjs --status` - then the usage row written before research.mjs exits.

## Amendment, 2026-11-13 - a refusal after a paid page pauses the queue, a refusal is said by its cause, a source not kept is removed, the waits after a fetch share one budget, and the strict reading reads the override log and a folder as the gate does

Round 7 of the phase-2 review of the locks (2026-11-13, fresh eyes on `5e8af0b`, the amendment above as built) and the
peer's re-review of `5e8af0b` (2026-11-13) found, in this record's area, these gaps, each measured with their probes and
driven again on `9f8fd60` and on this change:

- **F2 (money, a regression of the amendment above).** Its item 4 made research.mjs report what a page's refusal had
  measured, and kept "a measured page or more pauses nothing, as before (ADR-0149, decision 4)". A refusal met once a
  page is paid for - the ledger's append refused by a read-only ledger, a capture's write by a full disk, a table's
  rename - is the collector's, and the next request meets it: three queued requests ran three research children, paid
  three pages and failed, each for good, and Resume after the repair found nothing left to collect. Before the
  amendment above such a run sent no report, and the queue paused on it as unmeasured.
- **F4 (words).** research.mjs prints a refusal of the kit's own as "research: " and its message, whose lines end in a
  remedy. auto-collect took the output's last line for the pause and the request's result: for the collector's lock a
  live run holds, "If that holder is genuinely gone, delete the lock file." - the remedy without its cause, said of a
  run still collecting.
- **F5 (data).** A source sibling the collector wrote and could not read back for its hash (item 1 above) was recorded
  "not kept", and stayed: every later reading of the corpus named it a file no fetch names, to be removed.
- **F6 (time).** Item 1's three waits - the capture's reading for its hash, the ledger's reading, the append - each had
  `LOCK_WAIT_MS` of its own: one page could hold the collector's lock about six minutes between its fetch and its
  entry, 358,860 ms measured, with nothing said, where the Consequences above say "up to two minutes".
- **F7 (money).** research/raw linked out of the project was judged only by the capture's write, after the page was
  paid for (ADR-0270).
- **C64-F1 (data).** Item 5's strict reading left research/overrides.log out: read as no overrides while another program
  held it, a new version recorded "overrides-recorded: false" over a log that holds some.
- **C64-F2 (stuck).** Item 5's strict reading refused a folder at research/SOURCES.md, BRIEF.md or kit.json, which the
  gate reads as no file and passes - the audit of a passing corpus refused - and told a loop there to wait for another
  program.

Decided:

1. **A refusal after a paid page pauses the queue** (F2). A failed exit that reports, nothing stopped and nothing
   interrupted, is read as research.mjs's refusal whatever it measured - research.mjs exits 0 for a run whose pages
   failed, the request's own outcome, and a failed exit only for its refusals and for a credit stop, which the report
   names (`stoppedOn`) - so the run is settled at what it measured, the request is failed in research.mjs's words, and
   the queue pauses in them: "research.mjs refused after it paid for 1 page(s) during request <id> in <project>; 1
   page(s) were charged, and the requests after it wait. Fix the cause, then press Resume. research.mjs said: ...". A
   measured 0 keeps the words of the amendment above. Its item 4's "a measured page or more pauses nothing, as before"
   no longer holds, and ADR-0149's decision 4 and ADR-0237's amendment of 2026-11-10 are amended with it.
2. **A refusal is said by its cause** (F4). The pause and the request's result take the last line of research.mjs's
   output that begins "research: " - a refusal's first line, which names its cause - and the output's last line where
   none does, as before.
3. **A source sibling written and not read back is removed** (F5). `writeSource` removes the sibling it wrote when its
   reading for the hash is refused, so "not kept" is so. A removal the hold refuses too is said: "<file> cannot be read
   (EBUSY) - written, and not recorded: it cannot be read for its hash, so no entry vouches for it; remove it once it
   can be read".
4. **The waits between a fetch and its entry share one budget, and are said** (F6, `stretchWaits`). The capture's
   reading for its hash, the ledger's reading and the append wait out of `LOCK_WAIT_MS`, taken when the fetch returns;
   past it a step is given its first tries alone, 0.6 s, so a page waits at most two minutes and three times 0.6 s.
   Once a step waits past its first tries the run says so, once: `waiting    up to 120s for research/raw/<capture> -
   another program holds it; the page is paid for, and is recorded once the file can be read`. Measured on this
   change: the capture held for all a wait of its own allowed, then the ledger's reading, 120,240 ms in all, and the
   refusal says what the page leaves (item 2 of the amendment above).
5. **research/raw is judged before the fetch** (F7), by ADR-0270's rule: leading out of the project, it is refused,
   `LINK_OUT`, nothing paid.
6. **The strict reading reads the override log, and a folder as the gate reads it** (C64-F1, C64-F2). `readCorpus`'s
   strict reading reads research/overrides.log with the rest - one that is there and cannot be read refuses the render,
   `FILE_UNREADABLE`, nothing written - and reads a folder at a file's name as the gate does, as no file; a link that
   loops, names nothing or leads out of the project is refused as one, `LINK_OUT` (ADR-0270).

**Freeze (ADR-0117).** No command, flag, configuration key, error code, check or file format is added here: item 1 is
the queue's existing pause on one more exit, items 2 and 3 are words and a removal, item 4 a bound and a line of the
run's log, item 6 `FILE_UNREADABLE`'s refusal at one more file and one refusal fewer; item 5 and `LINK_OUT` are
ADR-0270's, which records their lift. The freeze is lifted for these by the owner's instruction of 2026-11-06 to do
every fix the audits found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the
owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per
item).

Rejected alternatives:

- **Telling such a refusal by a field of the report research.mjs sends** (the trigger of ADR-0237's amendment of
  2026-11-10). The report is ADR-0149's three fields, which auto-collect requires exactly; a fourth changes the format,
  and research.mjs's exits already tell the two apart: a failed exit that reports is a refusal, or a credit stop, which
  the report names.
- **Pausing only for the refusals the collector cannot outlive** - a read-only file, a full disk - and not for a hold.
  The report does not say which, and a hold past two minutes meets the next request as surely.
- **A budget of its own for each step, shorter.** The bound would hold, but one long hold on one file - a sync client
  reading the ledger, the common case - would be refused sooner than it is.
- **Leaving the sibling, named in `sourceOmitted`.** Every reading of the corpus would name it, to be removed by hand.
- **The output's first line for the cause.** The run prints its progress first.

Consequences:

- A refusal after a paid page pauses the queue, the page charged; Resume without the repair lets the next request meet
  it, one request for each Resume, as for a refusal before the first page.
- A page waits at most about two minutes between its fetch and its entry, said once a step waits past 0.6 s; a hold on
  the capture and then on the ledger refuses the page sooner, where it was recorded after up to six minutes.
- A render refuses while the override log is held; a folder at SOURCES.md, BRIEF.md or kit.json no longer refuses it.
- Tests: offline. New: in `auto-reservation.test.mjs`, the real research child refused once it paid for a page, the
  queue paused in its words with the page charged and the next request collected after the repair and Resume, and a
  refusal of several lines paused on and failed in its cause line; in `collect.test.mjs`, a source sibling written and
  not read back removed, and the waits after a fetch bounded by one budget and said; in `audit.test.mjs`, a folder at
  SOURCES.md, BRIEF.md or kit.json rendered, a loop there refused, and an override log held refusing the render.
  Changed: the tests that asserted no pause after a failed exit that measured pages - `auto-reservation.test.mjs`,
  `panel.test.mjs`, `requests.test.mjs` - assert the pause.

Trigger to revisit: a pause on a failed exit seen for a condition of the request's own - then research.mjs says which in
its report; a hold seen to need both two-minute waits - then a budget for each file.

## Amendment, 2026-11-15 - a capture on record that cannot be read is that page's outcome, a ledger this account may not write is refused before the spend, and the waiting collector's two minutes

Round 8 of the phase-2 review of the locks (2026-11-15, fresh eyes on `063a9f6`, the amendment above as built) found, in
this record's area, these gaps, each measured with their probes and driven again on this change:

- **F5 (money, stuck; a regression of the amendment above).** A fresh capture on record for a page, held by another
  program past the retries or one this account may not read, refused the run, `FILE_UNREADABLE` (round 5's change,
  amended 2026-11-13). Met under auto-collect after a page of the request was paid for, such a refusal is the
  collector's by item 1 above: the queue paused on every panel of the machine for a condition of that one page, and
  each Resume met it again until the capture could be read. The trigger of the amendment above - a pause on a failed
  exit seen for a condition of the request's own - is met.
- **F4 (money).** A read-only ledger - an operator protecting the evidence, a sync or restore tool's doing - passed
  `assertAppendable`, which only read it: the page was paid for, the append was refused, and the request failed with
  nothing recorded, its page paid again when the builder asked again.
- **F11 (words).** The amendment of 2026-11-13 on the waits between a fetch and its ledger entry said that a collector
  waiting on the lock gives up when the holder does; it counts its two minutes from when it began to wait, and can give
  up first.

Decided:

1. **A capture on record that cannot be read is that page's outcome** (F5). `collectOne` answers `skipped`, nothing
   fetched, paid or written: "its capture on record research/raw/<capture> cannot be read (EBUSY) - another program may
   be holding it, or this account may not be allowed to read it - so the page was not fetched again, and nothing was
   paid for; run again once it can be read". The run goes on to its next page and exits 0, as for a page that failed,
   so under auto-collect the request settles at what it measured and no queue pauses; the next run reads the capture as
   the cache hit it is. The pause of item 1 above stays for a refusal that is the collector's.
2. **A ledger this account may not write is refused before anything is spent** (F4). `assertAppendable` opens a ledger
   that is there as the append opens it, for appending, and closes it, nothing written (`assertWritable`; corrected in
   place, 2026-11-15, by the amendment below: it opened it for reading and writing, which asks for more than the
   append, and refused an append-only ledger), and the system's refusal - EPERM,
   EACCES, EROFS - stops the run before its first search, a dry run too, in `writeFailure`'s words: "could not write
   research/raw/.fetches.jsonl: ...". A ledger another program holds (EBUSY) past the retries is not refused there: the
   append waits it out (item 4 above).
3. **The waiting collector's two minutes** (F11) are corrected in place, in that amendment's rejected alternative "An
   unbounded wait" and in its Consequences, each marked so.

**Freeze (ADR-0117).** No command, flag, configuration key, error code, check or file format is added: item 1 is one
refusal fewer and a page's existing `skipped` outcome, item 2 the system's refusal of the append met before the spend,
item 3 words. The freeze is lifted for these by the owner's instruction of 2026-11-06 to do every fix the audits found
(the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item).

Rejected alternatives:

- **A field of research.mjs's report saying which refusal is the request's own** (the trigger's own answer). The report
  is ADR-0149's three fields, which auto-collect requires exactly, as the amendment above found; and a condition of one
  page's own needs no refusal at all.
- **Fetching the page again over a capture that cannot be read.** Round 5 set it aside: the page paid for twice, under a
  second capture and a second row.
- **Waiting longer for the capture.** The run holds the collector's lock while it waits, and every other page waits
  behind it; past the retries the page is left, named, for the next run.
- **Asking `fs.accessSync` whether the ledger may be written.** On Windows it reads the read-only attribute alone, not
  the file's permissions; an open for appending asks the system what the append will ask (corrected in place,
  2026-11-15, by the amendment below: this said an open for writing, and the open made, for reading and writing, asked
  for the right to write over the file, which the append does not ask).

Consequences:

- A research run whose page's capture on record cannot be read collects its other pages and names that one skipped,
  exit 0; under auto-collect nothing pauses for it.
- A ledger this account may not write stops the run before its first search, nothing paid, where it stopped it after
  the page.
- Tests: offline. New, in `collect.test.mjs`: a ledger this account may not write refused before anything is searched
  or fetched, a dry run too (UNSUP where the account writes a read-only file); in `auto-reservation.test.mjs`: a page
  whose capture on record another program holds skipped, its request and the next one collected in one check, nothing
  paused. Changed: `collect.test.mjs`'s held capture on record expects the skipped page, and `auto-reservation.test.mjs`'s
  research child meeting a held capture expects the skip and no pause, where they expected the refusal.

Trigger to revisit, added: a page skipped for a capture on record seen paid for again - then the skip is recorded where
the cache decision reads it.

## Amendment, 2026-11-15 - an append-only ledger is appended to, a lock create Windows refuses for a moment is tried again, and a lock's refusal says what is kept

Round 9 of the phase-2 review of the locks (2026-11-15, fresh eyes on `4b2f412`, the amendment above as built) found, in
this record's area, these gaps, each measured with their probes and driven again on this change:

- **F4 (stuck; a regression of the amendment above).** A ledger an operator made append-only - on Windows an entry
  denying this account "write data" while the append stays allowed, on Linux `chattr +a` - was refused before every run
  and at every append, "could not write ... EPERM (not permitted - the folder or the file is read-only or locked)": the
  check opened it for reading and writing (`r+`), which asks for the right to write over the file; the append asks only
  to append. Under auto-collect each Resume failed another request for good. That amendment's sentence on the open was
  untrue, and is corrected in place.
- **F6 (stuck; older).** The lock's exclusive create met another collector's lock in the moment its release was deleting
  it - between the delete and its handle's close - and Windows answered EPERM, which `acquire` threw: the run was
  refused as a folder "read-only or locked", and under auto-collect the request failed for good.
- **F9 (words; older).** A collector that gave up waiting on another's lock after it had collected pages said "Nothing
  was collected." beside the pages it had printed as collected, and the queue's pause quoted it beside the pages charged.

Decided:

1. **The check before the spend opens the ledger as the append does** (F4): `assertWritable` opens it for writing and
   appending alone - `O_WRONLY | O_APPEND`, no `O_CREAT`, so nothing is made - and closes it. On Windows libuv asks for an
   append without the right to write data, as the append's `a` does (its `fs__open`); `chattr +a` refuses an open for
   writing without `O_APPEND` (chattr(1), by reading, not run here). The read-only attribute, an entry denying the
   append and a read-only filesystem still refuse it before the spend.
2. **A create Windows refuses while a lock is deleted is tried again** (F6): on Windows, EPERM or EACCES from the lock's
   `wx` create is tried again after waits of 20 ms doubling, five times in a row at most (`RENAME_RETRIES`, about 0.6 s,
   as a held rename is), within the lock's wait; a folder that refuses the create for good is still refused, after
   them. Elsewhere those codes are a real refusal, thrown at once.
3. **A lock's refusal says what is kept** (F9): the collector's words end "Nothing more was collected; what this run
   collected before is kept." - true at any page, each page being written whole under its own section. A caller of the
   collector's lock that is no collection run says what did not happen in its own words (`withLock`'s `outcome`): the
   render "No audit was written." (ADR-0250), the ledger's repair and rebuild "The ledger was not changed.", the prior's
   registration "No prior was registered."

**Freeze (ADR-0117).** No command, flag, configuration key, error code, check or file format is added: item 1 is the
existing check's open, item 2 a retry inside the existing wait, item 3 words. The freeze is lifted for these by the
owner's instruction of 2026-11-06 to do every fix the audits found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`,
"The owner's words") and the owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the
freeze, record the lift per item).

Rejected alternatives:

- **Opening the ledger with `a`.** Its `O_CREAT` would make a ledger where none is; the check makes nothing.
- **Trying the create again for the whole of the lock's wait.** A folder that refuses it for good would be waited on two
  minutes before its refusal; the moment of a delete passes in the retries a held rename is given.
- **Adding the pages measured to a refusal research-run passes on** (the reviewer's other fix for F9). The refusal is
  printed by every caller of the lock; one sentence true at any page keeps them true alike.

Consequences:

- An append-only ledger is collected into as before `4b2f412`, and its entries are appended; a read-only one is still
  refused before the first search.
- A run whose lock create meets another collector's release waits the moment out and enters; research.mjs's refusal, the
  queue's pause and a failed request's result say what the run kept.
- Tests: offline. New, in `collect.test.mjs`: a ledger that may be appended to and not otherwise written collected into,
  the system's answer made as libuv's open meets such a ledger (the review measured a real ACL entry; the suite sets
  none); in `concurrency.test.mjs`: a create refused for a moment tried again and entered, one refused for good thrown
  after the retries on Windows and at once elsewhere, a held lock met after a page was collected saying nothing more was
  collected and the page kept, and the render's, the ledger's repair's and a prior's own words. Changed:
  `cli.test.mjs`'s lock that is a directory expects the new words.

Trigger to revisit, added: EPERM at the lock's create seen past the retries where nothing is read-only - then the retry
follows the lock's wait.

## Amendment, 2026-12-24 - a path that runs through a file is not there

The review from six points of view (2026-12-24, F-9): below a file named `research/raw`, Linux and macOS answer ENOTDIR for the
ledger, and `readFileState` took that for a file that is there and cannot be read. research.mjs said that another program may
be holding it and to run again, which nothing changes. Windows answers ENOENT, so there the run went on, and its first write
was refused.

`readFileState` reads ENOTDIR as absent, as `presence` does, and `writeFailure` names the file that stands where a folder
belongs and says to move it: `could not write research/raw: EEXIST (something already exists where a folder should be: move
research/raw out of the way).` Both systems now say the same. The installer reads a skill copy by the same reader, and since
2026-12-25 the daily page meter is read by it too: its own reader knew ENOENT alone, so on Linux and macOS a file at `~/.agents`
was a meter another program held. No refusal is added.

Rejected alternative: **an answer of its own for "a file is in the way".** Each caller would have to say it, and the write that
follows says it once.

## Amendment, 2026-12-26 - a refused write is waited on too, and nothing is written or paid for in vain

The phase-2 review of the reader, 2026-12-26, findings 10, 12 and 15.

1. **A builder's request waits where another program will not let its contract or its plan be written**, as where it will not let
   them be read. `applyRequest` puts back what it had written, so nothing of the request is left, and the next check collects it;
   where that is refused as well, the row of the panel names the file that keeps it. The contract's row had stayed uncommitted:
   the request was refused for good, and every later one waited on that row. EPERM, EBUSY and EACCES are waited on. A request
   with a new topic is refused as before, as its project is there already.
2. **The ledger's repair is judged before it is written** (`repairLedgerTail`). One refused had been written and put back as the
   text it was read as, and a ledger saved as UTF-16 lost the bytes that saving it as UTF-8 would have mended.
3. **decompose refuses a map this account may not write before its searches** (`assertWritable`): it had paid for them on every
   run. A dry run that keeps the map still previews.

Bug fixes under ADR-0117: no command, flag, check, key or format is added.
