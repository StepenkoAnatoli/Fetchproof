# ADR-0271 — An entry is judged by the name every extractor writes for it

- **Date:** 2026-11-14
- **Status:** accepted
- **Area:** `fetchproof/lib/artifact-zip.mjs` (`nameEncodingProblem`, `unicodePathProblem` and `EXTRACTOR_NAME_KIND`;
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
