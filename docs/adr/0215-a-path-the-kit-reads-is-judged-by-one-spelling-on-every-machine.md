# ADR-0215 — A path the kit reads is judged by one spelling on every machine, and a name's key folds to itself

- **Date:** 2026-11-08
- **Status:** accepted
- **Area:** `fetchproof/lib/artifact-zip.mjs` (`pathKey`), `fetchproof/lib/artifact-validator.mjs`
  (the new `spelledAnotherWay` and `ledgerNamesSpelledAnotherWay`, two refusals in
  `validateArtifact`, and no copy written out after either), `fetchproof/lib/artifact.mjs`
  (`collectProjectFiles`: the never-packaged paths compared by `pathKey`, and the same refusal;
  `createArtifact`: the names the ledger gives)
- **Prompted by:** the independent audit of `532c696` (Codex, 2026-11-04), finding F03 - its fix
  asks for one identity for every entry, and ADR-0197's Consequences left one part of it open; the
  review of #441 (2026-11-06), finding 6 (the capital sharp s); #441's follow-up "the producer's
  EXCLUDED list is compared by exact spelling"
- **Extends:** ADR-0197 (one identity for a name, `pathKey`, wider than any one filesystem) and
  ADR-0032 (a name is refused, never translated). Supersedes in part ADR-0197: its decision 2's key
  (one round of upper and lower case, said to fold "as Unicode case folding does"), and the
  Consequences item that left a gate-input path spelled only in another case to the validating
  machine's filesystem.
- **Freeze (ADR-0117):** the key's second round and the producer's `pathKey` comparison are bug
  fixes: ADR-0197 promised one identity, wider than any filesystem, and a producer that leaves out
  what its reader refuses. The refusal of a path the kit reads, spelled another way, in the validator
  and in the producer, is a new check: the freeze is lifted for this one item by the owner's
  instruction of 2026-11-06 to apply the audits' fixes and improvements (the brief
  `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of
  2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per
  item). No new error code, flag, configuration key or format. Unrelated work stays frozen.

## Context

ADR-0197 gave every name one identity, `pathKey`, and three gaps were left in it.

1. **One letter kept a key of its own.** `pathKey` was NFC, then upper-cased, then lower-cased. The
   capital sharp s, U+1E9E, has no upper case of its own and lower-cases to ß, so its key was "ß";
   ß upper-cases to "SS", so its key was "ss". Unicode case folding joins all three (CaseFolding.txt
   folds U+1E9E to U+00DF, and in full to "ss"), so ADR-0197's "as Unicode case folding does" was
   untrue for this letter, and a package could carry `docs/STRAẞE.md` beside `docs/straße.md` as two
   files. A scan of every code point on Node 24.20.0: U+1E9E is the only one whose key changes when
   folded again, and the only pair that `/iu` matching joins and the key kept apart. No path the
   kit reads holds it. Whether a filesystem in use merges the pair was not checked: on NTFS, the
   review found, ß.txt and ẞ.txt are two files.
2. **A path the kit reads, spelled another way, was judged by the validating machine.** The
   validator writes the package out and runs the gate on that copy, and the copy answers lookups as
   the host's filesystem does. Measured 2026-11-08 on `ff2218f`, on Windows: an approved package
   holding its brief only as `project/Research/brief.md`, or as `project/research/brief.md`,
   validated PASS with `buildAuthorized: true`, and the same package without the brief - what a
   filesystem that does not fold case sees - was FAIL, `AUTHORIZATION-INCONSISTENT`. The contract,
   the evidence table, the map, the plan and the kit config spelled another way each validated PASS
   and authorized there too. The producer, run on Windows over a project holding `research/brief.md`,
   derived `APPROVED_BRIEF` from it and re-validated the package PASS; a builder on Linux who
   extracts that package has no `research/BRIEF.md`. A ledger, a capture folder, a `research/` or a
   `project/` folder spelled another way was FAIL on every machine already, through the exact-name
   ledger check, with a message saying the ledger is absent. And by a second road: the chain check
   reads a capture by the name its ledger entry gives, so a collected package holding a capture in
   another case than its ledger entry was PASS on Windows, while the same package without that
   capture - what a filesystem that does not fold case finds - was FAIL, the capture not on disk.
3. **The producer matched its never-packaged paths by exact spelling,** while the walk lists names as
   they are stored. `research/gate_off`, `research/Overrides.log`, `research/raw/.USAGE.jsonl` and a
   folder `research/Gate_Off/` were packaged, and the package's own read-back refused each,
   `FILE-UNDECLARED` (measured on Windows, where `research/gate_off` is the gate override itself;
   #441's follow-up said "on a case-sensitive filesystem", and it happens on every one).

## Decision

1. **`pathKey` folds twice:** NFC, then upper- and lower-cased, twice. The second round folds the ß
   that U+1E9E lower-cases to and changes no other key: of all 1,112,064 code points, U+1E9E's is
   the only key that differs from the old one. Every key is a fixed point of `pathKey` now, tested
   over every code point on the Node running the suite.
2. **A path the kit reads by name, spelled another way, is refused, not read as that path.** The
   paths: `project/`, `project/research/`, and `project/` joined to every path in `PATHS`
   (`core.mjs`) but the never-packaged ones, whose every spelling is refused already - the contract,
   the map, the evidence table, the source list, the timeline, the brief, the plan, the witness log,
   the kit config, the capture and audit folders, the ledger, and `AGENTS.md`,
   `docs/ARCHITECTURE.md` and `.gitattributes`. An entry that is one of them by `pathKey` but not by
   spelling, or that sits in a folder that is, is `ZIP-PATH`, naming the path it stands for
   (`spelledAnotherWay`, which returns the deepest such prefix). So is a packaged file the ledger
   names under another spelling (`ledgerNamesSpelledAnotherWay`: an entry's `raw` and `source`, for
   the entries `verifyLedger` reads). Both are judged from names alone, before anything is written
   out, and after either refusal the validator writes no copy out: nothing the host's filesystem
   decided reaches the report, so the report is the same on every machine.
3. **The producer asks the same questions before it writes.** `collectProjectFiles` skips the
   never-packaged paths by `pathKey`, as a file and as a folder, and refuses a path the kit reads,
   spelled another way (`UNPACKAGEABLE_NAME`, naming the path it stands for); `createArtifact`
   refuses a capture the ledger names under another spelling (`UNPACKAGEABLE_NAME`, saying to give
   the file back the name the ledger records, since the ledger is evidence and is not rewritten).

## Rejected alternatives

- **Write a variant out under the spelling it stands for** (`project/Research/brief.md` as
  `research/BRIEF.md`). The phase-1 plan left this choice to this decision. It translates a name,
  which ADR-0032 and ADR-0197 refuse; and the verdict would then describe the project a case-folding
  extractor produces. On a filesystem that does not fold case the extracted project has no
  `research/BRIEF.md`, so a builder there opens an approved package whose own preflight finds no
  brief: the package would still mean two things, between the validator and its consumer now
  instead of between two validators.
- **Judge every package as a case-sensitive filesystem would** (leave a variant out of the copy, or
  make the kit's reads exact-case). One verdict everywhere, the case-sensitive one; but a consumer on
  Windows or macOS who extracts the package gets the brief the verdict says is absent, and exact-case
  reads would reach every reader in the kit (`exists` and `readText` in `core.mjs`, the corpus
  reader), far outside this item.
- **Refuse the brief only,** the audit's example. The contract, the evidence table, the map, the plan
  and the kit config each changed what a case-folding validator read; a list naming the brief alone
  would be the next finding.
- **Refuse any two folders one key apart, anywhere** (`docs/A/x.md` beside `docs/a/y.md`). Wider than
  the defect: such a pair changes no verdict, and a Linux project holding both is legitimate there.
  Only the folders the kit reads by name are judged.
- **Map ß to "ss" after one round,** the review's smallest fix. The same keys today; folding twice
  also folds a letter of the same shape a later Unicode version adds, and the fixed-point test would
  name it.
- **Skip a variant of a path the kit reads in the producer,** as it skips the never-packaged paths. A
  brief saved as `brief.md` would be left out, silently, of a package whose approval the producer's
  own machine derived from it. The producer refuses rather than substitutes; a variant of a
  never-packaged path is skipped because that path does not travel under any spelling.
- **A new error code.** `ZIP-PATH` already means a name another platform reads as a different name
  (ADR-0197), and a code reaches the MCP server's output and `collect-remote --json` (ADR-0205).

## Consequences

- A package that spells a path the kit reads another way - written by hand or by another producer,
  or packaged from a project saved with `brief.md` on a machine that folds case - is FAIL `ZIP-PATH`
  on every machine, naming the path, and the producer refuses such a project before it writes,
  naming the file. Checked 2026-11-08: none of the 1861 files tracked in this repository, across the
  root project and 44 nested ones, is a path the kit reads spelled another way, and no name holds
  U+1E9E.
- A variant of a never-packaged path is skipped silently, as the canonical spelling always was. On a
  filesystem that does not fold case, a file named `research/gate_off` - not the override there - no
  longer travels; the change only ever leaves out what a prior build packaged.
- The Codex audit's F03 packages give the same verdicts as before: its approved baseline is PASS with
  `buildAuthorized: true`, and the brief alias and every name probe beside it are FAIL.
- Not covered here: a Raw cell spelled in another case than its capture, which fails on every
  machine already (`captureOf` joins by exact string) and whose wording is the independent audit's
  FP-049 (E-6); a ledger name written with backslashes, FP-035 (B-5); writing the copy out with
  exclusive create, ADR-0197's deferred defence in depth; whether a filesystem in use merges
  `STRAẞE.md` and `straße.md`.
- The fixed-point test reads every code point, about a second on the machine this was written on.

## Trigger to revisit

- A real project's package is refused for a spelling of a path the kit reads that no filesystem in
  use would alias: narrow the key or the list, with the case in hand.
- The kit starts reading a path by name that is not in `PATHS`: add it there or to the list, since a
  path left out is judged by the validating machine again.
- A Node release's Unicode data gives the fixed-point test a code point: fold until the key stops
  changing, rather than twice.

## Amendment, 2026-11-10 - the key drops the code points HFS+ ignores, and the checks by it fold a name once

Prompted by the phase-2 review of the remote route, 2026-11-10, F1 and F3.

HFS+ (Mac OS Extended) ignores sixteen code points when it compares two names: U+200C to U+200F,
U+202A to U+202E, U+206A to U+206F and U+FEFF (Apple's Technical Note TN1150, HFS Plus Volume Format;
the list git's `is_hfs_dotgit` applies, which `core.protectHFS` turns on for a checkout). The key kept
them, so `.g`, U+200C, `it` - `.git` to HFS+ - was no `.git` to the validator, a file `HE`, U+200C,
`AD` beside `objects` and `refs` was no repository, and `research/BRI`, U+200C, `EF.md` beside the
brief was no second brief: each approved package validated PASS and authorized building (reproduced
2026-11-10 on 39ca53f), and the producer packaged such a folder. Extracted on HFS+, the folder is the
`.git` git obeys, and the second brief is written over the reviewed one.

The checks by the key were quadratic in a name's depth besides: `spelledAnotherWay` joined and folded
every prefix of a name, the check for a file in another file's place folded every prefix of every
name, and `gitDirectories` joined a folder's key again for each `objects`, `refs` or `commondir`
segment below it. 300 entries as deep as the reader admits (1,024 characters, about 500 segments)
took 8.4 s to validate on 39ca53f, and the MCP server, which validates as it answers, answered nothing
meanwhile.

1. **`pathKey` drops those sixteen code points** (`HFS_IGNORED`, built from their numbers), then takes
   NFC and folds case twice, as before. Every comparison by it agrees: `forbiddenSegment`,
   `gitDirectoryNames`, the case collision, a path the kit reads spelled another way, the producer's
   walk, and the corpus's `spellingKey` (ADR-0248). A name that holds one is not refused for it: a
   Persian file name keeps its zero-width non-joiner and travels. Only a name that is, so folded,
   another name - `.git`, a `HEAD` beside `objects` and `refs`, a path the kit reads, another file -
   is refused, as its plain spelling is. git 2.55.0.windows.5's own tree check (fsck's `hasDotgit`,
   asked offline through `git hash-object -t tree`) takes `.g`, X, `it` for `.git` for exactly these
   sixteen among the 91 format, space and control code points of the Basic Multilingual Plane above
   U+007F (checked 2026-11-10).
2. **The checks by the key fold each name once.** `spelledAnotherWay` folds a name's first four
   segments - the deepest path the kit reads, `project/research/raw/.fetches.jsonl`, has four - and
   compares their prefixes; a file in another file's place is found among the files' keys, sorted
   (`filesBelowFiles`, which the producer and the reader share); `forbiddenSegment` splits the name's
   key at `/`; in `gitDirectories` each name walks a tree of the keys of the folders holding a `HEAD`
   along its own key, meeting every such folder above it (ADR-0241, amended). A key is split where its
   name splits because the fold never crosses a `/`: tested for every assigned code point beside one
   (about 160,000; an unassigned or private-use code point has no case mapping and no decomposition).
   Pinned by counting, not by a clock: the validator folds each character of a name about 8 times at
   60 segments and at 480, where it folded it about 54 and 346 times. The 300 deep entries validate in
   0.5 to 0.9 s now, and 1,000 in 1.0 to 1.7 s, on the same loaded machine.

Both are bug fixes: ADR-0197 promised one identity, wider than any one filesystem, and the reader's
limits were set so that a package within them is read. No check, code, flag or format is added, and the
freeze (ADR-0117) needs no lift.

Rejected:

- **Refusing the sixteen in a name** (`checkEntryName`). A zero-width non-joiner is a letter of Persian
  spelling, and HFS+ keeps a name that holds one as one name: nothing is aliased unless another name
  folds the same.
- **Dropping every default-ignorable code point** - a zero-width space, a word joiner, a soft hyphen, a
  variation selector. HFS+ keeps them, as every other filesystem in use does: two names one of them
  apart are two files everywhere, and the key would refuse a pair no machine merges.
- **NFD, as HFS+ stores names.** NFC and NFD agree on which names are canonically equivalent, so the
  key decides the same; NFC is kept, and so is every key a package already has.
- **An equal-work timing test.** At the reader's limits the old code's cost per segment is about a
  third of its quadratic cost, so a bound loose enough for a loaded machine passed the old code (1.8 to
  2.7 times, warm, on 39ca53f); a count of the characters folded tells the two apart exactly.

Consequences:

- A package holding a `.git`, a repository's `HEAD` or a second spelling of a path the kit reads,
  spelled with one of the sixteen, is FAIL on every machine, as the plain spelling is; the producer
  leaves such a folder out, and refuses such a brief before it writes.
- The corpus's `spellingKey` folds them too, so a capture or a Raw cell one such code point apart from
  another is named as another spelling of it (ADR-0248) where it was missing: a gate verdict can move
  only for a project that holds such a pair. None of the 1,895 files tracked in this repository has one
  of the sixteen in its name. The words of those findings (`TWO_SPELLINGS`) still name case and Unicode
  form alone: not covered here.
- Every key is still a fixed point: the sixteen are dropped once, before NFC, and neither NFC nor a
  case mapping makes one (the fixed-point test reads every code point).

Trigger to revisit: a filesystem in use is found to ignore another code point when it compares names,
or git's list changes - add it to `HFS_IGNORED`; a Node release's Unicode data makes the fold cross a
`/` beside some code point (the test names it) - fold each segment alone. The rest of this record
stands.

## Amendment, 2026-11-13 - the key drops every default-ignorable code point

Prompted by the phase-2 review of the remote route, round 2, 2026-11-13, R2-F1.

The amendment of 2026-11-10 dropped the sixteen code points HFS+ ignores and rejected "dropping every
default-ignorable code point" because HFS+ keeps them, "as every other filesystem in use does". The second
half was never checked, and it is untrue. A Linux filesystem that folds case - a folder with casefolding on -
compares names through the tables of `fs/unicode`, which `mkutf8data.c` generates, and its `ignore_init` reads
every code point `DerivedCoreProperties.txt` lists as `Default_Ignorable_Code_Point` and empties its NFDI and
NFDICF decompositions: the fold drops it. A kernel change of 2024-10-09 stopped that (5c26d2f1d3f5, "unicode:
Don't special case ignorable code points"), and Linus Torvalds reverted it on 2024-12-11 (231825b2e1ff), since
"we have case-folding filesystems with on-disk hash values with that wrong behavior"; the log of `fs/unicode`
holds no later change to it (all read on git.kernel.org, torvalds/linux.git, 2026-11-13; its newest commit was of
2026-10-14). So `.g`, U+200B, `it`, extracted into such a folder, is the `.git` git obeys there, and a second
brief spelled with a zero-width space is written over the reviewed one - while the validator gave both PASS with
building authorized, for U+200B, U+2060, U+00AD and U+FE0F alike, and admitted 25 default-ignorable code points
sampled from every range in each shape (reproduced 2026-11-13 on e7f6c80 with the review's probe). That
amendment's trigger - a filesystem in use found to ignore another code point when it compares names - has fired.

1. **`pathKey` drops every code point Unicode marks `Default_Ignorable_Code_Point`**, the sixteen among them, then
   takes NFC and folds case twice, as before. The set is named by the property, `\p{Default_Ignorable_Code_Point}`,
   as `printable` already names it (ADR-0200), so it is the Unicode data of the Node that runs the kit: 4,174 code
   points in Unicode 18 (Unicode's own UnicodeSet utility, util.unicode.org, read 2026-11-13) - U+00AD, U+034F,
   U+061C, U+115F to U+1160, U+17B4 to U+17B5, U+180B to U+180F, U+200B to U+200F, U+202A to U+202E, U+2060 to
   U+206F, U+3164, U+FE00 to U+FE0F, U+FEFF, U+FFA0, U+FFF0 to U+FFF8, U+1BCA0 to U+1BCA3, U+1D173 to U+1D17A
   and U+E0000 to U+E0FFF. A test pins those ranges, and that a format character outside them (U+0600, U+FFF9,
   U+13430) keeps its place, so a Node whose data differs is named. Every comparison by the key follows - the
   `.git` segment, a repository's `HEAD`, the case collision, a path the kit reads spelled another way, the
   producer's walk, and the corpus's `spellingKey` (ADR-0248). `HFS_IGNORED` stays, naming what HFS+ itself
   ignores.
2. **A name that holds one is still not refused for it.** An emoji keeps its variation selector, a Persian name
   its zero-width non-joiner, a German one its soft hyphens; only a name that, so folded, is another name is
   refused, as before. The words of the refusals say "a default-ignorable code point" where they said "a code point
   HFS+ ignores": the case collision's, the validator's for a path the kit reads and for a never-packaged path, and
   the producer's.

The fix does not rest on the kernel: dropping the code points refuses only a name that is, without them, another
name of the same package, and nobody reading the two can tell them apart either.

**Freeze (ADR-0117).** A bug fix, as the amendment of 2026-11-10 was: ADR-0197 promised one identity, wider than
any one filesystem, and that amendment's trigger names this change. No check, code, flag or format is added.

Rejected:

- **Refusing a package path segment that holds a default-ignorable code point**, in the producer and the
  validator alike - the other answer that needs no fact about any filesystem. It reverses the decision above that
  a name holding one travels: every Persian name with a zero-width non-joiner, every emoji with its variation
  selector, would be refused on every machine, where the fold refuses only a pair. That is the owner's call, and
  the fold leaves nothing open that the refusal would close.
- **Folding them only for the `.git`, `HEAD` and brief comparisons.** Two identities, which ADR-0197 refuses: two
  payload files one zero-width space apart are one file in a folder that folds case, and the collision check
  would not see it.
- **Typing the 4,174 code points into the module.** The property is what `printable` names already; the test pins
  the ranges, so the two cannot drift unseen.
- **Waiting for a Linux machine to reproduce the fold.** The kernel's source says what its fold does, and the fix
  is safe without it.

Consequences:

- A package holding a `.git`, a repository's `HEAD` or a second spelling of a path the kit reads, spelled with any
  default-ignorable code point, is FAIL on every machine and authorizes nothing; the producer leaves such a folder
  out and refuses such a brief before it writes. Two payload files one such code point apart - an emoji named with
  and without its variation selector, side by side - are `ZIP-CASE-COLLISION`, and the producer refuses them,
  where both travelled.
- The corpus's `spellingKey` folds them too: a capture or a Raw cell one such code point from another is named
  as another spelling of it (`raw-spelling`) where it was `raw-missing`. Both fail, so off a folder that folds
  case no verdict moves but for a project holding such a pair, and `source-unnamed`, a warning, no longer fires
  for a planted `.source.html` one such code point from a named one. None of the 1,913 files tracked in this
  repository, none of its 524 evidence rows and none of the `raw` or `source` fields of its 476 ledger entries
  holds a default-ignorable code point (scanned 2026-11-13).
- The rename a `raw-spelling` finding asks for no longer says "so that git records a change of case alone", which
  is beside the point for two names a Unicode form or such a code point apart (that review's open question 1):
  "so that git records the new name where the filesystem reads the two as one file". The words every finding
  about two spellings shares (`TWO_SPELLINGS`, and the handoff's remedy) named a code point Mac OS Extended
  ignores (ADR-0248, amended 2026-11-10); they name a default-ignorable code point now - Mac OS Extended drops
  sixteen of them, a Linux folder that folds case every one.
- Every key is still a fixed point (the test reads every code point): no canonical composition or case mapping
  makes a default-ignorable code point, and the fold still never crosses a `/`.

Trigger to revisit: a real project's package is refused for two names one default-ignorable code point apart that
it needs as two files - narrow the set to what the filesystems in use drop, with the case in hand; or the pinned
ranges fail on a Node release - read Unicode's current list, and follow it. The rest of this record stands.

## Amendment, 2026-11-13 - the key folds compatibility forms and is normalized after the case, and a source sibling is the file its entry names

Prompted by the phase-2 review of the remote route, round 3, 2026-11-13: R3-F1, R3-F3 and R3-F4, and its reading of the
preflight verdicts round 2 moved (`source-unnamed` under `preflight --strict`).

Three rounds have each found another spelling of `.git`, `HEAD` or the brief that some filesystem takes for the plain
name: the sixteen code points HFS+ ignores (2026-11-10), every default-ignorable code point (round 2, above), and now
compatibility forms. The key took NFC, which keeps every compatibility character, so `.git` spelled in fullwidth letters
(U+FF0E U+FF47 U+FF49 U+FF54), with a one dot leader (U+2024) or a small full stop (U+FE52) for its dot, or in
mathematical letters; a whole repository in such a folder, its `HEAD` in fullwidth letters; a `HEAD` in fullwidth letters
beside `objects` and `refs`; a second brief `BRIEF`, U+2024, `md`; and `GATE`, U+FF3F, `OFF` each validated PASS with
building authorized (reproduced 2026-11-13 on 83db928 with the review's probes). OpenZFS gives a dataset a
`normalization` property, `none`, `formC`, `formD`, `formKC` or `formKD`, which makes the filesystem "perform a Unicode
normalization of file names whenever two file names are compared"; names are stored as written, and the property is set
when the dataset is made (zfsprops(7), the man page of OpenZFS's master branch, read 2026-11-13). Under `formKC` or
`formKD` each of those spellings is the plain name. The review counted 582 code points past U+007F that NFKC reads as a
letter of one of these names.

And the key was a fixed point for single code points only, where this record said every key was one: "Default Case
Folding does not preserve normalization forms" (the Unicode Standard 17.0, chapter 3, section 3.13, read 2026-11-13).
U+0390 lower-cases to three code points; its own upper case, spelled out, U+0399 U+0308 U+0301, was composed by NFC into
U+03AA U+0301 before its case was folded, which gave it another key - eight Greek letters so - and a name and its own
upper case were two names to the case collision and one to macOS and to a Linux folder that folds case.

1. **The key is Unicode's NFKC_Casefold, its case folded by the rounds.** Unicode defines one fold for loose matching:
   NFKC_Casefold "removes certain variations from characters: case, compatibility, and default-ignorables", "constructed
   by applying NFKC, CaseFolding, and removal of Default_Ignorable_Code_Points", repeated "until a stable result is
   produced", and applied to a string it "must apply NFC after mapping each character, because characters may interact"
   (DerivedNormalizationProps-17.0.0.txt of 2025-01-27, read 2026-11-13; the standard's R5, toNFKC_Casefold, in section
   3.13 says the same). `pathKey` drops every default-ignorable code point as before, takes NFKC where it took NFC, folds
   case by its two rounds of upper- and lower-casing, and takes NFKC again where the rounds changed the name. The rounds
   join each pair case folding joins - all 1,602 pairs of simple case folding, as a regular expression's case-insensitive
   match reads them, and each of the 1,561 code points whose folding changes them with its upper case lower-cased, read
   2026-11-13 on Node 24.20.0, Unicode 17.0; the test reads every one of the 3,037 code points with a case of their own -
   and the pairs a filesystem that compares upper-cased names joins too, the dotless i with i. No
   filesystem the kit knows of folds wider: NTFS folds case; APFS case and canonical form; HFS+ case, canonical form and
   sixteen default-ignorable code points; a Linux folder that folds case case, canonical form and every default-ignorable
   one; a ZFS dataset case, and one of the four normalization forms.
2. **A name is folded a segment at a time.** NFKC makes a `/` of five code points in Unicode 17 - U+FF0F, and U+2100,
   U+2101, U+2105 and U+2106, "a/c" and its kin - none a separator in a name. A name whose NFKC holds more slashes than it
   does is folded segment by segment, and a slash its fold makes stays in that segment's key as the fullwidth solidus,
   which NFKC reads as a slash itself: U+2100 and `a`, U+FF0F, `c` are still one name, and neither is the folder `a`
   holding `c`. Any other name is folded whole, which gives the same, since no code point composes or changes case with a
   `/` (the test of 2026-11-10, over every code point). A name's key is its segments' keys joined by `/`, so
   `forbiddenSegment`, `gitDirectories`, `spelledAnotherWay` and `filesBelowFiles` still split a key where its name splits.
3. **Every key is a fixed point, of whole names too.** The test reads the key of every code point, and of each code
   point's upper case, lower case, decomposition and the decomposition's upper and lower case: each is the code point's
   own key and folds to itself.
4. **A source sibling is the file its entry names.** `readCorpus` passed over any `.source.html` one key from a source the
   ledger names, so a planted one beside the named file - one letter case from it where a filesystem keeps case apart (since
   ADR-0248), one default-ignorable code point (since round 2) or one compatibility form (now) - was named by nothing, and
   under `preflight --strict`, which fails every warning, a project whose only finding it was went from FAIL to PASS. The
   round-2 amendment above recorded that as a consequence; it was a defect: ADR-0248's decision 3 exempts "a source sibling
   so named", the file an entry names, on disk only in another spelling, which `verifyLedger` names `raw-spelling`.
   `readCorpus` exempts the file each entry's source resolves to on disk (`spelledOnDisk`, which `verifyLedger` asks), and
   any other sibling is `source-unnamed` again.
5. **The rename for two spellings is two git mv steps.** The round-2 amendment above made the rename a `raw-spelling`
   finding asks for say "with git mv, so that git records the new name where the filesystem reads the two as one file".
   There `git mv X Y` refuses: it finds Y taken, by X itself ("fatal: destination exists"). Seen 2026-11-13 with git
   2.55.0.windows.5 on NTFS, which reads an accented letter and its capital as one name where git's `core.ignorecase`
   compares ASCII alone, and on the review's stand-in, a hard link: the direct git mv exited 128, two git mv steps through
   a name of its own recorded the rename, and a rename outside git left git the old name beside the new. Every finding
   about two spellings now gives the two steps (`misspellingFix`, whose words the chain's `raw-spelling` takes too).

The words follow: the case collision, the validator's refusals of a path the kit reads spelled another way and of a
never-packaged path, the producer's two refusals and the corpus's `TWO_SPELLINGS` name a compatibility form, and the ZFS
dataset that folds one.

**Freeze (ADR-0117).** Bug fixes: ADR-0197 promised one identity wider than any filesystem, this record a key that folds
to itself, and ADR-0248 the exemption of the sibling so named alone. No check, code, flag or format is added.

Rejected:

- **Refusing a segment that is not the plain ASCII spelling of `.git`, `HEAD`, a path the kit reads or a never-packaged
  path but folds to one**, the other answer to the class. It is two identities, which ADR-0197 refuses and the amendment
  above refused for default-ignorable code points: `ABC.md` beside the same name in fullwidth letters is one file on such
  a dataset, and the case collision would not see it. And it is a new check, where the key is a bug fix. Folded further
  - its accents dropped - it would answer an extractor that writes names through a best-fit conversion, which maps
  characters NFKC keeps; that is the trigger below.
- **Refusing a compatibility character in a name.** A Japanese name in fullwidth forms, a vulgar fraction, a superscript
  would be refused on every machine, where the fold refuses only a pair.
- **Unicode's own case folding in place of the rounds.** JavaScript has none, and the rounds join every pair it joins and
  more (decision 1, read over every pair).
- **A slash the fold makes kept as a slash**: a name's key would cross a separator, and `docs/a`, U+2100, `b` would be a
  nested path to every check that splits a key. **Kept as a NUL or as U+2215**: a control character in such a key, or a
  division slash typed in a name, which NFKC keeps apart from a slash, joined with one.
- **NFC after the case rounds**, the review's smallest fix. NFKC there keeps the key in one form whatever the rounds
  make; no case mapping in Unicode 17 makes a compatibility character from a name in NFKC, so the two give the same keys
  today (read 2026-11-13 over every code point and its upper case, lower case and decomposition).
- **Folding until the key stops changing.** One pass is stable for every code point and every case form of one (the
  test), and a loop has no bound to state.
- **Exempting a source sibling by its exact name alone.** The ledger's own source, on disk only in another spelling, would
  be told to be removed where `raw-spelling` tells to rename it - the two remedies ADR-0248 made one.

Consequences:

- A package holding a `.git`, a repository's `HEAD`, a second spelling of a path the kit reads or a never-packaged path,
  spelled in compatibility forms, is FAIL on every machine and authorizes nothing; the producer leaves such a folder out
  and refuses such a brief before it writes.
- What a legitimate package loses: two names one compatibility form apart no longer travel side by side - `x2.md` beside
  `x`, U+00B2, `.md`; a name in fullwidth letters beside its ASCII spelling; a name in halfwidth katakana beside the same
  in fullwidth - `ZIP-CASE-COLLISION`, and the producer refuses them. Each alone travels. None of the 1,915 files tracked
  in this repository, and none of the Raw cells of its evidence tables or the `raw` and `source` fields of its ledgers,
  holds a compatibility character, and the fold joins no pair among them (scanned 2026-11-13 on 83db928).
- The corpus's `spellingKey` folds them too: a capture or a Raw cell one compatibility form from another is `raw-spelling`
  where it was `raw-missing`, FAIL to FAIL. `source-unnamed` fires again for a planted sibling beside a named source; a
  warning, so a verdict moves only under `--strict`, PASS to FAIL, for a project holding such a file - none tracked does.
- One NFKC where there was one NFC, and a second only for a name whose case the rounds change: linear in the name, and the
  count of characters folded (2026-11-10) still pins it.
- Not covered: an extractor that writes names through a best-fit conversion (Windows' ANSI file functions), which maps
  characters NFKC keeps; it is no filesystem, and its tables differ by code page.

Trigger to revisit: an extractor in use is found to write names through a best-fit conversion - refuse every spelling of
`.git`, `HEAD`, the paths the kit reads and the never-packaged paths that is not their own but folds to them as far as that
conversion folds; a real package is refused for two names one compatibility form apart that it needs as two files -
narrow the fold, with the case in hand; the fixed-point or case-pair test names a code point on a Node release - fold
until stable. The rest of this record stands.

## Amendment, 2026-11-14 - the fold is bounded by what it is given, U+0345 is named, and the words and the rename follow the key

Prompted by the phase-2 review of the remote route, round 4, 2026-11-13: R4-F3 and R4-F4 (the fold's cost), R4-F5 (U+0345),
R4-F9 (a ledger behind a byte-order mark), R4-F10 (a repository split across two folders), R4-F11 (three texts about two
spellings) and R4-F2 and R4-F12 (the rename for two spellings).

1. **The fold is bounded by what it is given** (R4-F3, R4-F4). NFKC puts a run of combining marks in canonical order by
   insertion, about n*n/2 steps for a run in descending class order: a ledger line naming `A` and 64,000 such marks held
   the validator 46 s on 9f8fd60 and 61 s on its parent, twice as long a line four times as long, and 4,900 entry names
   of `A` and 1,000 marks 351 s (the review's runs); a ledger name has no length limit, and the validator, preflight and
   handoff fold every one. And round 3's segment-at-a-time fold made a deep name holding one slash maker cost one call to
   `normalize` for each of 500 segments, where the parent made one. Now `pathKey` folds a segment only within the bounds
   an entry name keeps: at most 1,024 units, no run of more than 30 combining marks, and an NFKC no longer than 1,024 units;
   a segment past them is keyed as written, its default-ignorable code points dropped, and matches only its own spelling.
   Thirty is Unicode's: text in the Stream-Safe Text Format holds no run of more than 30 non-starters once decomposed
   (UAX #15, section 13, UAX15-D3, read 2026-11-14), the bound normalizers are built for; every code point of a class other
   than 0 is a mark, and one adds at most three non-starters to a run once decomposed (U+1F82), so a run of 30 marks is
   at most about 90 to reorder; U+FF9E and U+FF9F, outside the marks, decompose to a mark alone and join the runs on either
   side, which the length bounds instead, since no run crosses a `/` (read 2026-11-13 with Python 3.14.7's unicodedata,
   Unicode 16.0, and Node 24.20.0, Unicode 17.0; the test reads the two again). The reader refuses an entry name past the
   bounds - "a name holding a long run of combining marks", "a name over the length limit once folded" (U+FDFA alone is 18
   code points in NFKC) - so a package's names keep the keys they had. A name within the bounds and holding no slash maker
   is folded in one call, any other in runs - the short segments between two others in one call - so the calls grow with
   the slash makers and the long segments, not with the segments. Counted in the test, never timed: no run of more than
   30 marks and no text as long as the 64,000-mark name reaches `normalize` (the two functions the review timed take 7.7 ms and
   4.2 ms over that line, where they took 20.1 s and 21.7 s), a deep
   name holding U+2100 is folded in at most four calls, and the review's 1,000 U+FDFA keys as written where it made a key
   of 18,000 units.
2. **U+0345 is named, not folded apart** (R4-F5). U+0345 has the combining class 240 and folds to iota, a letter of class 0.
   NFKC moves it behind a mark of a lower class before the case is folded, so `a`, U+0345, U+0305 has one key with its
   canonical reordering - one file to macOS - and another than its iota spelling and its own upper case, which a Linux
   folder that folds case and a ZFS dataset that ignores case join, since they fold the case first. A key that joined both
   pairs would join the canonical reordering with the iota spelling, which neither filesystem joins and Unicode's
   canonical caseless match keeps apart. The round-3 amendment's "a name and its own upper case have one key" holds but
   for this one case, which the test pins on both sides.
3. **The name refusal reads the ledger as the chain check does** (R4-F9). It parsed each line as JSON as it stood, so a
   first line behind an editor's byte-order mark was skipped while the chain check read it: a capture packaged in another
   spelling was not refused by name, the copy was written out, and the chain's words, with R4-F2's commands, reached
   collect-remote and `fetch_corpus`. It reads the lines through `ledgerOf` now.
4. **The producer leaves out a repository split across two folders one key apart** (R4-F10). The walk asked each listing
   whether it holds a repository, so `HEAD` in `docs/` and a fullwidth x, with `objects` and `refs` in `docs/x`, was no
   repository in either and one to the reader, which groups folders by key, and the package failed its own read-back.
   The walk asks the reader's `gitDirectories` of what it collected and leaves every file below a folder it names out, in
   any spelling.
5. **The words follow the key** (R4-F11). The producer's refusal of a capture the ledger names in another spelling, and
   handoff's paragraph for two spellings, named case, Unicode form and the code points HFS+ ignores, and Windows and macOS
   for a pair one compatibility form apart, which both keep as two files; the producer told the operator to `git
   checkout` the file or rename it. Both take `TWO_SPELLINGS` now, and the producer the rename `misspellingFix` gives.
6. **The rename for two spellings is printed as commands only where they work** (R4-F2, R4-F12). The two `git mv` steps
   printed each name bare, so a capture named `A$(echo INJECTED)-...` on disk and `a$(echo INJECTED)-...` in its ledger
   printed a line that ran `echo INJECTED` in bash and in PowerShell when pasted, and a name a zero-width space apart
   printed escaped and named no file. The commands are printed, each name in double quotes, only where every shell the
   kit names reads each name as written and it prints as itself (`printsInCommand`, the printers' rule, and `printable`);
   otherwise the two files are named in words, with no command. Where the two spellings part at a folder (`Research/`),
   the folder is renamed once - renaming each capture into it left the folder, and the finding, as they were. The words
   say that a direct git mv refuses where git takes the two names for two and the filesystem for one (a letter outside
   ASCII, a Unicode form, a compatibility form, a default-ignorable code point) - for two ASCII cases git renames directly
   - and that a file git already records under the ledger's name (`git ls-files` lists it) is renamed on disk alone.
   Handoff's remedy, which asks git whether the project is in a repository, names no git command outside one, as the
   remedies beside it print none there; a finding's words, which run no git, say what to do outside one too.

**Freeze (ADR-0117).** The two refusals of decision 1 are new refusals, the freeze lifted for them by the owner's
instruction of 2026-11-06 (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's
decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4); each is a `ZIP-PATH`. The rest are bug fixes
under the freeze: no code, flag or format is added.

Rejected:

- **Refusing a recorded name past the bounds**, or a ledger line holding one. The ledger is evidence and is not
  rewritten; a name keyed as written matches its own spelling and no other, which is the review's "matching nothing" for
  every spelling but the one written, and the chain check still names a capture it cannot find.
- **Folding a long run of marks in pieces.** Canonical order is the order of the whole run; a piece's order is not the
  run's, so two spellings of one name would get two keys.
- **A limit on a key's length past which it matches nothing**, the review's other fix: the bound on what is folded keeps
  every key within three times the limit for a name the reader admits, and a name past it keys as written.
- **For U+0345: folding the case before NFKC**, as the two filesystems do. It parts `a`, U+0345, U+0305 from its canonical
  reordering, which macOS writes as one file and the case collision exists to see. **A key that joins all three
  spellings**: it refuses two names no filesystem writes as one.
- **Printing the commands with escaped or single-quoted names.** No one quoting is read as written by cmd.exe, PowerShell
  and sh alike, and an escape is not the name (ADR-0218, amended); `git mv` reads no names from a file.
- **Asking git, in every finding, whether the project is in a repository.** The chain check and the citation check run no
  git, and a finding is read on machines where the answer differs; handoff's remedy already asks.

Consequences:

- A ledger line naming a capture with a long run of marks costs milliseconds to every reader, where it held validation,
  collect-remote and the MCP server for minutes; an entry name with such a run is FAIL.
- What a legitimate package may lose: an entry name holding a run of more than 30 combining marks - no word needs one; the
  Stream-Safe format calls such text degenerate - or one whose NFKC is longer than 1,024 units, which needs more than 56
  units of characters NFKC expands. None of the 1,917 files tracked in this repository is so named, and none holds a
  character past ASCII (read 2026-11-14).
- A recorded name past the bounds and a file one fold from it on disk are `raw-missing`, where they were `raw-spelling`:
  FAIL to FAIL.
- The rename's words are longer; a name a shell would read in part, or that prints escaped - a Persian name holding a
  zero-width non-joiner among them - gets its two steps in words, not as commands.
- Not covered: the finding's words outside a repository still name git beside the rename on disk; handoff's remedy is
  the one that knows.

Trigger to revisit: a real name needs a run of more than 30 marks or an NFKC past the limit - widen the bound with the case
in hand; a filesystem the kit meets folds U+0345 another way that matters - revisit decision 2; a shell the kit names
reads a character `printsInCommand` admits - the printers' rule moves, and these commands with it. The rest of this record
stands.

## Amendment, 2026-11-15 - the reader counts a run of marks as the key does, U+FF9E and U+FF9F with them, in one pass

Prompted by the phase-2 review of the remote route, round 5, 2026-11-14: R5-F3 (a regression of round 4's bound) and
R5-F5 (two code points past it).

1. **A run is counted as the key counts it** (R5-F3). `checkEntryName` tested the bound on the name as written and
   `pathKey` with its default-ignorable code points dropped, so `A`, 30 marks, a zero-width space, one more mark and `.md`
   was admitted, and keyed as written - a run of 31 to the key - so its own upper case was a name of its own: such a pair
   validated PASS with building authorized and was one file on NTFS, where tar.exe, UnZip and Python's zipfile each wrote
   22 of 23 files, one twin holding the other's bytes (the review's verifier, seven variants of mark, splitter and
   split). The round-4 amendment's "a package's names keep the keys they had" was untrue for such a name. The reader
   drops the default-ignorable code points before it counts, as the key does, so every name it admits is folded whole and
   keeps its key; the producer asks the same function, so it refuses such a name before it writes.
2. **U+FF9E and U+FF9F are counted with the marks** (R5-F5). The round-4 amendment left them to the length bound; but each
   decomposes to a mark of class 8, so a segment of 512 pairs of U+0316 and U+FF9E, 1,024 units, passed the bound and was
   a run of 1,024 to put in order, and a recorded name of many such segments folded about a second a megabyte (the
   review's runs: `pathKey` 2.8 s over 1,000 segments, `ledgerNamesSpelledAnotherWay` 3.5 s). They count now, in the key
   and in the reader: a segment holding a run of more than 30 of them and the marks is keyed as written, and an entry name
   holding one is refused.
3. **The count is one pass** (found 2026-11-15 while fixing R5-F5). The pattern for 31 marks was tried again at each mark
   of a run, about n*n/2 looks for a run of n, so a name of runs of 30 marks cost the test itself about as much as the fold
   it guards; `longMarkRun` looks at each mark once.

Counted in the tests, never timed: no run of more than 30 marks, U+FF9E and U+FF9F among them, reaches `normalize` for
the review's name or a ledger of them, and the verifier's seven split runs are refused. Measured 2026-11-15 on this
machine, loaded, by run, over 4 MB ledgers: the review's name keys at about 70 ms a megabyte, where it took 580 to 900,
as an ASCII name does (56 to 120); a name of runs of 30 marks, the most the bound folds, at 160 to 370 ms a megabyte,
where it took 1,000 to 1,900. The fold stays linear in what it is given: a ledger at the reader's 128 MB entry limit
costs its names about 10 s in ASCII and at most about 45 s in runs of 30 marks (from those rates, not run), where the
review's name cost about two minutes.

**Freeze (ADR-0117).** Bug fixes: the refusal is round 4's, "a name holding a long run of combining marks", for the names
it was meant to hold. No code, flag or format is added.

Rejected:

- **Keying a long-run segment with its case folded**, the review's other fix. The segment would still be keyed apart
  from its NFKC spelling, and an entry name past the bound would still be admitted.
- **Leaving U+FF9E and U+FF9F to the length bound.** The length bounds a segment at 1,024 units, a run of 1,024 to order.
- **A cap on the units one `pathKey` call folds**, the review's second fix. With the two counted, each segment folds a
  bounded run, so a name costs what its length does; a cap would key a long recorded name as written, a name of its own.

Consequences:

- An entry name holding a run of more than 30 marks once its default-ignorable code points are dropped, or one counting
  U+FF9E and U+FF9F, is refused, where it was admitted and keyed as written; no word needs one.
- A recorded name holding such a run keys as written and matches its own spelling alone, as one of 31 marks did.

Trigger to revisit: as above. The rest of this record stands.
