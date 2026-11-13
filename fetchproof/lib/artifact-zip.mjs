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
// and per-entry compression ratio. A zip bomb is refused by reading its table of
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

import zlib from 'node:zlib';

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
});

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;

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
 * and is never part of a report.
 */
export function checkEntryName(name) {
  if (typeof name !== 'string' || name.length === 0) {
    return { ok: false, code: 'ZIP-PATH', kind: 'an empty name', detail: 'an entry has an empty name' };
  }
  if (name.length > ZIP_LIMITS.maxNameLength) {
    return { ok: false, code: 'ZIP-PATH', kind: 'a name over the length limit', detail: `entry name is ${name.length} characters, over the ${ZIP_LIMITS.maxNameLength} limit` };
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
  for (const segment of segments) {
    if (/[. ]$/.test(segment)) {
      return { ok: false, code: 'ZIP-PATH', kind: 'a segment ending in a dot or a space', detail: `entry "${name}" has a segment ending in a dot or a space, which Windows drops: "${segment}" is "${segment.replace(/[. ]+$/, '')}" there` };
    }
    if (DEVICE_NAME.test(segment)) {
      return { ok: false, code: 'ZIP-PATH', kind: 'a name of a Windows device', detail: `entry "${name}" is named for a Windows device ("${segment}"), which a write there reaches instead of a file` };
    }
    if (SHORT_NAME.test(segment)) {
      return { ok: false, code: 'ZIP-PATH', kind: 'a name shaped like a Windows short name', detail: `entry "${name}" is shaped like a Windows short name ("${segment}"), which on a volume that makes them opens the file already holding that short name` };
    }
  }
  return { ok: true };
}

/** CON, PRN, AUX, NUL, COM0-9 and LPT0-9 (and COM/LPT with a superscript 1-3), with any extension. */
const DEVICE_NAME = /^(?:con|prn|aux|nul|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])(?: *\..*)?$/i;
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
 */
export function pathKey(name) {
  const text = String(name).replace(DEFAULT_IGNORABLE_ANYWHERE, '');
  const compatible = text.normalize('NFKC');
  if (slashCount(compatible) === slashCount(text)) return casedKey(compatible);
  return text.split('/').map((segment) => casedKey(segment.normalize('NFKC')).split('/').join(FULLWIDTH_SOLIDUS)).join('/');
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
 * phase-2 review of the remote route, 2026-11-10, F3).
 */
export function forbiddenSegment(name) {
  for (const key of pathKey(name).split('/')) {
    const hit = FORBIDDEN_SEGMENT_BY_KEY.get(key);
    if (hit !== undefined) return hit;
  }
  return null;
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
  const found = new Map();
  for (const name of names) {
    const key = pathKey(name);
    if (found.has(key)) continue;
    if (key === GIT_DIRECTORY.head || key === GIT_DIRECTORY.commondir) {
      if (isFile(name)) found.set(key, name);
    } else if (key === GIT_DIRECTORY.objects || key === GIT_DIRECTORY.refs) {
      found.set(key, name);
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
 */
export function gitDirectories(files, directories = []) {
  const folders = new Map();   // '' for the root, else `/` and the folder's key -> { folder, children: Map(name -> { path, file }) }
  for (const name of files) {
    const text = String(name);
    const slash = text.lastIndexOf('/');
    const last = text.slice(slash + 1);
    if (pathKey(last) !== GIT_DIRECTORY.head) continue;
    const folder = slash === -1 ? '' : text.slice(0, slash);
    const key = slash === -1 ? '' : `/${pathKey(folder)}`;
    if (!folders.has(key)) folders.set(key, { folder, children: new Map() });
    folders.get(key).children.set(last, { path: text, file: true });
  }
  if (folders.size === 0) return [];
  // The folders' keys as a tree of their segments' keys, which each name walks down along its own key,
  // folded once: a name meets every folder holding a HEAD that it is below, at a cost linear in the
  // name however many it passes. Each folder scanning the names below it met every name below a
  // chain of nested HEADs once per HEAD (found 2026-11-10 while fixing F3 of the phase-2 review of
  // the remote route, below).
  const tree = { below: new Map(), holder: null };
  for (const [key, holder] of folders) {
    let node = tree;
    for (const segment of key === '' ? [] : key.slice(1).split('/')) {
      if (!node.below.has(segment)) node.below.set(segment, { below: new Map(), holder: null });
      node = node.below.get(segment);
    }
    node.holder = holder;
  }
  const beside = new Set([GIT_DIRECTORY.objects, GIT_DIRECTORY.refs, GIT_DIRECTORY.commondir]);
  const walk = (name, file) => {
    const segments = name.split('/');
    const keys = pathKey(name).split('/');
    let end = -1;   // where segment `depth` of the name ends: the path up to it is one slice
    let node = tree;
    for (let depth = 0; node !== undefined && depth < segments.length; depth += 1) {
      end += segments[depth].length + 1;
      if (node.holder !== null && beside.has(keys[depth])) {
        const isFile = file && depth === segments.length - 1;
        const seen = node.holder.children.get(segments[depth]);
        if (seen === undefined) node.holder.children.set(segments[depth], { path: name.slice(0, end), file: isFile });
        else if (isFile) seen.file = true;
      }
      node = node.below.get(keys[depth]);
    }
  };
  for (const name of files) walk(String(name), true);
  for (const name of directories) {
    const text = String(name);
    walk(text.endsWith('/') ? text.slice(0, -1) : text, false);
  }
  const out = [];
  for (const { folder, children } of folders.values()) {
    const names = gitDirectoryNames(children.keys(), (name) => children.get(name).file);
    if (names) out.push({ folder, names, paths: names.map((name) => children.get(name).path) });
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

/**
 * Parse the central directory into entry descriptors. Reads metadata only.
 */
export function readCentralDirectory(buf, { limits = ZIP_LIMITS } = {}) {
  const eocd = findEocd(buf);
  const totalEntries = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);

  if (totalEntries === U16_MAX || cdSize === U32_MAX || cdOffset === U32_MAX) {
    fail('ZIP-READ', 'this archive uses ZIP64, which this reader does not implement - refusing rather than reading it wrongly');
  }
  if (totalEntries > limits.maxEntries) {
    fail('ZIP-SIZE-LIMIT', `archive declares ${totalEntries} entries, over the ${limits.maxEntries} limit`);
  }
  if (cdOffset + cdSize > buf.length) {
    fail('ZIP-READ', 'the central directory extends past the end of the file');
  }

  const entries = [];
  let at = cdOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== SIG_CENTRAL) {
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
    if (nameEnd > buf.length) fail('ZIP-READ', `central directory entry ${i + 1} names past the end of the file`);
    const name = buf.toString('utf8', at + 46, nameEnd);

    if (compressedSize === U32_MAX || uncompressedSize === U32_MAX) {
      fail('ZIP-READ', `entry "${name}" uses ZIP64 size fields, which this reader does not implement`);
    }

    entries.push({
      name,
      // The stored bytes, not the decoded name: two different invalid sequences decode to
      // the same replacement character, and an extractor writes the bytes.
      nameBytes: buf.subarray(at + 46, nameEnd),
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
      // The high byte of versionMadeBy is the source filesystem; 3 is Unix, and only a
      // Unix-made entry carries a mode worth reading. A symlink stores its target as the
      // entry body, so an extractor that treats it as a regular file writes the target
      // string to a file - and one that honours it writes a link pointing anywhere.
      unixMode: (versionMadeBy >> 8) === 3 ? (externalAttributes >>> 16) & 0xffff : null,
    });
    at = nameEnd + extraLength + commentLength;
  }
  return { entries, totalEntries };
}

// ---------------------------------------------------------------- structural refusal

const S_IFMT = 0o170000;
const S_IFREG = 0o100000;
const S_IFDIR = 0o040000;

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
    const named = checkEntryName(entry.name.replace(/\/$/, '') || entry.name);
    if (!named.ok) {
      problems.push({ code: named.code, kind: named.kind, detail: named.detail, path: entry.name });
      continue;
    }

    if (entry.flags & 0x1) {
      problems.push({ code: 'ZIP-SPECIAL-ENTRY', kind: 'an encrypted entry', detail: `entry "${entry.name}" is encrypted`, path: entry.name });
      continue;
    }
    if (entry.unixMode !== null) {
      const type = entry.unixMode & S_IFMT;
      // 0 means the mode field was never filled in, which is ordinary for many writers.
      if (type !== 0 && type !== S_IFREG && type !== S_IFDIR) {
        problems.push({
          code: 'ZIP-SPECIAL-ENTRY',
          kind: 'an entry that is not a regular file',
          detail: `entry "${entry.name}" is not a regular file (unix mode 0o${type.toString(8)}) - symlinks and device nodes have no place in a research artifact`,
          path: entry.name,
        });
        continue;
      }
    }
    if (entry.method !== 0 && entry.method !== 8) {
      problems.push({ code: 'ZIP-READ', kind: 'an entry compressed by a method this reader does not read', detail: `entry "${entry.name}" uses compression method ${entry.method}; only store and deflate are supported`, path: entry.name });
      continue;
    }

    if (entry.isDirectory) {
      directories.add(entry.name.replace(/\/$/, ''));
      continue;   // carries no payload and declares no size worth counting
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
 * a local header must agree: a version, a timestamp or an extra field that differ change
 * nothing an extractor writes, so comparing every field would refuse archives ordinary
 * tools read. With bit 3 set the writer did not know the CRC-32 and sizes when it wrote the
 * local header, so those fields are not compared; the data descriptor holding them is not
 * read (ADR-0200). A body that, at the directory's compressed size, would run past the end
 * of the file is named as that before anything is compared: the directory's own size is then
 * the fault, and the local header's disagreeing with it only follows from it (#318). A local
 * header that gives its sizes as ZIP64 (0xFFFFFFFF, the values in an extra field) with bit 3
 * clear is refused as ZIP64, as the directory's are, and not compared: this reader does not
 * implement ZIP64, and the two headers may well agree.
 */
export function inspectLocalHeaders(buf, entries) {
  const problems = [];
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
    if (!(flags & DATA_DESCRIPTOR) && (buf.readUInt32LE(at + 18) === U32_MAX || buf.readUInt32LE(at + 22) === U32_MAX)) {
      problems.push({ code: 'ZIP-READ', kind: 'an entry with ZIP64 sizes in its local header', detail: `entry "${entry.name}" uses ZIP64 size fields in its local header, which this reader does not implement`, path: entry.name });
      continue;
    }
    const differs = [];
    const localName = buf.subarray(at + 30, nameEnd);
    if (!localName.equals(entry.nameBytes)) differs.push(`the name (${JSON.stringify(localName.toString('utf8'))} there)`);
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
    try {
      body = zlib.inflateRawSync(raw, { maxOutputLength: ceiling });
    } catch (err) {
      fail('ZIP-READ', `entry "${entry.name}" could not be decompressed: ${err.message}`, entry.name);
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
  const { entries } = readCentralDirectory(buf, { limits });
  const inspected = inspectEntries(entries, { limits });
  const problems = [...inspected.problems, ...inspectLocalHeaders(buf, entries)];
  const { totalBytes } = inspected;
  const files = entries.filter((e) => !e.isDirectory);
  const byName = new Map(files.map((e) => [e.name, e]));
  return {
    entries: files,
    names: files.map((e) => e.name),
    // Directory entries carry no payload, but a name can still mean something by being a
    // folder: the gate asks `exists(research/GATE_OFF)`, which a folder answers (audit F03).
    directories: entries.filter((e) => e.isDirectory).map((e) => e.name),
    problems,
    totalBytes,
    has: (name) => byName.has(name),
    read(name) {
      const entry = byName.get(name);
      if (!entry) fail('ZIP-READ', `entry "${name}" is not in this archive`, name);
      return readEntry(buf, entry, { limits });
    },
  };
}
