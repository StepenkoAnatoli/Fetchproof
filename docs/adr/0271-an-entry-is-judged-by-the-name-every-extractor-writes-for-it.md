# ADR-0271 — An entry is judged by the name every extractor writes for it

- **Date:** 2026-11-14
- **Status:** accepted
- **Area:** `fetchproof/lib/artifact-zip.mjs` (`nameEncodingProblem`, `unicodePathProblem`, `ENCODING_KIND` and `UNICODE_PATH_KIND`;
  `readCentralDirectory` keeps each directory record's extra block; `inspectEntries` and `inspectLocalHeaders` refuse;
  `windowsReadings`), `fetchproof/lib/artifact-validator.mjs` (the checks that read names alone judge each name as
  Windows writes it too), `fetchproof/test/artifact-fixtures.mjs` (`rawZip` flags a name past ASCII as UTF-8, as the
  kit's writer does, and writes the name bytes and extra fields a test gives it)
- **Prompted by:** the phase-2 review of the remote route, round 4, 2026-11-13, R4-F1 (a Unicode Path extra field names
  the file extractors write) and R4-F7 (each name rule is one kind, so a hundred names of one rule hid one Windows writes
  as `.git` or `GATE_OFF`), and a third road found 2026-11-13 while fixing R4-F1 by reading the extractors' sources: a
  name past ASCII with no UTF-8 flag.
- **Extends:** ADR-0032 (refuse, do not translate), ADR-0197 (a name another platform reads as another is refused),
  ADR-0205 and ADR-0241 (a `.git` and a repository never travel), ADR-0215 (a path the kit reads is judged by one
  spelling), ADR-0263 (each kind of problem is listed), and audit F05's rule that a local header agrees with its directory
  record on what an extractor takes from it. Reverses nothing.
- **Freeze (ADR-0117):** two new refusals - a name past ASCII that is not flagged UTF-8 and UTF-8, and a Unicode Path field
  that names another file than its header - and the names Windows writes for a refused name, judged as names are. The
  freeze is lifted for these items by the owner's instruction of 2026-11-06 to do every fix the audits and the reviews
  found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of
  2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item). No code, flag or
  format is added: each refusal is a `ZIP-PATH`, of the internal kind "a name an extractor writes otherwise", and a name
  as Windows writes it draws the problems of the codes and kinds the name checks already have.

## Context

Four rounds of the review have each found another way the name the validator judges differs from the name an extractor
writes: a `/` NFKC makes, default-ignorable code points, compatibility forms, and now an extra field. The validator read
an entry's header bytes as UTF-8 and judged that string; the extractors do not all read that string.

What each reads for a name, from its source or documentation (read 2026-11-13 and 2026-11-14):

- **Info-ZIP's UnZip 6.0** (Debian's 6.0-28 tree; Git for Windows ships UnZip 6.00). Every name passes through
  `Ext_ASCII_TO_Native` (`fileio.c`, `do_string`, 2259-2262), which for an entry made by FAT (host 0), HPFS or NTFS is the
  OEM table `oem2iso_850` (`unzpriv.h` 3016-3025, `ebcdic.h` 259-277): byte 0xD5 is written "i", 0xDC "_", 0xF2 "=". With
  bit 11 set it takes the bytes as UTF-8; with it clear it reads a Unicode Path extra field (0x7075) from the directory
  record - its version at most 1, the CRC-32 of the header's bytes - and writes that name in the entry's place
  (`getUnicodeData`, `process.c` 2013-2112), an empty one meaning "the header is UTF-8".
- **Python 3.14.7's zipfile** decodes a name as UTF-8 with bit 11 set and as code page 437 without
  (`Lib/zipfile/__init__.py` 1574-1581), then, walking the directory record's extra block, takes a 0x7075 field of
  version 1 whose CRC matches as the name (`_decodeExtra`, 578-621), whatever bit 11 says; on Windows it writes `_` for
  `:<>|"?*` and drops each part's trailing dots and spaces (`_sanitize_windows_name`, 1879-1891).
- **libarchive 3.7.2** (bsdtar, and Windows' own `tar.exe`) reads 0x7075 from the local header, checks its CRC unless told
  `ignorecrc32`, not its version, and replaces the name with it (`archive_read_support_format_zip.c` 794-846); a name with
  bit 11 clear is read in the default character set (1001-1014). Its Windows writer writes `_` for `:*?"<>|`
  (`archive_write_disk_windows.c`, `cleanup_pathname_win`).
- **7-Zip 26.06** reads 0x7075 only with bit 11 clear, from the directory record, version at most 1, the CRC of the
  header's name, the name valid UTF-8 (`ZipItem.cpp` 386-462); otherwise UTF-8 by bit 11, else, on Windows, the OEM or the
  ANSI code page (`ZipItem.h` 338-350). It writes a name past ASCII in the local code page when the code page holds it
  ("By default (if cl and cu switches are not specified), 7-Zip uses UTF-8 encoding only for file names that contain
  symbols unsupported by local code page", its documentation of the ZIP method switches).
- **.NET's ZipArchive**, and so `Expand-Archive`: with the flag clear, "the current system default code page", with it
  set, UTF-8 (the ZipArchive constructor's documentation, .NET 10); it reads no 0x7075.

Each extractor walks an extra block record by record and stops at a record that runs past the block.

So three roads led a name past every check here:

1. **A Unicode Path field naming another file** (R4-F1): an entry listed as `project/docs/a-note.md` whose field named
   `project/.git/config`, a bare repository's files, `project/research/GATE_OFF` or a second `BRIEF.md` validated PASS with
   `buildAuthorized: true`, and bsdtar 3.7.2, UnZip 6.00 and Python 3.14.7 wrote the field's name (the review's runs,
   2026-11-13).
2. **A name past ASCII with no UTF-8 flag** (found while fixing R4-F1): `GATE`, 0xDC, `OFF` read here as `GATE`, U+FFFD,
   `OFF`; `commond`, 0xD5, `r` beside a `HEAD`, `objects` and `refs`; `BR`, 0xD5, `EF.md`. Each validated PASS with building
   authorized on the parent of this change, and Git for Windows' UnZip 6.00 wrote `GATE_OFF`, a `commondir` - a repository
   - and `BRiEF.md`, the brief where case folds (run 2026-11-13, extracted only inside the probe folder). Flagged UTF-8
   and not UTF-8, `.g`, 0xD5, `t` was refused by Python and written by the same UnZip as `.git`.
3. **A refused name hidden by its kind** (R4-F7): every refusal of one rule is one kind under ADR-0263's limit, so 150
   names ending in a space hid `project/.git./config`, which Windows writes as `project/.git/config`, and 150 names holding
   `?` hid `project/research/GATE?OFF`, which Python's zipfile writes as `GATE_OFF`. ADR-0263's trigger - "one kind is found
   to stand for two dangers" - fired.

## Decision

1. **A name past ASCII travels only flagged as UTF-8, and UTF-8** (`nameEncodingProblem`). An entry whose header bytes hold
   a byte past 0x7F with bit 11 clear is refused, and one flagged with bytes that are not UTF-8. ASCII is read alike by
   every extractor above, and a flagged UTF-8 name too; and UTF-8 read through UnZip's OEM table - by an UnZip built
   without Unicode support - makes an `i` or a `_` only with a character after it that is no letter, digit, dot or `_`
   (read over every code point), so it spells none of the kit's names, in each of which such a letter is followed by
   another.
2. **A Unicode Path field may only repeat its header's name** (`unicodePathProblem`). A 0x7075 field in the directory
   record or in the local header whose name is not the header's own bytes is refused, whatever its version or CRC say -
   each extractor asks its own subset of them, and one skips the CRC on request - and so is a field too short to hold its
   version and CRC, past whose end UnZip reads. A field that repeats the name, as Info-ZIP's zip writes one for every
   name, changes nothing any extractor writes and travels. The local header's field is asked only where the directory
   record's did not already refuse the entry. The extra block is walked as every extractor walks it, and no further.
3. **A name the reader refuses is judged as Windows writes it too** (`windowsReadings`): each segment's trailing dots
   and spaces dropped, a character Windows refuses written `_`, and, where the last segment holds a `:`, the file before
   it, whose stream it opens. The never-packaged paths, the credential files by name, the `.git`, `node_modules` and
   `.firecrawl` segments, a folder git takes for a repository and a path the kit reads spelled another way are judged over
   each name and these, and a problem found so names both ("project/.git./config, which Windows writes as
   project/.git/config, carries a .git segment") under the kind of what it found, never under the refusal's kind. A name
   the reader admits has no other reading.

Each refusal of decisions 1 and 2 is a `ZIP-PATH` of the kind "a name an extractor writes otherwise", decided from the
directory and the local headers before a byte is inflated, as every structural refusal is.

## Rejected alternatives

- **Reading the name each extractor writes and judging every one** - code page 437, the OEM table, each system code page,
  the field's name. The code pages are the machine's: 7-Zip, .NET and libarchive read the system's, so the set of names
  is not the package's to give. And a name read several ways is several names to every check that compares names - the
  case collision, the declared paths, the copy the chain check writes out - which ADR-0032 refuses in favour of refusing
  the ambiguity.
- **Honouring the field**: judging, and writing out, the name the field gives. The extractors disagree on when they read
  it - not with bit 11 set (UnZip, 7-Zip), not unless its version is 1 (Python), from the local header alone (libarchive)
  - so one package would hold one set of files on one machine and another on the next, which a refusal does not.
- **Refusing every 0x7075 field.** Info-ZIP's zip restates each UTF-8 name in one, so a package it zipped again would be
  refused for a field that changes nothing.
- **Refusing a field only as an extractor would read it** - its version 1, its CRC matching. A field one extractor
  passes over another reads; libarchive reads it without its CRC on request.
- **Refusing every name past ASCII.** A project with an accented or a Persian file name could not travel on any machine;
  flagged UTF-8, every extractor above reads it as written.
- **For decision 3, running the name checks before the refusals, or a kind for each refused name.** The first is an order
  of checks nothing pins (ADR-0263's amendment rejected it); the second is no bound. A name has at most two readings, so
  the work stays linear in the names.

## Consequences

- A package that names an entry otherwise to one of these extractors - by a field, by its encoding - is FAIL on every
  machine and authorizes nothing; the report names the entry and the road.
- What a legitimate package may lose: an entry whose name past ASCII was written in a code page, with bit 11 clear - a
  package zipped again by hand with 7-Zip's defaults, which keep such a name in the local code page where it fits, or by
  an older writer. Such a name is read differently on two machines, so it was never one name. The kit's producer writes
  every name with bit 11 (`archive.mjs`), and so does Python's zipfile for a name past ASCII; the remote route's workflow
  packages with the kit's producer. A field that repeats the name travels.
- The test fixtures' writer now sets bit 11 for a name past ASCII, as the kit's writer does: a fixture holding such a name
  was a package the reader refuses now.
- A refused name's readings add problems to a report that was FAIL already; no verdict moves by them. A name the reader
  admits is unchanged.
- Not covered: a name shaped like a Windows short name (`GIT~1`), which opens whichever file already holds that alias, is
  refused by its own rule and has no reading here; and an entry's type, which is not its name - UnZip writes a symbolic
  link for an entry whose external attributes say so when it was made by FAT or by a host it trusts with links
  (`unix/unix.c`, `mapattr`, 370-475), and libarchive for one whose local header's `xl` field (0x6c78) says so
  (`archive_read_support_format_zip.c` 677-771, 1180), where the reader reads a mode for entries made by Unix alone. Left
  to its own record.

## Trigger to revisit

- An extractor in use is found to read a name from another field or by another rule of encoding: refuse that name
  unless it is the header's.
- A real package is refused for a name past ASCII written in a code page by a tool someone needs: decide, with the case
  in hand, whether to read that one code page.
- An extractor in use writes a short name's alias, or takes an entry's type from a field the reader does not read: judge
  it there.

## Amendment, 2026-11-15 - an entry's type is judged as every extractor reads one, an extra block is read whole within a limit, and the names a field gives are judged

Prompted by the phase-2 review of the remote route, round 5, 2026-11-14: R5-F1, which fired this record's last trigger
(an extractor in use "takes an entry's type from a field the reader does not read"), R5-F2 (the cost of reading the extra
blocks, a regression of this record's commit) and R5-F4 (what a Unicode Path field names, hidden by the kind).

1. **An entry's type is judged as every extractor reads one** (R5-F1). The reader read a type from the high 16 bits of
   the external attributes of an entry made by Unix (host 3) alone, so an entry an extractor writes as a symbolic link
   passed as a file when another host made it or an extra field gave its type, and a package carrying one validated PASS
   with building authorized. What each extractor reads for a type, from its source (read 2026-11-14 and 2026-11-15; what
   the external attributes mean is the host's to say, APPNOTE 6.3.10, 4.4.2 and 4.4.15):
   - **Info-ZIP's UnZip 6.0** takes the mode from the high 16 bits for an entry made by Unix, VMS, Atari, BeOS, AtheOS and
     a few more, and where those are 0 from an ASi Unix extra field in the directory record (0x756e, "ASi UNIX" in APPNOTE
     4.6.1: a CRC-32, then "the standard Unix st_mode field from struct stat", Info-ZIP's `proginfo/extrafld.txt`); for an
     entry made by FAT it keeps the high 16 bits where their owner bits agree with the DOS bits (`unix/unix.c`, `mapattr`,
     350-488). It writes a link where the mode says one for an entry made by FAT or by a host it trusts with links - Unix,
     Atari, AtheOS, BeOS, VMS (`SYMLINK_HOST`, `unzpriv.h` 2757) - and makes no device and no FIFO. The review's verifier
     ran it (UnZip 6.00 with SYMLINKS): real links for FAT with 0o120644, and 0o120444 with the read-only bit, for hosts 2,
     5, 16 and 30, and for the ASi field.
   - **7-Zip 26.06** reads the external attributes of an entry made by FAT or NTFS whole, as Windows attributes - hosts 0
     and 11 as 7-Zip and Info-ZIP number them (`ZipHeader.h`, `unzpriv.h`), where APPNOTE gives NTFS 10, which 7-Zip reads
     as TOPS-20 and gives no attributes - and of one made by Unix the high 16 bits (`ZipItem.cpp`, `GetWinAttrib`,
     331-369), and writes the body of an entry under 4 KiB as a link where the high 16 bits say a link
     (`IsLinuxSymLink`) or where Windows' reparse-point attribute, 0x400, is set (`IsReparse`, the body read as reparse
     data) (`ArchiveExtractCallback.cpp` 1589-1602, `SetLink` 2222-2240); links are on unless `-snl-` turns them off
     (`ArchiveCommandLine.cpp` 1624-1626).
   - **libarchive 3.7.2** takes the mode from the high 16 bits for an entry made by Unix (`slurp_central_directory`,
     3866-3881), and from the external attributes an xl field (0x6c78, libarchive's own, which APPNOTE does not name)
     gives after its bitmap, in the directory record or the local header (`process_extra`, 677-793); its writer makes
     links, and devices and FIFOs where the mode says so (`archive_write_disk_posix.c` 2375-2385, 2426-2445, 2464-2466),
     though its ZIP reader makes a FIFO a file (1047-1050).
   - **Python 3.14.7's zipfile** writes files and folders alone (`_extract_member`, 1893-1950).

   Each source is read now for every entry, whatever host made it (`specialTypeProblem`, `fieldMode`): the high 16 bits
   of the external attributes as a Unix mode, the reparse-point bit in them, an ASi Unix field's mode, and an xl field's
   external attributes, in either header. An entry any of them gives a type other than none, a file or a folder - a link,
   a device, a FIFO, a socket - is `ZIP-SPECIAL-ENTRY`, "an entry that is not a regular file", as one made by Unix was.
   A superset on purpose: the readings differ by extractor, by build and by switch, a package travels to extractors the
   reader does not know, and none of these types has a place in a research artifact.
2. **An extra block is walked once, within a limit of records** (R5-F2). The reader built an object for every record of
   an entry's extra block before it asked for the field it reads, and walked a block once for each question: 5,000
   entries of 16,383 empty records each, within every limit, were 82 million objects and held `openZip` about 34 s before
   anything was refused, about 68 s with the local blocks packed too (the review's runs), and `fetch_corpus` validates on
   the MCP server's own event loop. A block is walked once for the three fields this reader reads - the Unicode Path, the
   ASi Unix and the xl - with nothing made for a record stepped over, and no further than `ZIP_LIMITS.maxExtraRecords`,
   64 records (`readExtraBlock`): a block holding more is refused, a `ZIP-SIZE-LIMIT` of the kind "an extra block over the
   record limit". APPNOTE 6.3.10 names 59 kinds of record (22 in 4.5.2, 37 in 4.6.1) and a writer puts one of each kind it
   uses in a block, so no writer needs 64; and every extractor reads a block to its end (a block is a list of records,
   each an id and a size, APPNOTE 4.5.1), so one read here in part could hold, past the part, a field naming another file
   or another type. Counted in the test, never timed: `openZip` reads no more two-byte fields for an entry than four
   walks of a block of 128 records make, however many records its blocks hold.
3. **The names a Unicode Path field gives are judged as names are** (R5-F4, with ADR-0263's amendment of this date). The
   refusal of a field naming another file named the entry and was all that judged the field, under one kind with every
   name past ASCII not flagged UTF-8, so 101 such names, or 101 fields naming harmless files, hid a field naming
   `project/.git/config`, `GATE_OFF` or a second brief (the review's verifier). The problem carries the names the entry's
   fields give, and the checks that read names alone judge each of them, and each as Windows writes it, as they judge a
   refused name's Windows readings ("project/docs/a.md, whose Unicode Path extra field names project/.git/config,
   carries a .git segment"), each under the kind of what it finds. A field naming a path the kit reads, as the kit
   spells it, is that path to an extractor that reads the field and another file to one that does not: a `ZIP-PATH` of
   its own kind. A field's name longer than an entry name may be is not judged; its refusal names it.

The kind "a name an extractor writes otherwise" is two now, one for each road (ADR-0263, amended 2026-11-15).

**Freeze (ADR-0117).** One new refusal, an extra block over the record limit, and the limit it is, a key of the exported
`ZIP_LIMITS`: the freeze is lifted for both by the owner's instruction of 2026-11-06 to do every fix the audits and the
reviews found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of
2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item). The type rule
refuses with the code and kind it had, for more entries, as a bug fix: the rule refused a link, and read a type one way
of four. A field's names draw the problems of the codes the name checks have. No code, flag or format is added.

Rejected:

- **Reading a type only as an extractor in use writes it** - FAT by its owner bits for UnZip, Windows' attributes for
  7-Zip, the xl field only where it says Unix. One rule where each extractor has its own, and each build and switch
  another (UnZip's SYMLINKS, 7-Zip's `-snl-`); a package travels.
- **Refusing every entry made by a host but Unix, FAT or NTFS, or every entry carrying an ASi or xl field, or a mode in
  the high bits of one made by FAT.** Writers mark files so: Python's zipfile on Windows writes a file's mode in the high
  bits of an entry made by FAT (run 2026-11-15), as PKZIP for Unix did (UnZip's `mapattr` says so), and libarchive, given
  its `experimental` option, an xl field in each local header (`archive_write_set_format_zip.c`, read 2026-11-15); a
  package of files would be refused for a field that says "file".
- **Refusing the reparse-point bit only with a body that parses as reparse data.** The extractor parses the body, not the
  reader, and no research file carries Windows' reparse attribute.
- **A cheaper walk with no limit.** A walk that makes nothing is still 16,383 steps for each block of each entry, about
  164 million for the review's package with both blocks packed; and a block read in part leaves, past the part, a field
  every extractor reads.
- **A test timed by the clock.** On a loaded two-core machine a clock proves no bound; a count does.

Consequences:

- A package carrying an entry UnZip, 7-Zip or libarchive writes as a link, a device or a FIFO is FAIL on every machine and
  authorizes nothing, however its host or its fields mark it; a package of files and folders, however marked, is
  unchanged. A mode in the high bits of an entry made by FAT, an ASi field of a file, libarchive's xl field, 7-Zip's
  Windows attributes and GitHub's artifact wrapper travel, by test: upload-artifact zips with archiver, whose
  compress-commons marks an entry made by Unix with a file's mode and the DOS archive bit (`setUnixMode`, read
  2026-11-15); the kit's producer marks each entry made by FAT, with no attributes. And by run, 2026-11-15: ZIPs written
  on this machine by Python 3.14.7's zipfile, Windows' tar.exe (bsdtar 3.7.2) and `git archive` 2.55 open with no
  problem, as they did on the parent.
- What a legitimate package may lose: an entry a writer marked with Windows' reparse-point attribute, or with a link's,
  a device's or a FIFO's mode in a field it never meant as a type; and an extra block of more than 64 records, which no
  writer above makes.
- A FAIL report lists what a Unicode Path field names - a `.git`, a repository, `GATE_OFF`, a second brief - however many
  refusals come before it; no verdict moves by them.
- Not covered: an entry 7-Zip or libarchive writes as a folder where the reader takes it for a file (the DOS folder bit,
  or a folder's mode, on a name with no trailing slash; `ZipItem.cpp`, `IsDir`), which such an extractor writes as an
  empty folder in the file's place; and a type read from a field none of these extractors reads.

Trigger to revisit: an extractor in use is found to read an entry's type from another field or by another rule - read it
there; a real package is refused for the record limit or for the reparse-point bit - decide, with the case in hand. The
rest of this record stands.

## Amendment, 2026-11-26 - each name is judged once and within a bound, a NUL and a backslash are read as extractors read them, a block over the limit ends nothing, a file marked as a folder is refused, and Windows' own re-zip is named

Prompted by the phase-2 review of the remote route, round 6, 2026-11-15: R6-F1 (medium, a regression of the amendment
above), R6-F2 (a regression of it too), R6-F4, R6-F5 (the amendment's "Not covered", decided) and R6-F6.

1. **Each name is judged once, and no more of them than a package within the reader's limits holds** (R6-F1). The
   amendment above gathered the names a Unicode Path field gives under its entry's name, kept every copy of a repeated
   name, and judged each copy with all of them, so N directory records of one name naming one local header of 64 fields
   cost N + 64*N*N Windows readings: N = 800 held the validator 156 s, and 5,000 would hold it about 1.7 hours by count;
   and N records of one name whose fields each named 64 other files made a list of 64*N*N readings, which ran a 48 MB
   heap out at N = 150 (the review's verifier, by count and by run). The Rejected alternatives' "A name has at most two
   readings, so the work stays linear in the names" was untrue from then. Now:
   - a name a package lists is judged once however many entries carry it, and a name a field gives is judged once as a
     file's and once as a folder's, under the first entry whose field gives it so (`judgeNames`);
   - no more is judged than a package within the reader's limits holds: as many names fields give as it may hold
     entries (`ZIP_LIMITS.maxEntries`, 5,000), and of names longer than an entry name may be - each refused for that,
     or a field's - as many characters as those entries' names may hold (5,000 times 1,024). A name past either bound is
     counted and not judged, and one `ZIP-PATH` problem, of the kind "names past what a validation judges", says how
     many and that an extractor may write each all the same, with the remedy "not safe to extract". Each such name is a
     refused entry's or a refused field's, so a package that reaches a bound is FAIL already, and one whose names the
     reader admits reaches neither;
   - the reader walks a local header once however many directory records name it, decodes each field's name once, and
     keeps a block's names in a set (`inspectLocalHeaders`, `unicodePathProblem`): 500 records naming one header of 64
     fields of 1,000 characters each decoded 32,000 names, about 0.45 s of CPU, and held 32 MB of them, and 5,000 would
     have decoded about 320 MB from a ZIP of under 1 MB (found while fixing R6-F1; measured 2026-11-26, the 5,000
     extrapolated).

   Measured on this machine, 2026-11-26, in CPU time, the most of two runs where two were made: the review's shape, N
   records of one name naming one local header of 64 fields, took 3.5 s to validate at N = 100 at the parent and 0.16 s
   at N = 200 now; with each field's name 1,000 characters long, at N = 500, the parent's run was stopped unfinished
   after 300 s of the clock, and it validates in 0.08 s now, a heap of 22 MB; the verifier's, N records of one name each
   with 64 fields naming files of its own, took 15.9 s and a 200 MB heap at N = 100 at the parent and 0.41 s and a
   22 MB heap now, 5,000 of its 6,400 field names judged and 1,400 counted; and 1,000 entries of their own names, each
   with 64 fields in each header, 128,000 names, took 3.3 s at the parent and 1.2 s now, 123,000 of them counted.

   The work is bounded by the names a package holds - its entries' and, up to the bound, its fields' - never by entries
   times fields. Pinned by count and by time in the test: a copy of a name adds one fold, its entry's own, and never its
   fields' readings (the parent's copy added 325); a local header 200 records name is decoded once (264 names, where the
   parent decoded 13,000); and N records of one name cost no more than N records of N names, timed against itself
   (`withinCost`) in the reviewer's shape and the verifier's: against itself, never against a clock's number, the flake
   the independent audit 2026-11-04 named (FP-042 (C-6)) and the amendment above's reason for a count alone.

2. **A long name is judged whole, and a name is read to its first NUL and with a backslash for a separator** (R6-F4).
   The amendment above, decision 3, said "A field's name longer than an entry name may be is not judged; its refusal
   names it", and the refusal names its block's first field alone: a field naming project/docs/other.md, then one
   naming a GATE_OFF folder 1,130 characters long, drew one problem naming other.md, and Python's zipfile, which takes
   the last field, made the folder (the review's run). A long name is judged whole now, within the bound above, as a
   long entry name was. And decision 3's readings (`windowsReadings`) read each name, first, as extractors end and split
   a path: Python's zipfile ends a name at its first NUL and on Windows writes a backslash as `/` (`_sanitize_filename`,
   `Lib/zipfile/__init__.py` 404-420, 3.14.7); libarchive's Windows writer splits a path at a backslash
   (`cleanup_pathname`, `archive_write_disk_windows.c` 2249-2400, 3.7.2); and, for an entry made by FAT whose name holds
   no `/`, so do libarchive's reader (`archive_read_support_format_zip.c` 1057-1073) and UnZip (`extract.c` 1481-1502,
   6.0). Read as written, 101 harmless fields hid one naming project/research/GATE_OFF, a NUL and .md, or project, a
   backslash, .git, a backslash and config, which Python's zipfile, tar.exe and UnZip wrote as GATE_OFF and
   project/.git/config, and 101 header names holding a backslash or a NUL hid a 102nd (the review's runs). The Context's
   "`archive_write_disk_windows.c`, `cleanup_pathname_win`" named the Cygwin build's function, which is in
   `archive_write_disk_posix.c`; the Windows writer's is `cleanup_pathname`, which writes `_` for the same seven
   characters.

3. **A block over the record limit is one more refusal, not an end** (R6-F2). The amendment above, decision 2, refused
   such a block, and the refusal ended the entry's judging: a Unicode Path field read before the limit and naming
   project/.git/config, a local header naming project/.git/config under another directory name, and a second brief were
   named nowhere, where the parent named each (the review's three packages; Python's zipfile, UnZip and libarchive write
   the field's name, tar.exe the local one). The block's refusal comes with the refusal of the fields read before the
   limit now, and the entry's name, its copies, its type and its local header are judged as any entry's are. A field
   past the limit is still not read: the block is refused for it. And the two blocks' refusals were compared by the
   names each gives joined with `/`, so fields naming project/research and GATE_OFF in the directory record made the
   same refusal as a local field naming project/research/GATE_OFF - the name libarchive's tar writes - which was then
   judged nowhere; the lists are compared as lists (found while fixing R6-F2).

4. **A file an extractor writes as a folder is refused** (R6-F5). The reader took an entry for a folder by its trailing
   slash alone. 7-Zip 26.06 takes one for a folder by its directory record whatever its name ends in - one made by FAT,
   HPFS, NTFS or VFAT with the MS-DOS directory bit, 0x10, in its external attributes ("For MS-DOS, the low order byte is
   the MS-DOS directory attribute byte", APPNOTE 6.3.10, 4.4.15), one made by Unix with a folder's mode in their high 16
   bits, one made by Amiga with an Amiga folder's type there (`ZipItem.cpp`, `CItem::IsDir`, 274-329) - and makes the
   folder without reading the body; libarchive 3.7.2 does the same for one made by FAT with the bit or by Unix with the
   mode (`slurp_central_directory`, 3866-3881) and for an xl field's external attributes saying so, in either header
   (`process_extra`, 744-770), and adds the slash (`zip_read_local_file_header`, 1100-1124); Python's zipfile and UnZip
   take a folder by the slash alone and write the file. So an approved package whose brief carried the bit, the mode or
   an xl field saying either validated APPROVED_BRIEF with building authorized, and Windows' own tar.exe wrote the brief
   as an empty folder, exit 0 and no word, where Python's zipfile, UnZip and Expand-Archive wrote the file (the review's
   verifier, by run; 7-Zip by its source). Such an entry is `ZIP-SPECIAL-ENTRY` now, of the kind "a file an extractor
   writes as a folder" (`folderTypeProblem`), in either header: the bit and the mode read for every host, as one
   superset, and the Amiga type for Amiga alone. It is one more refusal, not an end: the entry is judged as the file it
   is to the others. A file as each writer marks one travels - Windows' archive bit, a file's mode in the high bits,
   GitHub's artifact wrapper, an Amiga file, libarchive's xl field of a file - and a folder entry ends in a slash.

5. **Windows' own writers are named among those whose re-zip decision 1 refuses** (R6-F6). The Consequences' "What a
   legitimate package may lose" named 7-Zip's defaults and "an older writer". Windows 11's own writers do the same: a kit
   package holding an accented name, extracted and zipped again with Explorer's "Send to > Compressed (zipped) folder"
   or with `tar.exe -a`, stores the name in the OEM code page with bit 11 clear, and is FAIL (the review's run; such a
   re-zip of ASCII names passes). The refusal stands for decision 1's own reason: on that machine Windows PowerShell
   5.1's .NET read the re-zip's name as caf, U+201A and -notes.md, where Python's zipfile and Explorer read an e acute,
   so the bytes were two names on one machine (the review's verifier). Its remedy names the way on now - package the
   project again with the kit, as README-FIRST's re-package line does (ADR-0052), which flags every such name UTF-8 -
   where it said only to regenerate the package. This record's trigger for a code page has not fired: these are probes,
   not a real package someone needed.

**Freeze (ADR-0117).** Two new refusals - "a file an extractor writes as a folder", a kind of `ZIP-SPECIAL-ENTRY`, and
the problem that counts the names past the bound, a kind of `ZIP-PATH`, which decides no verdict - and the freeze is
lifted for both by the owner's instruction of 2026-11-06 to do every fix the audits and the reviews found (the brief
`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item). The rest are bug fixes and
words. No code, flag, field or format is added: the kinds stay inside the validator.

Rejected:

- **Judging each distinct name once and every name its fields give.** No bound on the rest: 5,000 entries each with 128
  fields naming files of their own are 640,000 names to judge, seconds to tens of seconds by the verifier's estimate;
  the bound costs words only, on a package refused already.
- **Cutting a long name to its first 1,024 characters**, the review's first smallest fix. A `.git` at the end of a name
  600 folders deep is cut away; judged whole within the bound, it is named.
- **Naming every field in the refusal's detail**, the review's other. Up to 64 names in one sentence, where the checks
  name what each field's name makes, under the kind of what it makes.
- **Two more readings, one cut at the NUL and one split at the backslash**, as the review worded it. No extractor
  writes a name holding a NUL, so a reading that keeps one names nothing; one reading does both, as the extractors do.
- **Refusing a local header two directory records name.** Python's zipfile warns of such "Overlapped entries", and no
  writer makes them; but walking a header once removes the cost, and a new refusal would lift the freeze for nothing
  more.
- **Taking a file marked as a folder for a folder**, so the file-folder checks fire. It is a file to Python's zipfile and
  UnZip: two packages in one, refused rather than read one way (ADR-0032). And **reading the bit only for the hosts
  each extractor reads it for**: one rule where each extractor has its own, which the amendment above rejected for a
  link.
- **Reading the OEM code page for an entry made by FAT**, to let Windows' re-zip pass. Decision 1 rejected reading code
  pages, and the verifier's run shows why on one machine.

Consequences:

- A package whose names repeat, or whose fields name many files, is judged in time linear in the names it holds and,
  past the bound, in its input alone; no verdict moves by the bound, and a package whose names the reader admits is
  judged as before.
- A FAIL report lists a field's `.git`, `GATE_OFF` or second brief read before a block's limit, a local header's other
  name and a second brief behind such a block, a name ended at a NUL or split at a backslash, and a long field's danger
  wherever it comes in its block - each within the bound, past which one problem says how many names it did not judge.
- A package carrying a file marked as a folder is FAIL on every machine and authorizes nothing, where it validated
  APPROVED_BRIEF; a package of files and folders, as the writers above mark them, is unchanged. An entry made by Unix
  whose low byte holds the bit and whose mode is a file's - a folder to no extractor here - is refused too, by the
  superset: no writer marks a file so.
- What a legitimate package may lose, beside the Consequences above: one zipped again by hand on Windows with Explorer's
  "Compressed (zipped) folder" or `tar.exe -a` where a name is past ASCII; the refusal's remedy says to re-package with
  the kit.

Trigger to revisit: a real package is refused by the bound on the names judged - raise it, with the case in hand; an
extractor in use is found to take an entry for a folder by another mark - read it there; and the code page as this
record's second trigger says. The rest of this record stands.

## Amendment, 2026-11-27 - the bound is on what folding costs, no set keeps a long name's text, a detail quotes a name in part, and the folder words follow each host

Prompted by the phase-2 review of the remote route, round 7, 2026-11-27: R7-F2 and R7-F4 (medium, regressions of the
amendment above), R7-F3 (medium, pre-existing, with the amendment's untrue words), and R7-F5, R7-F6 and R7-F7 (low,
regressions of it). Its R7-F1 is ADR-0289, and its R7-F8 ADR-0197's amendment of this date.

1. **No set or map keeps a long name's text** (R7-F2). V8 hashes a string longer than 16,383 characters by its length
   alone ("For strings longer than this limit the string length is used as the hash value", `kMaxHashCalcLength`,
   `deps/v8/src/objects/string.h`, Node 24.20.0), so N distinct names of one such length in one set cost about N*N/2
   comparisons, each as long as the prefix they share. The sets that counted the names past the bound kept their text:
   5,000 local headers at distinct offsets overlapping one region - a ZIP of 700 KB - each with a field naming a
   distinct name of 46,260 characters, held the validator 113 s of CPU (the review's reviewer; the parent of the
   amendment above dropped such names first and took 2.0 s), and the sets and maps that keep entries' names did the same
   for entries of long names of their own, 9.5 s for 1,000 of 32,620 characters (the verifier). Every set and map the
   reader and the validator keep a name in - `openZip`'s names, a block's names, the judged and passed-over names, the
   readings, the listed names and `gitDirectories`' maps - keeps a name longer than an entry name may be by its key,
   U+D800 and the SHA-256 of its UTF-8 (`nameKey`; a text holding a lone surrogate, which no decoded name does, by its
   UTF-16 under a key of another shape), worked out once for each field. Measured 2026-11-27 on this machine, in CPU
   time: the reviewer's shape takes 4.3 s at 5,000 headers, where 8cad33a took 6.8 s at 1,000 and 1.0 s now; the
   verifier's 3.8 s at 5,000, where 8cad33a took 3.9 s at 1,000 and 1.0 s now; the 1,000 long entry names 2.3 s, where
   8cad33a took 11.5 s; and names of 16,383 characters and of 16,384 alike, 0.86 s and 0.92 s for 1,000 headers of their
   own, 1.53 s and 1.50 s for 3,000 overlapping. What is left is the reading: each local header is walked once, and a
   header at another offset is another header, so 5,000 overlapping headers decode and key 5,000 names of 46,260
   characters, the SHA-256 of 231 million characters, about 2 s here; keyed by their UTF-16, the shape took 8.2 s.
2. **A detail quotes at most 200 characters of a name** (R7-F3; ADR-0263, amended). Each directory record naming a local
   header kept a refusal of its own, quoting the header's first field name whole as JSON: a field of 0xFF and 65,525
   bytes of 0x01 made each detail about 393,000 two-byte characters, so about 3,000 records - a ZIP of 240 KB - ran the
   default heap out and the validator died, exit 134, where FAIL is owed; and a local header whose name of 65,535 bytes
   was not its records' did the same through its "disagrees" detail (the review's runs; 400 records under a 200 MB
   heap). The detail quotes the first 200 characters and says how long the name is, worked out once for the field and
   once for the header (`quoted`, `quotedBytes`); the names judged travel whole in `written`, as before. 300 such
   records hold refusals of 435,000 characters in all now, where they held 118 million, and their report 145,155
   characters, where it held 39 million.
3. **A long name is charged the most NFKC can make of it, and each reading is folded once** (R7-F4). Decision 1 above
   charged a long name its length against the room of 5,000 times 1,024 characters, and a name of U+FDFA folds to 18
   times that, three times for each of its readings - by the never-packaged check, the segment check and the kit-path
   check, and a fourth time by `gitDirectories` beside a HEAD - so judging what the room admitted held the validator
   31 s of CPU for a ZIP of 137 KB, `String.prototype.normalize` returning 460 million characters, 90 times the room
   (the review's runs). A long name is charged now the most NFKC, the fold's first step, can make of it and of each of
   its readings (`foldBound`: 18 times its length where it holds a character past ASCII, the expansion of U+FDFA, which
   `SHORT_SEGMENT` already assumes, and its length where it holds none), and each reading is folded once and its key
   handed to every check (`forbiddenSegment`, `spelledAnotherWay`, `gitDirectories`). `pathKey` runs NFKC over a long
   name once, and once more after its case rounds where they changed the name, and over a reading within the limit once
   more where its NFKC outgrows the limit, so what folding the long names judged returns is at most three times the
   room. The verifier's shape takes 1.5 s now, where 8cad33a took 37.6 s, `normalize` returning 3.7 million characters;
   the test counts what it returns for a package of such names, never the clock.
4. **A name is measured as the reader measures it** (R7-F6). The bound counted a folder entry's trailing slash, which
   the reader does not count, so a package whose names the reader admits - 4,996 folders of 1,024 characters and a slash
   beside one that passes - reached it and was FAIL, where decision 1 said "one whose names the reader admits reaches
   neither" (the review's runs). A folder's slash costs nothing now, and that package is PASS; a folder past the limit
   is charged as before.
5. **The folder refusal names who writes the folder by the host each reads the mark for** (R7-F5). Decision 4 above
   reads the MS-DOS directory bit and a folder's mode for every host, as one superset, and its words said that 7-Zip and
   libarchive's tar, Windows' own tar.exe among them, write an empty folder for every such mark: tar.exe wrote the brief
   as a file for an entry made by NTFS with the bit, by Unix with the bit and a file's mode, by FAT with a folder's mode
   and no bit, and for an xl field naming Unix with the bit or FAT with the mode (the review's runs). The words name now
   7-Zip for the bit made by FAT, HPFS, NTFS or VFAT and libarchive for it made by FAT; both for a folder's mode made by
   Unix; 7-Zip for an Amiga folder; libarchive for an xl field by the host it names, or else its header's - in a local
   header the high byte of the version needed (`zip_read_local_file_header`, 968); and, for a mark none of them reads
   where it is, that the kit refuses it as a precaution, as the Consequences above say. The superset and the verdicts
   are unchanged.
6. **The re-zip remedy names the command** (R7-F7; ADR-0052, amended). Decision 5 above said "package the project again
   with the kit, as README-FIRST's re-package line does", and README-FIRST prints that line in a package not yet
   approved alone, where an approved package - the one a hand re-zip comes from - holds none, and the command it named
   exits 3 without the identity flags (the review's runs). The remedy names `artifact.mjs create --root project --output
   reviewed.zip`, run in the folder that holds `project/`, with the identity flags whose values `manifest.json` holds -
   `--repository`, `--ref`, `--commit`, `--workflow`, `--run-id` and `--run-attempt` among them - and says that a
   package not yet approved spells the command and its values out in README-FIRST.

Untrue words of the amendment above, corrected: its Consequences' "judged in time linear in the names it holds and, past
the bound, in its input alone" was untrue past the bound (decision 1 here), and "no verdict moves by the bound" untrue
of a folder at the limit (decision 4 here); its Rejected "walking a header once removes the cost" is true of records
naming one header and untrue of headers at distinct offsets overlapping one region, each of which is walked, decoded and
keyed (decision 1 here). A long name costs now what reading it does - read once for each header that gives it, and keyed
once - and folding those judged at most three times the room; a short name costs its folds, as before.

**Freeze (ADR-0117).** Bug fixes and words: no refusal is added and the bound's room is unchanged. A verdict moves for
the packages of decisions 2 and 4 alone: from a crash to FAIL, and from a false FAIL to PASS.

Rejected:

- **Keying the sets by a fast hash of the text, or by its length and a sample of it.** A crafted package chooses names
  that collide on any hash it can compute, and two names one key apart are one name to every check: a field naming
  `project/.git/config` would go unjudged behind a harmless one. SHA-256, for which no collision is known, is the key.
- **Keying a field's name by its bytes**, which the reader holds already. Two byte strings that are not UTF-8 decode to
  one name, and one name would be counted twice.
- **Charging a long name its fold measured**: the charge would cost the fold it bounds.
- **Folding each reading once and charging its length**: a third of the work, and still 18 times the charge for a name
  of U+FDFA.
- **Quoting no name in the detail**: the field's name, in part, is what tells a reader which record it is.

Consequences:

- A package of overlapping local headers or of long names is judged in seconds where it took minutes, and one whose
  records name a local header with a long name in it is refused in a report of short lines, where it crashed the
  validator.
- The folder refusal's words change for the hosts and fields above; the refusal does not. The count of names past the
  bound says what NFKC may make of them, and counts more of them where the names hold characters past ASCII.
- What judging still costs: the folds of the short names a package holds, which the bound does not charge - the
  reviewer's 5,000 fields of 1,024 characters, most of them U+FDFA, take 7.3 s, where 8cad33a took 16.8 s, its folds
  three times each - and the reading of every local header.

Trigger to revisit: a real package refused by the bound, as above. The rest of this record stands.

## Amendment, 2026-12-25 - three more ways Info-ZIP's unzip writes a name otherwise

Prompted by the review from six points of view, 2026-12-24, F-18, and by a third road found while fixing it. The freeze
(ADR-0117) is lifted for the refusals below by the owner's decision of 2026-12-24 to fix everything this review found.

Read in UnZip 6.0's sources (`mapname` and `Ext_ASCII_TO_Native`) and run with Git for Windows' UnZip 6.00, 2026-12-25:

- it drops a DEL, so `.g`, DEL, `it/config` is written `.git/config`;
- it strips a VMS version from the end of a file's name, so `GATE_OFF;1` is written `GATE_OFF`; a folder keeps its own;
- in a build without Unicode support, as that one is, it reads a flagged name's UTF-8 bytes through the OEM table where
  FAT, HPFS or NTFS made the entry, as the kit marks its own, and drops the byte 0xFF, which 0x98 becomes. So U+0558 is
  written `i`, U+0718 `_` and U+0118 `-`, and `GATE`, U+0718, `OFF` is written `GATE_OFF`. **Decision 1 said that no
  such name spells one of the kit's. It missed that drop.**

Each package validated PASS with building authorized, and that UnZip wrote the other name.

Decided:

1. **A name holding a DEL is refused, and a file's name ending in `;` and digits**, each a `ZIP-PATH` of a kind of its
   own. No name the kit makes holds either.
2. **A name past ASCII that this UnZip writes in ASCII is judged as that name too**, as decision 3 judges what Windows
   writes: `namesWritten` gives each name another extractor writes, and by which. It is refused where that is a path no
   package may hold, a repository's, a path the kit reads, or another entry of the package.
3. **The name itself is not refused**: Polish and Syriac names hold such characters. Of 1,934 names tried against the real
   UnZip, 67 were written in ASCII alone, and the reading agreed with it on every one.

Rejected: **refusing such a name outright**, which would keep those projects from travelling; **refusing C1 controls**, the
review's precaution, as no extractor read here writes one otherwise.

Consequence: a package whose name past ASCII collides so is FAIL on every machine. Trigger to revisit: unchanged.
