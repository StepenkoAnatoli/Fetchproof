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
  reaches the other name; and a file's other names cannot be found from it to judge where they lie. A link count above
  one would refuse files that backup and deduplicating tools link inside the project.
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
