# ADR-0263 — A validation lists at most 100 problems of one code, and a file below a file is one problem

- **Date:** 2026-11-13
- **Status:** accepted
- **Area:** `fetchproof/lib/artifact-zip.mjs` (`filesBelowFiles`: one record for each file below a file, naming the
  shallowest), `fetchproof/lib/artifact-validator.mjs` (the new `MAX_PROBLEMS_PER_CODE`; `validateArtifact`'s `reject`
  and `report`)
- **Prompted by:** the phase-2 review of the remote route, round 2, 2026-11-13, its open question 2, the second of the
  questions the writer of round 1's fixes left open: "file-below-file problems are one per pair".
- **Extends:** ADR-0197 (the file-folder contradiction is refused), ADR-0215's amendment of 2026-11-10 (the checks by
  the key fold a name once, and `filesBelowFiles` is shared by the producer and the reader). Changes no verdict.
- **Freeze (ADR-0117):** a bound on what a validation lists is a new limit, as ADR-0201 called a budget for a request.
  The freeze is lifted for this one item by the owner's instruction of 2026-11-06 to do every fix the audits and the
  reviews found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions
  of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item). No check,
  code, flag or format is added: a problem has the shape it had, and the one that says how many more were found
  carries the code of those it stands for.

## Context

The reader refuses a file that is, by `pathKey`, a folder above another file (ADR-0197), one problem for each such
pair. A chain of k files, each a folder of the next, with m files below the deepest, is k*m + k(k-1)/2 pairs. The
review measured 23,725 problems for k=50, m=450 (50,027,451 characters of JSON) and 94,950 for k=100, m=900
(205,449,901 characters), the same on e7f6c80 and its parent; at the reader's own limits - 5,000 entries, names of
1,024 characters - a chain of 500 with 4,497 below is 2,373,250 pairs, about 5 billion characters of JSON. V8's
longest string is 536,870,888 characters, so `artifact validate --json`, collect-remote's `--json`, the text both
print and the MCP server's answer could not be made, and the process ran out of heap first: a crafted package
crashed the validator, collect-remote and the MCP server instead of drawing FAIL. Not run at that size (the
machine had under 1 GB free), extrapolated from the two runs, which are linear in the pairs. Checked 2026-11-13 on
e7f6c80: k=50, m=450 drew 23,725 problems, 50,027,451 characters, the heap 73 MB up.

Any other check of the reader draws at most one problem for each entry it judges, so a package within the limits
draws thousands of problems at worst, each up to three names of 1,024 characters long: megabytes, not gigabytes,
but still a report nobody reads and an MCP answer an agent cannot hold.

## Decision

1. **A file below a file is one problem for each such file**, naming the shallowest file above it, with that
   folder as the file spells it (`filesBelowFiles`). Every such file is still refused, and so is every package that
   holds one; the producer's refusal names one pair for each file too. Only a file with no file above it scans the
   sorted keys below its own, so each key is stepped over once: a key below two files is below the shallower,
   which marked it already. At the reader's limits - a chain of 500, 4,481 files below it beside a package's own
   nineteen, names of 1,024 characters - the reader draws 4,980 problems in 0.9 s, 10,237,861 characters of JSON,
   the heap 33 MB up (measured 2026-11-13 on this machine, loaded).
2. **A validation lists at most 100 problems of one code** (`MAX_PROBLEMS_PER_CODE`). Past them it counts, and closes
   the list with one problem of that code: "4880 more ZIP-PATH-COLLISION problems were found and are not listed: a
   validation lists the first 100 of each code", with no path and no remedy. Every problem still decides the
   verdict, as before: a status reached by a problem not listed is the status reported. The same package validates
   FAIL in 1.0 s with 101 problems listed, a report of 43,143 characters.

Both are measured by counting in the tests, never by a clock: 499 problems where there were 23,725, and 101 listed.

## Rejected alternatives

- **One of the two alone.** One problem for each file bounds this check by the entries, and leaves a report of
  thousands of problems with long names - every check together can draw megabytes; the limit alone would build
  2.37 million problems before listing 100 of them, a heap the process does not have.
- **A limit on all the problems together**, the first N whatever their codes. A package with a thousand problems of
  one kind would hide a problem of another - a credential found, a forged authorization - behind them; a limit for
  each code keeps every kind in the list.
- **A new code for the closing problem**, or a field of the report saying how many were left out. Either is a format
  change: a code reaches `--json`, `structuredContent` and every consumer that switches on codes (ADR-0205), and the
  closing problem's own code says what it stands for.
- **The limit in `inspectEntries`, for every reader of a ZIP.** The validator is where a report is built; the reader
  of XLSX packages (`fi-validator.mjs`) joins its problems into one refusal, which decision 1 already bounds.
- **A smaller or a larger number.** 100 of one kind is more than anyone reads to understand a package, and keeps each
  code's share of a report to about a third of a megabyte at the longest names the reader admits; the test that
  drains a large report through a pipe still writes more than 64 KiB, with longer names.

## Consequences

- A package within the reader's limits draws FAIL in about a second, however its files nest, and its report holds at
  most 101 problems of a code - 43,143 characters for the chain above. `validate --json`, collect-remote and the MCP
  server answer it.
- A consumer that counted the problems of one code past 100 counts 101 now: the 101st says how many more there were.
  The test that drained 700 FILE-MISSING problems through a pipe lists 100 and "600 more" now.
- The producer's refusal of files below files names one pair for each file, the shallowest, where it named every pair.
- Not covered: the text renderer's first line counts the problems listed ("101 problem(s)"); the closing problem says
  how many more there were.

## Trigger to revisit

- A real package's report needs more than 100 problems of one code to be understood: raise the number, with the case
  in hand.
- Another check is found to draw more than one problem for each entry: bound it at its source, as decision 1 does.

## Amendment, 2026-11-13 - the limit is for each kind of problem, not each code

Prompted by the phase-2 review of the remote route, round 3, 2026-11-13, R3-F2.

One limit for all problems was rejected above because it "would hide a problem of another - a credential found, a
forged authorization - behind them; a limit for each code keeps every kind in the list". It did not, because one code
stands for several rules. `FILE-UNDECLARED` is a file the manifest does not declare, a never-packaged path such as
`GATE_OFF`, a `.git`, `node_modules` or `.firecrawl` segment, and a folder git takes for a repository; `SECRET-DETECTED` a
credential file by name, a credential pattern in a file's text and the manifest's own flag; `ZIP-PATH` every name rule
of the reader - a name ending in a space and one that climbs out of the archive alike - and both refusals of another
spelling. The undeclared-file check runs first, so a hundred undeclared notes left a `.git` whose config runs an
fsmonitor, a bare repository and `GATE_OFF` unlisted; a hundred `.pem` files a credential pattern in a note's text; and
a hundred names ending in a space an entry that climbs out of the archive (reproduced 2026-11-13 on 83db928 with the
review's probes). The verdict stayed FAIL, but collect-remote saves a package before it validates it, and whoever
extracts one to see what is wrong was no longer told that it carries a repository.

1. **A validation lists at most 100 problems of each kind** (`MAX_PROBLEMS_PER_KIND`, which was `MAX_PROBLEMS_PER_CODE`).
   A kind is one rule of one check: the code, where the code has one rule or its rules together cannot fill the limit -
   each problem of `MANIFEST-HASH-MISSING`, and each `ZIP-READ` that names no kind, ends the validation, and
   `AUTHORIZATION-INCONSISTENT` draws at most eight; else the rule, which the check names in words and the report does
   not carry (`kind`, kept inside the validator; no field is added). The reader names its fourteen
   name rules, an encrypted entry and one that is not a regular file, an unsupported compression method, an entry over
   the size limit and the package over it, a file declared as a folder too and a file below another file, and its five
   ways a local header can fail; the validator names an undeclared file, each never-packaged path and a recovery claim,
   each forbidden segment, a repository, a credential file by name, each credential pattern found in a file's text, the
   manifest's own flag, each path the kit reads spelled another way, a ledger name packaged under another spelling, a
   body that does not read, five reasons of `MANIFEST-SCHEMA`, a path declared twice and the manifest declared in
   `files`, the two declared-role checks of the ledger, a corpus that does not read, and each finding of handoff's
   chain check. The first problem of every kind is listed.
2. **The problem that closes a kind's list names the kind**: "50 more FILE-UNDECLARED problems (a file the manifest does
   not declare) were found and are not listed: a validation lists the first 100 problems of each kind". Where a code has
   one rule it reads as before, with "the first 100 problems of each kind" for "the first 100 of each code".

The kinds are a fixed set, named in the code, and each lists at most 101 problems, so a report stays bounded as before; it
can list more than it did, up to 100 of each kind where it listed 100 of each code.

**Freeze (ADR-0117).** The limit this record lifted the freeze for, made to do what its reason said. No check, code,
field or format is added.

Rejected:

- **Running the dangerous checks before the undeclared-file loop**, the review's alternative for `FILE-UNDECLARED`. It
  mends one code - `SECRET-DETECTED` and `ZIP-PATH` keep the hole - and makes an order of checks a promise nothing pins.
- **A code for each kind.** A format change: a code reaches `--json`, `structuredContent` and every consumer that switches
  on codes (ADR-0205).
- **The kind taken from the problem's own words, its names left out, or a kind for each entry.** The first breaks when
  the words change; the second is no bound.
- **Listing, past the limit, the first problem of each code not yet listed.** A code's second rule would still hide
  behind its first.

Consequences:

- A FAIL report names every kind of problem a package holds - a `.git`, a repository, a never-packaged path, a credential
  in a file's text, an entry that climbs out of the archive - however many problems of another kind of the same code come
  before it.
- The closing problems end "the first 100 problems of each kind", where they ended "the first 100 of each code"; nothing
  in the kit reads those words, and a consumer that matched the old ones matches no more.
- Not covered, as before: the text renderer's first line counts the problems listed.
- Round 2's commit also moved a preflight verdict, under `--strict`: a planted source sibling one key from a named one was
  no longer `source-unnamed`. ADR-0215's amendment of this date (round 3) records it and its fix.

Trigger to revisit: one kind is found to stand for two dangers - split it; another check is found to draw more than one
problem for each entry - bound it at its source.

## Amendment, 2026-11-14 - the name checks run however the container or the manifest is faulty, and a chain finding's rule is its kind

Prompted by the phase-2 review of the remote route, round 4, 2026-11-13: R4-F6, R4-F8, and R4-F7, which fired this
record's trigger ("one kind is found to stand for two dangers").

The amendment above said a FAIL report "names every kind of problem a package holds". Three ways it did not:

1. **A structural fault or a broken manifest ended the validation first** (R4-F6). One entry ending in a space, two names
   one key apart, a manifest whose digest does not match, a missing manifest or digest, a manifest that is no JSON or of
   another format: each returned the report before the checks that read names alone, so a package holding
   `project/.git/config`, a repository, `GATE_OFF` or a credential file by name was FAIL for the fault and named none of
   them. Those checks - the never-packaged paths, the credential files by name, the `.git`, `node_modules` and `.firecrawl`
   segments, a folder git takes for a repository, a path the kit reads spelled another way - inflate nothing and read no
   manifest, so they run wherever the validation stops once the container is open, and once, after the inventory, as
   before, for a package that gets that far. The checks that read a body or the manifest still run only where the
   container and the manifest read: a FAIL report names every kind of problem the names alone show, and the rest where
   the package lets them be read.
2. **Every rule of the chain check was one kind** (R4-F8): 101 ledger entries naming captures the package does not hold
   hid one naming a path outside the project. Handoff keeps each chain finding's rule beside it (`rule`: `raw-missing`,
   `raw-outside`, the chain check's own constants), and the kind is the handoff finding, its rule and its kind:
   "handoff's handoff-chain-broken/raw-missing".
3. **A name the reader refuses was one kind with every name refused by its rule** (R4-F7): ADR-0271 judges each such name
   as Windows writes it too, under the kind of what that finds.

**Freeze (ADR-0117).** Bug fixes to the limit this record lifted the freeze for. One field is added: `rule`, on handoff's
chain findings, which `handoff --json` prints; the freeze is lifted for it by the owner's instruction of 2026-11-06 (the
brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4). No code or flag is added.

Rejected:

- **Running the name checks as soon as the container opens, for every package.** The report's problems would come in
  another order for every package that reaches the inventory, for nothing: there the checks ran already.
- **The chain finding's words, or its detail's first word, as its kind.** The amendment above rejected a kind from words;
  the rule is the chain check's own constant.
- **A kind for each chain finding.** No bound.

Consequences:

- A package with a structural fault or a broken manifest lists the `.git`, repository, never-packaged path or credential
  file its names show, where it listed the fault alone; its verdict was FAIL and stays FAIL. A package that reached the
  inventory lists what it listed.
- A report can list up to 100 problems of each chain rule where it listed 100 of all of them together.
- `handoff --json` gives each chain finding a `rule` beside its `kind`.

Trigger to revisit: as above; and a check that reads names alone is found to need the manifest - it runs where the
manifest reads, and this amendment says so.

## Amendment, 2026-11-15 - each refusal of a name an extractor writes otherwise is a kind of its own, and what a field names is judged

Prompted by the phase-2 review of the remote route, round 5, 2026-11-14, R5-F4, which fired this record's trigger again
("one kind is found to stand for two dangers").

ADR-0271 made two refusals of one kind, "a name an extractor writes otherwise": a name past ASCII not flagged UTF-8, and a
Unicode Path field naming another file than its header. The first names nothing but its entry; the second names a file an
extractor writes in the entry's place, which may be `project/.git/config`, `GATE_OFF` or a second brief, and nothing but
the refusal judged that name. So 101 unflagged names left a field naming `project/.git/config` unlisted, and 101 fields
naming harmless files did the same, and so for `GATE_OFF` and `BRIEF.md` (the review's verifier, 2026-11-14): the verdict
stayed FAIL, and whoever extracted the package to see what was wrong was not told it carries a repository.

1. **Each refusal is a kind of its own**: "a name past ASCII not flagged as UTF-8, or not UTF-8" (`ENCODING_KIND`), "a
   Unicode Path field naming another file" (`UNICODE_PATH_KIND`), and ADR-0271's new refusal of this date, "an extra block
   over the record limit". An entry that draws more than one draws each, where it drew the first.
2. **What a field names is judged as a name is** (ADR-0271, amended 2026-11-15): the field's refusal carries the names its
   fields give, and the checks that read names alone judge each, under the kind of what they find, so a field naming a
   `.git`, `GATE_OFF` or a second brief is listed however many refusals of either kind come before it.

**Freeze (ADR-0117).** Bug fixes to the limit this record lifted the freeze for. No code, field or format is added: the
names a refusal carries stay inside the validator.

Rejected:

- **The split alone**, which the review called not enough: 101 fields naming harmless files still hide the 102nd, which
  names `.git`.
- **A kind of the field's refusal for each danger it names** - a `.git`, `GATE_OFF`, a brief. A second copy of the name
  checks; the checks themselves judge the names, as they judge a refused name's Windows readings (ADR-0271, decision 3),
  each under a kind it has.

Consequences:

- A report lists up to 100 problems of each of the two kinds where it listed 100 of both together, and a field's `.git`,
  repository, never-packaged path or kit path behind them; no verdict moves.
- The closing problem names the kind it stands for: "... (a Unicode Path field naming another file) were found ...",
  where it named "a name an extractor writes otherwise"; nothing in the kit reads those words.

Trigger to revisit: as above. The rest of this record stands.

## Amendment, 2026-11-26 - a refusal of an extra block ends no other refusal of its entry, and a field's name is listed however it is spelled

Prompted by the phase-2 review of the remote route, round 6, 2026-11-15, R6-F2 and R6-F4, which found the amendment
above untrue in two places.

1. **"An entry that draws more than one draws each"** (decision 1 above) did not hold for the refusal of an extra block
   over the record limit (ADR-0271's amendment of 2026-11-15, decision 2): it ended the entry's judging, so a Unicode
   Path field read before the limit and naming project/.git/config, a local header naming project/.git/config under
   another directory name, and a second brief were named nowhere (R6-F2). Each is drawn beside it now (ADR-0271,
   amended 2026-11-26, decision 3).
2. **A field naming a `.git`, `GATE_OFF` or a second brief "is listed however many refusals of either kind come before
   it"** (decision 2 above) did not hold for a field naming one with a NUL or backslashes in it, nor for one longer than
   an entry name may be after its block's first (R6-F4). Each is judged now as the extractors write it (ADR-0271,
   amended 2026-11-26, decision 2), within the bound on the names a validation judges (decision 1 there), past which one
   problem says how many it did not judge.

Two kinds join the reader's and the validator's: "a file an extractor writes as a folder" (`ZIP-SPECIAL-ENTRY`, the
reader's) and "names past what a validation judges" (`ZIP-PATH`, the validator's, which draws at most one problem).

**Freeze (ADR-0117).** Bug fixes to the limit this record lifted the freeze for; the refusals behind the two kinds are
lifted in ADR-0271's amendment of this date. No code, field or format is added.

Rejected: **a refusal of the field for each danger it names**, as the amendment above rejected it - the checks judge
the names.

Consequences: a FAIL report lists those dangers, each under the kind of what it finds, where it listed the limit's
refusal alone or nothing; no verdict moves.

Trigger to revisit: as above. The rest of this record stands.

## Amendment, 2026-11-27 - a refusal quotes a name in part, and a miscounted directory is a kind of its own

Prompted by the phase-2 review of the remote route, round 7, 2026-11-27, R7-F3 (medium, pre-existing) and R7-F1 (high,
pre-existing; ADR-0289).

1. **A refusal quotes at most 200 characters of a name.** The Context's "each up to three names of 1,024 characters
   long: megabytes, not gigabytes" was untrue of two refusals of the reader: the one of a Unicode Path field naming
   another file quoted the field's name whole, and the one of a local header that disagrees with its record quoted the
   header's name whole, each as JSON, and either name may be 65,535 bytes - 0xFF and then 0x01s, U+FFFD and controls
   JSON writes as six characters each, made a detail of about 393,000 two-byte characters. Each directory record naming
   one such local header kept a refusal of its own, so about 3,000 records, a ZIP of 240 KB, ran the default heap out
   before a problem was listed, and the validator died, exit 134, where FAIL is owed; 400 did under a heap of 200 MB,
   and 100 made a report of about 79 MB (the review's runs). Each now quotes the first 200 characters of the name and
   says how long it is - "(the first 200 of its 65526 characters)", "(the first 200 characters of its 65535 bytes)" -
   worked out once for the field or the header however many records name it (ADR-0271, amended this date). The limit of
   100 for each kind is unchanged; it bounds what a report lists, and this what each problem holds before it is listed.
2. **A miscounted directory is a kind of its own**, "a central directory whose records the end record miscounts", a
   `ZIP-READ` of the reader, listed beside the problems of the records it hid (ADR-0289): it ends no reading, as the
   directory's layout faults do.

**Freeze (ADR-0117).** Words, and the kind of a refusal ADR-0289 lifts the freeze for. No code, field or format is
added.

Rejected: **listing fewer of such problems**, the limit for each kind lowered - the heap ran out in the reader, before
any limit of the validator's was asked.

Consequences: a FAIL report of such a package holds 101 short problems where the validator crashed, and a refusal
quoting a long name names its first 200 characters and its length; the names judged are judged whole, as before.

Trigger to revisit: as above. The rest of this record stands.
