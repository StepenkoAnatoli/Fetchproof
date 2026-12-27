# ADR-0289 — The central directory is the records every extractor reads, walked to the end record, and a count that is not theirs is refused, as is an end record libarchive passes over

- **Date:** 2026-11-27
- **Status:** accepted
- **Area:** `fetchproof/lib/artifact-zip.mjs` (`readCentralDirectory` walks the records, refuses an end record
  libarchive passes over and returns `problems`, the new `MISCOUNTED_KIND`; `openZip` lists those problems first),
  `fetchproof/test/artifact-validator.test.mjs`
- **Prompted by:** the phase-2 review of the remote route, round 7, 2026-11-27, R7-F1 (high, security, pre-existing),
  and a road beside it found while fixing it (decision 4).
- **Extends:** ADR-0032 (every structural fault is decided from the central directory before anything is inflated),
  ADR-0271 (an entry is judged by the name every extractor writes for it; here, every entry an extractor writes is one
  the reader judges) and ADR-0263 (each kind of problem is listed). Reverses nothing.
- **Freeze (ADR-0117):** five new refusals, each a `ZIP-READ`, the code of the reader's structural refusals: a directory
  whose records the end record miscounts, a directory that does not end where the end record begins, a ZIP64 end locator
  before the end record, an end record naming a disk other than 0, and an end record beginning 16,384 bytes or more
  before the file's end. The freeze is lifted for them by the owner's instruction of 2026-11-06 to do every fix the
  audits and the reviews found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the
  owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per
  item). No code, flag or format is added: the kind stays inside the reader.

## Context

The reader took the end record's count of entries and read that many directory records from the directory's offset,
checking only that the directory did not run past the end of the file. No extractor reads a directory so (read
2026-11-27):

- **Python 3.14.7's zipfile** (`Lib/zipfile/__init__.py`) takes the last end record in the file's last 64 KiB and 22
  bytes (`_EndRecData`); takes the directory to end where the end record begins - the bytes before it, as many as its
  size gives, the difference from its offset read as data prepended to the archive (`_handle_prepended_data`, 272) - and
  reads records from there while it has read fewer bytes than that size (`_RealGetContents`, 1539), the count unread. It
  reads a ZIP64 end locator from the 20 bytes before the end record and, through it, the ZIP64 end record's directory in
  the end record's place (`_EndRecData64`, 285).
- **libarchive 3.7.2** (`archive_read_support_format_zip.c`), Windows' own tar.exe among its builds: its seekable reader
  takes the last end record in the file's last 16 KiB - past that window's first byte, so one beginning fewer than
  16,384 bytes before the file's end (3614-3624; its master branch takes the first byte too) - and reads a ZIP64 locator
  there as Python does (`archive_read_format_zip_seekable_bid`, 3596-3647); it accepts an end record only with both disk
  numbers 0, its two counts equal and the directory ending at or before it, which it then takes to begin as many bytes
  before the end record as its size gives (`read_eocd`, 3511-3545); and it reads record after record, each by its own
  lengths, to the end record's signature (`slurp_central_directory`, 3743-3955). An archive it does not accept so, or
  cannot seek in (3609-3611), it reads with its streaming reader, by the local headers alone: from the file's start it
  meets each local header in turn and writes each, whether or not a directory record names it, until a directory
  record's signature (`archive_read_format_zip_streamable_read_header`, 3257-3345).
- **Info-ZIP's UnZip 6.00** reads records while each has a directory record's signature, warning where their number is
  not the count, and extracts each; where the directory does not end at the end record it warns of "extra bytes" and
  reads on.

So the count is no extractor's authority. The review's runs: an approved package of 21 entries with a 22nd directory
record and its local header after its own, the end record's size covering 22 records and its count left at 21, validated
APPROVED_BRIEF with building authorized, and Python 3.14.7's zipfile listed 22 and wrote the 22nd, tar.exe (bsdtar
3.7.2) wrote 22 with exit 0 and UnZip 6.00 wrote 22 with exit 3 - the hidden record named `project/research/GATE_OFF`, a
second `project/research/BRIEF.md`, written over the reviewed one, `project/.git/config`, or a whole bare repository,
which git then took for one. The verifier's control, the same record with the count raised to 22, was FAIL,
`FILE-UNDECLARED`: the count alone was the miss. Run again on 8cad33a for this record, 2026-11-27: those four, two
records past the count, a record between the directory's end and the end record, a ZIP64 locator as the last record's
comment and an end record whose two counts differ each validated PASS with building authorized. Python's zipfile,
tar.exe and UnZip wrote the hidden GATE_OFF of the first and both records of the second; for the third, Python's zipfile
refused the archive and tar.exe said "Damaged Zip archive", and UnZip, reading the records at the offset ("71 extra
bytes ... attempting to process anyway"), wrote the GATE_OFF; for the last, all three wrote the 21 files.

And a road beside it, run 2026-11-27 on this record's code before its decision 4: the approved package with a local
header naming `project/research/GATE_OFF` after its own, no directory record naming it, validated PASS with building
authorized where its end record named disk 1 in both its fields, in its own field alone or in the directory's alone, or
was followed by a comment of 16,362 bytes, the end record 16,384 bytes before the file's end; and tar.exe, reading the
file, wrote the GATE_OFF from each, 22 files, exit 0. With a comment of 16,361 bytes it read the directory and wrote 21
files. Python's zipfile wrote 21 files from each, and UnZip 21, warning for disk 1 in the end record's own field that
the archive claims to be the last disk of a multi-part archive, exit 1. From a pipe, tar.exe on this machine read none
of them, nor the package itself ("tar.exe: (null)", exit 1).

## Decision

1. **The directory is walked as the extractors walk it** (`readCentralDirectory`): from its offset, record after record,
   each by its own lengths, to the byte the end record begins at. The end record's size must end the directory there:
   one that ends elsewhere is two directories - the one at its offset, which UnZip reads, and the one before the end
   record, which Python's zipfile reads, and libarchive where it ends before the end record (where it would end past it,
   libarchive reads the local headers alone) - and is refused before a record is read. A record that does not fit, lacks
   its signature, names past the directory's end or runs into the end record is refused, as a malformed one was, and a
   directory of more records than `ZIP_LIMITS.maxEntries`, as an end record counting more was. Every record walked is an
   entry, judged as any is - its names, its type, its local header, the manifest's inventory - so a record past the
   count is named by the check it fails: a GATE_OFF and a `.git` as `FILE-UNDECLARED`, a second brief as
   `ZIP-DUPLICATE`.
2. **A count that is not the records' is refused**, a `ZIP-READ` of the kind "a central directory whose records the end
   record miscounts" (`MISCOUNTED_KIND`): where the end record's count of entries is not the number of records walked,
   or its count of entries on this disk is not its count in all, for which libarchive reads the archive by its local
   headers alone. It is one more problem, not an end: the records are judged, and the report names what the count hid.
   Writers write the one count twice: the kit's producer from its entries (`archive.mjs`), and GitHub's artifact
   wrapper's compress-commons its entries' number in both fields.
3. **A ZIP64 end locator in the 20 bytes before the end record is ZIP64**, refused as the end record's ZIP64 sentinels
   were: Python's zipfile and libarchive read the directory the ZIP64 end record it names gives, in the end record's
   place. A record's comment of 20 other bytes travels.
4. **An end record libarchive passes over is refused**, a `ZIP-READ`, before a record is read: one naming a disk other
   than 0 as its own or as the directory's, and one beginning 16,384 bytes or more before the file's end. libarchive
   reads such an archive by its local headers alone and so writes a local header no directory record names, which no
   check here reads, where Python's zipfile and UnZip read the directory. A package is one file, its disk 0 in both
   fields, and the kit's producer writes no comment after its end record (`archive.mjs`); an end record 16,383 bytes
   before the file's end travels.

Each is decided from the directory and the end record, before a byte is inflated (ADR-0032).

## Rejected alternatives

- **The review's smallest fix alone: refusing a directory the count's records do not consume.** It closes the records
  past the count, but not a record between the directory's end and the end record, which UnZip wrote, nor a ZIP64
  locator, nor the two counts apart; and refused at the first record past the count, the report would not say what the
  record was.
- **Reading by the count and refusing the rest unread.** A refusal that names nothing the bytes hold, where the walk
  reads the records anyway and judging them costs what judging any record does.
- **Ending the reading at the miscount**, as a layout fault ends it. The report would say "miscounted" where it can say
  "a GATE_OFF".
- **Requiring each local header to be one a record names, the local headers tiling the area before the directory.** It
  would close what a streaming reader writes from a local header no record names (Consequences); but it would refuse an
  archive whose records share or overlap local headers, which ADR-0271's amendment of 2026-11-26 rejected refusing, and
  so reverse that decision. Left to the owner.
- **For decision 4, refusing only an archive holding a local header no record names**, found by walking the local
  headers as libarchive's streaming reader does. That walk - each header's data passed over by its sizes, or inflated to
  its end where a data descriptor follows it - is the tiling's above, left to the owner; the end record's place and
  disks are refused at the cost of reading them, and no package the kit's producer writes is refused for them.
- **For decision 4, measuring the end record's distance by its comment's length field.** Bytes past the comment, which
  the field does not count, move the end record as far from the file's end, and libarchive measures from the end.
- **Taking the end record whose comment ends the file**, not the last one. Python's zipfile and libarchive take the last
  end record's signature whatever its comment length says, as the reader does (`findEocd`); another would be another
  directory than theirs.

## Consequences

- A package whose directory holds a record its end record does not count, or whose directory is not where the extractors
  read it, is FAIL on every machine and authorizes nothing, and the report names each hidden record's danger beside the
  miscount. A package the kit's producer, Python's zipfile, libarchive or GitHub's artifact wrapper wrote is unchanged:
  each writes its directory before its end record, its records counted in both fields. The producer's tests validate the
  kit's own packages, and this record's test a sealed one and one whose last record carries a comment of 20 bytes, each
  PASS.
- `readCentralDirectory` returns `problems` beside `entries` and `totalEntries`, and `openZip` lists them first.
- An end record naming another disk, or beginning 16,384 bytes or more before the file's end, is FAIL, and the report
  says what libarchive reads in its place; the end record's two counts apart, which send libarchive to its local headers
  too, are refused with the miscount. This record's tests refuse each such end record beside a hidden GATE_OFF, and
  validate the package with a comment of 16,361 bytes PASS and with one of 16,362 FAIL.
- Not covered: a local header no directory record names, which libarchive's streaming reader writes from an archive it
  cannot seek in - one read from a pipe - so a local header placed between two entries is written by such a reader and
  judged by no check here (Windows' tar.exe read nothing from a pipe in the runs). Closing it needs the local headers
  tiled, left to the owner above.

## Trigger to revisit

- A real package is refused for a count, a layout, a disk number or a comment its writer wrote: read that writer's, with
  the case in hand.
- The owner decides the tiling of local headers above: decide the pipe's road there.

## Amendment, 2026-12-25 - the entries fill the file

Prompted by the review from six points of view, 2026-12-24, F-44. Closing what this record's Consequences named "not
covered" was left to the owner. The freeze (ADR-0117) is lifted for this refusal by the owner's decision of 2026-12-24 to
fix everything this review found.

An approved package with another entry in front of its first, with 5,000 bytes behind its end record, or with a record
inside a body, validated PASS with building authorized. A reader that takes an archive front to back meets that entry:
Perl's own `IO::Uncompress::Unzip` listed it first (run 2026-12-25). Windows' tar.exe reads no archive from a pipe.

Decided:

1. **The entries fill the file from its first byte to the directory** (`inspectLayout`): each local header, name, extra
   block, body and data descriptor, in the order they stand, with nothing between and no two over one another. A
   descriptor may have its signature or not, and 4-byte or ZIP64 sizes.
2. **The end record ends the file**, its comment counted.
3. **A body holds what its headers say.** A deflate stream that ends before its declared size is refused when it is read.
   So is a stored body whose sizes are deferred to a descriptor and that holds a descriptor's signature: a front-to-back
   reader ends it there.

Each is a `ZIP-READ`. This reverses the alternative rejected above, and with it ADR-0271's of 2026-11-26: records
whose local entries overlap are refused now. No writer makes them.

Healthy, by run: archives by Python's zipfile (deflated, stored, to a pipe, with ZIP64 forced, appended to), Windows'
tar.exe, yazl, fflate, adm-zip, the kit's own writer, and a wrapper as GitHub's action makes one. And for the workbooks
the FI validator opens with this reader: 57 files Office ships, and files .NET and openpyxl wrote. Not run, for want of
them here: Info-ZIP's zip, macOS' Archive Utility, 7-Zip and a wrapper GitHub itself sent.

Consequence: a ZIP with a stub in front, as a self-extracting one has, is refused. Trigger to revisit: a wrapper GitHub
sends is refused by this.

## Amendment, 2026-12-26 - a folder's entry carries nothing

A folder entry could declare a body. `project/docs/` with 3 MB behind it fills the file as the last amendment asks, and nothing
named, counted or scanned those bytes: the package validated PASS (the phase-2 review of the collection, 2026-12-26, F17). Such an
entry is refused, `ZIP-SPECIAL-ENTRY`: a folder has no content. One whose writer deflated the nothing, to two bytes or five, is
read. The freeze (ADR-0117) is lifted for this refusal by the owner's decision of 2026-12-24 to fix everything the review found.
