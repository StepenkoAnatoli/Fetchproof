// artifact-zip.mjs - reading a ZIP that somebody else wrote.
//
// `lib/archive.mjs` WRITES archives this kit produced and trusts every byte, because it
// chose them. This module is the opposite job: an artifact arrives from a runner, a
// download, a colleague, or an attacker, and nothing in it may be believed before it is
// checked. The two are deliberately separate files - a writer that also parses hostile
// input grows a trust boundary in the middle of itself.
//
// THE ORDER OF OPERATIONS IS THE SECURITY PROPERTY.
//
// Every structural refusal is decided from the CENTRAL DIRECTORY, before one byte is
// inflated: names, duplicates, case collisions, entry count, declared uncompressed total,
// and per-entry compression ratio. A name is judged as every extractor reads it: one an
// extractor reads in another encoding, or a Unicode Path extra field naming another file, is
// refused (ADR-0271), so the name judged is the name written. A zip bomb is refused by reading its table of
// contents, which costs nothing. Each entry's LOCAL HEADER is read before inflation too, and
// must agree with the directory on what an extractor takes from it (audit F05): the name,
// the method, encryption, the name's encoding, and - unless a data descriptor defers them
// - the CRC-32 and sizes. A streaming extractor reads only local headers, so a package
// whose two headers disagree is two packages, depending on the tool that opens it.
//
// The CRC-32 of each body is checked when it is read. It proves nothing against whoever
// wrote the archive - the manifest's SHA-256 does that - but an ordinary extractor checks
// it and refuses the entry, so a package that passed here with a wrong one would strand
// its recipient at extraction.
//
// The central directory is also attacker-controlled, so it is never the only defence:
// `inflateRawSync` is called with `maxOutputLength`, which makes the ceiling the runtime's
// to enforce rather than a number this file compared against a field the attacker wrote.
// A declared size that lies produces a refusal from zlib rather than a full expansion.
//
// NOTHING HERE TOUCHES THE FILESYSTEM. Entries are returned as buffers. Materialising a
// package onto disk is the validator's decision, into a private temp directory it made,
// after this module has already said the container is safe.

import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { WINDOWS_DEVICE_NAME } from './core.mjs';

/**
 * Conservative ceilings, exported so tests can drive the refusal paths with small
 * fixtures instead of building a real 2 GB bomb.
 */
export const ZIP_LIMITS = Object.freeze({
  /** Entries in one package. A research corpus is dozens of files, not thousands. */
  maxEntries: 5_000,
  /** Total declared uncompressed bytes across the package. */
  maxTotalBytes: 512 * 1024 * 1024,
  /** One entry's uncompressed bytes. */
  maxEntryBytes: 128 * 1024 * 1024,
  /**
   * Compression ratio that makes an entry suspicious, applied only above a floor.
   *
   * Without the floor this rejects honest files: 4 KB of repeated markdown table
   * padding compresses past 200:1 and is not an attack. The floor is what makes the
   * ratio mean "this expands to something large" rather than "this compressed well".
   */
  maxRatio: 200,
  ratioFloorBytes: 1024 * 1024,
  /** A ZIP entry name longer than this is refused before it reaches path logic. */
  maxNameLength: 1024,
  /**
   * Records in one extra block. A writer puts a record of each kind it uses there - a timestamp, an owner, a ZIP64 size, a
   * Unicode Path - and PKWARE's APPNOTE (6.3.10, 4.5.2 and 4.6.1) names 59 kinds, so no writer needs as many; and every
   * extractor reads a block whole, so a block of more is refused rather than read in part (`readExtraBlock`).
   */
  maxExtraRecords: 64,
});

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;
/** The ZIP64 end locator, which Python's zipfile and libarchive look for in the 20 bytes before the end record. */
const SIG_ZIP64_LOCATOR = 0x07064b50;

/** ZIP64 sentinels. This reader does not implement ZIP64 and says so rather than guessing. */
const U16_MAX = 0xffff;
const U32_MAX = 0xffffffff;

export class ZipError extends Error {
  constructor(code, message, entry = null) {
    super(message);
    this.code = code;
    this.entry = entry;
  }
}

function fail(code, message, entry = null) {
  throw new ZipError(code, message, entry);
}

// ---------------------------------------------------------------- entry names

/**
 * The name rules, applied to the RAW bytes of the entry name as stored.
 *
 * Deliberately not `path.normalize` or `path.resolve`. Those answer "what does this mean
 * on the host I am running on", and the host is the wrong authority: a name is either
 * inside the archive by its own text or it is refused. Normalising first would let
 * `a/../../b` become `../b` and then be judged, when the honest answer is that an entry
 * containing `..` at all has no business in a research artifact.
 *
 * Each refusal names its rule as `kind`, in words: every rule here is a `ZIP-PATH`, and a
 * validation lists the first problems of each kind, not of each code, so a hundred names ending in
 * a space do not hide the one that climbs out of the archive (the phase-2 review of the remote
 * route, round 3, 2026-11-13, R3-F2; ADR-0263, amended). The kind is the validator's to count by
 * and is never part of a report. `folder` says the name is a folder's, given without its slash.
 */
export function checkEntryName(name, { folder = false } = {}) {
  if (typeof name !== 'string' || name.length === 0) {
    return { ok: false, code: 'ZIP-PATH', kind: 'an empty name', detail: 'an entry has an empty name' };
  }
  if (name.length > ZIP_LIMITS.maxNameLength) {
    return { ok: false, code: 'ZIP-PATH', kind: 'a name over the length limit', detail: `entry name is ${name.length} characters, over the ${ZIP_LIMITS.maxNameLength} limit` };
  }
  // The bounds `pathKey` folds a name within, so that the reader admits only names it folds whole, in a time linear in
  // the name (the phase-2 review of the remote route, round 4, 2026-11-13, R4-F3 and R4-F4; ADR-0215, amended). The run
  // is counted as the key counts it, with the default-ignorable code points the key drops left out: tested on the name
  // as written, a run of 30 marks, a zero-width space and one more mark was admitted and keyed as written, so its upper
  // case was a name of its own and the two were one file on NTFS (round 5, 2026-11-14, R5-F3).
  if (longMarkRun(name.replace(DEFAULT_IGNORABLE_ANYWHERE, ''))) {
    return { ok: false, code: 'ZIP-PATH', kind: 'a name holding a long run of combining marks', detail: `entry "${name}" holds a run of more than ${MAX_MARK_RUN} combining marks - counted as its key counts them, U+FF9E and U+FF9F with the marks and a default-ignorable code point not at all - past the bound Unicode's normalization is built for (UAX #15); no word needs one, and its fold costs the square of its length` };
  }
  if (name.length > SHORT_SEGMENT && NOT_ASCII.test(name)) {
    const folded = name.normalize('NFKC').length;
    if (folded > ZIP_LIMITS.maxNameLength) {
      return { ok: false, code: 'ZIP-PATH', kind: 'a name over the length limit once folded', detail: `entry "${name}" is ${folded} characters in its compatibility form (NFKC), over the ${ZIP_LIMITS.maxNameLength} limit` };
    }
  }
  // The escape is deliberate. A literal NUL in source is invisible in every editor,
  // every diff and every review, so the one check whose job is to notice an invisible
  // byte must not itself depend on one having been typed correctly.
  if (name.indexOf('\u0000') !== -1) {
    return { ok: false, code: 'ZIP-PATH', kind: 'a name holding a NUL byte', detail: 'entry name contains a NUL byte' };
  }
  if (name.includes('\\')) {
    // A backslash is a path separator on the machine this is most likely to be opened on,
    // so an entry carrying one means two different things on two platforms. Refused
    // rather than translated: a name that means different things is not a name.
    return { ok: false, code: 'ZIP-PATH', kind: 'a name holding a backslash', detail: `entry "${name}" contains a backslash` };
  }
  if (/[\r\n]/.test(name)) {
    return { ok: false, code: 'ZIP-PATH', kind: 'a name holding a line break', detail: 'entry name contains a line break' };
  }
  if (name.startsWith('/')) {
    return { ok: false, code: 'ZIP-PATH', kind: 'an absolute path', detail: `entry "${name}" is an absolute path` };
  }
  if (/^[A-Za-z]:/.test(name)) {
    return { ok: false, code: 'ZIP-PATH', kind: 'a name carrying a drive letter', detail: `entry "${name}" carries a drive letter` };
  }
  if (name.split('/').includes('..')) {
    return { ok: false, code: 'ZIP-PATH', kind: 'a name that climbs out of the archive', detail: `entry "${name}" climbs out of the archive` };
  }
  if (name.split('/').includes('.')) {
    return { ok: false, code: 'ZIP-PATH', kind: 'a name with a "." segment', detail: `entry "${name}" contains a "." segment` };
  }
  // Names another platform reads as a different name (independent audit 2026-11-04, F03).
  // Each was judged here by its spelling and written elsewhere by its meaning:
  // `research//BRIEF.md` is `research/BRIEF.md` to `path.join` and to Python's zipfile, so a
  // second brief validated as another file and extracted onto the reviewed one. Refused, not
  // translated, for the backslash's reason above (ADR-0032).
  const segments = name.split('/');
  if (segments.includes('')) {
    return { ok: false, code: 'ZIP-PATH', kind: 'a name with an empty segment', detail: `entry "${name}" has an empty segment, which extractors drop, so it lands on another entry's path` };
  }
  const banned = /[<>:"|?*\u0001-\u001f]/.exec(name);
  if (banned) {
    return {
      ok: false,
      code: 'ZIP-PATH',
      kind: 'a name holding a character Windows does not allow',
      detail: `entry "${name}" contains ${JSON.stringify(banned[0])}, which Windows does not allow in a name: an extractor there writes another (Python's zipfile writes "_", so GATE?OFF lands as GATE_OFF), and ":" opens a stream of another file`,
    };
  }
  // Two names Info-ZIP's unzip writes as another on every system (`unzipReadings`): `GATE_OFF;1` and GATE_OFF with a DEL
  // in it validated as files of their own and were extracted as GATE_OFF (the review from six points of view,
  // 2026-12-24, F-18; ADR-0271, amended).
  if (name.includes(DEL)) {
    return { ok: false, code: 'ZIP-PATH', kind: 'a name holding a DEL character', detail: `entry "${name}" holds a DEL character (U+007F), which Info-ZIP's unzip leaves out of the name it writes` };
  }
  if (!folder && VMS_VERSION.test(name)) {
    return { ok: false, code: 'ZIP-PATH', kind: 'a file name ending in a VMS version', detail: `entry "${name}" ends in ";" and any digits after it, a VMS file version to Info-ZIP's unzip, which writes "${name.replace(VMS_VERSION, '')}"` };
  }
  for (const segment of segments) {
    if (/[. ]$/.test(segment)) {
      return { ok: false, code: 'ZIP-PATH', kind: 'a segment ending in a dot or a space', detail: `entry "${name}" has a segment ending in a dot or a space, which Windows drops: "${segment}" is "${segment.replace(/[. ]+$/, '')}" there` };
    }
    if (WINDOWS_DEVICE_NAME.test(segment)) {
      return { ok: false, code: 'ZIP-PATH', kind: 'a name of a Windows device', detail: `entry "${name}" is named for a Windows device ("${segment}"): Microsoft's documentation gives CON, PRN, AUX, NUL, CONIN$, CONOUT$, and COM or LPT with a digit, to a device, and each of them but CONIN$, CONOUT$, COM0 and LPT0 with an extension too, so an extractor on Windows may write to the device and not a file; the kit refuses those four with an extension, and each of them with spaces before its extension, as a precaution` };
    }
    if (SHORT_NAME.test(segment)) {
      return { ok: false, code: 'ZIP-PATH', kind: 'a name shaped like a Windows short name', detail: `entry "${name}" is shaped like a Windows short name ("${segment}"), which on a volume that makes them opens the file already holding that short name` };
    }
  }
  return { ok: true };
}

/**
 * The names Windows writes for `name` where it does not write `name` itself: each segment's trailing dots and spaces
 * dropped, as Win32 trims a segment it creates and Python's zipfile strips each part (`_sanitize_windows_name`), with a
 * character Windows does not allow in a name written as `_`, as Python's zipfile and libarchive write it - and, where
 * the last segment holds a `:`, also the file before it, whose stream it opens. The reader refuses each such name
 * (`checkEntryName`), but a refusal of one rule is one kind, so a hundred names ending in a space hid one that Windows
 * writes as `.git`, `GATE_OFF` or a second brief (the phase-2 review of the remote route, round 4, 2026-11-13, R4-F7):
 * the validator judges what each is written as too (ADR-0271). A name the reader admits is read as itself. A name
 * shaped like a short name (`GIT~1`) opens whichever file already holds that alias, which no reading here can say.
 *
 * Each is read, first, as a path is read there: to its first NUL, and with a backslash for a separator. Python's zipfile
 * ends a name at its first NUL and on Windows writes a backslash as `/` (`_sanitize_filename`, `Lib/zipfile/__init__.py`
 * 404-420, 3.14.7), libarchive's Windows writer splits a path at a backslash (`cleanup_pathname`,
 * `archive_write_disk_windows.c` 2249-2400, 3.7.2), and so, for an entry made by FAT whose name holds no `/`, do
 * libarchive's reader (`archive_read_support_format_zip.c` 1057-1073) and Info-ZIP's unzip (`extract.c` 1481-1502, 6.0)
 * on every system: read as written, 101 names or fields holding a NUL or a backslash hid one these write as `GATE_OFF`,
 * `.git` or a second brief (the phase-2 review of the remote route, round 6, 2026-11-15, R6-F4).
 */
function windowsReadings(name) {
  const read = asPath(name);
  const segments = read.split('/');
  const last = segments.at(-1);
  return [
    trimmed(read.replace(WINDOWS_REFUSES, '_')),
    ...(last.includes(':') ? [trimmed([...segments.slice(0, -1), last.slice(0, last.indexOf(':'))].join('/'))] : []),
  ];
}

/** `name` as a path is read where it is written: to its first NUL, a backslash for a separator (`windowsReadings`). */
function asPath(name) {
  const text = String(name);
  const nul = text.indexOf(NUL);
  return (nul === -1 ? text : text.slice(0, nul)).split(BACKSLASH).join('/');
}

/** Each segment's trailing dots and spaces dropped, and the empty segments with them. */
function trimmed(text) {
  return text.split('/').map((segment) => segment.replace(/[. ]+$/, '')).filter((segment) => segment !== '').join('/');
}

/**
 * The names Info-ZIP's UnZip 6.0 writes for `name` (the review from six points of view, 2026-12-24, F-18; ADR-0271,
 * amended). The build Linux, macOS and Git for Windows ship leaves out of each name the characters below U+0020, DEL and
 * the byte 0xFF, drops a `;` and the digits after it where they end a file's name - a VMS version - and writes `_`,
 * where it runs on Windows, for a character Windows refuses (`mapname`, `unix/unix.c` 550-680). And a build without
 * Unicode support, Git for Windows' own, first reads the bytes of an entry made by FAT, HPFS or NTFS, as the kit's
 * producer marks its own, through the table `oem2iso_850`, UTF-8 or not (`fileio.c`, `do_string`; `ebcdic.h` 259-277):
 * a character each of whose bytes that table makes ASCII, or the 0xFF left out, is written in ASCII alone
 * (`UNZIP_SPELLS`). By run, UnZip 6.00: `GATE`, U+0718, `OFF` as GATE_OFF, `.g`, U+0558, `t` as .git, and
 * `collection`, U+0118, `summary.md` over the summary, each from a package that validated with building authorized.
 */
function unzipReadings(name) {
  const read = asPath(name);
  return [read, read.replace(UNZIP_SPELLED, (character) => UNZIP_SPELLS.get(character))]
    .map((text) => trimmed(text.replace(UNZIP_DROPS, '').replace(WINDOWS_REFUSES, '_').replace(VMS_VERSION, '')));
}

/**
 * The names an extractor writes for `name` where it does not write `name` itself, `[{ as, by }]`: each once, with the
 * first extractor that writes it so (`windowsReadings`, `unzipReadings`). A name the reader admits has none, or one,
 * UnZip's of a character past ASCII.
 */
export function namesWritten(name) {
  const own = String(name).replace(/\/$/, '');
  const out = new Map();
  for (const [by, readings] of [['Windows', windowsReadings(name)], ["Info-ZIP's unzip", unzipReadings(name)]]) {
    for (const as of readings) if (as !== '' && as !== own && !out.has(as)) out.set(as, by);
  }
  return [...out].map(([as, by]) => ({ as, by }));
}

/**
 * The characters Windows refuses in a name - `<>:"|?*` and the controls U+0001 to U+001F, the set `checkEntryName`
 * refuses - which `windowsReadings` writes as `_`, as Python's zipfile (`_sanitize_windows_name`) and libarchive's
 * Windows writer (`cleanup_pathname`, `archive_write_disk_windows.c`, 3.7.2; `cleanup_pathname_win`, named here before,
 * is the Cygwin build's, in `archive_write_disk_posix.c`) write the first seven; an extractor writes `_` for a control
 * there or fails.
 */
const WINDOWS_REFUSES = /[<>:"|?*\x01-\x1f]/g;
/** U+0000, U+005C and U+007F, by number, so none is typed here (the reason `checkEntryName` gives for its NUL). */
const NUL = String.fromCharCode(0);
const BACKSLASH = String.fromCharCode(92);
const DEL = String.fromCharCode(127);
/** What UnZip takes for a VMS version at the end of a file's name, and drops. */
const VMS_VERSION = /;[0-9]*$/;
/** The characters UnZip leaves out of a name: those `isprint` refuses, past the NUL that ends one. */
const UNZIP_DROPS = /[\x01-\x1f\x7f]/g;
/** The bytes `oem2iso_850` makes ASCII, and 0x98, which it makes the 0xFF UnZip leaves out: what each is written as. */
const OEM_ASCII = new Map(Object.entries({
  '+': [0xbb, 0xbc, 0xbf, 0xc3, 0xc5, 0xc8, 0xc9, 0xce, 0xd9, 0xda], '-': [0xc2, 0xc4, 0xca, 0xcb, 0xcd], i: [0xd5], _: [0xdc], '=': [0xf2], '': [0x98],
}).flatMap(([as, bytes]) => bytes.map((byte) => [byte, as])));
/** Every character whose UTF-8 bytes are all among those, and the ASCII UnZip writes for it: U+0118 is C4 98, `-`. */
const UNZIP_SPELLS = (() => {
  const after = [...OEM_ASCII.keys()].filter((byte) => byte < 0xc0);
  const tails = (n) => (n === 0 ? [[]] : tails(n - 1).flatMap((tail) => after.map((byte) => [...tail, byte])));
  return new Map([...OEM_ASCII.keys()].filter((byte) => byte >= 0xc0)
    .flatMap((lead) => tails(lead < 0xe0 ? 1 : 3).map((tail) => [lead, ...tail]))
    .map((bytes) => [Buffer.from(bytes).toString('utf8'), bytes.map((byte) => OEM_ASCII.get(byte)).join('')]));
})();
const UNZIP_SPELLED = new RegExp(`[${[...UNZIP_SPELLS.keys()].join('')}]`, 'gu');

/**
 * The key a set or a map of names keeps `name` by: the name itself, or, for one longer than an entry name may be
 * (`limit`), U+D800 and the SHA-256 of its text. V8 hashes a string longer than 16,383 characters by its length
 * alone ("For strings longer than this limit the string length is used as the hash value", `kMaxHashCalcLength`,
 * `deps/v8/src/objects/string.h`, Node 24.20.0), so N distinct names of one such length kept by their text cost about
 * N*N/2 comparisons, each as long as the prefix they share: 5,000 local headers reaching one region gave 5,000 field
 * names of 46,260 characters, and counting those past the bound held the validator 113 s of CPU, and 1,000 entries of
 * distinct names of 32,620 characters 9.5 s (the phase-2 review of the remote route, round 7, 2026-11-27, R7-F2, its
 * reviewer's and verifier's runs). The key begins with a lone surrogate, which no name decoded from UTF-8 holds, nor any
 * name `windowsReadings` or `pathKey` makes of one, so no such name is ever kept as another. The text is hashed as UTF-8,
 * which is one to one on a text with no lone surrogate and costs about two fifths of what UTF-16 does: the reviewer's
 * 5,000 names of 46,260 characters took the validation 8.2 s of CPU keyed by their UTF-16 and 4.3 s by their UTF-8,
 * where the parent of the bound took 2.0 s and the bound 113 s (measured 2026-11-27 on this machine; the last two the
 * reviewer's). A text that does hold a lone surrogate is hashed as UTF-16, under a key of another shape.
 */
export function nameKey(name, limit = ZIP_LIMITS.maxNameLength) {
  const text = String(name);
  if (text.length <= limit) return text;
  return text.isWellFormed() ? `${LONG_NAME}${crypto.hash('sha256', text)}` : `${LONG_NAME}${LONE_SURROGATE}${crypto.hash('sha256', Buffer.from(text, 'utf16le'))}`;
}
/** U+D800, alone: the first unit of a long name's key (`nameKey`); and the mark of a key hashed from UTF-16. */
const LONG_NAME = String.fromCharCode(0xd800);
const LONE_SURROGATE = 'w';

// A segment named for a Windows device is judged by the one set the kit's writer refuses too (`WINDOWS_DEVICE_NAME`,
// `core.mjs`): CON, PRN, AUX, NUL, COM0-9 and LPT0-9, COM and LPT with a superscript 1-3, and CONIN$ and CONOUT$, which
// this rule lacked (Microsoft's "RtlIsDosDeviceName_U function" lists them; found 2026-11-14 by the phase-2 review of the
// tests and harness, round 3, finding 1, which added them to the writer's set; ADR-0197, amended), alone or with an
// extension. The colon after one, which that set also takes, is refused here before it: no name holds a colon. The
// words claim what Microsoft's documentation says and call the rest a precaution: the RtlIsDosDeviceName_U page lists
// each name alone, and a colon after it ignored, and "Naming Files, Paths, and Namespaces" (updated 2025-04-11) says
// CON, PRN, AUX, NUL, COM1-9, LPT1-9 and those with a superscript are the device with an extension too ("NUL.txt and
// NUL.tar.gz are both equivalent to NUL"); neither page says so of CONIN$, CONOUT$, COM0 or LPT0 with an extension, and
// Windows 11 makes each such name a file. Said otherwise, the refusal claimed more than the documentation (the phase-2
// review of the remote route, round 6, 2026-11-15, R6-F3; ADR-0197, amended again).
/** An 8.3 alias as Windows generates one: `DISCOV~1.MD`, `PROGRA~1`, `DI8A3F~1`. */
const SHORT_NAME = /^[^.~]{1,6}~[0-9]+(?:\.[^.]{1,3})?$/;

/**
 * The code points HFS+ (Mac OS Extended) ignores when it compares two names: the zero-width
 * non-joiner and joiner and the two directional marks (U+200C to U+200F), the directional
 * embeddings and overrides (U+202A to U+202E), the deprecated format controls (U+206A to U+206F)
 * and the zero-width no-break space (U+FEFF). Apple's Technical Note TN1150, "HFS Plus Volume
 * Format", lists them as the characters its comparison ignores, and git's `next_hfs_char`
 * (`utf8.c`) skips the same while `core.protectHFS` refuses "paths that would be considered
 * equivalent to .git on an HFS+ filesystem" (git-config). git 2.55's own tree check took `.g`,
 * one of these and `it` for `.git`, and no other format, space or control character past U+007F
 * (checked 2026-11-10 on git 2.55.0.windows.5, `git hash-object -t tree` outside a repository).
 * macOS has not formatted its own disk as HFS+ since 10.13, and still mounts and formats such
 * volumes (an external drive). Each is a default-ignorable code point, which the key drops (below):
 * the list names what HFS+ itself ignores.
 */
export const HFS_IGNORED = Object.freeze([
  0x200c, 0x200d, 0x200e, 0x200f,
  0x202a, 0x202b, 0x202c, 0x202d, 0x202e,
  0x206a, 0x206b, 0x206c, 0x206d, 0x206e, 0x206f,
  0xfeff,
]);

/**
 * Every code point Unicode marks Default_Ignorable_Code_Point - the sixteen above among them, and the
 * zero-width space, the word joiner, the soft hyphen, the variation selectors, the bidirectional isolates,
 * the Hangul fillers, the combining grapheme joiner, the tag characters: 4,174 code points in Unicode 18
 * (Unicode's own UnicodeSet utility, read 2026-11-13). A Linux filesystem that folds case drops every one
 * when it compares two names: fs/unicode's tables empty the decomposition of each code point
 * DerivedCoreProperties lists under that property (`ignore_init` in `mkutf8data.c`), restored by Linus
 * Torvalds' revert 231825b2e1ff of 2024-12-11 because case-folding filesystems hold on-disk hashes made
 * that way (the phase-2 review of the remote route, round 2, 2026-11-13, R2-F1). Named by the property,
 * as `printable` names it (`render.mjs`), so the set is the Unicode data of the Node that runs this.
 */
const DEFAULT_IGNORABLE_ANYWHERE = /\p{Default_Ignorable_Code_Point}/gu;

/**
 * The one identity of an entry name: the key under which a filesystem may take two
 * spellings for one file (independent audit 2026-11-04, F03). Every default-ignorable code
 * point dropped, then NFKC, then upper- and lower-cased twice, then NFKC again where the case
 * changed - wider than any one filesystem on purpose: NTFS folds case but not Unicode form, APFS
 * folds case and canonical form, a ZFS dataset made to normalize by NFKC or NFKD folds compatibility
 * forms, a Linux folder that folds case drops every default-ignorable code point, and the long s
 * upper-cases to S. A key that folds too much refuses an exotic pair of names; one that folds too
 * little lets one entry land on another. Every duplicate, collision and forbidden-path comparison
 * asks it, never the raw spelling.
 *
 * That is Unicode's own widest fold for comparing names, NFKC_Casefold - "NFKC, CaseFolding, and
 * removal of Default_Ignorable_Code_Points", repeated "until a stable result is produced"
 * (DerivedNormalizationProps.txt, Unicode 17.0.0) - with the case folded by upper- then lower-casing,
 * which joins whatever a filesystem that compares upper-cased names joins too (the dotless i and i).
 *
 * Twice, because one round is not a fixed point for one letter (review of #441, finding 6;
 * ADR-0215): the capital sharp s, U+1E9E, has no upper case of its own and lower-cases to ß,
 * which upper-cases to SS - so one round gave it the key "ß" while ß and "ss" got "ss", where
 * Unicode case folding joins all three. A second round folds that ß as well, and changes no
 * other key: a scan of every code point finds U+1E9E the only one a single round leaves short.
 *
 * Before any of it, every default-ignorable code point is dropped (`DEFAULT_IGNORABLE_ANYWHERE`; the
 * phase-2 review of the remote route, 2026-11-10, F1, and round 2, 2026-11-13, R2-F1; ADR-0215,
 * amended): HFS+ compares `.g` + U+200C + `it` as `.git`, and a Linux folder that folds case
 * compares `.g` + U+200B + `it` so too, so a `.git`, a bare repository's `HEAD` or a second brief
 * spelled with one was another name to every check here and the same name to an extraction there,
 * where git obeys the repository. Dropped from the key only: a name travels as it is spelled, and a
 * Persian name keeps its U+200C, an emoji its U+FE0F.
 *
 * NFKC, not NFC (round 3, 2026-11-13, R3-F1; ADR-0215, amended): NFC keeps every compatibility
 * character, so a `.git` spelled with fullwidth letters (U+FF0E U+FF47 U+FF49 U+FF54) or with a one
 * dot leader for its dot (U+2024), a `HEAD` in fullwidth letters and a second brief `BRIEF` + U+2024 +
 * `md` were names of their own here, and the plain names to a ZFS dataset that normalizes by NFKC.
 * And NFKC again after the case rounds where they changed the name, because "Default Case Folding
 * does not preserve normalization forms" (the Unicode Standard 17.0, section 3.13): U+0390 lower-cases
 * to three code points and its own upper case, spelled out, composed to two, so a name and its upper
 * case had two keys (round 3, R3-F4). Every key is a fixed point, for whole names as for code points.
 *
 * The fold never crosses a `/`. NFKC makes one of the fullwidth solidus and of U+2100, U+2101, U+2105
 * and U+2106 (U+2100 is "a/c"), none of which is a separator in a name, so a name whose fold makes
 * one is folded a segment at a time and the slash made inside a segment is kept in its key as the
 * fullwidth solidus: the fullwidth solidus and U+2100 still fold alike, and neither folds onto a
 * nested path. No other code point composes or changes case with a `/` - checked over every code
 * point - so any other name is folded whole, and a name's key is always its segments' keys joined
 * by `/`.
 *
 * The fold's cost is bounded by what it is given (the phase-2 review of the remote route, round 4,
 * 2026-11-13, R4-F3 and R4-F4; ADR-0215, amended). NFKC puts a run of combining marks in canonical
 * order by insertion, so a run in descending class order costs about n*n/2 steps: a ledger line
 * naming `A` and 64,000 such marks held the validator 46 s, and a longer one would hold it for
 * hours. And a name holding one slash maker was folded a segment at a time, one call to `normalize`
 * for each of 500 segments where one did. So a segment is folded only within the bounds an entry
 * name keeps: at most `ZIP_LIMITS.maxNameLength` units, no run of more than `MAX_MARK_RUN` marks (U+FF9E
 * and U+FF9F counted with them since round 5, R5-F5), and
 * an NFKC no longer than the limit (U+FDFA alone is 18 code points there) - a segment past them is
 * keyed as it is written, its default-ignorable code points dropped, and matches only that spelling.
 * The reader refuses such an entry name (`checkEntryName`), so the bound changes no key a package's
 * names have; a ledger's or a disk's names are not entries and may be anything. A name within the
 * bounds and with no slash maker is folded in one call; any other is folded in runs - the short
 * segments between two others in one call, each other segment alone - so the calls grow with the
 * slash makers and the long segments a name holds, not with its segments.
 */
export function pathKey(name) {
  const text = String(name).replace(DEFAULT_IGNORABLE_ANYWHERE, '');
  if (text.length <= ZIP_LIMITS.maxNameLength && !longMarkRun(text) && !SLASH_MAKER.test(text)) {
    const compatible = text.normalize('NFKC');
    if (compatible.length <= ZIP_LIMITS.maxNameLength && slashCount(compatible) === slashCount(text)) return casedKey(compatible);
  }
  return segmentedKey(text);
}

/**
 * The longest run of combining marks (`\p{M}`) the key folds: Unicode's Stream-Safe Text Format allows
 * no more than 30 non-starters in a row once decomposed (UAX #15, section 13, UAX15-D3), the bound
 * normalizers are built for. Every code point of a combining class other than 0 is a mark, and one
 * adds at most three non-starters to a run once decomposed (U+1F82), so a run of 30 marks is at most
 * about 90 to reorder. Two code points outside the marks decompose to a mark alone - U+FF9E and U+FF9F,
 * to one of class 8 - and so join the runs on either side, and they are counted with the marks: left
 * out, a segment of 1,024 units of them and marks was folded as one run, a quarter of a million steps,
 * and a recorded name of many such segments folded about a second a megabyte (the phase-2 review of the
 * remote route, round 5, 2026-11-14, R5-F5; ADR-0215, amended). Read 2026-11-13 with Python 3.14.7's
 * unicodedata (Unicode 16.0) and Node 24.20.0 (Unicode 17.0); the test reads the two again on the Node
 * it runs on.
 */
export const MAX_MARK_RUN = 30;
/** U+FF9E and U+FF9F, the two code points outside the marks that decompose to a mark alone, spelled by number. */
const JOINING = String.fromCodePoint(0xff9e, 0xff9f);
/** A run of combining marks, U+FF9E and U+FF9F counted with them. */
const MARK_RUNS = new RegExp(String.raw`[\p{M}${JOINING}]+`, 'gu');

/**
 * Whether `text` holds a run of more than `MAX_MARK_RUN` combining marks, U+FF9E and U+FF9F counted with them, each
 * mark looked at once. A pattern for 31 marks, tried again at every mark of a run, looked at each run's marks about
 * n*n/2 times, so a name of runs of 30 marks cost the test itself about 2 ms a 1,024 units, as much as the fold it
 * guards (found 2026-11-15 while fixing R5-F5, above).
 */
function longMarkRun(text) {
  if (text.length <= MAX_MARK_RUN) return false;
  MARK_RUNS.lastIndex = 0;
  for (let found = MARK_RUNS.exec(text); found !== null; found = MARK_RUNS.exec(text)) {
    const run = found[0];
    if (run.length > MAX_MARK_RUN && (run.length > 2 * MAX_MARK_RUN || [...run].length > MAX_MARK_RUN)) return true;
  }
  return false;
}
/** A character past ASCII, which NFKC may change. */
const NOT_ASCII = /\P{ASCII}/u;

/**
 * The code points whose NFKC holds a `/` - the fullwidth solidus and U+2100, U+2101, U+2105 and U+2106
 * (read over every code point 2026-11-13 on Node 24.20.0, Unicode 17.0; the test reads it again on the
 * Node it runs on). Spelled by number, so no character of them is typed here.
 */
export const SLASH_MAKERS = Object.freeze([0xff0f, 0x2100, 0x2101, 0x2105, 0x2106]);
const SLASH_MAKER = new RegExp(`[${SLASH_MAKERS.map((cp) => String.fromCodePoint(cp)).join('')}]`, 'u');

/**
 * A segment the key does not fold - `pathKey`'s bounds above - and its fold's first step otherwise, NFKC.
 * A segment of up to 56 units cannot have an NFKC past the limit: no code point's NFKC is longer than 18 (`MAX_FOLD`).
 */
const MAX_FOLD = 18;
const SHORT_SEGMENT = Math.floor(ZIP_LIMITS.maxNameLength / MAX_FOLD);

/** One segment's key, folded alone: within the bounds, folded and a slash it makes kept as U+FF0F; past them, as written. */
function segmentKey(segment) {
  if (segment.length > ZIP_LIMITS.maxNameLength || longMarkRun(segment)) return segment;
  const compatible = segment.normalize('NFKC');
  if (compatible.length > ZIP_LIMITS.maxNameLength) return segment;
  return casedKey(compatible).split('/').join(FULLWIDTH_SOLIDUS);
}

/**
 * A name's key a segment at a time, for a name past the whole-name bounds or holding a slash maker: each run of short
 * segments holding neither a slash maker nor a long run of marks folded in one call - the fold never crosses a `/`, so
 * its key splits where the run splits - and every other segment alone (`segmentKey`). A run whose fold makes a slash
 * anyway - a slash maker a later Unicode adds, which `SLASH_MAKERS` does not name - is folded a segment at a time.
 */
function segmentedKey(text) {
  const segments = text.split('/');
  const keys = new Array(segments.length);
  let from = 0;
  const foldRun = (to) => {
    if (to > from) {
      const compatible = segments.slice(from, to).join('/').normalize('NFKC');
      const parts = slashCount(compatible) === to - from - 1 ? casedKey(compatible).split('/') : null;
      for (let at = from; at < to; at += 1) keys[at] = parts ? parts[at - from] : segmentKey(segments[at]);
    }
  };
  for (let at = 0; at < segments.length; at += 1) {
    const segment = segments[at];
    if (segment.length <= SHORT_SEGMENT && !SLASH_MAKER.test(segment) && !longMarkRun(segment)) continue;
    foldRun(at);
    keys[at] = segmentKey(segment);
    from = at + 1;
  }
  foldRun(segments.length);
  return keys.join('/');
}

/** A slash the fold makes inside a segment, as its key keeps it: U+FF0F, which NFKC reads as a slash. */
const FULLWIDTH_SOLIDUS = String.fromCodePoint(0xff0f);

/** How many `/` a text holds. */
function slashCount(text) {
  let count = 0;
  for (let at = text.indexOf('/'); at !== -1; at = text.indexOf('/', at + 1)) count += 1;
  return count;
}

/** A text already in NFKC, upper- and lower-cased twice, and in NFKC again if that changed it. */
function casedKey(compatible) {
  const round = (text) => text.toUpperCase().toLowerCase();
  const cased = round(round(compatible));
  return cased === compatible ? compatible : cased.normalize('NFKC');
}

/**
 * Path segments a research package may never carry, at any depth: a repository, a
 * dependency tree, a vendor cache (a candidate finding of #441, while fixing F03). None is
 * evidence, and a `.git` segment in particular makes the extracted `project/` a working
 * tree a later git command would obey (its `config` can route a hook), so a package is
 * data, not a repository. The producer skips these during the walk and the validator
 * refuses them in an archive someone else wrote: one list, so the two cannot drift.
 */
export const FORBIDDEN_SEGMENTS = Object.freeze(['.git', 'node_modules', '.firecrawl']);
const FORBIDDEN_SEGMENT_BY_KEY = new Map(FORBIDDEN_SEGMENTS.map((segment) => [pathKey(segment), segment]));

/**
 * The forbidden segment `name` carries - in its canonical spelling, so a message names
 * `.git` however the entry spelled it - or null. Compared by `pathKey`, the one identity
 * (ADR-0197): a case, Unicode-form or compatibility-form variant of a forbidden segment (`.GIT`,
 * fullwidth letters), or one spelled with a default-ignorable code point, folds onto it. The name is folded once, and its key split where the name
 * splits: one fold per segment cost a call per segment, 500 for a name the reader admits (the
 * phase-2 review of the remote route, 2026-11-10, F3). `key`, where given, is the name's `pathKey`, so a caller that
 * folded the name already does not fold it again (round 7, 2026-11-27, R7-F4).
 */
export function forbiddenSegment(name, key = pathKey(name)) {
  for (const segment of String(key).split('/')) {
    const hit = FORBIDDEN_SEGMENT_BY_KEY.get(segment);
    if (hit !== undefined) return hit;
  }
  return null;
}

/**
 * The most NFKC, a fold's first step, can make of `name`, in characters: at most 18 code units of one (U+FDFA, the
 * bound `SHORT_SEGMENT` takes), so 18 times its length where it holds a character past ASCII, and its length where it
 * holds none, which NFKC leaves as it is. The validator charges a long name this against what it judges: charged its
 * length, a name of U+FDFA folded to 18 times what it was charged (the phase-2 review of the remote route, round 7,
 * 2026-11-27, R7-F4). `pathKey` runs NFKC over a long name once, and once more after its case rounds where they changed
 * the name, and over a name within the limit once more where its NFKC outgrows the limit, so what it returns for a name
 * is at most three times this.
 */
export function foldBound(name) {
  const text = String(name);
  return NOT_ASCII.test(text) ? MAX_FOLD * text.length : text.length;
}

/**
 * The names that make a folder a repository to git when nothing in it is named `.git` - the shape
 * ADR-0205 named and left (ADR-0241). git takes a folder holding `HEAD` beside `objects` and `refs`,
 * or beside `commondir` (which names the folder holding those two), for a bare repository, and its
 * `safe.bareRepository` is `all` until Git 3.0: a git command run there, or in a folder below, obeys
 * that repository's config, which can set a work tree and name an fsmonitor or a hooks folder - the
 * next `git status` ran the fsmonitor (reproduced 2026-11-09, git 2.55). Compared by `pathKey`, as a
 * filesystem that folds case opens `head` for `HEAD`. `objects` and `refs` count as files too, since
 * git on Windows asks only that they exist; `HEAD` and `commondir` are files git reads, so a folder
 * of either name is nothing to it. A file merely named `config` or `HEAD` is nothing to it either.
 */
const GIT_DIRECTORY = Object.freeze({
  head: pathKey('HEAD'), objects: pathKey('objects'), refs: pathKey('refs'), commondir: pathKey('commondir'),
});

/**
 * The names among one folder's own entries that make it a repository to git - `HEAD` first, then
 * `objects`, `refs` and `commondir` as present, each as spelled - or null. `isFile(name)` says
 * whether an entry is a file. The producer asks it of each folder it walks and the validator of each
 * folder a package holds, so the two cannot drift.
 */
export function gitDirectoryNames(names, isFile) {
  const found = new Map();   // one of the four keys -> the first name of it; no other key is asked of it
  for (const name of names) {
    const key = pathKey(name);
    if (key === GIT_DIRECTORY.head || key === GIT_DIRECTORY.commondir) {
      if (!found.has(key) && isFile(name)) found.set(key, name);
    } else if (key === GIT_DIRECTORY.objects || key === GIT_DIRECTORY.refs) {
      if (!found.has(key)) found.set(key, name);
    }
  }
  const head = found.get(GIT_DIRECTORY.head);
  const [objects, refs, commondir] = [GIT_DIRECTORY.objects, GIT_DIRECTORY.refs, GIT_DIRECTORY.commondir].map((key) => found.get(key));
  if (head === undefined) return null;
  if ((objects === undefined || refs === undefined) && commondir === undefined) return null;
  return [head, objects, refs, commondir].filter((name) => name !== undefined);
}

/**
 * Every folder of a package that git takes for a repository, judged from the entry names alone:
 * `[{ folder, names, paths }]` - `folder` as its first `HEAD` entry spells it, '' for the package's
 * own root (the folder it is extracted into, which git run in `project/` walks up to); `names` what
 * `gitDirectoryNames` answers for it; `paths` those names' paths as the entries spell them. `files`
 * are the file entries and `directories` the folder entries a ZIP lists, which make a folder as a file
 * below one does. Each segment is compared by `pathKey`, as a filesystem that folds case compares a
 * path, one name at a time (`forbiddenSegment` does the same). Only a folder holding a file named
 * `HEAD` can be one, so those are found first: a package with none, the usual case, costs one key per
 * file entry.
 *
 * Otherwise each entry is folded once and walks a tree of those folders' keys along its own key,
 * meeting each folder holding `HEAD` that it is below: looking each `objects`, `refs` or `commondir`
 * segment's folder up by its key, joined again for every such segment, was quadratic in a name's depth
 * (the phase-2 review of the remote route, 2026-11-10, F3). What each folder holds is noted in the
 * entries' own order, files first, so the name reported is the first spelled.
 *
 * A folder is keyed `/` and its key, the package's root '': a top-level folder whose name is nothing but
 * code points the key drops has the key '' too, and keyed by it alone it was taken for the root, where the
 * walk never met what it holds (the phase-2 review of the remote route, round 2, 2026-11-13, R2-F5).
 *
 * `fileKeys` and `directoryKeys`, where given, are the names' keys, each `pathKey` of its name as `walk` reads it, so a
 * caller that folded each name already folds none again: the validator folded each name it judges three times, and four
 * with a HEAD among them (the phase-2 review of the remote route, round 7, 2026-11-27, R7-F4). Each map here keeps a
 * name or a key by `nameKey` (R7-F2): a long one's text is never what it hashes.
 */
export function gitDirectories(files, directories = [], { fileKeys = null, directoryKeys = null } = {}) {
  const folders = new Map();   // the nameKey of '' for the root, else of `/` and the folder's key -> { folder, folded, children }
  files.forEach((name, i) => {
    const text = String(name);
    const slash = text.lastIndexOf('/');
    const last = text.slice(slash + 1);
    const whole = fileKeys?.[i];
    const cut = whole === undefined ? -1 : whole.lastIndexOf('/');
    if ((whole === undefined ? pathKey(last) : whole.slice(cut + 1)) !== GIT_DIRECTORY.head) return;
    const folder = slash === -1 ? '' : text.slice(0, slash);
    const folded = slash === -1 ? '' : `/${whole === undefined ? pathKey(folder) : whole.slice(0, cut)}`;
    const key = nameKey(folded);
    if (!folders.has(key)) folders.set(key, { folder, folded, children: new Map() });
    folders.get(key).children.set(nameKey(last), { name: last, path: text, file: true });
  });
  if (folders.size === 0) return [];
  // The folders' keys as a tree of their segments' keys, which each name walks down along its own key,
  // folded once: a name meets every folder holding a HEAD that it is below, at a cost linear in the
  // name however many it passes. Each folder scanning the names below it met every name below a
  // chain of nested HEADs once per HEAD (found 2026-11-10 while fixing F3 of the phase-2 review of
  // the remote route, below).
  const tree = { below: new Map(), holder: null };
  for (const holder of folders.values()) {
    let node = tree;
    for (const segment of holder.folded === '' ? [] : holder.folded.slice(1).split('/')) {
      const key = nameKey(segment);
      if (!node.below.has(key)) node.below.set(key, { below: new Map(), holder: null });
      node = node.below.get(key);
    }
    node.holder = holder;
  }
  const beside = new Set([GIT_DIRECTORY.objects, GIT_DIRECTORY.refs, GIT_DIRECTORY.commondir]);
  const walk = (name, file, whole) => {
    const segments = name.split('/');
    const keys = (whole ?? pathKey(name)).split('/');
    let end = -1;   // where segment `depth` of the name ends: the path up to it is one slice
    let node = tree;
    for (let depth = 0; node !== undefined && depth < segments.length; depth += 1) {
      end += segments[depth].length + 1;
      if (node.holder !== null && beside.has(keys[depth])) {
        const isFile = file && depth === segments.length - 1;
        const child = nameKey(segments[depth]);
        const seen = node.holder.children.get(child);
        if (seen === undefined) node.holder.children.set(child, { name: segments[depth], path: name.slice(0, end), file: isFile });
        else if (isFile) seen.file = true;
      }
      node = node.below.get(nameKey(keys[depth]));
    }
  };
  files.forEach((name, i) => walk(String(name), true, fileKeys?.[i]));
  directories.forEach((name, i) => {
    const text = String(name);
    walk(text.endsWith('/') ? text.slice(0, -1) : text, false, directoryKeys?.[i]);
  });
  const out = [];
  for (const { folder, children } of folders.values()) {
    const names = gitDirectoryNames([...children.values()].map((child) => child.name), (name) => children.get(nameKey(name)).file);
    if (names) out.push({ folder, names, paths: names.map((name) => children.get(nameKey(name)).path) });
  }
  return out;
}

/** The first index of `sorted`, an ascending list of strings, whose string is not below `value`. */
function firstAtOrAfter(sorted, value) {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (sorted[middle] < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * The files that are, by `pathKey`, below a folder that is another file: `[{ file, parent, prefix }]` -
 * `file` sits below the folder its first segments name, `prefix` as `file` spells it, which is the file
 * `parent` (the first file of that key) - one for each such file, in the order of `files`, naming the
 * shallowest such folder. `docs/a` beside `docs/A/child.md` is two paths on Linux and a file-folder
 * contradiction where names fold (audit F03), so the reader refuses it and the producer refuses to
 * write it, each asking this, so the two cannot drift. Each name is folded once and the keys sorted, so
 * the files below a folder sit together after it: folding every folder of every name again was
 * quadratic in a name's depth (the phase-2 review of the remote route, 2026-11-10, F3).
 *
 * One for each file, not one for each pair: a chain of k files each a folder of the next, with m files
 * below the deepest, is k*m + k(k-1)/2 pairs - 2,373,250 within the reader's limits, past what a report
 * can hold - and every file of them is refused by its shallowest pair alone (the phase-2 review of the
 * remote route, round 2, 2026-11-13, its open question 2; ADR-0263). Only a file with no file above it
 * scans the keys below it, so each key is stepped over once: a key below two files is below the
 * shallower one, which has scanned it already.
 */
export function filesBelowFiles(files) {
  const keyOf = new Map();       // name -> key
  const firstOf = new Map();     // key -> the first name of that key
  for (const name of files) {
    const key = pathKey(name);
    keyOf.set(name, key);
    if (!firstOf.has(key)) firstOf.set(key, name);
  }
  const keys = [...firstOf.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const shallowest = new Map();  // a key -> the key of the shallowest file that is a folder above it
  for (const key of keys) {
    // A key sorts after every key that is a prefix of it, so a file above this one has marked it already.
    if (shallowest.has(key)) continue;
    const lead = `${key}/`;
    for (let at = firstAtOrAfter(keys, lead); at < keys.length && keys[at].startsWith(lead); at += 1) shallowest.set(keys[at], key);
  }
  const out = [];
  for (const name of files) {
    const key = shallowest.get(keyOf.get(name));
    if (key === undefined) continue;
    // The prefix ends at the slash after as many segments as the folder's key has.
    let end = -1;
    for (let segments = key.split('/').length; segments > 0; segments -= 1) end = name.indexOf('/', end + 1);
    out.push({ file: name, parent: firstOf.get(key), prefix: name.slice(0, end) });
  }
  return out;
}

// ---------------------------------------------------------------- central directory

function findEocd(buf) {
  // The EOCD may be followed by a comment of up to 65,535 bytes, so the signature is
  // searched backwards from the end over that window plus the record itself.
  const minimum = 22;
  if (buf.length < minimum) fail('ZIP-READ', 'file is too small to be a ZIP archive');
  const window = Math.min(buf.length, 65_535 + minimum);
  for (let i = buf.length - minimum; i >= buf.length - window; i -= 1) {
    if (buf.readUInt32LE(i) === SIG_EOCD) return i;
  }
  fail('ZIP-READ', 'no end-of-central-directory record: this is not a ZIP archive, or it is truncated');
  return -1;
}

/** The kind of the refusal of a central directory whose records the end record does not count (`readCentralDirectory`). */
export const MISCOUNTED_KIND = 'a central directory whose records the end record miscounts';
/**
 * libarchive 3.7.2's seekable reader finds an end record only where it begins fewer than this many bytes before the
 * file's end: it searches the file's last 16 KiB past their first byte (`archive_read_format_zip_seekable_bid`,
 * 3614-3624).
 */
const LIBARCHIVE_TAIL = 16_384;
/** What libarchive writes, reading an archive by its local headers alone, that no check here sees. */
const LOCAL_HEADERS_ALONE = 'writing a local header no directory record names, which no check here reads, as it writes any other';

/**
 * Parse the central directory into entry descriptors. Reads metadata only. Returns `{ entries, totalEntries, problems }`,
 * `problems` in `inspectEntries`'s shape.
 *
 * The directory is the records every extractor reads, and the end record's count does not say which they are (the
 * phase-2 review of the remote route, round 7, 2026-11-27, R7-F1; ADR-0289). Python's zipfile reads the directory as the
 * bytes the end record sizes, ending where the end record begins, record after record to that size
 * (`_handle_prepended_data` and `_RealGetContents`, `Lib/zipfile/__init__.py` 272 and 1539, 3.14.7); libarchive's tar,
 * Windows' own tar.exe among them, starts there too and reads record after record to the end record's signature
 * (`read_eocd` and `slurp_central_directory`, `archive_read_support_format_zip.c` 3511-3545 and 3743-3955, 3.7.2); and
 * Info-ZIP's unzip reads records while each has a directory record's signature, warning where their number is not the
 * count. Read by the count, a directory of 22 records whose end record counted 21 hid the 22nd from every check here - a
 * GATE_OFF, a second brief, a `.git` - and validated APPROVED_BRIEF with building authorized while all three wrote it (the
 * review's runs). So the directory is walked as they walk it: from its offset, record after record, to the byte the end
 * record begins at, where its size must end it - a directory that ends elsewhere is two, the one at its offset and the
 * one before the end record - and every record walked is an entry, judged as any is. A count that is not theirs, in
 * either of the end record's two fields (libarchive reads an archive whose two differ by its local headers alone), is a
 * refusal of its own. A ZIP64 end locator in the 20 bytes before the end record is ZIP64: Python's zipfile and libarchive
 * read the directory the ZIP64 end record it names gives, in the end record's place (`_EndRecData64`, 285;
 * `archive_read_format_zip_seekable_bid`, 3596-3647). And an end record libarchive's seekable reader does not take - one
 * naming a disk other than 0 in either field (`read_eocd`), or one beginning 16,384 bytes or more before the file's end,
 * where its search of the file's last 16 KiB does not reach (`archive_read_format_zip_seekable_bid`) - sends it to its
 * streaming reader, which writes every local header it meets, one no directory record names among them (3221-3345). A
 * road beside R7-F1's, found while fixing it: tar.exe wrote such a header's GATE_OFF from an approved package that
 * validated PASS with building authorized (runs 2026-11-27). So such an end record is refused too.
 */
export function readCentralDirectory(buf, { limits = ZIP_LIMITS } = {}) {
  const eocd = findEocd(buf);
  const disk = buf.readUInt16LE(eocd + 4);
  const directoryDisk = buf.readUInt16LE(eocd + 6);
  const diskEntries = buf.readUInt16LE(eocd + 8);
  const totalEntries = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);

  if (totalEntries === U16_MAX || cdSize === U32_MAX || cdOffset === U32_MAX || (eocd >= 20 && buf.readUInt32LE(eocd - 20) === SIG_ZIP64_LOCATOR)) {
    fail('ZIP-READ', 'this archive uses ZIP64, which this reader does not implement - refusing rather than reading it wrongly');
  }
  if (disk !== 0 || directoryDisk !== 0) {
    fail('ZIP-READ', `the end record names disk ${disk} as its own and disk ${directoryDisk} as the directory's, where a package is one file, disk 0: libarchive's tar, Windows' own tar.exe among them, reads an archive whose end record names another disk by its local headers alone, ${LOCAL_HEADERS_ALONE}`);
  }
  if (buf.length - eocd >= LIBARCHIVE_TAIL) {
    fail('ZIP-READ', `the end record begins ${buf.length - eocd} bytes before the end of the file: libarchive's tar, Windows' own tar.exe among them, finds one only where it begins fewer than ${LIBARCHIVE_TAIL} bytes before the end, and reads an archive whose end record it does not find by its local headers alone, ${LOCAL_HEADERS_ALONE}`);
  }
  if (totalEntries > limits.maxEntries) {
    fail('ZIP-SIZE-LIMIT', `archive declares ${totalEntries} entries, over the ${limits.maxEntries} limit`);
  }
  if (cdOffset + cdSize !== eocd) {
    fail('ZIP-READ', `the central directory, ${cdSize} bytes from offset ${cdOffset}, does not end where the end record begins, at ${eocd}: Python's zipfile takes the directory to be the ${cdSize} bytes before the end record, wherever its offset says it begins, libarchive's tar the same or the local headers alone, and Info-ZIP's unzip the records at its offset, so the extractors read different directories`);
  }

  const entries = [];
  let at = cdOffset;
  while (at < eocd) {
    const i = entries.length;
    if (i === limits.maxEntries) fail('ZIP-SIZE-LIMIT', `the central directory holds more than ${limits.maxEntries} records, over the limit`);
    if (at + 46 > eocd || buf.readUInt32LE(at) !== SIG_CENTRAL) {
      fail('ZIP-READ', `central directory entry ${i + 1} is malformed`);
    }
    const versionMadeBy = buf.readUInt16LE(at + 4);
    const flags = buf.readUInt16LE(at + 8);
    const method = buf.readUInt16LE(at + 10);
    const crc32 = buf.readUInt32LE(at + 16);
    const compressedSize = buf.readUInt32LE(at + 20);
    const uncompressedSize = buf.readUInt32LE(at + 24);
    const nameLength = buf.readUInt16LE(at + 28);
    const extraLength = buf.readUInt16LE(at + 30);
    const commentLength = buf.readUInt16LE(at + 32);
    const externalAttributes = buf.readUInt32LE(at + 38);
    const localOffset = buf.readUInt32LE(at + 42);
    const nameEnd = at + 46 + nameLength;
    if (nameEnd > eocd) fail('ZIP-READ', `central directory entry ${i + 1} names past the end of the central directory`);
    const name = buf.toString('utf8', at + 46, nameEnd);

    if (compressedSize === U32_MAX || uncompressedSize === U32_MAX) {
      fail('ZIP-READ', `entry "${name}" uses ZIP64 size fields, which this reader does not implement`);
    }

    entries.push({
      name,
      // The stored bytes, not the decoded name: two different invalid sequences decode to
      // the same replacement character, and an extractor writes the bytes.
      nameBytes: buf.subarray(at + 46, nameEnd),
      // The directory record's extra block, which an extractor may read a name from (`unicodePathProblem`).
      extra: buf.subarray(nameEnd, Math.min(nameEnd + extraLength, eocd)),
      flags,
      method,
      crc32,
      compressedSize,
      uncompressedSize,
      localOffset,
      versionMadeBy,
      externalAttributes,
      // A trailing slash is the only portable marker of a directory entry.
      isDirectory: name.endsWith('/'),
      // The high 16 bits of the external attributes: the mode an entry made by Unix (host 3) holds there, which an
      // extractor reads as one whatever host the high byte of versionMadeBy names (`specialTypeProblem`). A symlink
      // stores its target as the entry body, so an extractor that treats it as a regular file writes the target
      // string to a file - and one that honours it writes a link pointing anywhere.
      unixMode: (externalAttributes >>> 16) & 0xffff,
    });
    at = nameEnd + extraLength + commentLength;
  }
  if (at !== eocd) fail('ZIP-READ', `central directory entry ${entries.length} runs past the end of the central directory, into the end record`);
  const end = eocd + 22 + buf.readUInt16LE(eocd + 20);
  if (end !== buf.length) {
    fail('ZIP-READ', `the archive's end record ends it at byte ${end}, its comment counted, and the file ends at ${buf.length}`);
  }
  const problems = [];
  if (entries.length !== totalEntries || diskEntries !== totalEntries) {
    const counts = diskEntries === totalEntries ? `counts ${totalEntries}` : `counts ${totalEntries} in all and ${diskEntries} on this disk, which libarchive's tar reads as an archive of local headers alone`;
    problems.push({
      code: 'ZIP-READ',
      kind: MISCOUNTED_KIND,
      detail: `the central directory holds ${entries.length} record${entries.length === 1 ? '' : 's'} and the end record ${counts}: Python's zipfile reads the directory to its size, and libarchive's tar, Windows' own tar.exe among them, and Info-ZIP's unzip to the end record, whatever the count says, so an extractor writes every record - each judged here as an entry - and the count is not the one the archive's writer wrote`,
    });
  }
  return { entries, totalEntries, problems, offset: cdOffset };
}

// ---------------------------------------------------------------- the name an extractor writes

/** General-purpose bit 11: the entry's name is UTF-8 (APPNOTE 4.4.4). */
const UTF8_NAME = 0x800;
/** Info-ZIP's Unicode Path extra field: a version byte, the CRC-32 of the header's name, then a UTF-8 name. */
const UNICODE_PATH = 0x7075;
/**
 * The ASi Unix extra field ("nu", APPNOTE 4.6.1): a CRC-32, then a Unix mode - "the standard Unix st_mode field from struct
 * stat" - and the rest, alike in either header (Info-ZIP's `proginfo/extrafld.txt`, UnZip 6.0).
 */
const ASI_UNIX = 0x756e;
/**
 * libarchive's 'xl' extra field, which APPNOTE does not name: a bitmap - bits 1, 2 and 4 of its first byte saying that the
 * version made by, the internal and the external attributes follow, a byte with bit 0x80 set followed by another of the
 * bitmap - then those fields in that order (`process_extra`, `archive_read_support_format_zip.c` 677-793, 3.7.2).
 */
const XL = 0x6c78;
/** The records of an extra block this reader reads; it steps over any other. */
const READ_RECORDS = new Set([UNICODE_PATH, ASI_UNIX, XL]);
/** The extra block of an entry a caller made, which holds none. */
const NO_EXTRA = Buffer.alloc(0);

/**
 * The records of an extra block this reader reads - the Unicode Path, ASi Unix and xl fields, each `{ id, data }`, a
 * Unicode Path field's name kept in `named` once decoded (`unicodePathProblem`) - and whether the block holds more
 * records than `limits.maxExtraRecords`, `over`. A record is a two-byte id, a two-byte size
 * and that many bytes (APPNOTE 4.5.1), and the block is walked as every extractor named in `nameEncodingProblem` walks
 * one: from the start, each record after the one before, and no further than the first record that runs past the block
 * (Python's zipfile refuses the archive there, libarchive the entry, and 7-Zip and Info-ZIP's unzip stop reading the
 * block), so a record none of them reads is not read here either.
 *
 * Nothing is made for a record stepped over, and no more records than the limit are stepped over: an object for every
 * record of every entry made 82 million of them for a central directory of 5,000 entries, each holding 16,383 empty
 * records, and 34 s passed before anything was refused (the phase-2 review of the remote route, round 5, 2026-11-14,
 * R5-F2; ADR-0271, amended). A block past the limit is refused (`extraBlockProblems`), so no field past it is needed;
 * the fields read before the limit are still judged (round 6, 2026-11-15, R6-F2).
 */
function readExtraBlock(block, { limits = ZIP_LIMITS } = {}) {
  const fields = [];
  let records = 0;
  for (let at = 0; at + 4 <= block.length;) {
    const size = block.readUInt16LE(at + 2);
    if (at + 4 + size > block.length) break;
    if (records === limits.maxExtraRecords) return { fields, over: true };
    records += 1;
    const id = block.readUInt16LE(at);
    if (READ_RECORDS.has(id)) fields.push({ id, data: block.subarray(at + 4, at + 4 + size) });
    at += 4 + size;
  }
  return { fields, over: false };
}

/**
 * Why an extractor may write another name for an entry than `name` - the name this reader decoded from `nameBytes`,
 * the header's bytes - or null. Two roads, each a refusal in words (the phase-2 review of the remote route, round 4,
 * 2026-11-13, R4-F1; ADR-0271):
 *
 * - The header's bytes in another encoding. With bit 11 clear an extractor picks the encoding: Python's zipfile code
 *   page 437 (`Lib/zipfile/__init__.py`), 7-Zip the system's OEM or ANSI code page (`ZipItem.h`, `GetCodePage`), .NET
 *   and so Expand-Archive "the current system default code page" (the ZipArchive documentation), and Info-ZIP's unzip,
 *   for an entry made by FAT, HPFS or NTFS, its own OEM table (`oem2iso_850`, `ebcdic.h`; `Ext_ASCII_TO_Native`,
 *   `unzpriv.h`), which writes byte 0xD5 as "i" and 0xDC as "_": the bytes `.g`, 0xD5, `t` are `.git` there, and were
 *   `.g` U+FFFD `t` here, so a `.git` file, `commondir`, `GATE_OFF` and, where case folds, a second brief validated PASS
 *   with building authorized and were written by unzip (reproduced 2026-11-13, UnZip 6.00 of Git for Windows). Only
 *   ASCII reads alike in all of them, so a name past ASCII must be flagged UTF-8 - and be UTF-8: flagged and not, it is
 *   refused by Python, and the same unzip read it through its table again and wrote `.git`. Valid UTF-8 through that
 *   table makes an `i` or a `_` only with a character after it that is no letter, digit, dot or `_` (read over every
 *   code point), so it spells none of the kit's names, in each of which such a letter is followed by another.
 * - A Unicode Path extra field (0x7075) naming another file: an extractor writes the field's name in the entry's place
 *   - libarchive's tar (Windows' own tar.exe) from the local header, Info-ZIP's unzip, Python's zipfile and 7-Zip from
 *   the directory record - and the field travelled past every check here, which read the header's name: a `.git`, a
 *   bare repository, `GATE_OFF` and a second brief written over the reviewed one (reproduced 2026-11-13 with bsdtar
 *   3.7.2, UnZip 6.00 and Python 3.14.7). Each reads the field under its own conditions - a CRC-32 of the header's name
 *   (libarchive skips it on request), a version, bit 11 clear (unzip, 7-Zip) - so any field whose name is not the
 *   header's own bytes is refused, whatever those say; one that repeats them changes nothing, and a writer that restates
 *   every name (Info-ZIP's zip) still travels. A field too short to hold its version and CRC is refused too: unzip reads
 *   a name past its end (`getUnicodeData`, `process.c`).
 *
 * `nameEncodingProblem` answers the first road for an entry's header, and `unicodePathProblem` the second for one of
 * its extra blocks, `where` naming the header the block is from, for the words. Each refusal is a `ZIP-PATH` of a kind
 * of its own, `ENCODING_KIND` and `UNICODE_PATH_KIND`: one kind for the two let a hundred unflagged names hide a field
 * naming `project/.git/config` (the phase-2 review of the remote route, round 5, 2026-11-14, R5-F4; ADR-0263, amended).
 * An entry with no stored bytes - one a caller made, not one read from a ZIP - has no header encoding to judge.
 */
export function nameEncodingProblem({ name, nameBytes, flags }) {
  if (!nameBytes) return null;
  if ((flags & UTF8_NAME) === 0 && !nameBytes.every((byte) => byte < 0x80)) {
    return `entry "${name}" is named in bytes past ASCII with no UTF-8 flag (bit 11), so each extractor reads its name in an encoding of its own guess - Python's zipfile as code page 437, Info-ZIP's unzip through its OEM table, which writes byte 0xD5 as "i" and 0xDC as "_" (".g", 0xD5, "t" is .git there), 7-Zip and Windows' own tools in the system's code page - and not one of them as the name judged here`;
  }
  if ((flags & UTF8_NAME) !== 0 && !Buffer.from(name, 'utf8').equals(nameBytes)) {
    return `entry "${name}" is flagged as UTF-8 (bit 11) and its name is not UTF-8: Python's zipfile refuses the archive, libarchive the entry, and an unzip that reads it through its OEM table writes another name (".g", 0xD5, "t" is .git there)`;
  }
  return null;
}

/** The kind of the refusal of a name an extractor reads in an encoding of its own guess (`nameEncodingProblem`). */
export const ENCODING_KIND = 'a name past ASCII not flagged as UTF-8, or not UTF-8';
/** The kind of the refusal of a Unicode Path field naming another file than its header (`unicodePathProblem`). */
export const UNICODE_PATH_KIND = 'a Unicode Path field naming another file';
/** The kind of the refusal of an extra block holding more records than the limit (`extraBlockProblems`). */
const EXTRA_LIMIT_KIND = 'an extra block over the record limit';

/**
 * The refusal of an entry's Unicode Path fields among `fields` - an extra block's, as `readExtraBlock` gives them - where
 * one names another file than its header, or null: `{ detail, written }`, `written` every name those fields give, which
 * the validator judges as an extractor writes it, so a hundred such fields hide none naming a `.git`, `GATE_OFF` or a
 * second brief (the phase-2 review of the remote route, round 5, 2026-11-14, R5-F4; ADR-0263, amended) - one read to its
 * first NUL or with a backslash for a separator among them (`windowsReadings`), and one longer than an entry name may
 * be, which the detail names only when it is the block's first (round 6, 2026-11-15, R6-F4) - within the bound the
 * validator keeps on the names it judges, past which it says how many it did not (R6-F1).
 *
 * A field's name is decoded once for the block it was walked from, and a name two fields give is kept once, by a set:
 * `inspectLocalHeaders` walks a local header once however many directory records name it, where each record decoded
 * all 64 names of a header again and compared each with those before it (found 2026-11-26 while fixing R6-F1). What a
 * record's refusal holds of a field is its own, though: each quoted the block's first name whole, as JSON, so 3,000
 * records naming one header whose field held 0xFF and 65,525 bytes of 0x01 each held a detail of about 393,000 two-byte
 * characters, and the validator ran out of heap (the phase-2 review of the remote route, round 7, 2026-11-27, R7-F3).
 * A detail quotes at most `QUOTED_LENGTH` characters of a name now, quoted once for the field (`quoted`); `written` gives
 * every name whole, beside `keys`, each name's `nameKey`, worked out once for the field too.
 */
export function unicodePathProblem({ name, nameBytes }, fields, where, { limits = ZIP_LIMITS } = {}) {
  const own = nameBytes ?? Buffer.from(String(name), 'utf8');
  let detail = null;
  const written = [];
  const keys = [];
  const kept = new Set();
  for (const field of fields) {
    const { id, data } = field;
    if (id !== UNICODE_PATH) continue;
    if (data.length < 5) {
      detail ??= `entry "${name}" carries a Unicode Path extra field (0x7075) in its ${where} too short to hold a name: Info-ZIP's unzip reads a name past the field's end`;
      continue;
    }
    const restated = data.subarray(5);
    if (restated.equals(own)) continue;
    field.named ??= restated.toString('utf8');
    field.key ??= nameKey(field.named, limits.maxNameLength);
    const { named, key } = field;
    if (!kept.has(key)) {
      kept.add(key);
      written.push(named);
      keys.push(key);
    }
    if (detail === null) {
      field.quoted ??= quoted(named);
      detail = `entry "${name}" carries a Unicode Path extra field (0x7075) in its ${where} naming ${field.quoted}: Info-ZIP's unzip, Python's zipfile, 7-Zip and libarchive's tar write that name in the entry's place, not the one listed`;
    }
  }
  return detail === null ? null : { detail, written, keys };
}

/**
 * The most of a name a refusal of the reader quotes, in characters: enough to tell the name, and a detail stays a line
 * however long the name it quotes (R7-F3, above).
 */
const QUOTED_LENGTH = 200;

/** `text` as a refusal quotes it: as JSON, whole up to `QUOTED_LENGTH` characters, else its first and how many it holds. */
function quoted(text) {
  if (text.length <= QUOTED_LENGTH) return JSON.stringify(text);
  return `${JSON.stringify(text.slice(0, QUOTED_LENGTH))} (the first ${QUOTED_LENGTH} of its ${text.length} characters)`;
}

/** The name `bytes` hold, as `quoted` quotes it, decoding no more of them than it shows (four bytes a character). */
function quotedBytes(bytes) {
  if (bytes.length <= 4 * QUOTED_LENGTH) return quoted(bytes.toString('utf8'));
  return `${JSON.stringify(bytes.subarray(0, 4 * QUOTED_LENGTH).toString('utf8').slice(0, QUOTED_LENGTH))} (the first ${QUOTED_LENGTH} characters of its ${bytes.length} bytes)`;
}

/**
 * The refusals an entry's extra block draws for its records, `walked` as `readExtraBlock` gives it, in `inspectEntries`'s
 * shape: a block of more records than the limit - which every extractor reads to its end, and this reader does not read
 * in part (R5-F2) - and a Unicode Path field naming another file among the records read before the limit, with the names
 * its fields give. Each is one more refusal, not an end: the limit's alone ended the entry's judging, so a field read
 * before it naming `project/.git/config`, a local header's other name and a second brief were named nowhere, where the
 * reader named each before it had a limit (the phase-2 review of the remote route, round 6, 2026-11-15, R6-F2; ADR-0263,
 * amended).
 */
function extraBlockProblems(entry, walked, where, limits) {
  const problems = [];
  if (walked.over) {
    problems.push({
      code: 'ZIP-SIZE-LIMIT',
      kind: EXTRA_LIMIT_KIND,
      detail: `entry "${entry.name}" carries an extra block in its ${where} of more than ${limits.maxExtraRecords} records, over the limit: no writer needs as many, and every extractor reads a block to its end, so a field past the limit could name another file or another type than this reader judges`,
    });
  }
  const renamed = unicodePathProblem(entry, walked.fields, where, { limits });
  if (renamed) problems.push({ code: 'ZIP-PATH', kind: UNICODE_PATH_KIND, detail: renamed.detail, written: renamed.written, keys: renamed.keys });
  return problems;
}

/**
 * Whether two refusals of one entry's two extra blocks are one: of one code and kind, naming the same files. The lists
 * are compared as lists: joined with `/`, fields naming `project/research` and `GATE_OFF` in one block were the same as
 * one naming `project/research/GATE_OFF` in the other, whose name was then judged nowhere (found 2026-11-15 while fixing
 * R6-F2, above). Name by name, lengths first: written out as JSON, the 64 names of a local header that 5,000 records
 * name were made into one text again for each record (found 2026-11-26 while fixing R6-F1). By their keys (`nameKey`),
 * so a long name is compared by its digest, not its text.
 */
function sameRefusal(a, b) {
  if (a.code !== b.code || a.kind !== b.kind) return false;
  const [x, y] = [a.keys ?? a.written ?? [], b.keys ?? b.written ?? []];
  return x.length === y.length && x.every((key, i) => key === y[i]);
}

// ---------------------------------------------------------------- the type an extractor writes

const S_IFMT = 0o170000;
const S_IFREG = 0o100000;
const S_IFDIR = 0o040000;
/** Windows' FILE_ATTRIBUTE_REPARSE_POINT, which 7-Zip reads in the external attributes of an entry made by FAT or NTFS. */
const REPARSE_POINT = 0x400;

/** Whether a Unix mode's type is a link's, a device's, a FIFO's or a socket's: any but none, a regular file's or a folder's. */
function specialMode(mode) {
  const type = mode & S_IFMT;
  return type !== 0 && type !== S_IFREG && type !== S_IFDIR;
}

/**
 * The external attributes an xl field's data gives, `{ external, system }`, or null: they follow its bitmap - a byte with
 * bit 0x80 set followed by another of the bitmap - and the version made by and the internal attributes where the bitmap
 * names them, and are read only where the field holds them whole, as libarchive reads them (`process_extra`, 677-793).
 * `system` is the host the field's version made by names, which libarchive reads the attributes by, or null where the
 * field names none and libarchive takes its header's.
 */
function xlAttributes(data) {
  if (data.length < 1 || (data[0] & 4) === 0) return null;
  const bitmap = data[0];
  let at = 1;
  for (let last = bitmap; (last & 0x80) !== 0 && at < data.length;) last = data[at++];
  const system = (bitmap & 1) && at + 2 <= data.length ? data[at + 1] : null;
  at += (bitmap & 1 ? 2 : 0) + (bitmap & 2 ? 2 : 0);
  return at + 4 <= data.length ? { external: data.readUInt32LE(at), system } : null;
}

/** The external attributes an xl field's data gives, or null (`xlAttributes`). */
function xlExternal(data) {
  return xlAttributes(data)?.external ?? null;
}

/**
 * The mode an ASi Unix or an xl field among `fields` gives that is not a file's or a folder's, `{ mode, field }`, or null:
 * the ASi field's mode follows its CRC-32, and the xl field's external attributes, whose high 16 bits are a mode, follow
 * its bitmap and the fields the bitmap names before them (`xlExternal`).
 */
function fieldMode(fields) {
  for (const { id, data } of fields) {
    if (id === ASI_UNIX && data.length >= 6 && specialMode(data.readUInt16LE(4))) {
      return { mode: data.readUInt16LE(4), field: 'an ASi Unix extra field (0x756e)' };
    }
    const external = id === XL ? xlExternal(data) : null;
    if (external !== null && specialMode(external >>> 16)) return { mode: external >>> 16, field: 'an xl extra field (0x6c78)' };
  }
  return null;
}

/** Windows' FILE_ATTRIBUTE_DIRECTORY: the MS-DOS directory bit of the external attributes' low byte (APPNOTE 4.4.15). */
const DOS_DIRECTORY = 0x10;
/** Amiga, the host whose high 16 bits 7-Zip reads as Amiga attributes: a folder where they hold 0o4000 of 0o6000 (`NAmigaAttrib`). */
const AMIGA_HOST = 1;
/** FAT and Unix, the hosts libarchive reads a folder by: the MS-DOS directory bit for the one, the mode for the other. */
const FAT_HOST = 0;
const UNIX_HOST = 3;
/** The hosts 7-Zip reads the MS-DOS directory bit for (`CItem::IsDir`): FAT, HPFS, NTFS as it numbers it, and VFAT. */
const DOS_BIT_HOSTS = new Set([FAT_HOST, 6, 11, 14]);
/** The names these extractors' sources give the hosts they read a folder by, NTFS as 7-Zip and Info-ZIP number it. */
const HOST_NAMES = Object.freeze({ 0: 'FAT', 1: 'Amiga', 3: 'Unix', 6: 'HPFS', 11: 'NTFS', 14: 'VFAT' });
/** The four extractors a folder refusal names. */
const SEVEN_ZIP = '7-Zip';
const LIBARCHIVE = "libarchive's tar (Windows' own tar.exe among them)";
const EXTRACTORS = Object.freeze([SEVEN_ZIP, LIBARCHIVE, "Python's zipfile", "Info-ZIP's unzip"]);

/** `items` as a sentence lists them: `a`, `a and b`, `a, b and c`. */
function listed(items) {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

/** The kind of the refusal of an entry named as a file and marked as a folder (`folderTypeProblem`). */
const FOLDER_TYPE_KIND = 'a file an extractor writes as a folder';

/**
 * Why an extractor may write an entry the reader takes for a file - its name ends in no slash - as a folder, or null: its
 * marks read as each extractor reads them, from `fields`, its extra block from the header `where` names, and, in the
 * directory record, its external attributes. 7-Zip 26.06 takes an entry for a folder by its directory record whatever its
 * name ends in - one made by FAT, HPFS, NTFS or VFAT whose external attributes hold the MS-DOS directory bit, 0x10, one
 * made by Unix whose high 16 bits are a folder's mode, one made by Amiga whose high 16 bits are an Amiga folder's
 * (`ZipItem.cpp`, `CItem::IsDir`, 274-329) - and makes the folder without reading the body; libarchive 3.7.2, Windows'
 * own tar.exe, does the same for one made by FAT with the bit or by Unix with the mode (`slurp_central_directory`,
 * 3866-3881) and for an xl field's external attributes saying so in either header (`process_extra`, 744-770), and adds
 * the slash (`zip_read_local_file_header`, 1100-1124); Python's zipfile and Info-ZIP's unzip take a folder by the slash
 * alone and write the file. The reader took the slash alone too, so a package whose brief carried the bit validated
 * APPROVED_BRIEF with building authorized, and tar.exe wrote the brief as an empty folder, exit 0 (the phase-2 review of
 * the remote route, round 6, 2026-11-15, R6-F5, its verifier's run; ADR-0271, amended, where it was left uncovered).
 * The bit and the mode are read for every host, as one superset, and the Amiga type for Amiga alone: no writer marks a
 * file so, and a folder entry ends in a slash.
 *
 * The words name who writes the folder by the host each reads the mark for, and for a mark none of them reads where it
 * is, that the kit refuses it as a precaution: they named 7-Zip and tar.exe for every mark on every host, and tar.exe
 * wrote the brief as a file for one made by NTFS with the bit, for one made by Unix with the bit and a file's mode, for
 * one made by FAT with a folder's mode and no bit, and for an xl field naming Unix with the bit or FAT with the mode (the
 * phase-2 review of the remote route, round 7, 2026-11-27, R7-F5, its runs). An xl field's attributes are read by the
 * host its version made by names, else its header's - in the local header, the high byte of the version needed,
 * `localSystem` (`zip_read_local_file_header`, 968).
 */
function folderTypeProblem(entry, fields, where, { localSystem = FAT_HOST } = {}) {
  if (entry.isDirectory) return null;
  const host = (entry.versionMadeBy ?? 0) >> 8;
  const made = (system) => `made by ${HOST_NAMES[system] ?? `host ${system}`}`;
  // Each mark the entry carries: what it is, who writes a folder for it, and by what rule they read such a mark.
  const marks = [];
  if (where === 'directory record') {
    const mode = Number.isInteger(entry.unixMode) ? entry.unixMode : 0;
    if ((entry.externalAttributes ?? 0) & DOS_DIRECTORY) {
      marks.push({ what: `the MS-DOS directory bit, 0x10, in its external attributes, ${made(host)}`,
        writers: [...(DOS_BIT_HOSTS.has(host) ? [SEVEN_ZIP] : []), ...(host === FAT_HOST ? [LIBARCHIVE] : [])],
        rule: "7-Zip reads the bit for an entry made by FAT, HPFS, NTFS or VFAT, and libarchive's tar for one made by FAT" });
    }
    if ((mode & S_IFMT) === S_IFDIR) {
      marks.push({ what: `unix mode 0o${S_IFDIR.toString(8)} in its external attributes, ${made(host)}`,
        writers: host === UNIX_HOST ? [SEVEN_ZIP, LIBARCHIVE] : [], rule: "7-Zip and libarchive's tar read a folder's mode for an entry made by Unix" });
    }
    if (host === AMIGA_HOST && (mode & 0o6000) === 0o4000) marks.push({ what: "an Amiga folder's type in its external attributes", writers: [SEVEN_ZIP], rule: '' });
  }
  for (const { id, data } of fields) {
    const xl = id === XL ? xlAttributes(data) : null;
    if (xl === null) continue;
    const system = xl.system ?? (where === 'directory record' ? host : localSystem);
    const rule = "libarchive's tar reads an xl field's bit for an entry made by FAT and its mode for one made by Unix, by the host the field names or else its header";
    if (xl.external & DOS_DIRECTORY) {
      marks.push({ what: `the MS-DOS directory bit, 0x10, in an xl extra field (0x6c78) in its ${where}, ${made(system)}`, writers: system === FAT_HOST ? [LIBARCHIVE] : [], rule });
    }
    if (((xl.external >>> 16) & S_IFMT) === S_IFDIR) {
      marks.push({ what: `unix mode 0o${S_IFDIR.toString(8)} in an xl extra field (0x6c78) in its ${where}, ${made(system)}`, writers: system === UNIX_HOST ? [LIBARCHIVE] : [], rule });
    }
  }
  if (marks.length === 0) return null;
  const mark = marks.find((m) => m.writers.length) ?? marks[0];
  const head = `entry "${entry.name}" is named as a file and marked as a folder (${mark.what})`;
  if (mark.writers.length === 0) {
    return `${head}, which no extractor named here takes for a folder there - ${mark.rule} - so ${listed(EXTRACTORS)} write the file; the kit refuses the mark as a precaution, as no writer marks a file so`;
  }
  const others = EXTRACTORS.filter((name) => !mark.writers.includes(name));
  return `${head}: ${listed(mark.writers)} ${mark.writers.length === 1 ? 'writes' : 'write'} an empty folder in its place, and ${listed(others)} write the file, so the package holds that file for one extractor and not for another`;
}

/**
 * Why an extractor may write an entry as a symbolic link, a device or a FIFO, or null: its type as each extractor reads
 * one, from `fields`, its extra block from the header `where` names, and, in the directory record, its external
 * attributes. The reader read a type from the external attributes of an entry made by Unix alone, so an entry another
 * host made, or whose type an extra field gave, passed as a file (the phase-2 review of the remote route, round 5,
 * 2026-11-14, R5-F1; ADR-0271, amended); each source an extractor reads a type from is read now, whatever host made
 * the entry (APPNOTE 4.4.2 and 4.4.15: the attributes' meaning is the host's to say):
 *
 * - The high 16 bits of the external attributes, a Unix mode: Info-ZIP's UnZip 6.0 writes a link where they say one for
 *   an entry made by Unix, VMS, Atari, BeOS or AtheOS, and by FAT where their owner bits agree with its DOS bits
 *   (`unix/unix.c`, `mapattr`, 350-488; `SYMLINK_HOST`, `unzpriv.h`); 7-Zip 26.06 for one made by FAT, NTFS or Unix
 *   (`ZipItem.cpp`, `GetWinAttrib`; `ArchiveExtractCallback`, `IsLinuxSymLink`; links on unless `-snl-` turns them
 *   off); libarchive 3.7.2 for one made by Unix (`slurp_central_directory`, 3866-3881).
 * - Windows' reparse-point attribute, 0x400, in the external attributes: 7-Zip reads the body of an entry made by FAT or
 *   NTFS that carries it as a link's reparse data and writes the link (`IsReparse`, `Parse_from_WindowsReparseData`).
 * - An ASi Unix field's mode, which UnZip reads from the directory record when the high 16 bits are 0 (`mapattr`).
 * - An xl field's external attributes, which libarchive reads from either header (`process_extra`).
 *
 * Any type but none, a file's or a folder's is refused, a FIFO and a socket with the link and the devices, as the reader
 * refused them for an entry made by Unix: no research artifact needs one. A folder's, on a name that ends in no slash, is
 * `folderTypeProblem`'s.
 */
function specialTypeProblem(entry, fields, where) {
  const notFile = (what) => `entry "${entry.name}" is not a regular file (${what}) - symlinks and device nodes have no place in a research artifact`;
  const typeOf = (mode) => `unix mode 0o${(mode & S_IFMT).toString(8)}`;
  if (where === 'directory record') {
    if (Number.isInteger(entry.unixMode) && specialMode(entry.unixMode)) return notFile(`${typeOf(entry.unixMode)} in its external attributes`);
    if ((entry.externalAttributes ?? 0) & REPARSE_POINT) return notFile("Windows' reparse-point attribute, 0x400, in its external attributes: 7-Zip writes such an entry as the link its body describes");
  }
  const given = fieldMode(fields);
  return given && notFile(`${typeOf(given.mode)} in ${given.field} in its ${where}`);
}

// ---------------------------------------------------------------- structural refusal

/**
 * Judge the container from its table of contents alone. Returns `{ problems }`, and a
 * caller that finds any problem must not inflate anything. A problem whose code stands for
 * more than one rule names its rule as `kind`, as `checkEntryName`'s refusals do (ADR-0263, amended).
 */
export function inspectEntries(entries, { limits = ZIP_LIMITS } = {}) {
  const problems = [];
  const seen = new Map();          // exact name -> count
  const folded = new Map();        // pathKey of a name -> first exact name that produced it
  const files = new Set();
  const directories = new Set();
  let totalBytes = 0;

  for (const entry of entries) {
    // The name judged below must be the name an extractor writes (ADR-0271): read alike in every encoding, and named
    // by no Unicode Path field otherwise - each road a refusal of its own kind (R5-F4) - from an extra block read whole
    // or refused (R5-F2; ADR-0271, amended). A block refused for the limit alone leaves the name the one an extractor
    // writes as far as this reader can tell, so it is judged below too: a second brief so marked drew no duplicate (the
    // phase-2 review of the remote route, round 6, 2026-11-15, R6-F2).
    const central = readExtraBlock(entry.extra ?? NO_EXTRA, { limits });
    const encoding = nameEncodingProblem(entry);
    const blocks = extraBlockProblems(entry, central, 'directory record', limits);
    if (encoding) problems.push({ code: 'ZIP-PATH', kind: ENCODING_KIND, detail: encoding, path: entry.name });
    for (const block of blocks) problems.push({ ...block, path: entry.name });
    if (encoding || blocks.some((block) => block.kind === UNICODE_PATH_KIND)) continue;
    const named = checkEntryName(entry.name.replace(/\/$/, '') || entry.name, { folder: entry.isDirectory });
    if (!named.ok) {
      problems.push({ code: named.code, kind: named.kind, detail: named.detail, path: entry.name });
      continue;
    }

    if (entry.flags & 0x1) {
      problems.push({ code: 'ZIP-SPECIAL-ENTRY', kind: 'an encrypted entry', detail: `entry "${entry.name}" is encrypted`, path: entry.name });
      continue;
    }
    // A type as every extractor reads one (R5-F1; ADR-0271, amended). A mode of 0 was never filled in, which is
    // ordinary for many writers.
    const special = specialTypeProblem(entry, central.fields, 'directory record');
    if (special) {
      problems.push({ code: 'ZIP-SPECIAL-ENTRY', kind: 'an entry that is not a regular file', detail: special, path: entry.name });
      continue;
    }
    // A file to some extractors and a folder to others (R6-F5): one more refusal, so it is still judged as a file below.
    const folder = folderTypeProblem(entry, central.fields, 'directory record');
    if (folder) problems.push({ code: 'ZIP-SPECIAL-ENTRY', kind: FOLDER_TYPE_KIND, detail: folder, path: entry.name });
    if (entry.method !== 0 && entry.method !== 8) {
      problems.push({ code: 'ZIP-READ', kind: 'an entry compressed by a method this reader does not read', detail: `entry "${entry.name}" uses compression method ${entry.method}; only store and deflate are supported`, path: entry.name });
      continue;
    }

    if (entry.isDirectory) {
      directories.add(entry.name.replace(/\/$/, ''));
      // A folder has no content, so bytes its entry carries are named, counted and scanned by nothing here, as those no record names
      // are (the phase-2 review of the collection, 2026-12-26, F17). A writer may deflate the nothing: two bytes, five unpacked.
      if (entry.uncompressedSize > 0 || entry.compressedSize > (entry.method === 8 ? 5 : 0)) {
        problems.push({ code: 'ZIP-SPECIAL-ENTRY', kind: 'a folder entry that carries bytes', detail: `folder entry "${entry.name}" carries ${Math.max(entry.uncompressedSize, entry.compressedSize)} bytes, where a folder has no content`, path: entry.name });
      }
      continue;
    }

    files.add(entry.name);

    const count = (seen.get(entry.name) ?? 0) + 1;
    seen.set(entry.name, count);
    if (count === 2) {
      problems.push({ code: 'ZIP-DUPLICATE', detail: `"${entry.name}" appears more than once; which one a reader gets is the extractor's choice, not the author's`, path: entry.name });
    }

    // Case collision. Two entries differing only in case are one file on Windows and
    // macOS and two on Linux, so the package means different things on different
    // machines - and the one that wins is whichever was extracted last. The same holds
    // for two Unicode forms of one name (an accent composed or decomposed), which macOS
    // folds and Linux and Windows do not, and for a name spelled with a default-ignorable
    // code point (`BRI` + U+200C + `EF.md` beside `BRIEF.md`, the second extracted onto the
    // reviewed one on HFS+; U+200B there, in a Linux folder that folds case), and for two
    // compatibility forms of one name (`BRIEF` + U+2024 + `md`, a one dot leader for the dot, beside
    // `BRIEF.md`, one file on a ZFS dataset that normalizes by NFKC; the phase-2 review of the remote
    // route, round 3, 2026-11-13, R3-F1), so the key is pathKey, not the spelling.
    const key = pathKey(entry.name);
    const first = folded.get(key);
    if (first === undefined) folded.set(key, entry.name);
    else if (first !== entry.name) {
      problems.push({
        code: 'ZIP-CASE-COLLISION',
        detail: `"${entry.name}" and "${first}" differ only in case or Unicode form, a compatibility form such as a fullwidth letter among them, or by a default-ignorable code point (a Linux folder that folds case ignores each, HFS+ sixteen of them, and a ZFS dataset that normalizes by NFKC folds compatibility forms); on a filesystem that folds them one silently overwrites the other`,
        path: entry.name,
      });
    }

    if (entry.uncompressedSize > limits.maxEntryBytes) {
      problems.push({ code: 'ZIP-SIZE-LIMIT', kind: 'an entry over the size limit', detail: `"${entry.name}" declares ${entry.uncompressedSize} bytes, over the ${limits.maxEntryBytes} per-entry limit`, path: entry.name });
    }
    totalBytes += entry.uncompressedSize;

    if (entry.uncompressedSize >= limits.ratioFloorBytes && entry.compressedSize > 0) {
      const ratio = entry.uncompressedSize / entry.compressedSize;
      if (ratio > limits.maxRatio) {
        problems.push({
          code: 'ZIP-RATIO-LIMIT',
          detail: `"${entry.name}" expands ${Math.round(ratio)}:1 (${entry.compressedSize} to ${entry.uncompressedSize} bytes), over the ${limits.maxRatio}:1 limit`,
          path: entry.name,
        });
      }
    }
  }

  // A name admitted that an extractor writes over another entry's (`unzipReadings`; the review from six points of view,
  // 2026-12-24, F-18). Compared with the names the package holds, not with what is written for them: that unzip writes
  // many Cyrillic letters as one, and a project may hold two files it cannot tell apart.
  for (const file of files) {
    for (const { as, by } of namesWritten(file)) {
      const over = folded.get(pathKey(as));
      if (over === undefined || over === file) continue;
      problems.push({
        code: 'ZIP-CASE-COLLISION',
        kind: 'a name written over another entry',
        detail: `"${file}" is written as "${as}" by ${by} built without Unicode support, as Git for Windows' is, over "${over}", which this package holds too`,
        path: file,
      });
    }
  }

  // An archive may not use one path as both a regular file and the directory
  // containing another entry. Otherwise materialization order decides whether mkdir
  // or writeFileSync throws, turning a readable contradictory package into BLOCKED.
  // One path by pathKey, for the reason above: `docs/a` and `docs/A/child.md` are two
  // paths on Linux and a file-folder contradiction on Windows (audit F03). A file's folders
  // are found by `filesBelowFiles`, which folds each name once (F3 of the phase-2 review of
  // the remote route, 2026-11-10).
  const directoryKeys = new Map();   // pathKey -> first exact directory name
  for (const directory of directories) {
    if (!directoryKeys.has(pathKey(directory))) directoryKeys.set(pathKey(directory), directory);
  }
  const below = new Map();           // a file -> [{ parent, prefix }], shallowest first
  for (const { file, parent, prefix } of filesBelowFiles(files)) {
    if (!below.has(file)) below.set(file, []);
    below.get(file).push({ parent, prefix });
  }
  for (const file of files) {
    const directory = directoryKeys.get(pathKey(file));
    if (directory !== undefined) {
      problems.push({
        code: 'ZIP-PATH-COLLISION',
        kind: 'a file declared as a folder too',
        detail: `file "${file}" is also declared as a directory${directory === file ? '' : `, spelled "${directory}/"`}`,
        path: file,
      });
    }
    for (const { parent, prefix } of below.get(file) ?? []) {
      problems.push({
        code: 'ZIP-PATH-COLLISION',
        kind: 'a file below another file',
        detail: `file "${parent}" is also a directory prefix of "${file}"${parent === prefix ? '' : `, spelled "${prefix}"`}`,
        path: file,
      });
    }
  }

  if (totalBytes > limits.maxTotalBytes) {
    problems.push({ code: 'ZIP-SIZE-LIMIT', kind: 'the package over the size limit', detail: `the package declares ${totalBytes} uncompressed bytes, over the ${limits.maxTotalBytes} limit` });
  }

  return { problems, totalBytes };
}

// ---------------------------------------------------------------- local headers

/** General-purpose flags a local header must share with the directory, and what each means. */
const AGREED_FLAGS = Object.freeze([[0x1, 'encryption'], [0x800, 'the UTF-8 name flag']]);
/** Bit 3: the CRC-32 and sizes follow the body in a data descriptor, and the local fields are zero. */
const DATA_DESCRIPTOR = 0x8;
const hex = (n) => `0x${n.toString(16).padStart(8, '0')}`;

/**
 * Judge each entry's local header against its directory record, still before one byte is
 * inflated. Returns problems in `inspectEntries`'s shape. Only what an extractor reads from
 * a local header must agree: a version or a timestamp that differ change nothing an extractor
 * writes, so comparing every field would refuse archives ordinary tools read. An extra field is
 * no longer among them: a Unicode Path field (0x7075) in the local header names the file
 * libarchive's tar writes, so one naming another file than the entry is refused here, as one in
 * the directory record is (`unicodePathProblem`; the phase-2 review of the remote route, round 4,
 * 2026-11-13, R4-F1; ADR-0271), and an xl field (0x6c78) there gives the type libarchive writes, so one giving a link's
 * or a device's is refused too (`specialTypeProblem`; round 5, 2026-11-14, R5-F1; ADR-0271, amended). With bit 3 set
 * the writer did not know the CRC-32 and sizes when it wrote the
 * local header, so those fields are not compared; the data descriptor holding them is not
 * read (ADR-0200). A body that, at the directory's compressed size, would run past the end
 * of the file is named as that before anything is compared: the directory's own size is then
 * the fault, and the local header's disagreeing with it only follows from it (#318). A local
 * header that gives its sizes as ZIP64 (0xFFFFFFFF, the values in an extra field) with bit 3
 * clear is refused as ZIP64, as the directory's are, and not compared: this reader does not
 * implement ZIP64, and the two headers may well agree.
 */
export function inspectLocalHeaders(buf, entries, { limits = ZIP_LIMITS } = {}) {
  const problems = [];
  // Each local header's extra block is walked once, however many directory records name the header, and its names are
  // decoded once (`unicodePathProblem`): 500 records naming one header of 64 Unicode Path fields of 1,000 characters
  // each decoded 32,000 names, 0.45 s of CPU, and held 32 MB of them (found 2026-11-26 while fixing the phase-2 review of
  // the remote route, round 6, R6-F1; ADR-0271, amended). And a local header's own name, where it is not its record's, is
  // quoted once and in part (`quotedBytes`): each record naming one header whose name of 65,535 bytes was not its own held
  // that name whole as JSON, about 0.8 MB a record, and 400 ran a 200 MB heap out (round 7, 2026-11-27, R7-F3, its
  // verifier's run).
  const walked = new Map();   // a local header's offset -> its extra block, walked
  const localNames = new Map();   // a local header's offset -> its name, as a refusal quotes it
  for (const entry of entries) {
    const at = entry.localOffset;
    if (at + 30 > buf.length || buf.readUInt32LE(at) !== SIG_LOCAL) {
      problems.push({ code: 'ZIP-READ', kind: 'an entry with no local header', detail: `entry "${entry.name}" has no local header where the directory says it does`, path: entry.name });
      continue;
    }
    const nameEnd = at + 30 + buf.readUInt16LE(at + 26);
    const start = nameEnd + buf.readUInt16LE(at + 28);
    if (start > buf.length) {
      problems.push({ code: 'ZIP-READ', kind: 'a local header past the end of the file', detail: `entry "${entry.name}" has a local header that runs past the end of the file`, path: entry.name });
      continue;
    }
    if (start + entry.compressedSize > buf.length) {
      problems.push({ code: 'ZIP-READ', kind: 'an entry that runs past the end of the file', detail: `entry "${entry.name}" runs past the end of the file`, path: entry.name });
      continue;
    }
    const flags = buf.readUInt16LE(at + 6);
    // The local header's extra block, read as the directory record's is: a Unicode Path field there names the file
    // libarchive's tar writes, and an xl field the type it writes (ADR-0271, amended). Each refusal is made only where the
    // directory record's block did not already draw the same - of one kind, naming the same files - so an entry draws
    // one problem for each thing its two blocks say; and a block over the limit ends nothing, so the header is still
    // compared below - a local name of project/.git/config behind 65 empty records was named nowhere (the phase-2 review
    // of the remote route, round 6, 2026-11-15, R6-F2).
    if (!walked.has(at)) walked.set(at, readExtraBlock(buf.subarray(nameEnd, start), { limits }));
    const local = walked.get(at);
    const central = readExtraBlock(entry.extra ?? NO_EXTRA, { limits });
    const own = extraBlockProblems(entry, local, 'local header', limits);
    const drawn = own.length ? extraBlockProblems(entry, central, 'directory record', limits) : [];
    const blocks = own.filter((block) => !drawn.some((other) => sameRefusal(block, other)));
    for (const block of blocks) problems.push({ ...block, path: entry.name });
    if (blocks.some((block) => block.kind === UNICODE_PATH_KIND)) continue;
    const special = specialTypeProblem(entry, local.fields, 'local header');
    if (special && !specialTypeProblem(entry, central.fields, 'directory record')) {
      problems.push({ code: 'ZIP-SPECIAL-ENTRY', kind: 'an entry that is not a regular file', detail: special, path: entry.name });
      continue;
    }
    const folder = folderTypeProblem(entry, local.fields, 'local header', { localSystem: buf[at + 5] });
    if (folder && !folderTypeProblem(entry, central.fields, 'directory record')) {
      problems.push({ code: 'ZIP-SPECIAL-ENTRY', kind: FOLDER_TYPE_KIND, detail: folder, path: entry.name });
    }
    if (!(flags & DATA_DESCRIPTOR) && (buf.readUInt32LE(at + 18) === U32_MAX || buf.readUInt32LE(at + 22) === U32_MAX)) {
      problems.push({ code: 'ZIP-READ', kind: 'an entry with ZIP64 sizes in its local header', detail: `entry "${entry.name}" uses ZIP64 size fields in its local header, which this reader does not implement`, path: entry.name });
      continue;
    }
    const differs = [];
    const localName = buf.subarray(at + 30, nameEnd);
    if (!localName.equals(entry.nameBytes)) {
      if (!localNames.has(at)) localNames.set(at, quotedBytes(localName));
      differs.push(`the name (${localNames.get(at)} there)`);
    }
    const method = buf.readUInt16LE(at + 8);
    if (method !== entry.method) differs.push(`the compression method (${method} there, ${entry.method} in the directory)`);
    for (const [bit, what] of AGREED_FLAGS) {
      if ((flags & bit) !== (entry.flags & bit)) differs.push(what);
    }
    if (!(flags & DATA_DESCRIPTOR)) {
      const crc = buf.readUInt32LE(at + 14);
      const compressed = buf.readUInt32LE(at + 18);
      const uncompressed = buf.readUInt32LE(at + 22);
      if (crc !== entry.crc32) differs.push(`the CRC-32 (${hex(crc)} there, ${hex(entry.crc32)} in the directory)`);
      if (compressed !== entry.compressedSize) differs.push(`the compressed size (${compressed} there, ${entry.compressedSize} in the directory)`);
      if (uncompressed !== entry.uncompressedSize) differs.push(`the uncompressed size (${uncompressed} there, ${entry.uncompressedSize} in the directory)`);
    }
    if (differs.length) {
      problems.push({
        code: 'ZIP-READ',
        kind: 'a local header that disagrees with the central directory',
        detail: `entry "${entry.name}": its local header disagrees with the central directory on ${differs.join(', ')} - an extractor that reads the local header gets another entry than the one listed`,
        path: entry.name,
      });
    }
  }
  return problems;
}

/** The bytes a data descriptor holds (APPNOTE 4.3.9): with its signature or without, its sizes in 4 bytes or, as ZIP64, 8. */
const DESCRIPTOR_LENGTHS = new Set([12, 16, 20, 24]);
const DESCRIPTOR_SIGNATURE = Buffer.from([0x50, 0x4b, 0x07, 0x08]);

/**
 * The first byte of the archive that no directory record accounts for, as one problem, or none: the entries, by where
 * their local headers begin, must fill the file from its first byte to the directory at `offset`, each beginning where
 * the one before it ends, its data descriptor with it where bit 3 says one follows. The reader asked only that each
 * record's own header and body be there, so a local header no record names - in front of the first entry, or between
 * two - was seen by no check, and an extractor that reads an archive front to back writes it as it writes any other:
 * libarchive's tar from a pipe, Java's ZipInputStream, Perl's IO::Uncompress::Unzip, which listed one first of an
 * approved package that validated with building authorized (the review from six points of view, 2026-12-24, F-44, and a
 * run in Perl 5.40; ADR-0289, amended). Such a reader ends a stored body whose size its header leaves to a descriptor at
 * the first signature of one, so a body so stored may hold none; and it ends a deflated body where the deflated data
 * end, which `readEntry` holds to the size.
 */
function inspectLayout(buf, entries, offset) {
  const unread = (entry, detail) => [{ code: 'ZIP-READ', kind: 'an archive its entries do not fill', detail: `${detail}: an extractor that reads the archive front to back, as libarchive's tar does from a pipe, would read other entries there than the directory lists`, path: entry?.name }];
  const inOrder = [...entries].sort((a, b) => a.localOffset - b.localOffset);
  let end = 0;
  let deferred = false;
  for (const entry of [...inOrder, null]) {
    const at = entry === null ? offset : entry.localOffset;
    const gap = at - end;
    if (deferred ? !DESCRIPTOR_LENGTHS.has(gap) : gap !== 0) {
      return unread(entry, `${entry === null ? 'the central directory' : `entry "${entry.name}"`} begins at byte ${at}, and what is listed before it ends at byte ${end}${deferred ? ', where a data descriptor of 12, 16, 20 or 24 bytes follows' : ''}`);
    }
    if (entry === null) break;
    const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
    end = start + entry.compressedSize;
    deferred = (buf.readUInt16LE(at + 6) & DATA_DESCRIPTOR) !== 0;
    if (deferred && entry.method === 0 && buf.subarray(start, end).includes(DESCRIPTOR_SIGNATURE)) {
      return unread(entry, `entry "${entry.name}" is stored with its size left to a data descriptor, and its body holds a descriptor's signature`);
    }
  }
  return [];
}

// ---------------------------------------------------------------- reading a body

// `zlib.crc32` is native, but Node added it in 22.2.0, and the kit's commands still start on any
// Node 22 (`checkNode`; doctor fails one below 22.22.1 since ADR-0230, and stops nothing): on
// 22.0 and 22.1 every read would throw. So the reader carries the table form too, used only
// where zlib has none (ADR-0200). It is not the writer's (`archive.mjs`): the module header
// keeps the two files apart.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** The CRC-32 of `body`: zlib's where this Node has it, looked up per call, else the same sum from the table. */
function crc32Of(body) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(body);
  let c = 0xffffffff;
  for (let i = 0; i < body.length; i += 1) c = CRC_TABLE[(c ^ body[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Inflate (or copy) one entry. Never called before `inspectEntries` and `inspectLocalHeaders` have passed. */
export function readEntry(buf, entry, { limits = ZIP_LIMITS } = {}) {
  const at = entry.localOffset;
  if (at + 30 > buf.length || buf.readUInt32LE(at) !== SIG_LOCAL) {
    fail('ZIP-READ', `entry "${entry.name}" has no local header where the directory says it does`, entry.name);
  }
  const nameLength = buf.readUInt16LE(at + 26);
  const extraLength = buf.readUInt16LE(at + 28);
  const start = at + 30 + nameLength + extraLength;
  const end = start + entry.compressedSize;
  if (end > buf.length) fail('ZIP-READ', `entry "${entry.name}" runs past the end of the file`, entry.name);

  const raw = buf.subarray(start, end);
  // The ceiling is zlib's to enforce. A central-directory size is written by whoever
  // wrote the archive, so comparing against it after the fact proves nothing about a
  // hostile package; `maxOutputLength` stops the expansion mid-flight instead.
  const ceiling = Math.min(limits.maxEntryBytes, Math.max(entry.uncompressedSize, 1)) + 1;
  let body;
  if (entry.method === 0) {
    body = Buffer.from(raw);
  } else {
    let read;
    try {
      const { buffer, engine } = zlib.inflateRawSync(raw, { maxOutputLength: ceiling, info: true });
      body = buffer;
      read = engine.bytesWritten;
    } catch (err) {
      fail('ZIP-READ', `entry "${entry.name}" could not be decompressed: ${err.message}`, entry.name);
    }
    // Bytes behind the deflated data, inside the size, are bytes no record names (`inspectLayout`).
    if (read !== raw.length) {
      fail('ZIP-READ', `entry "${entry.name}" ends after ${read} of the ${raw.length} compressed bytes the directory gives it`, entry.name);
    }
  }
  if (body.length !== entry.uncompressedSize) {
    fail('ZIP-READ', `entry "${entry.name}" inflated to ${body.length} bytes, but the directory declares ${entry.uncompressedSize}`, entry.name);
  }
  const crc = crc32Of(body);
  if (crc !== entry.crc32) {
    fail('ZIP-READ', `entry "${entry.name}" does not match its CRC-32: the directory declares ${hex(entry.crc32)}, its bytes give ${hex(crc)}`, entry.name);
  }
  return body;
}

/**
 * `openZip(buffer)` -> `{ entries, problems, read(name) }`.
 *
 * `problems` being non-empty means the container is unsafe and `read` must not be called.
 * The two are returned together rather than thrown so a validator can report every
 * structural fault in one pass instead of one per run.
 */
export function openZip(buf, { limits = ZIP_LIMITS } = {}) {
  const directory = readCentralDirectory(buf, { limits });
  const { entries } = directory;
  const inspected = inspectEntries(entries, { limits });
  const local = inspectLocalHeaders(buf, entries, { limits });
  const problems = [...directory.problems, ...inspected.problems, ...local];
  // Asked once each entry has a local header that agrees with its record: one that has none is named above.
  if (local.length === 0) problems.push(...inspectLayout(buf, entries, directory.offset));
  const { totalBytes } = inspected;
  const files = entries.filter((e) => !e.isDirectory);
  // By `nameKey`, so a long name's text is never what the map hashes (R7-F2, above), and a name found by its key is
  // checked to be the name asked for.
  const byName = new Map(files.map((e) => [nameKey(e.name, limits.maxNameLength), e]));
  const find = (name) => {
    const entry = byName.get(nameKey(name, limits.maxNameLength));
    return entry !== undefined && entry.name === String(name) ? entry : undefined;
  };
  return {
    entries: files,
    names: files.map((e) => e.name),
    // Directory entries carry no payload, but a name can still mean something by being a
    // folder: the gate asks `exists(research/GATE_OFF)`, which a folder answers (audit F03).
    directories: entries.filter((e) => e.isDirectory).map((e) => e.name),
    problems,
    totalBytes,
    has: (name) => find(name) !== undefined,
    read(name) {
      const entry = find(name);
      if (!entry) fail('ZIP-READ', `entry "${name}" is not in this archive`, name);
      return readEntry(buf, entry, { limits });
    },
  };
}
