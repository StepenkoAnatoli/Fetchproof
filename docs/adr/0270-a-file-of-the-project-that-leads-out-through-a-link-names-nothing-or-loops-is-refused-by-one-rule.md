# ADR-0270 — A file of the project that leads out through a link, names nothing or loops is refused by one rule

- **Date:** 2026-11-13
- **Status:** accepted
- **Area:** `fetchproof/lib/core.mjs` (the new `leadsOut`, `leadsOutWords`, `leadsOutRefusal`, `ownPath`, `plainPath` and
  `realPath`; `LINK_OUT` in `NAMED_RUN_REFUSALS`; `realInside` through `realPath`; `keepBackup`),
  `fetchproof/lib/corpus.mjs` (`readCorpus`'s reading of each file of the corpus, the new `file-outside` problem,
  `readLedger`, `overrideLog`, `appendJsonLine`, `assertTablesWritable`, `appendRow`, `upsertRow`),
  `fetchproof/lib/provenance.mjs` (`assertAppendable`, `recordOverride`, `verifyLedger`, `repairLedgerTail`,
  `rebuildLedger`), `fetchproof/lib/collect.mjs` (`collectOne`, `assertCapturePath`, `assertHeadersWritable`),
  `fetchproof/lib/research-run.mjs` (`runResearch`'s checks before its first search, `readPlan`, the usage reader),
  `fetchproof/bin/research.mjs` (its plan), `fetchproof/lib/decompose.mjs`, `fetchproof/lib/brief.mjs`,
  `fetchproof/lib/prior.mjs`, `fetchproof/lib/timeline.mjs`, `fetchproof/lib/panel.mjs` (the brief route),
  `fetchproof/lib/audit.mjs` (`projectsOwn`, `auditTarget`'s folder, `outsideRefusal`), `fetchproof/lib/checks.mjs`,
  `fetchproof/lib/doctor.mjs` and `fetchproof/lib/handoff.mjs` (a ledger not read, named), `fetchproof/lib/auto-collect.mjs`
  (a request waits on `LINK_OUT` as on `FILE_UNREADABLE`)
- **Prompted by:** the phase-2 review of the locks, round 7, 2026-11-13, F1 (high), F3, F7 and F10, and the peer's
  re-review of 5e8af0b, 2026-11-13, C64-F2 and C64-F7 - and the rounds before them: seven rounds of that review found
  link, junction and loop forms one file at a time, each closed where it was found.
- **Extends:** ADR-0076 (nothing from outside the project is read as a capture or packaged; a link inside the project
  leaks nothing), ADR-0079 (a rewrite writes through a link to the file it names), ADR-0250 (the audit family judges the
  names it writes), ADR-0252 (a file that is there and cannot be read is refused).
- **Freeze (ADR-0117):** a new refusal with a new code, `LINK_OUT`, and a new blocking problem of the corpus,
  `file-outside`. The freeze is lifted for these by the owner's instruction of 2026-11-06 to do every fix the audits and
  the reviews found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's
  decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item).
  No command, flag, configuration key or file format is added.

## Context

git stores symbolic links, so a cloned corpus can carry one at any name; a junction a person or a tool makes, or a link
that names nothing or names itself, can stand anywhere in a project too. The kit judged links file by file, in the code
that met each one, or not at all: `readCaptures` and packaging by real path (ADR-0076), `assertCapturePath` for a
capture's write, `projectFile` for the files the ledger names, the audit family for its names and its manifest
(ADR-0250). Every other file the kit reads or writes in a project - the evidence and sources tables, the ledger and the
logs beside it, plan.json, kit.json, the contract, the map, the brief, the override log, the timeline, the prior notes,
research/raw itself before a fetch - was read and written through whatever link stood at its name or on its path.

Round 7 of the review measured, on 5e8af0b's line (driven again on 9f8fd60 for this change):

- **F1 (high).** A clone's link at research/EVIDENCE.md, research/SOURCES.md or the ledger, to a file outside the
  project: the collector paid for the page, then wrote the row or the entry through the link, to the file it named; and
  `doctor --fix-arity` repaired the file the link named - emptied it, or wrote it over and back - though it refused the
  repair.
- **F3.** A linked ledger, plan.json or kit.json was read by preflight, the gate, handoff, doctor, the hook and research,
  and a file that was no JSON had JSON.parse's reading of its first characters printed on the operator's screen.
- **F7.** research/raw linked out of the project (ADR-0076's unsupported layout) was refused only at the capture's
  write, after the page was paid for: every run paid a page and was refused.
- **F10.** research/audits a link to itself was read as "not there", then refused as "cannot be looked at (ELOOP) -
  another program may be holding it", which no wait ends.

And the peer's re-review of 5e8af0b: from a working folder spelled with the long-path prefix (two backslashes, a
question mark, a backslash, then the path), Node's `fs.realpathSync` threw EISDIR for the root and every file (Node
24.20.0 on Windows; its `.native` resolves them), so every manifest was outside the project, `audit --list` listed
nothing and a link at index.json to the project's own manifest was told "remove the link" (C64-F7); and the render's
strict reading refused a folder at SOURCES.md, BRIEF.md or kit.json that the gate passes, and told a loop there to wait
for another program (C64-F2).

## Decision

1. **One rule for every file and folder the kit reads or writes in a project** (`leadsOut(root, abs)`), judged before a
   byte of it is read or written. It answers null for the project's own - nothing there yet, under folders of the
   project; or a file, a folder or a link whose real path is inside the project - and otherwise names what it found, and
   the nearest link on the path from the name up to the root, the name itself where the name is one:
   - **outside**: a link at the name or on the path - a symbolic link, a junction, any reparse point the system
     resolves - whose real path leaves the project; or a name spelled out of it;
   - **dangling**: a link at the name or on the path that names nothing - written through, it would create the file it
     names, wherever that is (ADR-0079 wrote a dangling link directly);
   - **loop**: a link that leads back to itself - nothing is behind it, and waiting does not change that.

   It looks with `lstat` at the name and up the path to the nearest thing on disk, then resolves that by real path. A
   project that lives under a link of its own is judged by its real path, resolved once for a reader that judges many
   files (ADR-0220). The long-path prefix is dropped before anything is resolved (`plainPath`, `realPath`; `realInside`
   resolves through it too), for the root and the file alike. A refusal of the look itself - EACCES, EPERM - is not
   judged here: the reading or the writing that follows names it (ADR-0252).
2. **A writer, and a reader that acts on what it reads, refuses such a file: `LINK_OUT`** (`ownPath`,
   `leadsOutRefusal`), a named run refusal that every command prints as its message, exit 2: "research/EVIDENCE.md is
   a link that leads out of the project. The kit reads and writes only the project's own files, so nothing was read from
   it or written to it: replace the link with what it names, or remove it, then run again." The words name the kit's own
   file and the link on its path, as the project names them - for a link above the name, "leads out of the project
   through the link research/raw", "lies through the link ..., which names nothing", "cannot be reached - ... is a link
   that leads back to itself" - and never a byte, or a name, the link points at. It is asked:
   - by the collector, under its lock and before the fetch: the ledger's reading, the tables, their headers and
     research/raw (F1, F7);
   - by `runResearch`'s checks before its first search, as a dry run's: research/raw, and the usage, failures and
     witness logs it appends to (F1's class); and by research.mjs of a plan spelled inside the project;
   - by `doctor --fix-arity` (`repairLedgerTail`) and `rebuildLedger`, before anything is looked at (F1);
   - by every other writer of a file the kit keeps in a project: the override log GATE_OFF records, the diagnostics log
     and the timeline, decompose's map and logs, the brief, the prior notes, a backup the kit keeps, a table's row.
3. **A reader that reports reads such a file as no file, and names it.** The gate's reading of the corpus
   (`readCorpus` without `strict`) records one problem for it, `file-outside`, blocking in `corpus-shape` as a capture
   outside the project is (ADR-0076): "research/plan.json is a link that leads out of the project - the kit reads only
   the project's own files, so it was not read; replace the link with what it names, or remove it, then run again".
   The ledger so linked is not read: provenance's, doctor's and handoff's ledger-missing findings say "is a link that
   leads out of the project - not read" and the step, where they said "is absent". The panel's brief route answers 403,
   and a prior note or the usage log so linked is read as none.
4. **The strict reading - the render's, the collector's - refuses such a file, `LINK_OUT`, and reads a folder at a
   file's name as the gate reads it,** as no file (C64-F2): the render of a corpus the gate passes is written, and a
   loop at BRIEF.md is a loop, not a file another program holds. The override log is read with the corpus, as a writer
   reads (C64-F1, ADR-0252's amendment of this date).
5. **The audit family judges research/audits and index.json by the rule** (`projectsOwn`, `auditTarget`'s folder): a
   loop there is named as a loop, with the link to remove (F10); research/audits leading out with no index.json in it
   is outside, where ENOENT was read as the project's own; and from a working folder spelled with the long-path prefix
   the project's manifest is its own (C64-F7). A link at index.json itself that names nothing keeps its words: it holds
   no history, and is removed (ADR-0250, amended 2026-11-10).
6. **Kept:** a link whose real path is inside the project - it leaks nothing (ADR-0076), a rewrite writes through it to
   the file it names and the link stays (ADR-0079), and the gate's quoting of a parse error in such a file is unchanged;
   a project that lives under a link; a working folder spelled with the long-path prefix, judged by the path it spells.
7. **auto-collect** answers a `LINK_OUT` met where a check reads or writes the corpus for a request - the contract and
   its row, the plans, the ledger and the usage line it reads after the child - as it answers `FILE_UNREADABLE` there:
   the request waits, named, nothing is written, and the next check tries again; a new topic just scaffolded is refused,
   naming the file, without the words of a held file. The research child's own refusal reaches it as research.mjs's
   words.

## Rejected alternatives

- **Closing each form where it was found, as the rounds before did.** Seven rounds each found the next form in the next
  file; a rule each reader and writer asks is one place to judge, to test and to change.
- **Refusing every link, wherever it points.** ADR-0076 set it aside: a link that stays inside the project leaks
  nothing, and a project's own layout - a table kept in a folder of the project and linked - would be refused for no
  harm.
- **Refusing hard links** (a file whose link count is above one). git stores no hard link, so no clone carries one; a
  hard link to a file outside the project is made on the operator's own machine. The kit's rewrites replace a file by
  rename (ADR-0079), which ends a hard link rather than writing through it, so only an append - the ledger, the logs -
  reaches the other name (corrected in place, 2026-11-15, by the amendment below: a deploy's copy into a skill folder
  writes over a file in place, and reaches it too); and a file's other names cannot be found from it to judge where they
  lie. A link count above one would refuse files that backup and deduplicating tools link inside the project.
- **Judging a dangling link by the name it holds.** A link to a file of the project not yet made would be kept; but the
  name would be resolved by a second resolver beside the system's - a junction's target and a symbolic link's relative
  name resolve differently - and a mistake there writes outside the project. A dangling link is refused, and the step
  says to put the project's file in its place.
- **Reusing `OUTSIDE_PROJECT`.** It is a write's refusal: `writeFailure` words it "could not write <file>: a link in the
  path leads out of the project, and the kit writes only inside it", and packaging answers it exit 3, "could not
  package". A reading, a link that names nothing and a loop need words of their own, and research.mjs, the audit family
  and auto-collect each answer `LINK_OUT` as they answer the kit's other named refusals. The capture writer keeps it.
- **Never quoting a parse error, in the project's own files too.** The text of a file of the project is the operator's
  own; the gate's place-and-quote helps find a fault in plan.json or kit.json. A file outside the project is never read
  now, so nothing of it is quoted. The manifest's place without its text stays (ADR-0250).
- **Judging after the open, by the handle's real path.** It closes the moment between the judgement and the write that
  a link swapped in then would use, but needs the open per platform, and the reading would already have touched a file
  outside the project; judged before, nothing is read, written or paid for.

## Consequences

- **What a legitimate project may lose.** A file of the corpus kept as a link to a folder or a file outside the project -
  a corpus shared between projects of one repository, research/raw on another drive for room - is refused by the
  collector before it pays, and fails the gate, `file-outside`; ADR-0076 already failed research/raw so linked, and this
  extends it to every file. A link to a file of the project not yet made is refused until the file is there. A loop is
  refused wherever it stands.
- **Preflight verdicts move.** A project with a link that leads out, names nothing or loops at a file of its corpus -
  the contract, the tables, the map, the brief, plan.json, kit.json, the ledger, the override log - now fails,
  `corpus-shape`/`file-outside`, where it passed reading the file the link named, or the file as absent; with the
  ledger so linked, provenance's `ledger-missing` names it too. A folder at SOURCES.md, BRIEF.md or kit.json renders
  where the gate passes it, where the render was refused.
- `research.mjs`, `audit`, `decompose`, `brief`, `prior` and `doctor --fix-arity` refuse a file so linked, exit 2, and
  under auto-collect the request waits. No page is paid for over such a file.
- The cost: an `lstat` up the path to the nearest thing on disk and one real-path resolution for each file judged; a
  reader that judges many files resolves the root once.
- A link swapped in on the operator's own machine between the judgement and the write is outside what this closes.
- Tests: offline. In `corpus.test.mjs`, the rule's own cases - inside, out through a link, a link that names nothing, a
  loop, a project reached through a link, the long-path prefix - and a file of the corpus that is a link out of the
  project never read, the gate failing on it and a writer's reading refusing it; in `collect.test.mjs`, a table or the
  ledger that is a link out, or names nothing, refused before the page is fetched and one to a file of the project
  written through, and research/raw or a log beside the ledger leading out refused before anything is searched or
  fetched; in `provenance.test.mjs`, a ledger so linked never repaired, rebuilt or quoted, and an override log so
  linked never written; in `panel.test.mjs`, a brief so linked not served; in `audit.test.mjs`, research/audits a link
  to itself refused as a loop, a project spelled with the long-path prefix listing its audits, and a folder or a loop at
  a file of the corpus as the render reads it. A host that refuses a file link reports UNSUP (`requireSymlink`);
  junctions need no privilege.

## Trigger to revisit

A supported layout that keeps a file of the corpus outside the project (ADR-0076's trigger); a tool the kit supports
seen planting a hard link to a file outside the project in a corpus - then the appending writers judge a link count; a
legitimate corpus seen holding a link to a file of the project not yet made - then a dangling link judged by the name
it holds, by the system's own resolution.

## Amendment, 2026-11-15 - the system's resolution judges the pair, a project folder it cannot resolve is refused, a builder's request waits on a link, and every writer of a file of a project asks the rule

The peer's re-review of `063a9f6` (2026-11-14, this ADR as built) and round 8 of the phase-2 review of the locks
(2026-11-15, fresh eyes on `063a9f6`) found these gaps, each measured with their probes on Windows 11, Node 24.20.0, and
driven again on this change - links, junctions and volume spellings made only inside scratch folders:

- **C70-F1 (medium, a regression of this ADR).** Decision 1 resolved the root and the file with Node's
  `fs.realpathSync`, which cannot walk a working folder spelled in the volume-GUID form (EISDIR) or the GLOBALROOT form
  (ENOENT); the root's failure was read as the project's own, for every file: from such a working folder a plan.json
  linked out was read, and `audit --force` wrote an audit through a junction at research/audits to the folder it named
  outside the project. The peer's fix - Node's first, the system's on any error - leaves one form open: Node reads a
  junction whose target is spelled in the volume-GUID form as a plain folder (it takes the target for a mount point),
  answers without an error, and calls the junction a folder of the project.
- **C70-F2.** From a root spelled as an administrative share of the machine's own drive, Node resolved an in-project
  junction to the drive's spelling, outside the share's spelling of the root: a folder of the project was refused.
- **C70-F3.** A symbolic link whose target is spelled in the device form was "a link that names nothing".
- **F3 (money).** research/DISCOVERY.md linked out was read by the run as no contract: no unknown was CLOSED, and every
  run paid again for the searches it skips for a CLOSED one.
- **F8 (stuck).** A loop at an old record's main audit was read as a file another program holds - "run again once it
  can be read", with `--force` too - and `--zip` called it "not on disk" and named a render the render refused.
- **F9 (stuck, decision 7 untrue).** The collector refused a link at a builder's request files - the contract,
  plan.json, the request's plan - with a plain error: the request was refused for good, and stayed refused once the link
  was replaced; a link there that names nothing was asked about after the files' existence, as a project with neither.
- **F10 (words).** A file of the corpus not read because it leads out was named again, by the evidence, citation, map
  and source checks and by handoff, as "not a readable file" to restore "from git" - which holds the link.
- **Outside its task, (a) and (b), and their class.** export-warc's default output research-corpus.warc.gz, a link to a
  file outside the project, was written through, the file replaced by the WARC; a deploy wrote the kit's SKILL.md
  through a link at a project's .claude/skills/research-first/SKILL.md. The sweep of every call in the kit that writes or
  removes a file found the same at artifact create's package named inside the project, at a bound project's skill
  folder, at the files a deploy's mirror of a bound project's set skill removes - found through a link in it, a file
  outside the project was removed - at the scaffold's merged and replaced files and its .gitkeep, and at the collector's
  lock, made and removed in the folder research/raw named.

Decided:

1. **The system resolves the pair first** (C70-F1 to F3). `leadsOut` resolves the root and the nearest thing on disk at
   the name by `fs.realpathSync.native`, the system's own final path, given for the root and the name alike whatever
   spelling reached them - the device forms, a junction to a volume-GUID target and a share of the machine's own drive
   among them, as measured - and judges by its answer (corrected in place, 2026-11-27, by the last amendment below: over
   a share the system names a junction whose target is on another volume by its own name, and for some seconds after
   such a look every junction there, so under a root it names by a share a link so named is not known, `unresolved`).
   Where the system's cannot resolve the root, or refuses to look at the name, both are resolved by Node's (`realRoot`,
   ADR-0220, serves that pair). A link names nothing only where an engine says nothing is there (ENOENT, ENOTDIR);
   ELOOP is a loop. A folder the system resolves elsewhere is named as the link on the path. `realPath` is Node's, then
   the system's where Node's fails.
2. **A project folder neither resolves, or a name neither can place, is not the project's own:** `unresolved`, refused
   `LINK_OUT` - "<file> cannot be judged - the system gives no real path for it or for the project's folder, so where it
   leads is not known", "open the project by its drive path, then run again" (with the link to replace, where one is
   found). A refusal of the look itself - EACCES, EPERM, EBUSY - by either engine is still left to the reading or the
   writing that follows (decision 1).
3. **Every writer of a file of a project asks the rule before its first byte, and the list of writers is pinned.** A
   test (`corpus.test.mjs`) names every call it sees in the kit that writes or removes a file - an fs call of that kind
   spelled `fs.<call>(`, a call of a function that writes or removes the path its caller hands it, or a call of a name
   such a function is bound to - by module, the function it stands in and the call, with how many, and what keeps each
   to the project's own files, or whose file it is (the machine's, a temporary folder's, the operator's, the suite's); a
   new one fails it until it is named (corrected in place, 2026-11-15, by the amendment below: this said it names every
   call, and a writer handed on as a value was seen by no count). Asked now:
   - by export-warc and artifact create, for an output named inside the project; one named outside it is the
     operator's, written where it is;
   - by a deploy, for each file it would write into a project and each a mirror would remove (`projectTreeRefusal`):
     this run's `--into` project so linked refuses the deploy and its preview with nothing written, as a typo in `--into`
     does; a project bound earlier is not written, is reported failed with the rule's words, and stays bound - judged
     with the skill folder as the root too, so a link that leaves it is refused inside the project or out of it
     (corrected in place, 2026-11-15, by the amendment below: a link that stayed in the project passed);
   - by the scaffold, for each template file it would merge, replace or write, before reading it, and each .gitkeep;
   - by the collector's lock (`withLock`), before the lock is made;
   - by research.mjs's checks before spending, for the contract too (F3);
   - by `readAuditFile`, for the audits the manifest names (F8): a loop, a link out or one that names nothing is named in
     the rule's words, `--zip` and `--show` print its step, and the render's strict reading refuses it.

   The corpus package collect-remote saves keeps its own stricter rule: any link at the package's name is refused.
4. **A builder's request** (F9). Decision 6 holds for every writer but this one: the collector writes no file of a
   builder's request through a link, inside the project or out of it - one a pull brings in can name the repository's
   own hooks - a rule older than this ADR, kept. It refuses one `LINK_OUT` now, the link named with the step that ends
   it, so the request waits, as decision 7 says (`refuseRequestLinks`), asked before the contract's and plan.json's
   existence is, and by the reading of a resumed request's contract row; the waiting row says the step.
5. **A file not read because it leads out is named by the rule's words alone** (F10): corpus-shape names it once,
   `file-outside`, and the evidence, citation, map and source checks and handoff give its words and its step, never
   "not a readable file" or "from git".

**Freeze (ADR-0117).** `LINK_OUT` met at more writers and readers, and for one more finding, `unresolved`; no command,
flag, configuration key, error code or file format is added. The freeze is lifted for them by the owner's instruction of
2026-11-06 to do every fix the audits and the reviews found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The
owner's words") and the owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the
freeze, record the lift per item).

Rejected alternatives:

- **The peer's order, Node's resolution first and the system's on an error.** It closes the device-form working
  folders, but Node answers for a junction to a volume-GUID target without an error, and wrongly.
- **The system's resolution alone.** Where it cannot resolve the root - a folder on the way this account may not open -
  Node's walk may, and a project judged by neither would refuse every file.
- **Judging by the file's identity, its volume and file number, instead of its path** (C70-F2). It fails open: volumes
  cloned from one image share serial numbers, and a file outside the project would read as its own.
- **Refusing a working folder not spelled by a drive letter.** Shares, subst and mapped drives and the long-path
  spelling are working folders people use, and the system resolves them.
- **Judging in the write primitives** (`writeText`, `writeBytes`). They write the machine's files and temporary ones
  too, and know no project; every caller would hand one in. The pin names what keeps each call to the project's own
  files instead.
- **A text rule that every write call follows an `ownPath`.** No such rule tells a project's file from the machine's;
  the pin is a list a reader checks, and a new call fails the test until it is named.
- **Writing a builder's request through a link that stays in the project, as the kit's other writers do** (decision 6).
  The request comes over git from another machine; its link inside the project can still name the repository's hooks.

Consequences:

- **Preflight verdicts move.** From a working folder spelled in the volume-GUID or GLOBALROOT form, a file of the corpus
  that leads out of the project now fails, `file-outside`, where it was read; a junction to a volume-GUID target at a
  file of the corpus fails, where it was the project's own; a project folder neither resolution resolves fails every
  file it holds, `unresolved`, where it passed. A linked-out evidence table, map, source list or plan is named once,
  `file-outside`, without a second finding beside it.
- export-warc, `install --into` and new-project refuse a file so linked, exit 2, artifact create exit 3, as its other
  refusals; a plain install names a bound project so linked - "could not refresh bound project ..." - and goes on; a
  lock whose folder leads out is refused before it is made; under auto-collect a request whose files are linked waits,
  named, and is collected once the link is replaced.
- A limit, kept: from a root spelled as a share of the drive, a symbolic link inside the project whose target is spelled
  by the drive letter resolves by both engines to the drive's spelling, and is refused as a link that leads out of the
  project; the project opened by its drive path reads it as its own.
- `realInside` (ADR-0076: the captures' reading, packaging) still resolves Node's first; a junction to a volume-GUID
  target under research/raw reads as inside there. Left for a change of that ADR, whose resolution ADR-0220's test
  counts. (Closed 2026-11-15 by the amendment below: `realInside` asks the rule's pair, and that test counts both
  engines.)
- The cost: the system's resolution of the root is one call each time a file is judged - about 0.6 ms measured on a
  loaded Windows machine, beside 1.9 ms for Node's walk; a scaffold's time with its judgements was within the noise.
- Tests: offline. New: in `corpus.test.mjs`, a working folder in the device form, a junction or a link whose target is
  so spelled and an in-project junction under a share of the drive judged as the system resolves them; a linked-out
  file of the corpus named in the rule's words alone; and the pin of every call that writes or removes a file. In
  `audit.test.mjs`, a loop at the main audit an untitled record names refused as a loop by the render, the bundle and
  `--show`. In `collect.test.mjs`, a contract linked out refused before anything is searched. In
  `auto-reservation.test.mjs`, a link at the contract leaving every queued request waiting, named, and collected once
  it is replaced. In `warc.test.mjs`, the default export name linked out; in `artifact-cli.test.mjs`, an `--output`
  inside the project through a link; in `installer-project-guard.test.mjs`, `--into` a project whose SKILL.md links out,
  and bound projects whose skill folder links out or whose set skill holds a link the mirror would empty; in
  `scaffold.test.mjs`, research/raw and .gitignore linked out; in `concurrency.test.mjs`, a lock whose folder leads out.
  Junctions need no privilege; a file link reports UNSUP where the account may not make one.

Trigger to revisit, added: a working folder people use that the system's resolution cannot resolve - then the root is
judged by an open handle; `realInside` judged by this rule (ADR-0076's trigger); a writer that must keep a file of a
project behind a link.

## Amendment, 2026-11-15 - a folder the kit owns is judged as its own root, the readers ask the rule's pair, a name the system cannot place is not known, the lock's folder is judged, a request's result before the spend, and the pin says what it sees

Round 9 of the phase-2 review of the locks (2026-11-15, fresh eyes on `4b2f412`, the amendment above as built) and the
peer's re-review of `4b2f412` (2026-11-15) found these gaps, each measured with their probes on Windows 11, Node 24.20.0,
and driven again on this change - links, junctions, share and device spellings made only inside scratch folders:

- **F1 (medium, data; older than this ADR).** A deploy's judgement (decision 3 of the amendment above) kept a link that
  stays in the project (decision 6), so a link inside a bound skill folder that named another file or folder of the same
  project was written and removed through: `install --into` over a research-first SKILL.md linked to the ledger wrote
  the kit's SKILL.md over it; a plain install over a set skill whose references/notes.md links to the ledger wrote the
  kit's notes over it; and one whose `refs` named research/, or the project itself, had the mirror remove every file
  there the kit does not ship, code not yet committed too. The machine's folders the kit writes - its home, the personal
  skill folders - took the same through a link out of them. The amendment above said a deploy's writes and a mirror's
  removals were kept to the project's own files.
- **F2 (money; a regression of the amendment above).** From a working folder spelled as the share of its own drive, an
  in-project junction on the captures' path passed the rule, while `realInside` - Node's walk of each side alone, the
  limit that amendment kept - put the capture at the drive's spelling: every capture was outside to the readers, each
  run paid for its page again, and the gate refused the captures. **C75-F5:** with research/raw a junction to the
  volume-GUID form of a folder outside, the corpus read the captures there, evidence-context printed an excerpt of one
  into an agent's context, and the package walk took them in. **C75-F8:** `readAuditFile`'s second check was the same.
- **F3 (money; a regression).** A topic request's result was judged only when it was written, after its page was paid
  for: with research/requests a junction the system resolves outside, the cycle threw, nothing was recorded, and the
  request was paid for again on each later day.
- **F5 (stuck; a regression).** `withLock` judged its lock's name by resolving it, and another collector's lock released
  at that moment was read as a link that names nothing - or, the system naming where NTFS parks a deleted file a handle
  still holds, as a file outside: the run was refused `LINK_OUT`, with nothing to remove.
- **F7 (words; a regression).** Decision 3's pin could not see a writer handed on as a value - browser-transport's
  `remove = removeRetrying` - so "names every call in the kit that writes or removes a file" was untrue.
- **F8 (words; a regression).** A request waiting on a link that names nothing was told to replace it "with the file it
  names", and every such row ended "until a check can read it".
- **C75-F6 (tests).** No test reached `unresolved`, nor a branch that turns on which engine answers. **C75-F8.** Where the
  system resolves the root and fails at the name with EISDIR, ENOTSUP or EINVAL, the code handed the pair to Node's,
  which reads a junction to a volume-GUID target as a folder of the project, where decision 1 of the amendment above
  hands it on only for a refused look.

Decided:

1. **A folder the kit owns is judged as its own root** (F1, `treeRefusal`). Each name a deploy writes, or a mirror
   removes, in a bound skill folder, the kit's home or a personal skill folder is judged by the rule with that folder as
   the root: a link at the name, or on its path below the folder, that leads out of it, names nothing or loops is
   refused, in the project or out of it - "<file> leads out of <folder> through the link <link>. A deploy writes and
   removes only the kit's own files in <folder>, so nothing was written or removed: remove the link <link>, or put a
   folder in its place, then run again." A name of a project that leads out of the project keeps the rule's own words
   first. This run's `--into` project so linked refuses the deploy and its preview; a project bound earlier is not
   written and is named failed, as before; a link in the kit's home or a personal skill folder refuses the deploy before
   anything is written, the preview too, as a kit home that is no deployment does. And the mirror removes only a file
   of its folder reached through no link (`copyTree`): a link that stays inside the folder is left, with what it names.
2. **The readers ask by the rule's pair** (F2, C75-F5, C75-F8). `realInside` resolves the root and the file by one
   engine - the system's, and Node's where the system cannot resolve the root (`realPair`) - so the captures' reading,
   the cache, `verifyLedger`, evidence-context, the package walk and `readAuditFile` judge as the rule does (corrected in
   place, 2026-11-27, by the amendment below: from a working folder spelled as the share of its drive, the rule's pair
   read a junction to another volume as a folder of the project, and the readers read it with it). ADR-0220's
   test counts both engines: each file is resolved once, Node walks the root once, and the system's resolution of the
   root - one call, no walk - is made once a file, never once an entry.
3. **A name the system cannot place under a root it resolved is not known** (C75-F8): there, any failure but a refused
   look (EACCES, EPERM, EBUSY) is `unresolved`, and Node's pair is asked only for a refused look, as decision 1 of the
   amendment above says.
4. **The lock's folder is judged, and its name only where something other than a lock file stands** (F5): a plain file
   there is another collector's lock, the project's own; a link or a folder there is judged, so a link at the name that
   names nothing is never written through.
5. **A request's result is judged before anything is reserved or spent** (F3, `refuseResultLink`), every request's, a
   topic request's too; `LINK_OUT` there waits, named, as decision 4 above says. The waiting row's step is worded by what
   the link is - for one that names nothing, "remove the link <file>, or put the file of the project in its place" - and
   a row waiting on a link ends "until then" (F8).
6. **The pin says what it sees** (F7). It reads the kit's lib, bin and hooks modules a line at a time, and counts each
   call spelled `fs.<call>(` of a function that writes, each call of a function that writes the path its caller hands
   it, by its own name, and each call of a name such a function is bound to - a default parameter, a const - in the
   function that binds it; such a function handed on any other way, outside a function of that kind, fails it, as an
   fs writer does (corrected in place, 2026-11-27, by the amendment below: a name bound at a module's top level, or in
   one function and called in another, was counted nowhere, and a property bound to such a function was taken for
   such a name, whose calls were never counted). browser-transport's two removals of the render's folder are pinned,
   the temporary folder's. A write spelled otherwise - fs reached by brackets, a program the kit runs - is not seen.
7. **A test reaches each branch** (C75-F6): `corpus.test.mjs` answers for both engines and restores them - both failing
   at the name, the system alone failing there (EISDIR, ENOTSUP, EINVAL), the system failing at the root, a refused
   look, neither resolving the root - and checks the rule's answer, `ownPath`'s refusal and the bundle's words.

**Freeze (ADR-0117).** No command, flag, configuration key, error code or file format is added: `LINK_OUT` met at more
names and before a request's spend, `unresolved` for more, a deploy's refusal in the words of one. The freeze is lifted
for these by the owner's instruction of 2026-11-06 to do every fix the audits and the reviews found (the brief
`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item).

Rejected alternatives:

- **Listing a mirrored folder without following links, and refusing a link at any name written** (the reviewer's other
  fix for F1). A link at a folder on the path is written through all the same, and a link that stays inside the skill
  folder, harming nothing, would be refused; the rule with the folder as its root answers both, and the mirror's own
  check keeps a removal off a link.
- **Refusing a bound skill folder that is itself a link inside the project.** It is judged by its real path, as a project
  under a link is (decision 6): a folder bound earlier is written only where its SKILL.md is the kit's, and research-first's
  copy is never mirrored.
- **Refusing research/raw wherever `realInside` calls it outside** (the reviewer's other fix for F2). Two answers for one
  path would stay; the readers ask the rule's pair instead.
- **Judging the lock's name again when it names nothing and no link is found** (the reviewer's fix for F5). A release
  landing between the system's open and its final-path query answers "outside" (the verifier's second form); a plain
  file of the project needs no resolving.
- **Node's pair for any failure of the system at the name** (the code as `4b2f412` built it). Node reads a junction to
  a volume-GUID target as a folder of the project.
- **Naming browser-transport's functions in SEAMS** (F7). Each call of them in their callers would count as a write;
  the calls of the name they bind the writer to are the writes.

Consequences:

- **Preflight verdicts move.** Captures behind a junction to a volume-GUID or GLOBALROOT target, the project's own to the
  readers before, are outside - `capture-outside`, `raw-outside` - and evidence-context reads none (corrected in place,
  2026-11-27, by the amendment below: from the drive's spelling; from the share of the drive, one to another volume was
  still read); from a working folder spelled as the share of its drive, captures behind an in-project junction, outside
  to the readers before, are the project's own, and the gate passes them; a name the system gives no real path for
  under a root it resolves fails `unresolved`, where Node's walk read it.
- A plain install over a bound project with a link in a skill folder that leaves it names the project failed, in the
  words of decision 1, and writes nothing there; `--into` such a project, and a deploy over a kit home or a personal skill
  folder with a link out of it, are refused, exit 2, nothing written.
- A collector beside another releasing its lock enters the section; a topic request whose result would lead out waits
  before its reservation, nothing paid.
- The cost: the readers' system resolution of the root, one call a file (21 calls for ADR-0220's 20 captures, beside one
  walk by Node); a deploy lists each folder it writes once more.
- Limits kept: a hard link is not judged (this ADR's rejected alternative, refusing hard links), and a deploy's copy
  writes over a file in place, so a hard link the operator made in a skill folder the kit owns is written through; a
  project folder that is a junction naming nothing gets `unresolved`'s words, that the system gives no real path for it,
  where it names nothing (C75-F6's note).
- Tests: offline. New: in `installer-project-guard.test.mjs`, `--into` a project whose research-first SKILL.md links to
  its ledger, bound projects whose set skill or research-first holds a link to research/ or to the project itself, a set
  skill's notes linked to the ledger, a link out of the kit's home and the personal skill folders, and a mirror removing
  nothing through a link inside its folder; in `collect.test.mjs`, a page behind an in-project junction from the share of
  the drive fetched once and read as the project's own; in `auto-reservation.test.mjs`, a topic request whose result
  would lead out waiting before anything is reserved; in `concurrency.test.mjs`, a lock released while it is judged; in
  `corpus.test.mjs`, the engines' answers to each branch, and captures behind a junction to a device-form target outside
  read by none of the corpus, evidence-context and packaging; in `audit.test.mjs`, the audits' readings of the same.
  Changed: the pin sees a writer bound to a name and pins browser-transport's two; ADR-0220's test counts both engines;
  the contract-link test expects the step for a link that names nothing and "until then". Junctions need no privilege; a
  file link reports UNSUP where the account may not make one.

Trigger to revisit, added: a write the pin cannot see found in the kit - then the pin reads the modules' syntax, not
their lines; a bound skill folder that is itself a link inside the project found written over a file of the project.

## Amendment, 2026-11-27 - under a share, a link the system names by its own name is not known, the package walk resolves as `realPath` does, and the pin reads a module twice

Round 10 of the phase-2 review of the locks (2026-11-27, fresh eyes on `ba70b9c`, the amendment above as built; the
area's last round, by the owner's cap of 2026-11-26) found these gaps, each confirmed by run by its reviewer and its
verifier on Windows 11, Node 24.20.0, and driven again on this change - links and junctions made only inside scratch
folders:

- **F1 (low, data; a regression of the amendment above).** From a working folder spelled as the share of its own drive,
  the system names a junction whose target is on another volume by its own name - MS-SMB2 3.3.5.20.1: the server
  refuses the normalized name of a path that is not under the share's own folder, and the client then builds the name
  from the path's own parts - and for some ten seconds after any such look through the share, by any process, every
  junction there, one to the same volume too (measured; each look keeps it open). `realPair` took that answer as it
  came: with research/raw such a junction, the corpus read the captures on the other volume, evidence-context printed
  an excerpt of one into an agent's context, and the package walk packed them, where the drive's spelling refuses all
  three, and so did `6598934`, whose Node walk read the junction's target. Decision 1 of the first amendment above and
  decision 2 of the second said otherwise (corrected in place).
- **F2 (low, data; older than this ADR's last amendment).** The same answer passed the collector's checks before the
  spend, so with research/raw such a junction a page was paid for and its capture and ledger entry written in the
  folder the junction named, outside the project; and it passed a deploy's judgement of a project bound by the share
  spelling (`treeRefusal`) and the mirror's own check (`copyTree`), so a plain install removed the operator's files
  through a set skill's junction.
- **F4 (low; older than this ADR).** The package walk's cycle check resolved each folder by Node's walk, which cannot
  walk a working folder spelled with the long-path prefix (EISDIR), in the volume-GUID form (EISDIR) or the GLOBALROOT
  form (ENOENT): `artifact create` from one packaged nothing and printed the walk's error, though decision 1 of the first
  amendment above judges those spellings.
- **F5 (low, words; a regression of the amendment above).** Decision 6's scan forgot at each function the names a writer
  was bound to, and read a property as such a name: a writer bound at a module's top level, or in one function and
  called in another, or bound to a property, passed the pin unpinned, though the decision said such a writer is counted
  or fails (corrected in place).

Decided:

1. **Under a root the system names by a share, a link it names by its own name is not known** (F1, F2; `blindLink` in
   `core.mjs`). Where the system resolves the root and the name and puts the name in the project, and the root's real
   path is a share's - two backslashes, not the long-path form - the path from the name up to the root is looked at: a
   link `lstat` sees, or a folder on another volume than the folder above it (a junction whose target is spelled in the
   volume-GUID form, which Node reads as a folder), whose real path is its folder's real path and its own name, is one
   the system did not resolve. `leadsOut` answers `unresolved` with that link - "cannot be judged - the system gives no
   real path for the link ..., so where it leads is not known", "replace the link ... with what it names, or open the
   project by its drive path" - and `realPair` gives no pair, so `realInside` answers outside. So the readers, the
   package walk and the audits' readings read nothing behind it; the collector refuses it before anything is fetched; a
   deploy names a project bound by the share spelling failed before its mirror removes anything (the mirror's own check
   needs no change once the judgement refuses first); export-warc, artifact create and the scaffold refuse it. A root of
   any other kind makes no extra call.
2. **The package walk's cycle check resolves each folder as `realPath` does** (F4): Node's walk with the long-path prefix
   dropped, and the system's where that walk cannot go, so from each spelling the rule judges the walk lists what it
   lists from the drive's, a link back to a folder above is refused and one to a sibling folder packaged.
3. **The pin reads each module twice** (F5): once for every name a writer is bound to anywhere in it - a default
   parameter, a const, an assignment, in a function or at its top level - and once for the calls, in every function,
   each counted as that function's own. A writer bound to a property or an object's key is a writer handed on as a
   value, and fails. A name a writer is bound to and then handed on itself is not followed: the calls of the function
   it is handed to are counted where that function binds the name it calls to the writer too, as browser-transport's
   `retryLeftBehind`, handed `renderGuarded`'s `remove`, binds its own `remove` to `removeRetrying`.

**Freeze (ADR-0117).** No command, flag, configuration key, error code or file format is added: `unresolved` for one more
case, under a share. The freeze is lifted for it by the owner's instruction of 2026-11-06 to do every fix the audits and
the reviews found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions
of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item).

Rejected alternatives:

- **A link on the path judged by `lstat` alone** (the reviewer's fix for F1). A junction whose target is spelled in the
  volume-GUID form is a folder to Node's `lstat`, so one to another volume was still read; its volume, against the
  volume of the folder above it, finds it.
- **Each folder on the path judged by its folder's listing**, whose link type marks every junction. It closes the limit
  kept below, but a judgement from a share cost about five and a half times what it did, a folder that is a reparse point
  of another kind - a cloud-files placeholder - would be refused under a share, and the suite's own share checks would
  turn on whether a look elsewhere had opened the window.
- **Node's walk for a root the system names by a share.** It reads an in-project junction's target in the drive's
  spelling, outside the share's: every capture behind one was outside to the readers, and each run paid for its page
  again (round 9's F2, which decision 2 of the amendment above closed).
- **Refusing every link under a share.** A link that stays inside the project harms nothing (ADR-0076), and a share is a
  working folder people use (the first amendment above); only while a window is open is an in-project junction refused.
- **The system's resolution first for the cycle check** (the reviewer's variant for F4). From the share, in the window,
  the system names a looping junction by its own name at every level: the walk went dozens of levels down for 85 s,
  then refused it in the words for a link out.
- **Following a bound name handed on as a value** (F5's last shape). The scan would follow the value into the function
  it is handed to; the one such use, `retryLeftBehind(remove)`, is counted by that function's own binding. Kept as a
  limit, under this ADR's trigger for a write the pin cannot see.

Consequences:

- **Preflight verdicts move.** From a working folder spelled as the share of its drive, captures behind a junction to
  another volume - and, while a window is open, behind any junction - are outside, `capture-outside`, `raw-outside`,
  and a file of the corpus behind one fails `file-outside` in `unresolved`'s words, where they were read. From the
  drive's spelling nothing moves.
- From such a working folder `research.mjs` refuses research/raw so linked before anything is spent, `LINK_OUT`, exit 2,
  nothing written behind it; a plain install names a project bound by the share spelling failed where its skill folder
  holds such a link, and removes nothing; `artifact create` packages from the long-path, volume-GUID and GLOBALROOT
  spellings, where it exited 3 with the walk's error.
- **A refusal for a while, on the safe side.** For some ten seconds after any look at a junction to another volume
  through the share, by any process, an in-project junction read from the share is `unresolved` too: the run, the
  deploy or the reader refuses it, and once the window has closed it is read as before. The suite opens no window.
- **A limit, kept:** read from the share while a window is open, a junction whose target is spelled in the volume-GUID
  form, to a folder outside the project on the share's own volume, is found by neither `lstat` nor the volume, and
  reads as the project's own - only its folder's listing would find it, at the cost above. The volume's serial number
  only finds a link here; the judgement is still the real path's. Where two volumes share one - volumes cloned from one
  image, the reason the first amendment above set aside judging by identity - such a junction to the other volume is
  found by `lstat` alone, which misses it, as before this amendment.
- The cost, under a share only: an `lstat` and two `stat`s for each name on the path, and two real-path looks at a link
  found - a judgement from a share took 14 ms before, 26 ms with this, as the review's verifier measured it. A drive
  root makes no extra call, so ADR-0220's count is unchanged.
- Tests: offline. New: in `corpus.test.mjs`, from the share, the system answering as SMB does for a junction to another
  volume - a junction `lstat` sees, and a device-form junction on another volume - the corpus, evidence-context and the
  package walk reading nothing behind it and the rule answering `unresolved`; and the pin's scan over a module of each
  shape; in `collect.test.mjs`, research/raw so linked refused before a page is fetched, nothing written behind it; in
  `installer-project-guard.test.mjs`, a project bound by the share spelling named failed and the files its set skill's
  link names kept; in `artifact-producer.test.mjs`, the package walk from the long-path and GLOBALROOT spellings, its
  cycle check judged as from the drive. Changed: the pin's scan, moved into a function that test runs too. The share's
  tests run where the share answers, on Windows; elsewhere they ask the same of the project's own spelling.

Trigger to revisit, added: the system seen naming a link by its own name under a root that is no share - then the look
is made under every root; a junction to the volume-GUID form of a folder outside the project, on the share's own volume,
seen in a corpus read from a share - then the folder's listing is asked too.

## Amendment, 2026-12-25 - a skill folder that is itself a link inside the project is not written

The phase-2 review of the install, 2026-12-25, finding 1; the trigger the second amendment of 2026-11-15 added has fired.
`install.mjs --skill-set off` emptied a project's own skill folder, which its `.claude/skills` linked to and which held the
kit's text. An install writes and removes nothing through such a link now, and names the skill (ADR-0305, amended that day).
One that leads out of the project is refused as before.
