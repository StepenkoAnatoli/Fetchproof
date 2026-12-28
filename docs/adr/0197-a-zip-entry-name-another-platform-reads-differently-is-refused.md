# ADR-0197 — A ZIP entry name another platform reads as a different name is refused

- **Date:** 2026-11-06
- **Status:** accepted; superseded in part by ADR-0215 (`pathKey` folds twice, so the capital sharp
  s shares the key of ß and "ss", where decision 2's one round left it a key of its own; and a path
  the kit reads, spelled another way, is refused on every machine, where the Consequences left it to
  the validating machine's filesystem; the rest stands)
- **Area:** `fetchproof/lib/artifact-zip.mjs` (`checkEntryName`, the new `pathKey`,
  `inspectEntries`, `openZip`'s new `directories`), `fetchproof/lib/artifact-validator.mjs` (the
  never-packaged paths), `fetchproof/lib/artifact.mjs` (`collectProjectFiles`)
- **Prompted by:** the independent audit of `532c696` (Codex, 2026-11-04), finding F03 (High)
- **Extends:** ADR-0032 (names are refused, not translated, and every structural fault is decided
  from the central directory before anything is inflated)
- **Freeze (ADR-0117):** a bug fix. `checkEntryName` already holds that a name meaning different
  things on two platforms is not a name - its backslash rule says so - and this applies that rule
  to the shapes it missed. No new error code, flag, check name or file format.

## Context

The reader judged an entry by its spelling; an extractor writes it by its meaning, and the two
differed:

- `project/research//BRIEF.md` passed every name rule. `path.join`, which `materializeProject`
  uses, and Python's `zipfile` both drop the empty segment, so it is `research/BRIEF.md`. A package
  carrying an unreviewed copy there beside the reviewed brief validated PASS with
  `buildAuthorized: true`, and whichever copy an extractor wrote last was the brief on disk.
- `project/research/gate_off` and `project/research//GATE_OFF` passed the never-packaged check,
  which asked `zip.has('project/research/GATE_OFF')` by exact spelling. On Windows and macOS the
  first is the gate override; on every platform the second is.
- `docs/readme.md.` (Windows drops a trailing dot or space), `docs/report.md:hidden` (an NTFS
  stream of `report.md`), `docs/CON` (a device), and a file `docs/a` beside `docs/A/child.md` (a
  file-folder contradiction where case folds) each passed and meant another file, or none, on
  Windows.
- Two Unicode forms of one name - an accented letter composed or decomposed - are two files on
  NTFS and ext4 and one on APFS, and the case-collision check compared `toLowerCase()` alone.
- Python's `zipfile` on Windows writes `_` for each of `< > : " | ? *`, so `research/GATE?OFF`
  extracts as `research/GATE_OFF`. And a folder named `GATE_OFF` answers the gate's `exists()` as
  a file does, while `openZip` listed files only.

Measured with the audit's probe packages: under `532c696` eight of the nine alias probes PASS with
`buildAuthorized: true` and one is BLOCKED; under this decision all nine FAIL before anything is
inflated, and the audit's baseline package still PASSes.

## Decision

1. **`checkEntryName` refuses five more shapes, as `ZIP-PATH`,** after its existing rules: an empty
   segment (`a//b`); a character Windows does not allow in a name - `< > : " | ? *` and the control
   characters U+0001 to U+001F; a segment ending in a dot or a space; a segment that is a Windows
   device name - CON, PRN, AUX, NUL, COM0 to COM9, LPT0 to LPT9, and COM or LPT with a superscript
   1 to 3 - with any extension, in any case; and a segment shaped like an 8.3 short name, one to six
   characters with no dot or tilde, a tilde and digits, and an optional extension of up to three
   characters (`EVIDEN~1.MD`, `PROGRA~1`). The producer asks the same function, so it refuses these
   names before it writes (`UNPACKAGEABLE_NAME`).
2. **One identity for a name, `pathKey`: NFC, then upper-cased, then lower-cased.** It is wider than
   any one filesystem on purpose: NTFS folds case but not Unicode form, APFS folds both, and
   upper-casing first also folds the long s and the Kelvin sign onto S and K, as Unicode case folding
   does. Duplicates, case collisions (`ZIP-CASE-COLLISION`, now "differ only in case or Unicode
   form"), file-folder collisions (`ZIP-PATH-COLLISION`, now also when the two spellings differ) and
   the never-packaged paths are compared by it, never by spelling. The producer's collision refusal
   uses it too, and also refuses a file that is, spelled another way, the folder another file sits
   in.
3. **The never-packaged paths are matched as a file, as a folder entry and as a folder prefix.**
   `openZip` reports directory entries as `directories`, and a file or directory whose key is a
   never-packaged path's key, or begins with that key and a `/`, is refused with the existing
   `FILE-UNDECLARED` "must never be packaged", naming the path it stands for.

## Rejected alternatives

- **Translate the name** (collapse `//`, strip the trailing dot, write `_` for `?`) and judge the
  result. ADR-0032 refuses rather than translates, for the backslash's reason: the manifest declares
  the name as stored, and a package whose names mean something other than they say is not faithful.
  A translation would also have to match every extractor's, and they differ.
- **Fold exactly as each filesystem does** (NTFS's upcase table, APFS's normalization) and refuse a
  pair only when a real filesystem would merge it. The validator does not know where the package
  will be extracted, a table copied from one filesystem version goes stale, and the costs are not
  symmetric: folding too wide refuses an exotic pair of names a project can rename, folding too
  narrow lets one entry land on another.
- **Refuse only what the validating host's filesystem would alias.** A package travels, and a
  verdict that depends on the machine that gave it is one a builder elsewhere cannot rely on.
- **Accept 8.3-shaped names, since neither volume of the machine this was written on makes short
  names.** A volume that makes them opens `EVIDEN~1.MD` as the file already holding that short name.
  The cost: a project file named like `notes~1.md` must be renamed before it can be packaged, and
  the producer says so by name.
- **Tighten the manifest schema's `path` pattern to match.** The ZIP names are judged first, and a
  structural problem stops validation before the manifest is parsed, so a second copy of the rules
  there would add a place for them to drift apart and refuse nothing more. The schema is unchanged.

## Consequences

- A project holding a file with one of these names, or two names one key apart, cannot be packaged
  until the file is renamed; the refusal names the file and the reason. Checked on 2026-11-06: none
  of the 1845 files tracked in this repository has such a name, and no two of them share a key.
- A gate-input path spelled only in another case (`project/Research/brief.md` with no
  `research/BRIEF.md`) is still judged by the validating host's filesystem: the derivation writes
  the package out and runs the gate there, so it finds the brief on Windows and macOS and not on
  Linux. The verdict is consistent on one host and can differ across hosts; not changed here.
- The 8.3 refusal is tested by name. That such a name opens another file is expected, not
  reproduced: both volumes of the machine this was written on have short-name creation off.
- Not taken here: writing the materialized copy with exclusive create, so that an alias these rules
  miss fails instead of overwriting. Defence in depth, left for a follow-up.

## Trigger to revisit

- A real project's package is refused for a name no filesystem in use would alias - an 8.3 shape,
  or a fold too wide: reconsider the shape list or narrow the key, with the case in hand.
- A filesystem or extractor in use is found to alias a name these rules accept: add the shape, and
  the probe that shows it.

## Amendment, 2026-11-15 - the device names are the one set the kit's writer refuses, CONIN$ and CONOUT$ among them

Found 2026-11-14 by the writer of the fix to the phase-2 review of the tests and harness, round 3, finding 1, whose
smallest fix said to mirror the writer's set here.

Decision 1 refused a segment that is a Windows device name - CON, PRN, AUX, NUL, COM0 to COM9, LPT0 to LPT9, and COM or
LPT with a superscript 1 to 3. Microsoft's documentation lists CONIN$ and CONOUT$ among the DOS device names too
("RtlIsDosDeviceName_U function", 2023-08-30), and ADR-0267's amendment of 2026-11-14 added both to the set the kit's
writer refuses (`WINDOWS_DEVICE_NAME`, `core.mjs`) and left this rule a set of its own, so an entry
`project/docs/CONOUT$` validated, and an extractor on Windows may write it to the console and not a file.

1. **The rule takes the writer's set** (`checkEntryName` asks `WINDOWS_DEVICE_NAME`, which `core.mjs` exports): CON, PRN,
   AUX, NUL, CONIN$, CONOUT$, COM0 to COM9, LPT0 to LPT9, and COM or LPT with a superscript 1 to 3, alone or with an
   extension, in any case. One set for both, so the two cannot drift. The colon after a device's name, which the set also
   takes, is refused here before it: no entry name holds a colon (decision 1).
2. **The words claim the documentation, no more**: the name is a device's in Microsoft's documentation, so an extractor
   there may write to the device and not a file - where they said a write there reaches the device, which Windows 11
   does not do for every such name (round 3's finding 6 found a name with an extension, COM0 and LPT0 written as files
   there, for the writer's words).

ADR-0267's amendment says this rule's set lacks CONIN$ and CONOUT$, and reads its decision 1, "the set ADR-0197 refuses
for a ZIP entry", as that set and the two; that holds no longer - the set is one, and decision 1 reads as written.

**Freeze (ADR-0117).** A bug fix: decision 1 refuses a Windows device's name, and the set lacked two. No code, flag or
format is added; the producer asks the same function, so it refuses the two names before it writes
(`UNPACKAGEABLE_NAME`).

Rejected:

- **Adding the two to a set of this rule's own**, as decision 1 had it. Two copies of one list is how the two drifted.

Consequences:

- A package holding an entry named CONIN$ or CONOUT$, in any case or with an extension, is FAIL, where it validated; a
  project holding such a file cannot be packaged until it is renamed. None of the 1,919 files tracked in this repository
  is so named (read 2026-11-15).

Trigger to revisit: as above; and Microsoft's list of device names changes - the one set moves, and both rules with it.
The rest of this record stands.

## Amendment, 2026-11-26 - the device words claim what Microsoft's documentation says, and call the rest a precaution

Prompted by the phase-2 review of the remote route, round 6, 2026-11-15, R6-F3, a regression of the amendment above in
its words.

Decision 2 of the amendment above said "The words claim the documentation, no more", and the words said the
documentation gives CON, PRN, AUX, NUL, CONIN$, CONOUT$ and COM or LPT with a digit to a device "alone or with an
extension". It does not. "RtlIsDosDeviceName_U function" (Microsoft Learn, 2023-08-30) lists LPTn, COMn, PRN, AUX, NUL,
CON, CONIN$ and CONOUT$, n a digit, each alone, and says a trailing colon is ignored; "Naming Files, Paths, and
Namespaces" (updated 2025-04-11) reserves CON, PRN, AUX, NUL, COM1 to COM9, LPT1 to LPT9 and COM and LPT with a
superscript 1 to 3, and says to avoid them "followed immediately by an extension" - CONIN$, CONOUT$, COM0 and LPT0 are
not on it. And on this Windows 11 (build 22621), `RtlIsDosDeviceName_U` answers 0 and `GetFullPathNameW` a file's path
for CONIN$.md, conout$.md, COM0, COM0.md, LPT0 and LPT0.md, a device for CONIN$, conout$, CONIN$: and NUL: - and, as
.NET's "File path formats" says of Windows 11, for no name with an extension at all (the review's verifier, 2026-11-15,
and a run in the fix's probes, 2026-11-26).

1. **The reader's words** (`checkEntryName`) say what the documentation gives and call the rest a precaution: the
   documentation gives CON, PRN, AUX, NUL, CONIN$, CONOUT$, and COM or LPT with a digit, to a device, "and each of them
   but CONIN$, CONOUT$, COM0 and LPT0 with an extension too", so an extractor on Windows may write to the device and not
   a file; the kit refuses those four with an extension, and each of them with spaces before its extension, as a
   precaution.
2. **The writer's words** (`WRITE_REFUSALS.WINDOWS_DEVICE_NAME`, `core.mjs`, from ADR-0267's amendment of 2026-11-14)
   made the same claim, and say alike now: the name is a device's in the documentation alone or with a colon after it,
   and each but the four with an extension too, "and the kit writes none of them, nor, as a precaution, those four with
   an extension or any of them with spaces before its extension or colon".

The set is unchanged: what decision 1 of the amendment above refuses stays refused, and only what the words claim
moves.

**Freeze (ADR-0117).** Words. No code, flag or format is added.

Rejected:

- **The review's rewording**, that the documentation gives CON, PRN, AUX, NUL and COM or LPT with a digit to a device
  alone or with an extension: it still gives COM0 and LPT0 an extension the naming page does not (the review's
  verifier).
- **Dropping the four with an extension from the set.** A precaution that costs four names nobody is known to need, as
  ADR-0267's amendment keeps COM0 and LPT0.

Consequences: the two refusals read longer, and claim no more than the two pages say; the tests pin both sentences.

Trigger to revisit: as above. The rest of this record stands.

## Amendment, 2026-11-27 - a name a NUL or a backslash makes a path the kit reads is refused as that path, not as a spelling

Prompted by the phase-2 review of the remote route, round 7, 2026-11-27, R7-F8 (low, words, a regression of ADR-0271's
amendment of 2026-11-26).

ADR-0271's amendment of 2026-11-26 reads each name the reader refuses as extractors end it at its first NUL and split it
at its backslashes, and a reading that is a path the kit reads drew ADR-0215's refusal of another spelling: an approved
package also holding `project/research/BRIEF.md`, a NUL and `.txt` was told the entry "is project/research/BRIEF.md
spelled another way", which "a filesystem that folds case or Unicode form ... reads as project/research/BRIEF.md and one
that does not (Linux) reads as a path of its own", with the remedy to spell it exactly and package the project again -
which would make a second brief. No filesystem is asked there: Python's zipfile ends a name at its first NUL on every
system (`_sanitize_filename`, `Lib/zipfile/__init__.py` 404-420, 3.14.7), and libarchive's tar and UnZip read a name to
its NUL; tar.exe, Python's zipfile and UnZip 6.00 each wrote that entry as `project/research/BRIEF.md`, over the
reviewed brief, and the same name with backslashes for its slashes, made by FAT, alike (the review's runs). Such a name
is the path, a second one, to those extractors, whatever folds.

A name that is a path the kit reads once ended at its first NUL and split at the backslashes before it - the cut and the
split alone, no dot or space trimmed - is refused now as that path those extractors write: "... is
project/research/BRIEF.md to every extractor named here, which ends a name at its first NUL ..., so they write it as
project/research/BRIEF.md, over the one this package holds", a `ZIP-PATH` of its own kind, with the remedy that the
package is not safe to extract. Where a backslash comes before the NUL, the words name those that split a name at its
backslashes - Python's zipfile and libarchive's tar on Windows, and libarchive's tar and UnZip on every system for an
entry made by FAT whose name holds no `/` (`archive_read_support_format_zip.c` 1057-1073; `extract.c` 1481-1502) - each
of which ends a name at its NUL too. A name that is the path only once Windows trims a dot or a space from it is the
path on Windows alone, and keeps the words of another spelling.

**Freeze (ADR-0117).** Words: the name was refused before and is refused now, under a kind of its own inside the
validator. No code, flag or format is added.

Rejected: **the words of another spelling with a NUL clause added** - the twofold reading they explain is not there, and
their remedy, to spell the name exactly, makes the second brief the package would be refused for.

Consequences: such a name's refusal says which extractors write it over which path; the verdict is unchanged.

Trigger to revisit: as above. The rest of this record stands.

## Amendment, 2026-12-28 - the copy written out for the checks is made with exclusive create

Prompted by the follow-up the Consequences name ("Not taken here"), which is also the independent audit's defence in depth
for F03 (2026-11-04).

The validator writes `project/` into a temporary folder of its own and runs the chain check and the portable gate on it. Two
names that are one file on that machine are refused by name before this. Of a pair the rules miss, the later entry was
written over the earlier, the checks read the later, and nothing said so. No such pair is known.

`materializeProject` makes each file now and writes over none (`wx`). Where a file or a folder is there already, or a file where
a folder above it is to be, the package is `BLOCKED`, under the code of every validation that could not complete (`ZIP-READ`),
and the message names the entry, not the temporary path.

**Freeze (ADR-0117).** Hardening of a decision taken: it holds that no entry lands on another. No code, flag, check or format
is added.

Rejected:

- **Taking stock of the copy after it is written**, the audit's other form. The first of the two is gone by then, so the stock
  says that one is missing and not which entry took its place.
- **`FAIL`, `ZIP-PATH`**, as for a pair the rules know. Such a pair is a fault of the kit's rules as much as of the package,
  and the remedy of a validation that could not complete is the right one: report the package and the kit's version.

Consequences: a package that validated is judged as before. A report of this message is what the second trigger above waits
for: an alias these rules accept. The rest of this record stands.
