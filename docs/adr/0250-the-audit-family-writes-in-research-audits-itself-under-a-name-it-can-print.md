# ADR-0250 — The audit family writes in research/audits itself, under a name it can print

- **Date:** 2026-11-10
- **Status:** accepted; amended by ADR-0303 on 2026-12-25 (the place of a fault in the manifest is always said)
- **Area:** `fetchproof/lib/audit.mjs` (the new `auditTarget` and `targetRefusal`; `zipAudit`, `writeAudit`),
  `fetchproof/bin/audit.mjs` (a render's refusal)
- **Prompted by:** the re-review of 90d6b4e (2026-11-09), outside its findings, pre-existing: `audit --zip` names its
  bundle from the manifest's key, version and date and writes it where that name points, and `research/audits/index.json`
  travels with the corpus; the re-review's breaker replaced a .zip two folders above `research/audits` with a key
  `../../../victim`. Its finding C41-F2 (low) is the same command's printing of that name, ADR-0218's amendment of this
  date.
- **Extends:** ADR-0019 (the audit family: immutable snapshots under `research/audits/`, named from the manifest),
  ADR-0076 (a path the corpus names is judged by its real path, a link out of the project refused), ADR-0218 (what a
  command prints from outside text is escaped).
- **Freeze (ADR-0117):** a new refusal: the freeze is lifted for this one item by the owner's instruction of 2026-11-06
  to apply the reviews' fixes (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the
  owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per
  item). No flag, configuration key, error code or file format is added; a refusal of `audit --zip` exits 1, as its
  other refusals of a manifest do, and a render's refusal exits 1.

## Context

The reader of the audit family judges each file the manifest names before it reads it (`readAuditFile`, since
2026-09-28): inside `research/audits/` by its spelling, and, where it exists, by its real path, because a manifest can
arrive from another machine with the corpus. The writers judged nothing. Measured on b228080 (the C50 probes, a scratch
project on Windows):

1. `audit --zip` over a manifest whose key is `../../../victim` wrote `victim-v0.1-2026-11-09.zip` outside the project,
   over the file there; a key spelled with backslashes did the same on Windows, and a date `x/../../../../victim` or a
   version `/../../../../victim` did it through the other two parts of the name. A key `sub/x` made a folder for the
   bundle below `research/audits/`.
2. `audit` (the render, `--force` or a passing gate) continued a manifest key `../../../victim` whose record holds the
   project's topic (`continuedSlug`, which keeps a chain under the key it was first written under) and wrote
   `victim-v0.2-<today>.md` outside the project.
3. A link at the bundle's name was written through, into the file it names (`writeBytes` writes a symlinked target
   through, for the corpus files a person links on purpose), and a folder link in the name took the bundle where it
   points. git stores links, so a clone can hold either; `research/audits` itself made a link out of the project took
   the render's audits and its manifest there too.
4. A key holding a control character made a name Windows refuses: the write failed with an error the command does not
   name, which Node printed, the key's ESC and BEL raw, a clipboard write among them (C41-F2). On Linux the file is
   written under that name.

The kit writes none of these names: `makeSlug` keeps `a-z`, `0-9` and hyphens, a version is two numbers, a date an ISO
day. The capture writer judges where it writes (`assertCapturePath`, collect.mjs): a link at its file's name is refused
outright, and its folder is judged by its real path against the project's.

## Decision

1. **A name is judged before anything is written** (`auditTarget`): the bundle's, made of the manifest's key, its
   version and its date; and a render's - the main audit, each subtopic audit and the manifest it rewrites - whose slug
   can be a manifest key. In order, it is refused when:
   - it is not a file of `research/audits/` itself: resolved against that folder, its folder is another or its name is
     another (`..`, a separator, a drive, a folder below);
   - it holds a character `printable` escapes, which no line can name as it is and Windows refuses as a name;
   - a link stands at it, dangling or not;
   - `research/audits/`, or the nearest folder above it on disk, leads out of the project by its real path.
2. **The words name what made the name** (`targetRefusal`), each value as the manifest holds it, and the remedy:
   "the bundle's name research/audits/../../../victim-v0.1-2026-11-09.zip, made of the manifest's key
   "../../../victim", its version "0.1" and the date "2026-11-09", resolves outside research/audits/ - refusing to
   write it", then "repair research/audits/index.json"; for a folder below, "puts it in a folder below
   research/audits/"; for a hidden character, "holds a character no line can print as it is"; for a link, "remove the
   link ..., then run again"; for the folder, "make research/audits a folder of the project, then run again". The
   command prints them as one line each, escaped (ADR-0218's amendment of this date).
3. **A render's refusal comes before its first file.** Every name is judged first, so a refused render leaves no audit
   half written and the manifest as it was; `writeAudit` returns `{ written: false, refused: true, reason, fix }`, and
   `audit` prints the two lines on stderr and exits 1, as `--zip` prints its refusals.

## Rejected alternatives

- **Refuse only a name that resolves outside `research/audits/`** (the finding's words, `isInside`). A key `sub/x`
  makes a folder no manifest names, and a folder link in such a name - a junction a clone can hold - leads out where
  the spelling says inside. One file name in the folder itself is what the kit writes, so nothing it writes is refused.
- **Accept only the kit's own spellings** (a slug of `a-z`, `0-9` and hyphens, a version of numbers, an ISO day). It
  would refuse a key a later writer spells otherwise without saying where the file would land; judged by where the
  file lands, the rule is the reader's, and the words say what is wrong with the name.
- **Write through a link at the name, as `writeBytes` does.** That is for a corpus file a person links on purpose; at
  the bundle's name a clone's link made the bundle replace the file it names, outside the project.
- **Accept `research/audits` as a link out of the project, as the reader does.** The reader reads what is there; the
  writers would write audits and a manifest where a clone's link points.
- **Skip a refused key in `continuedSlug` and start a new chain under the kit's own slug.** Silent, and the record stays
  for the next command to meet; refused, a person repairs the manifest, as a corrupt one is refused.
- **Print the unnamed write error escaped, and re-throw it** (C41-F2's remedy for the bundle's error). On Linux the
  file is still written with the character in its name; refused before the write, no line names it raw, and a genuine
  bug keeps its stack.

## Consequences

- A manifest the kit wrote is never refused: its keys, versions and dates make plain names. A hand-made or crafted one
  is refused with words that name the key, the version and the date.
- `audit --zip` over a key holding U+2028 or U+0085, which wrote and printed the bundle before, is refused now.
- `readAuditFile` still judges what is read, and `index.json` is read through a link as before; only the writers are
  judged here. A corrupt manifest's refusal is unchanged (stdout, exit 0), named, not changed.

Trigger to revisit: a manifest the kit itself wrote is refused; or an operator is found keeping `research/audits` on
another drive through a link on purpose - judge where that link points as the operator's, with a decision of its own.

## Amendment, 2026-11-10 - a character Windows refuses in a name, the manifest's link replaced, the words for where a name lands, and an audit holding other bytes refused by name

The re-review of d747660 (2026-11-10) found three gaps in the decision above, each measured on `39ca53f`:

- **C50-F1 (a crash on Windows).** A key, version or date holding a colon - other than a one-letter drive - or one of
  `*?"<>|` passed every rule, and on Windows the write died with Node's EINVAL or ENOENT and its stack, from
  `audit --zip` and from a render continuing such a key alike; a key `ab:c` left an empty `.ab` beside the audits,
  NTFS having taken the scratch name `.ab:c...` for a stream of a file `.ab`. A manifest written on Linux, where such
  a name is written, travels with the corpus.
- **C50-F2 (data).** The refusal of a link at index.json said to remove the link. Followed, the next render found no
  manifest, started the topic at v0.1 again - a second v0.1 - and `audit --list` lost the versions before it.
- **C50-F3 (words).** A name that resolves to another file of research/audits itself - a key `E:x` on drive E:, which
  Windows reads against the drive's current folder, or a date `x/../y` - was said to put the file "in a folder below
  research/audits/"; and with research/ a link out of the project and research/audits a folder in it, the remedy said
  to make research/audits a folder of the project, which it already is.

And one found checking the render's readings for ADR-0252's amendment of this date:

- **An audit already at its name holding other bytes (a stack).** The render threw `IMMUTABLE_AUDIT` - "refusing to
  overwrite <file>: an audit is immutable, and these bytes differ from the ones already there" - once it had written
  the main audit, and `audit` printed it as Node's stack under exit 1: an audit changed after it was written, or a
  manifest that lost the record of one written the same day, ended the command in a crash.

Decided:

1. **A name holding one of `<>:"|?*` or a backslash is refused on every platform, before anything is written**
   (`auditTarget`'s `windows`). It is judged after a name that lands elsewhere and after a hidden character, so a
   one-letter drive is still named by where it makes the file land. The words name the character - "holds a colon (:),
   a character Windows does not allow in a file name - refusing to write it" - and the remedy is the manifest's repair,
   as for the other names. A backslash is a separator on Windows, where such a name lands elsewhere and is named so;
   elsewhere it is refused by this rule, so a manifest is judged alike wherever it is read.
2. **A link at index.json is replaced, not removed**: "replace the link research/audits/index.json with the file it
   names, then run again". The topic's versions are kept, and the next render continues them (v0.4 after v0.3). A link
   at a bundle's or an audit's name, and a link at index.json that names no file, are still removed. Whether it names a
   file is asked with `stat`, which follows the link; on Windows `access` answers for the link itself, a dangling one
   too.
3. **The words say where a name lands**: "resolves to another file of research/audits/ (y.zip)" for a name that stays
   in the folder under another name, "puts it in a folder below" only for a folder below, "resolves outside" for
   outside. The folder refusal names the nearest link from research/audits up to the project's root, found with
   `lstat`, which reports a junction as a link: "research/ leads out of the project through a link", then "make
   research a folder of the project, then run again".
4. **An audit already at its name holding other bytes is the render's refusal, named as a refused name is.** Every
   audit is judged before the first is written (ADR-0252, amended the same day), and `writeAudit` returns `{ written:
   false, refused: true, code: 'IMMUTABLE_AUDIT', reason, fix }` - the reason in its words as before, the remedy "if
   research/audits/index.json does not record <file>, restore the manifest or move that file out of research/audits,
   then run again" - and `audit` prints the two lines on stderr and exits 1, as item 3 of the decision above has it
   for a refused name. Nothing is written, the main audit included. The remedy moves a file only where the manifest
   does not hold it: an audit the manifest records stays where the manifest names it.

**Freeze (ADR-0117).** Item 1 is a new refusal: the freeze is lifted for it by the owner's instruction of 2026-11-06 to
do every fix the audits found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the
owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per
item). Items 2 and 3 change words, and item 4 names a refusal the render already made, where it crashed. No flag,
configuration key, error code or file format is added, and the exits are as above.

Rejected alternatives:

- **Refusing the characters on Windows alone.** The manifest travels: the same index.json would make a bundle on Linux
  and a crash on Windows, and a name Linux writes with a colon arrives on Windows as a file it cannot name.
- **Judging the colon before where a name lands.** On Windows `E:x` would be called a name holding a colon, where it
  is a drive that moves the file into the folder under another name.
- **Writing such a character as another** (`_` for `:`). The file would not be the one the manifest names, and the
  reader would not find it.
- **Removing the link at index.json and rebuilding the manifest from the audits on disk.** A rebuild is a new command
  the freeze holds back; the file the link names already holds the topic's history.
- **Naming research/audits in the folder refusal always**, as before: the remedy is wrong when the link is research/.
- **`IMMUTABLE_AUDIT` in `NAMED_RUN_REFUSALS`.** That set is the kit's run refusals, which every entrypoint naming it
  prints with exit 2; the audit family names its own refusals as values its command prints with exit 1 (item 3 of the
  decision above, and `--zip`'s), and the other entrypoints would carry a code only a render can meet.
- **Catching the throw in `audit`.** The library would answer one family's refusals in two shapes - a name as a value,
  bytes as a throw - and any other caller of `writeAudit` would have to know both; judged before the first write, the
  refusal is the value a refused name is.

Consequences:

- A manifest the kit wrote is still never refused: `makeSlug` writes none of these characters, a version is two
  numbers, a date an ISO day. A hand-made or crafted manifest holding one is refused on Linux too, where its bundle
  was written before.
- A render meeting an audit with other bytes exits 1 with its words and remedy, where it exited 1 with a stack after
  writing the main audit; a caller of `writeAudit` gets the refusal back, where it caught a throw.
- Tests: four new, offline. In `audit.test.mjs`: a key, version or date holding each character is refused before the
  write, on every platform, with nothing left beside the audits; a link at index.json is refused with the remedy that
  keeps the history, and followed, the next render is v0.4, while a link naming no file is still removed; a name that
  stays in research/audits is named so, and the folder refusal names research/ when research/ is the link. The test
  of the file link reports UNSUP where the host refuses one; the folder link is a junction, which Windows makes with
  no privilege. In `cli.test.mjs`: a render meeting a subtopic audit changed after it was written, the main audit
  gone, returns the refusal with nothing written, and `audit --force` prints its two lines and exits 1, no stack.

Trigger to revisit: a manifest the kit wrote refused for a character; or a platform the kit supports found to refuse a
character in a name that this rule lets through.

## Amendment, 2026-11-13 - the manifest's link replaced only with this project's manifest, two audits of one name, a drive letter in lower case, a name too long, a recorded audit's remedy, and an old record's audit read as a writer reads

The peer's re-review of `8657276` (2026-11-13) found five gaps in the amendment above, each measured on `8657276` with
its probes on Windows:

- **C54-F1 (security).** "replace the link research/audits/index.json with the file it names" was offered for any file
  the link named, wherever it was and whatever it held. Over a link to the machine config, followed as worded, the
  config was copied into the project, and the next render read it as `{ ...emptyManifest(), ...parsed }` and wrote it
  back with the search key in it - into the project's index.json, which the collector's next step adds to git. Over a
  link to another project's manifest, it brought that project's topics in.
- **C54-F2 (data).** Two subtopic rows whose IDs make one audit name - a row pasted twice, under `--force` since the gate
  fails the duplicate ID, or two IDs that differ only past the name's 28-character cut, under a passing gate - were each
  judged against the disk before either was written: both were written, the second over the first, and the manifest
  and the bundle named the file twice, exit 0.
- **C54-F3 (words).** A key `e:x` on drive E:, the drive letter in lower case, was still said to put the file "in a
  folder below research/audits/": where a name lands was compared by its spelling, and Windows reads a drive letter in
  either case.
- **C54-F4 (a crash).** A key of about 236 characters made a name longer than a file name may be: on Windows the write
  died with Node's ENOENT and its stack, and on Linux the reading of the audit at that name was refused as a held file.
- **C54-F5 (words).** An audit holding other bytes was given one remedy, "if research/audits/index.json does not record
  <file>, restore the manifest or move that file out", which left an audit the manifest records - changed since it was
  written, by an edit or by line ends a checkout rewrote, or rendered otherwise by another kit - with no step to take.

And one of round 5 of the phase-2 review of the locks (2026-11-13), F5, which ADR-0252's amendment of 2026-11-10 had left
as a report: `continuedSlug` asked an old record's main audit which topic it holds with `readAuditFile`, whose refused
reading was no audit. The record was then another topic's: the render started a second chain beside it, that chain was
the one continued from then on and the old record never again, and `audit` said the topic had changed.

Decided:

1. **A link at index.json is replaced only with a manifest of this project, which the words name** (`linkedManifest`): a
   regular file inside the project by its real path, whose JSON is an object holding a `topics` object of its own -
   "replace the link research/audits/index.json with the file it names, history/index.json, then run again". A link to
   anything else - a file outside the project, the machine config, a file holding no topics - is removed: "remove the
   link research/audits/index.json, then run again". And the render keeps the manifest's own fields alone:
   `readManifestState` reads `version` and `topics` and nothing else, so a file copied in all the same is written back
   without the rest; a `topics` that is not an object is a corrupt manifest, refused as one.
2. **Two subtopic rows whose IDs make one audit name are refused before anything is written**: "the subtopic rows D-1
   and D-1 of research/MAP.md make one audit name, <name> - refusing to write it, as the second would write over the
   first", then "give each subtopic row of research/MAP.md an ID that makes a name of its own - an audit's name keeps the
   ID's letters and digits, in lower case, the first 28 characters of them - then run again". The names are compared
   without regard to case, as most filesystems compare them.
3. **Where a name lands is asked by `path.relative`**, as `isInside` asks it, which compares a drive letter as Windows
   does: `e:x` on drive E: "resolves to another file of research/audits/ (x-v0.1-...)".
4. **A name longer than 255 bytes in UTF-8 is refused on every platform before anything is written** (`auditTarget`'s
   `long`, `NAME_MAX_BYTES`): "is 270 bytes long, more than the 255 most filesystems allow in a file name - refusing to
   write it", then the manifest's repair. 255 bytes is ext4's and APFS's limit for a name, and a name of no more bytes
   is no more than NTFS's 255 UTF-16 units.
5. **The remedy for an audit holding other bytes is the case's** (`judgeAudit`'s `recorded`). One the manifest records:
   "research/audits/index.json records <file>, so it stays as it is: render without --force, which keeps it - and if it
   was changed since it was written, restore it as it was written (git checkout -- <file>), then run again". One it does
   not: "research/audits/index.json does not record <file>: restore the manifest that records it, or move that file out
   of research/audits, then run again".
6. **`continuedSlug` reads an old record's main audit as a writer reads** (`readAuditFile`'s `strict`,
   `readTextOrAbsent`): one that is there and cannot be read refuses the render, `FILE_UNREADABLE`, nothing written,
   and `audit` names it, exit 2 (ADR-0252, amended the same day). `--show` and `--zip` read as before.

**Freeze (ADR-0117).** Items 2 and 4 are new refusals, and item 6 is `FILE_UNREADABLE`'s refusal at one more reader:
the freeze is lifted for them by the owner's instruction of 2026-11-06 to do every fix the audits found (the brief
`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item). Items 1, 3 and 5 change
words and what a render writes back. No flag, configuration key, error code or file format is added, and the exits are
as above.

Rejected alternatives:

- **Offering "replace" for any file that reads as a manifest, wherever it is** (the re-review's smallest fix, which
  keeps a shared manifest outside the project). Another project's manifest reads as one - the re-review's second case -
  and replaced with it, this project takes in topics whose audits are not its own. A file the project holds is one its
  own history can be.
- **Offering it for any file inside the project, whatever it holds.** A copy of the machine config kept in the project
  is no manifest; the known fields alone keep its key out of index.json, but the remedy would name a file that holds no
  history.
- **Keeping the fields the render does not know**, for a later kit's. No kit writes another: the manifest is `version`
  and `topics`, and a field the render does not write is one it cannot vouch for.
- **Writing the second of two audits of one name under a suffix.** The name would not be the one the row's ID makes,
  and a later render could give it to another row; refused, the operator gives the row an ID of its own.
- **Folding line endings before an audit's bytes are compared.** Immutable would then mean "the same text", and an
  audit whose line ends a checkout rewrote would pass unseen; the remedy names the restore instead.
- **A limit of 255 characters, or of NTFS's UTF-16 units.** ext4 counts bytes: 255 CJK characters are 765 bytes.

Consequences:

- A manifest kept outside the project and linked at index.json is no longer offered "replace": the remedy removes the
  link, and the render after it starts the topic again unless the operator copies the file in by hand. Taken: the
  remedy names only a file the project holds.
- A manifest field other than `version` and `topics` is dropped by the next render.
- A map whose rows make one audit name renders nothing until an ID is changed, under `--force` too; a name the kit makes
  is never longer than 255 bytes (`makeSlug` caps a slug at 60, a subtopic's at 28).
- Tests: four new and three changed, offline. In `audit.test.mjs`: an old record whose main audit another program will
  not let the render read is not forked, and the record is continued once it can be read; a link at index.json to a
  file that is no manifest of this project - the machine config outside it, a copy inside it - is removed, and a file
  copied in all the same is written back without the key (a fake); two subtopic rows of one audit name are refused
  before anything is written, a pasted row and two IDs past the cut; a key making a name longer than 255 bytes is
  refused by name before the write, by `--zip` and a render. Changed: the test of a link at index.json keeps the
  project's own manifest, named in the remedy, and removes the link to the same manifest outside the project; the test
  of where a name lands adds the drive letter in lower case; and `cli.test.mjs`'s test of an audit holding other bytes
  expects the recorded audit's remedy, and the other one with the manifest set aside.

Trigger to revisit: an operator found keeping index.json outside the project on purpose, a manifest shared between
projects - then "replace" for a manifest outside, with a decision of its own on whose topics it holds; or a field added
to the manifest - then it joins the fields the render reads.

## Amendment, 2026-11-13 - the manifest judged before it is read, a parse error said by where, records not objects refused, the recorded audits gathered in one pass, another topic's audit named, the restore that undoes a checkout's line ends, and the name rule as the cut applies it

The peer's re-review of `364f88c` (2026-11-13, the amendment above as built) found six gaps, each measured on `364f88c`
with its probes and a hostile clone's on Windows:

- **C61-F5 (security, pre-existing).** `readManifestState` read index.json through a link before the link was judged,
  and a file there that was no JSON was refused as a corrupt manifest in JSON.parse's own words - which quote the text,
  its first characters or a window round the fault. A clone carrying a link at research/audits/index.json to a key file
  or an .env beside it printed part of the secret on the operator's screen, and `audit` read it so before every command
  of the family (`listVersions`).
- **C61-F6 (a crash, pre-existing).** A topic record that was null made `listVersions` throw a TypeError, before every
  command of the family: a render, `--list`, `--show` and `--zip` died with a stack.
- **C61-F1 (cost).** To know every audit the manifest records (item 5 of the amendment above), the render asked
  `versionIn` once per version, and for a record of the 2026-09-14 shape - its subtopics under the topic, each with
  versions of its own - `versionIn` rebuilt the subtopic list each time: versions times subtopics, inside the
  collector's lock, for a manifest a clone carries. 4,000 versions took 17 s, against 0.2 s before.
- **C61-F2 (stuck).** An audit of another topic at this render's name - the map's topic changed the same day to the old
  topic and a row's ID, whose main audit takes the name of the old topic's audit of that row - was told "render without
  --force, which keeps it": the render just refused, which refused again, until the date changed.
- **C61-F3 (words).** The restore item 5 named, `git checkout -- <file>`, leaves a file whose line ends a checkout under
  core.autocrlf=true rewrote as it is - git finds it unchanged - and the template's line-ending pins do not reach
  research/audits. The rejected alternative above, folding line endings, said the remedy names the restore.
- **C61-F4 (words).** The duplicate-name remedy (item 2) said a name "keeps the ID's letters and digits, in lower case,
  the first 28 characters of them"; `makeSlug` makes each run of other characters one hyphen, counts it in the 28 and
  drops a hyphen the cut ends on, so `ABCDEFGHIJKLMNOPQRSTUVWXYZA-1` and `-2`, distinct by those words, make one name.

Decided:

1. **index.json is judged before a byte of it is read** (C61-F5). `readManifestState` reads it only where it is a file
   of this project by its real path, or not there: a link at the name to a file outside the project, a dangling link, a
   loop, or research/audits leading out through a link, is `outside`, and nothing it names is read. The readers that
   list and show read `outside` as no audits; the render and the bundle refuse it in the words their writes give such a
   name (`outsideRefusal`, after `auditTarget`): a link at index.json, which the render would write through,
   "research/audits/index.json is a link, and the manifest would be written where it points - refusing to write it",
   "remove the link research/audits/index.json, then run again"; research/audits leading out of the project,
   "research/audits/ leads out of the project through a link - refusing to write the audit there" (or "the bundle"),
   naming the link it leads out through, as before; and for the bundle anything else, a link at index.json too,
   "research/audits/index.json is not a file of this project by its real path - refusing to read it", "make
   research/audits/index.json a file of the project, then run again". A link to a file of the project is read as before,
   and refused as the write judges it (item 1 of the amendment above).
2. **A manifest that does not parse is said to, and where, never in JSON.parse's words** (C61-F5): "<file> does not
   parse as JSON (at line 1, column 29)", the line and column where JSON.parse gives a position, and nothing where it
   does not. A file that does not parse may be no manifest at all.
3. **A topic record that is not an object, or whose versions are not one, is a corrupt manifest** (C61-F6): "<file>
   does not parse (its record of "old" is JSON null, not an object)". The readers read no audits from it, and the render
   refuses it by the record's key, as it refuses a `topics` that is not an object.
4. **The audits the manifest records are gathered in one pass** (C61-F1, `recordedAudits`): each version's main audit
   and subtopics, and for the 2026-09-14 shape each subtopic's files by version, read once - linear in the manifest.
5. **An audit at the name that is another topic's or another version's is named as that audit** (C61-F2,
   `recordedAudits` gives the record and the version that hold each name): "<file> is the audit of "fixture-topic" v0.1,
   which research/audits/index.json records, and this render's audit takes the same name: change the topic line of
   research/MAP.md, or render on another day, then run again". An audit of this render's own record and version keeps
   item 5's remedy.
6. **The restore named is the one that undoes a checkout's line ends** (C61-F3): "restore it as git holds it, line ends
   included: git rm --cached <file>, then git -c core.autocrlf=false -c core.eol=lf checkout HEAD -- <file> (git
   checkout -- <file> alone leaves line ends a checkout rewrote as they are)". Measured with git 2.55 on Windows: the
   checkout alone leaves the CRLF bytes; the two steps write the bytes git holds and leave the working tree clean; for a
   file git never held, both fail and change nothing.
7. **The name rule is worded as `makeSlug` applies it, and the name both IDs make is named** (C61-F4): "both make
   "abcdefghijklmnopqrstuvwxyza": an audit's name takes the ID in lower case, each run of characters other than letters
   and digits as one hyphen, cut at 28 characters, a hyphen at either end dropped".

**Freeze (ADR-0117).** No command, flag, configuration key, error code or file format is added: item 1 refuses at the
render and the bundle as their writes refuse such a name, in words for the one case no write had, and reads less; item 3
is the existing corrupt-manifest refusal for one more shape; items 2 and 5 to 7 change words, and item 4 a cost. The freeze is lifted for them by the owner's instruction of
2026-11-06 to do every fix the audits found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's
words") and the owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record
the lift per item).

Rejected alternatives:

- **Refusing every link at index.json before reading it, inside the project too.** A link to a file of the project that
  does not parse as a manifest would be told "remove the link", and the next render would start the topics again - the
  harm item 2 of the amendment of 2026-11-10 removed; read, it is refused as a corrupt manifest, to be repaired, and the
  project's own files are the kit's to read.
- **Quoting the fault's line, or a cut of JSON.parse's message.** Any of the text can be a secret's; the position finds
  the fault without it.
- **Skipping a record that is not an object, and rendering the rest.** The render writes the manifest back, and the
  record would be dropped or written as found, unseen; refused by its key, the operator repairs it.
- **Pinning research/audits in the template's .gitattributes** (the review's smallest fix). As worded,
  `research/audits/* text eol=lf`, it takes the bundles - `.zip` files - for text, and git would rewrite their bytes; a
  pin of `research/audits/*.md` reaches only the projects scaffolded after it, and the repository's own check holds each
  project's .gitattributes to the template's, so every one of them would change with it. The words name a restore that
  works with a pin or without one.
- **"Render on another day" alone, for another topic's audit.** The map's topic line changed today is the cause the
  operator can undo now.
- **The bundle reading `outside` as no audits, as the readers that list and show do.** "no audits exist yet" named
  nothing of research/audits leading out of the project, which the bundle's folder refusal names, link and all (the
  amendment of 2026-11-10, C50-F3); an existing test caught it.

Consequences:

- `audit`, `--list`, `--show` and `--zip` read nothing a link at index.json names outside the project; the render
  and `--zip` refuse it, exit 1, where a file that did not parse printed its first characters, and `--list` and
  `--show` find no audits there, where they listed and showed what the link named.
- A manifest damaged in a record's shape is refused by the render and listed as no audits, where every command of the
  family crashed.
- A render over a manifest of many old-shape versions costs what the manifest's size does.
- Tests: five new and two changed, offline. In `audit.test.mjs`: a link at index.json to a file outside the project is
  never read - by `listVersions`, the render or the bundle - and a manifest that does not parse is never quoted (the
  secret a fake, not key-shaped); a topic record that is not an object is refused by its key, and no command of the
  family throws; a render walks an old-shape record's subtopics a fixed number of times, counted, not timed; another
  topic's audit at the name is named, and another day's render is written; the restore named, run as worded in a
  repository whose checkout rewrote the audit's line ends, restores the bytes the render wrote. Changed: the
  duplicate-name test expects the rule's new words and adds the two cases the old words miscounted; `cli.test.mjs`'s
  test of an audit holding other bytes expects the new restore.

Trigger to revisit: a manifest kept on purpose as a link to a file outside the project - then the trigger above, with
the reading judged first; a record shape added to the manifest - then it joins what `recordedAudits` gathers in its one
pass.

## Amendment, 2026-11-13 - an audit records name read once, a record's names held to strings, a loop named, a corrupt manifest a refusal, a byte-order mark read past, the staged audit's restore, names held to the family's alphabet, and the long-path prefix

Round 7 of the phase-2 review of the locks (2026-11-13, fresh eyes on `5e8af0b`) and the peer's re-review of `5e8af0b`
(2026-11-13, the amendment above as built) found these gaps, each measured with their probes on Windows and driven again
on `9f8fd60` and on this change:

- **F8 (cost).** To find the old record a render continues, `continuedSlug` read each untitled record's main audit for
  the topic it states - once per record: a crafted manifest of many untitled records naming one large audit kept the
  render inside the collector's lock for records times its size (806 MiB read for 100 records of an 8 MiB file).
- **F9 (a crash, C61-F6's class).** A record's topic, latest, a version's main, file or date, or a subtopic's file that
  is a JSON object is read as a name, and an object holding its own `toString` cannot be one: `audit --list`, `--show`,
  `--zip` and a render continuing an untitled record threw a TypeError with a stack.
- **F10 (stuck).** research/audits a link to itself was read as "not there, the project's own", and then refused as
  "cannot be looked at (ELOOP) - another program may be holding it", which no wait ends.
- **C64-F3 (words, exit).** The render's refusal of a manifest that does not parse carried no `refused` mark: `audit`
  printed it on stdout and exited 0, and never showed its fix.
- **C64-F4 (words).** A manifest saved with a byte-order mark - Notepad saves one - was refused as "does not parse as
  JSON", with no place, where every other JSON file a person saves is read past one; "move" as the remedy started a
  second v0.1. And the place item 2 above names was counted by line feeds alone: a manifest saved with carriage returns
  alone was told line 1, and "said by line and column" was untrue where JSON.parse gives no position.
- **C64-F5 (words).** Item 6 above named a committed audit's restore. For an audit staged and not yet committed,
  `git rm --cached` took it out of the index, the checkout of HEAD then failed - HEAD holds no such path - and the audit
  was left untracked, with the line ends an editor or a checkout rewrote.
- **C64-F6 (security).** A clone's manifest key such as `x$(whoami)` passed every rule a name is held to, and stood
  unquoted in the restore a remedy prints and in the bundle hint after a render - commands an operator pastes, where
  the shell runs it.
- **C64-F7 (stuck).** From a working folder spelled with the long-path prefix, Node's real path threw EISDIR for every
  file: `--list` listed nothing, and a link at index.json to the project's own manifest was told "remove the link".

Decided:

1. **Each main audit is read once** (F8): `continuedSlug` keeps the topic each main audit states, by its name, for the
   render, however many records name it.
2. **A record's names are strings** (F9). A topic or latest that is not a string; a version that is not an object, or
   whose main, file or date is not a string, or whose subtopics are not a list of strings; a 2026-09-14 record's
   subtopic that is not an object of versions, or a version of it whose file is not a string - each is a manifest that
   does not parse as one, refused by its key, as item 3 above refuses a record that is not an object: "<file> does not
   parse (its record of "old" holds a topic that is a JSON object, not a string)". The readers read no audits from it.
3. **A loop is named as one** (F10). index.json and research/audits are judged by ADR-0270's rule (`projectsOwn`,
   `auditTarget`'s folder): "research/audits/index.json cannot be reached - research/audits is a link that leads back to
   itself: nothing is behind it, and waiting does not change that - refusing to read it or to write the bundle", "remove
   the link research/audits, or put a folder or a file of the project in its place, then run again". A link at
   index.json itself that names nothing keeps item 1's words.
4. **A manifest that does not parse is a refusal** (C64-F3): marked `refused`, so `audit` prints its reason and its fix,
   "repair or move <file>, then re-run", on stderr and exits 1.
5. **A byte-order mark is read past, and a carriage return ends a line** (C64-F4). The manifest is read as every other
   JSON file a person saves (`parseJson`); a fault is placed by line and column with a carriage return alone, or a
   carriage return and a line feed, ending a line, as an editor counts; where JSON.parse gives no position - a letter
   or a comment first, white space alone - nothing is said of where.
6. **The restore names the staged audit's case** (C64-F5): "restore it as git holds it, line ends included: committed,
   git rm --cached <file>, then git -c core.autocrlf=false -c core.eol=lf checkout HEAD -- <file>; staged and not yet
   committed, delete <file>, then git -c core.autocrlf=false -c core.eol=lf checkout -- <file> (git checkout -- <file>
   alone leaves line ends a checkout rewrote as they are)". Run as worded in a repository where the audit is staged and
   its line ends rewritten, the second writes back the bytes the render wrote, still staged.
7. **A name the family makes is spelled in its alphabet** (C64-F6, `auditTarget`'s `alphabet`): lower-case letters,
   digits, hyphens and dots - every name the family makes is (`makeSlug`, a version, a date, an extension, the
   2026-09-14 shape's slug). A key, version or date that makes a name holding any other character is refused before
   anything is written: "the audit's name research/audits/x$(whoami)-v0.1-2026-11-13.md, made of the manifest's key
   "x$(whoami)" this topic's audits are held under, holds "$", a character no name the kit makes holds - its names are
   lower-case letters, digits, hyphens and dots, and a command naming this one could run part of it - refusing to write
   it", "repair research/audits/index.json". The bundle's name and its hint are held to it too.
8. **The long-path prefix is dropped** (C64-F7): the manifest's link and the audits are resolved as `realInside` resolves
   them (`realPath`, ADR-0270), so a project spelled with the prefix lists, shows, zips and renders as it does spelled
   plainly.

**Freeze (ADR-0117).** Item 7 is a new refusal, a name rule beside item 1's of the amendment of 2026-11-10; items 2 and 3
are the existing corrupt-manifest and outside refusals for more shapes; item 4 an exit, items 5 and 6 words, item 1 a
cost, item 8 a reading. No command, flag, configuration key, error code or file format is added. The freeze is lifted
for them by the owner's instruction of 2026-11-06 to do every fix the audits found (the brief
`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item).

Rejected alternatives:

- **Quoting the key where a command is printed** (the review's other fix). A key holding a quote breaks out of its
  quoting, and bash, cmd and PowerShell escape one differently; a name the kit never makes is refused before it is a
  file, and every printer is safe with it.
- **Refusing only the shell's characters** - `$`, a backquote, a semicolon, a quote. The list differs by shell and
  grows; the family's own alphabet is short, and a manifest the kit wrote never leaves it.
- **Reading each untitled record's audit with a cap on its size.** A cap is a guess at what an audit may be; read once,
  the cost is the files', as for every other reader.
- **Skipping a record with a field of the wrong kind, and rendering the rest.** The render writes the manifest back, and
  the record would be dropped or written unseen; refused by its key, the operator repairs it, as item 3 above decided.
- **Asking git which case holds, inside the remedy** - a script in the words. The remedy names commands an operator
  runs as they read; `git status` shows whether the audit is committed or staged, and the words name both cases.

Consequences:

- A manifest a clone or an editor gave a key with an upper-case letter, a space or a shell's character is refused by the
  render and the bundle, exit 1, until the key is repaired; the readers still list it.
- `audit` over a manifest that does not parse exits 1, where it exited 0; a script now sees the failure.
- A manifest saved with a byte-order mark is read; one that does not parse is placed by an editor's line count.
- A render over many untitled records costs one reading of each audit they name.
- Tests: offline. New, in `audit.test.mjs`: an audit untitled records name read once, for 1 record and 60 alike; a
  record holding an object where a name goes refused by its key, no command of the family throwing; research/audits a
  link to itself refused as a loop; a manifest that does not parse marked refused, with its fix; a manifest with a
  byte-order mark read, and a fault in one with carriage-return line ends placed by its line; a key holding a character
  no name the family makes refused before the write, for a render and for the bundle; a project spelled with the
  long-path prefix listing its audits, and its in-project link at index.json told to replace the link; the staged
  audit's restore run as worded with real git. Changed: the committed restore's test, here and in `cli.test.mjs`,
  expects both cases' words.

Trigger to revisit: a manifest the kit itself wrote refused for its alphabet; a platform where the family's names need a
character outside it.

## Amendment, 2026-11-15 - a linked manifest read as the manifest is, the key "constructor", a topic that is not text, one audit however its name is spelled, a loop at an old audit, and the restore for a copy git holds

Round 8 of the phase-2 review of the locks (2026-11-15, fresh eyes on `063a9f6`, the amendment above as built) and the
peer's re-review of `063a9f6` (2026-11-14) found these gaps, each measured with their probes on Windows and driven again
on this change:

- **F1 (words; a regression of the amendment above).** A link at index.json to the project's own manifest saved with a
  byte-order mark - which every reader of the family reads, and a render continues (item 5 above) - was judged by
  JSON.parse, no manifest, and told "remove the link"; followed, the next render started the topic at v0.1 again.
- **F2 (data).** The key "constructor" - the one name of Object.prototype `makeSlug` makes, from a topic "Constructor" -
  was looked up as a property and found the Object function: the render took it for the topic's record, set its
  versions on it, and wrote a manifest that recorded nothing, every render again v0.1.
- **F6 (stuck).** plan.json's topic was taken as the record's topic whatever it was: a number made the next render
  refuse the manifest the render had written ("holds a topic that is a JSON number"), and an object holding its own
  `toString` threw.
- **F7 (cost).** Item 1 above kept each main audit's topic by its name as spelled: `./`, `d/..` and letter case made one
  audit sixty, read sixty times.
- **F8 (stuck).** A loop at an old record's main audit was told to wait for another program (ADR-0270, amended
  2026-11-15, item 3).
- **C70-F4 (data).** The restore item 6 above names deletes the audit, then checks out the copy git holds: for an
  audit git never held, its staged case's steps deleted the only copy, and the checkout failed.

Decided:

1. **A linked manifest is read as the manifest is** (F1): with `parseJson`, a byte-order mark read past, so a link at
   index.json to the project's own manifest saved with one is told to be replaced with it, which keeps the history.
2. **A record is the manifest's own key or none** (F2, `recordOf`): looked up as the topics' own property, so
   "constructor" is recorded, listed, continued and bundled like any other key.
3. **plan.json's topic is taken only as text** (F6), as decompose, the panel and the WARC export read it; a topic that is
   not a string is no topic, and the record's topic comes from the map or is "untitled".
4. **One audit however its name is spelled** (F7): item 1's reading is kept by the file a name inside research/audits
   reaches - its real path as the system gives it, the letter case as on disk - and a name outside research/audits,
   refused by its spelling unread (`readAuditFile`), by that spelling.
5. **A loop, a link out or one that names nothing at an audit the manifest names** is named in ADR-0270's words and
   step, and `--zip` and `--show` print the step (F8; ADR-0270, amended 2026-11-15).
6. **The restore is for a copy git holds** (C70-F4): the recorded audit's words say "was changed since it was written
   and git holds it (git ls-files --error-unmatch <file> names it; where it does not, git has no copy to restore),
   restore it as git holds it, line ends included: ..." - a check the operator runs as they read, as item 6 above has
   them read `git status`, not a script in the words. (Corrected 2026-11-15 by the amendment below: that check reads the
   index alone, so it named no copy of a committed audit the committed case's first step had taken out of the index, and
   named a staged audit as it named a committed one; each case is now named by the check that finds its copy.)

**Freeze (ADR-0117).** No command, flag, configuration key, error code, check or file format is added: items 1 to 4 are
readings, item 5 is ADR-0270's refusal, whose amendment records its lift, item 6 words. The freeze is lifted for these
by the owner's instruction of 2026-11-06 to do every fix the audits found (the brief
`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item).

Rejected alternatives:

- **Keying item 1's reading by the file's volume and file number** (`lstat`'s `dev` and `ino`). Node gives the file
  number as a JavaScript number, which holds NTFS's 64-bit file numbers only to 53 bits: two files could share a key,
  and one's reading stand for the other's. The system's real path names one file.
- **Refusing a name spelled other than the kit spells it** (`./`, `..`, another letter case). A manifest another
  machine or an older kit wrote may spell names so; read once by the file it reaches, it costs its reading and no more.
- **Dropping the restore's staged case.** A staged audit's restore is the one C64-F5 asked for; the check says which
  copy git holds, and where it holds none the words say there is nothing to restore. (Corrected 2026-11-15 by the
  amendment below: `git ls-files` says whether the index holds the audit, not which copy git holds; a check for each case
  now says it.)

Consequences:

- A render over a manifest whose key is "constructor", or whose plan.json topic is not text, records its versions and
  continues them; a render over many spellings of one audit reads it once.
- Tests: offline. New, in `audit.test.mjs`: a link at index.json to the project's manifest saved with a byte-order mark
  told to be replaced with it; a topic whose slug is "constructor" recorded, listed, continued and bundled; a plan.json
  topic that is not text, renders on two days written, listed and bundled; an audit untitled records name read once
  however each spells its name; a loop at the main audit an untitled record names refused as a loop by the render, the
  bundle and `--show`; the restore a recorded audit's remedy names checked against `git ls-files`. Changed: the
  committed and staged restores' tests, here and in `cli.test.mjs`, expect the check's words.

Trigger to revisit: unchanged.

## Amendment, 2026-11-15 - each restore named by the check that finds its copy, a linked manifest judged before it is read, the link at research named, a version its record's own, and the family's last checks the rule's

Round 9 of the phase-2 review of the locks (2026-11-15, fresh eyes on `4b2f412`, the amendment above as built) and the
peer's re-review of `4b2f412` (2026-11-15) found these gaps; each was driven on this change, the git ones with git 2.55
in scratch repositories and the device forms in scratch folders:

- **F10 and C75-F2 (words; a regression of the amendment above).** The check item 6 above names, `git ls-files
  --error-unmatch`, reads the index only. With a committed audit changed on disk and the committed case's own first step,
  `git rm --cached`, already run, the check named none and the words said git had no copy to restore, while HEAD held
  one; and it named an audit only staged as it named a committed one, so it could not say which case to take. Run again
  over that half-done restore, `git rm --cached` itself exits 128. A name `git add -N` recorded is in the index with no
  content: the staged case's steps, followed over it, left an empty file (measured).
- **C75-F1 (an outside read; a remedy).** `linkedManifest` judged the file a link at index.json names by Node's real path
  first: a manifest reached through a junction to a volume-GUID target - outside, by the rule - was read whole and
  offered as the file to put in the link's place; followed, its topics came in.
- **C75-F3 (stuck; a remedy).** With research itself a junction to the volume-GUID form of a copy outside, the render and
  the bundle were refused naming research/audits, already a folder: `targetRefusal`'s folder branch named the link by
  `lstat` alone. Followed literally, the step removed the copy's audits.
- **C75-F7 (words).** A version was looked up as a property: `--show <key> --version toString` found Object.prototype's
  member and said the manifest recorded no audit file for "vtoString", where no such version is recorded.
- **C75-F8 (words; by reading, then measured).** `readAuditFile`'s second check was Node's real path first: from the
  share of the drive an audit behind an in-project junction was refused as outside research/audits, by `--show` and the
  bundle. `auditTarget`'s link test was `lstat` alone: a junction to a device-form target at the bundle's name was no
  link, and the bundle's rename onto it failed, EPERM.

Decided:

1. **Each case is named by the check that finds its copy** (F10, C75-F2): "restore it as git holds it, line ends
   included: committed, where git ls-tree HEAD -- <file> names it, git rm --cached --ignore-unmatch <file>, then git -c
   core.autocrlf=false -c core.eol=lf checkout HEAD -- <file>; staged and not yet committed, where only git ls-files
   --error-unmatch <file> names it (a name git add -N recorded holds no copy), delete <file>, then git -c
   core.autocrlf=false -c core.eol=lf checkout -- <file> (...); where neither names it, git has no copy to restore".
   `--ignore-unmatch` makes the committed case's first step end at 0 over a restore half done, and the checkout then
   writes the audit back (measured). ADR-0273's list holds the two new commands. Item 6 above and its rejected
   alternative are corrected in place.
2. **The file a link at index.json names is judged by the rule before it is read** (C75-F1): one that leads out, names
   nothing or loops is no manifest of this project, and the link is removed; the one kept is named by the rule's pair
   (`realPair`).
3. **The folder refusal names the link the rule finds** (C75-F3): `leadsOut`'s link, a junction Node reads as a folder
   among them, and `lstat`'s where the rule names none, as the project names it.
4. **A version is its record's own key** (C75-F7, `versionOf`): in `resolveVersion`, an old record's subtopics and the
   next version's reading of the latest; `--show` says "no such version", and the bundle's "holds no latest version"
   names its repair, "repair research/audits/index.json".
5. **The family's last two checks are the rule's** (C75-F8): `readAuditFile` asks whether an audit is inside
   research/audits by the rule's pair (`realInside`, ADR-0270, amended 2026-11-15), and `auditTarget` calls a name a link
   where the rule finds the name itself is one - a junction Node reads as a folder among them.
6. **The render's refusal for a held lock is its own**: "No audit was written." (ADR-0252, amended 2026-11-15).

**Freeze (ADR-0117).** No command, flag, configuration key, error code, check or file format is added: item 1 is words
(two more commands in them, for the operator to run), items 2, 3 and 5 the rule's existing refusals, item 4 a reading,
item 6 words. The freeze is lifted for these by the owner's instruction of 2026-11-06 to do every fix the audits found
(the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item).

Rejected alternatives:

- **Words alone, no new command** (the peer's fix for C75-F2): saying that an audit git lists as deleted in the index
  takes the committed case's second step. It keeps one check for two cases, and a staged audit is still named as a
  committed one (F10's second part).
- **`git ls-files --with-tree=HEAD`** as the one check. It names a committed and a staged audit alike again.
- **Manifests read into objects with no prototype.** Every reader would change; one look-up by the record's own key
  answers each.

Consequences:

- The remedy's words name two checks a reader runs before a step, one for each case; a restore half done is finished
  by running the committed case's steps again.
- A link at index.json to a manifest outside, reached through a junction, is told "remove the link", and the manifest
  is not read; a refusal for research linked out names research; a version named as a member of every object is no
  version.
- Tests: offline. New, in `audit.test.mjs`: the committed case's copy found after its first step was run, and a name
  `git add -N` recorded (real git); a version named as a member of every object; a junction Node reads as a folder at
  research and at the bundle's name; a link at index.json to a manifest reached through such a junction, never read; an
  audit behind an in-project junction from the share of the drive, bundled. Changed: the committed, staged and
  never-held restores' tests, here and in `cli.test.mjs`, expect each case's check.

Trigger to revisit: unchanged.

## Amendment, 2026-12-25 - a version keeps its date, and a manifest that cannot be read is not "no audits"

Prompted by the review from six points of view, 2026-12-24, F-122.

1. **`--force` renders an unchanged version again under the date it was recorded with.** It took the day's, so v0.1 had a
   second file, the manifest named that one, and the first was recorded nowhere, though an audit is immutable. A lost
   file is written back; one holding other bytes is refused as before (`IMMUTABLE_AUDIT`), on any day and not only on
   the first.
2. **`--list`, `--show` and `--zip` say what is wrong with a manifest that does not parse, cannot be read or is no file of
   the project** (`manifestRefusal`), on stderr, exit 1, or 2 where another program holds it. They said "no audits yet",
   exit 0, and the bundle named the render, which refuses it, as the way on.

Rejected: **the next version for a forced render**, which would record two versions of one corpus. No code or flag is added.
The rest of this record stands.
