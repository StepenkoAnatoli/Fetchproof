// artifact-validator.mjs - is this package internally valid, and does it authorize a build?
//
// THOSE ARE TWO QUESTIONS AND THIS MODULE KEEPS THEM APART.
//
// `status: 'PASS'` means the container is safe, the manifest matches its digest, every
// declared file is present with the bytes it claims, and the provenance chain verifies.
// It says NOTHING about whether anybody may start building. That is `buildAuthorized`,
// and a caller must read it separately - which is why the two are sibling fields rather
// than one verdict. A collected corpus that is perfectly valid still forbids building,
// and the most likely misuse of this format is an agent reading PASS and starting work.
//
// WHAT THIS MODULE MAY NOT DO, and each of these is enforced by construction rather than
// by intention:
//
//   - no network: nothing here imports a transport, and the only I/O is on the file the
//     caller named plus a temp directory this module creates
//   - no credentials: `process.env` is never read; a caller that holds a key hands it in, for one
//     comparison (`credentialsIn`)
//   - no execution: the ZIP is parsed as data; nothing from it is imported or spawned
//   - no shell
//   - no write outside a private `fs.mkdtemp` directory, removed in a `finally`
//   - the source artifact is opened read-only and never modified
//
// The one thing it does write is a materialised copy of `project/`, because the ledger
// and handoff checks are the kit's existing code and they read a project from disk.
// Rewriting them to read from buffers would mean two implementations of provenance
// verification, and the second one would be the one nobody tested against a real corpus.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256, tempBase, looksBinary, holdsWithin, removeTree, HEADERS, PATHS } from './core.mjs';
import { openZip, pathKey, nameKey, foldBound, forbiddenSegment, gitDirectories, namesWritten, ZipError, ZIP_LIMITS, ENCODING_KIND } from './artifact-zip.mjs';
import { recoveryClaimPrefix } from './provenance.mjs';
import { parseJsonNoDuplicates } from './release/json.mjs';
import { validateJsonSchema } from './release/schema.mjs';
import { readCorpus, parseTable, parseCapture, rawPath, ledgerOf } from './corpus.mjs';
import { verifyHandoff } from './handoff.mjs';
import { derivePortableState } from './artifact-state.mjs';
import { EVIDENCE_POLICY_CHECKS } from './preflight.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const KIT_ROOT = path.resolve(here, '..');

export const MANIFEST_PATH = 'manifest.json';
export const MANIFEST_DIGEST_PATH = 'manifest.sha256';
export const README_PATH = 'README-FIRST.md';
const LEDGER_PATH = 'project/research/raw/.fetches.jsonl';

/** The major version this validator implements. A different major is UNSUPPORTED, not invalid. */
export const SUPPORTED_FORMAT_MAJOR = 2;
// 1.x packages stay readable (ADR-0107): 2.0.0 only renamed HUMAN_REVIEW_REQUIRED and retired
// the `human` reviewer, so a package made before is still a package this kit produced.
export const OLDEST_FORMAT_MAJOR = 1;

/**
 * What a package holds, one list for the side that writes it and the side that reads it (the review from six points of
 * view, 2026-12-24, F-43; ADR-0301): the files the producer `makes`, and of the project the `files` by name and the
 * `folders` whole, but for what is left out of them everywhere - `machineLocal` state and overrides, a recovery claim
 * beside the collector's lock, by its `prefixes`, its writer's nonce after it (ADR-0226), and credential files by name
 * (`credential`). The producer collects by it, and the validator refuses a declared file outside it: it had asked only
 * that each file be declared, and the manifest is the package author's, so `project/.claude/settings.json`, which can
 * name a command for an agent's host to run, and `project/CLAUDE.md` travelled in an approved package that authorized
 * building. No producer since the format began has written a file outside it.
 */
export const PACKAGE_HOLDS = Object.freeze({
  makes: Object.freeze([README_PATH, MANIFEST_PATH, MANIFEST_DIGEST_PATH, 'reports/collection-summary.md', 'reports/problems.json', 'schemas/artifact-manifest.schema.json']),
  files: Object.freeze(['AGENTS.md', 'START_HERE.md', '.gitattributes', '.gitignore']),
  folders: Object.freeze(['research', 'docs']),
  machineLocal: Object.freeze([PATHS.usage, PATHS.diagnostics, PATHS.failures, PATHS.lock, PATHS.overrides, PATHS.gateOff]),
  prefixes: Object.freeze([recoveryClaimPrefix(PATHS.lock)]),
  credential: /(^|\/)\.env(\..*)?(\/|$)|\.pem$|\.key$/i,
});

/** Files a package must never carry, as ZIP paths: `PACKAGE_HOLDS.machineLocal`. */
const FORBIDDEN_PAYLOAD = Object.freeze(PACKAGE_HOLDS.machineLocal.map((rel) => `project/${rel}`));

/** Whether `name` is a file a package holds, spelled as the producer spells it. */
function isPackageFile(name) {
  return PACKAGE_HOLDS.makes.includes(name) || PACKAGE_HOLDS.files.some((file) => name === `project/${file}`)
    || PACKAGE_HOLDS.folders.some((folder) => name.startsWith(`project/${folder}/`));
}

/**
 * The remedy of the refusal of a name past ASCII not flagged as UTF-8 (`ENCODING_KIND`). Windows' own writers zip such a
 * name so: a kit package holding an accented name, extracted and zipped again with Explorer's "Send to > Compressed
 * (zipped) folder" or with `tar.exe -a`, stored it in the OEM code page with bit 11 clear, and on that machine Windows
 * PowerShell 5.1's .NET read the bytes as another name than Python's zipfile and Explorer did (the phase-2 review of the
 * remote route, round 6, 2026-11-15, R6-F6, its runs). The name is refused for that (ADR-0271, decision 1); the way on
 * is the kit's own packaging, which flags it (ADR-0052's re-package line), where the remedy said only to regenerate.
 * Said so in every state: it pointed to "README-FIRST's re-package line", which a package not yet approved prints and an
 * approved or a failed collection's does not, and the command it named, `create --root project` alone, exits 3 for the
 * identity flags it lacks (the phase-2 review of the remote route, round 7, 2026-11-27, R7-F7, its runs).
 */
const REZIPPED = "if the package was zipped again by hand - Explorer's compressed folder and Windows' tar.exe write a name past ASCII in the OEM code page with no UTF-8 flag - package the project again with the kit instead, which flags such a name UTF-8: artifact.mjs create --root project --output reviewed.zip, run in the folder that holds project/, with the identity flags whose values manifest.json holds (--repository, --ref, --commit, --workflow, --run-id and --run-attempt among them; a package not yet approved spells the command and its values out in README-FIRST); otherwise it is not safe to extract: regenerate it from the original corpus";

/**
 * The paths the kit reads by name, as ZIP paths: `project/` and `project/research/`, and the
 * corpus's own files and folders (`PATHS`) - the brief, the contract, the evidence table, the
 * ledger, the capture folder. The validator writes the package out and runs the gate there,
 * and a builder runs it where the package was extracted, so a name the package spells another
 * way (`project/Research/brief.md` for `project/research/BRIEF.md`) is found on a filesystem
 * that folds case or Unicode form and missed on one that does not (independent audit
 * 2026-11-04, F03; ADR-0215). The never-packaged paths are left out: every spelling of those
 * is refused already.
 */
const KIT_PATHS = Object.freeze(['project', 'project/research', ...Object.values(PATHS).map((rel) => `project/${rel}`)]
  .filter((zipPath) => !FORBIDDEN_PAYLOAD.includes(zipPath)));
const KIT_PATH_BY_KEY = new Map(KIT_PATHS.map((zipPath) => [pathKey(zipPath), zipPath]));

/**
 * The deepest path the kit reads, in segments (`project/research/raw/.fetches.jsonl`): no deeper
 * prefix of a name can be one.
 */
const KIT_DEPTH = Math.max(...KIT_PATHS.map((zipPath) => zipPath.split('/').length));

/**
 * The path the kit reads that `name`, or a folder above it, spells another way:
 * `{ spelled, path }` - the deepest such prefix of `name` as written and the path it stands
 * for - or null. Compared by `pathKey`, the one identity (ADR-0197). The producer asks it
 * before it writes and the validator before it reads, so the two cannot disagree (ADR-0215).
 * Only the first `KIT_DEPTH` segments are read, and folded once: every prefix of the whole name
 * joined and folded again made this quadratic in the name's depth, seconds for each thousand names
 * the reader admits (the phase-2 review of the remote route, 2026-11-10, F3). `key`, where given, is the `pathKey` of
 * the name without its trailing slash, whose first segments are those segments' keys, so a caller that folded the name
 * already does not fold it again (round 7, 2026-11-27, R7-F4).
 */
export function spelledAnotherWay(name, key = null) {
  const text = String(name).endsWith('/') ? String(name).slice(0, -1) : String(name);
  const segments = text.split('/', KIT_DEPTH);
  const keys = key === null ? pathKey(segments.join('/')).split('/') : String(key).split('/', KIT_DEPTH);
  let found = null;
  for (let depth = 1; depth <= segments.length; depth += 1) {
    const canonical = KIT_PATH_BY_KEY.get(keys.slice(0, depth).join('/'));
    const spelled = segments.slice(0, depth).join('/');
    if (canonical !== undefined && canonical !== spelled) found = { spelled, path: canonical };
  }
  return found;
}

/**
 * The path the kit reads that `written` - a name as an extractor writes an entry named otherwise (`namesWritten`) -
 * spells another way, as `spelledAnotherWay` answers, or else is, in its own spelling too: `{ spelled, path }` or null.
 * `project/research/BRIEF.md.` is written as the brief itself there, and is a path of its own elsewhere (ADR-0271).
 * `project/` and `project/research/` hold every such path, so being them is no finding. `key`, where given, is the
 * `pathKey` of `written` without its trailing slash (`spelledAnotherWay`).
 */
function kitPathWritten(written, key = null) {
  const text = String(written).replace(/\/$/, '');
  const variant = spelledAnotherWay(text, key);
  if (variant !== null) return variant;
  const canonical = KIT_PATH_BY_KEY.get(key ?? pathKey(text));
  return canonical !== undefined && canonical.split('/').length > 2 ? { spelled: text, path: canonical } : null;
}

/**
 * The files a ledger names that `names` - a package's ZIP paths - hold only under another
 * spelling: `[{ seq, named, packaged }]`. A capture and its source are read by the name the
 * ledger gives (`verifyLedger`), so `research/raw/a.md` packaged as `research/raw/A.md` is
 * on disk where case folds and missing where it does not (ADR-0215). Only the entries
 * `verifyLedger` reads are asked; a line that does not parse is the chain check's to name. A name
 * is read as the gate reads it (`rawPath`, ADR-0248): `research\raw\a.md` is the packaged
 * `research/raw/a.md`, and `research\raw\A.md` is that file in another spelling.
 *
 * The lines are read as the chain check reads them (`ledgerOf`), an editor's byte-order mark before the first left out:
 * read as JSON as they stood, that line did not parse and its entry was skipped here while the chain check read it, so a
 * capture it named, packaged in another spelling, was not refused by name and the copy was written out (the phase-2
 * review of the remote route, round 4, 2026-11-13, R4-F9; ADR-0215, amended). A recorded name past the fold's bounds is
 * keyed as it is written (`pathKey`), so it matches only its own spelling, and costs a step a character (R4-F3).
 */
export function ledgerNamesSpelledAnotherWay(ledgerText, names) {
  const exact = new Set(names);
  const byKey = new Map();
  for (const name of names) if (!byKey.has(pathKey(name))) byKey.set(pathKey(name), name);
  const out = [];
  for (const entry of ledgerOf(ledgerText === null || ledgerText === undefined ? '' : String(ledgerText)).entries) {
    if (!entry || typeof entry !== 'object' || entry.op === 'fail' || !entry.raw) continue;
    for (const file of [entry.raw, entry.source]) {
      if (typeof file !== 'string' || file === '') continue;
      const named = `project/${rawPath(file)}`;
      if (exact.has(named)) continue;
      const packaged = byKey.get(pathKey(named));
      if (packaged !== undefined) out.push({ seq: Number.isInteger(entry.seq) ? entry.seq : '?', named, packaged });
    }
  }
  return out;
}

/** U+0000 and U+005C, by number, so neither is typed here (the reason `checkEntryName` gives for its NUL). */
const NUL = String.fromCharCode(0);
const BACKSLASH = String.fromCharCode(92);

/**
 * The extractors that read a name ending it at its first NUL, or splitting it at its backslashes, as `namesWritten`
 * reads it: Python's zipfile ends a name at its NUL on every system and splits it at a backslash on Windows
 * (`_sanitize_filename`, `Lib/zipfile/__init__.py` 404-420, 3.14.7), libarchive's tar reads a name to its NUL
 * (`archive_string.c`, `mbsnbytes`, 3.7.2) and Info-ZIP's unzip too, libarchive's Windows writer splits a path at a
 * backslash (`cleanup_pathname`, `archive_write_disk_windows.c`), and its reader and unzip split at the backslash the
 * name of an entry made by FAT holding no `/` (`archive_read_support_format_zip.c` 1057-1073; `extract.c` 1481-1502,
 * 6.0); each wrote a second brief so in the runs of the phase-2 review of the remote route, round 7, 2026-11-27, R7-F8.
 */
const NUL_READERS = "every extractor named here, which ends a name at its first NUL - Python's zipfile on every system, and libarchive's tar and Info-ZIP's unzip, which read a name to its NUL";
const BACKSLASH_READERS = "those that split it at its backslashes - Python's zipfile and libarchive's tar on Windows, and libarchive's tar and Info-ZIP's unzip on every system for an entry made by FAT whose name holds no /";

/**
 * The clause both refusals share: why a second spelling is not a name (ADR-0215). A spelling one
 * code point HFS+ ignores apart is one too (the phase-2 review of the remote route, 2026-11-10, F1),
 * and so is one any default-ignorable code point apart, which a Linux folder that folds case ignores
 * (round 2, 2026-11-13, R2-F1), and one a compatibility form apart, which a ZFS dataset that normalizes
 * by NFKC folds (round 3, 2026-11-13, R3-F1).
 */
function twoMeanings(canonical) {
  return `which a filesystem that folds case or Unicode form (Windows, macOS) or a compatibility form such as a fullwidth letter (a ZFS dataset that normalizes by NFKC), or ignores a default-ignorable code point such as U+200C (HFS+, a Linux folder that folds case), reads as ${canonical} and one that does not (Linux) reads as a path of its own, so the package would mean one thing on one machine and another on the next`;
}

function loadArtifactSchema(root = KIT_ROOT) {
  const file = path.join(root, 'schemas', 'artifact-manifest.schema.json');
  return parseJsonNoDuplicates(fs.readFileSync(file, 'utf8'));
}

// ---------------------------------------------------------------- findings

function problem(code, message, { path: at = null, remedy = null } = {}) {
  // `path` is always the ZIP-relative name so a caller can point at the entry. A value
  // NEVER appears here: the secret checks report which pattern matched and where, and
  // an error that quotes the match would copy the credential into every log that prints
  // the report - which is the thing the check exists to prevent.
  return { code, message, path: at, remedy };
}

/** Worst-first, so `errors[0]` is the thing to tell a human. */
const SEVERITY = Object.freeze({ BLOCKED: 3, FAIL: 2, INCOMPLETE: 1, PASS: 0 });

/**
 * The problems of one kind a validation lists; past them, one more problem of that code says how many
 * more of that kind it found. A package within the reader's limits could draw millions of problems - a
 * file below another file was one per pair, 2,373,250 at those limits, about 5 billion characters as
 * JSON, past the longest string V8 makes - so `validate --json`, collect-remote and the MCP server
 * crashed on it instead of answering FAIL (the phase-2 review of the remote route, round 2, 2026-11-13,
 * its open question 2; ADR-0263). The verdict is the same: a problem not listed still counts.
 *
 * Of each kind, not of each code: one code stands for several rules - FILE-UNDECLARED for an undeclared
 * file, a never-packaged path, a `.git` segment and a repository; SECRET-DETECTED for a credential file
 * by name and a credential in a file's text; ZIP-PATH for every name rule - and a hundred harmless
 * problems of a code hid the one that named a `.git` whose config runs an fsmonitor, a repository,
 * GATE_OFF, a credential or an entry that climbs out of the archive (round 3, 2026-11-13, R3-F2;
 * ADR-0263, amended). A kind is one rule of one check: the code where the code has one rule or its rules
 * together cannot fill the limit - each problem of MANIFEST-HASH-MISSING, and each ZIP-READ that names
 * no kind, ends the validation, and AUTHORIZATION-INCONSISTENT draws at most eight - else the rule,
 * which the check names in words (`kind`) and the report does not carry. The first problem of every
 * kind is listed.
 */
export const MAX_PROBLEMS_PER_KIND = 100;

/** The problem that stands for those of `code` and `kind` past the limit. */
function unlistedProblems(code, kind, count) {
  const one = count === 1;
  return problem(code, `${count} more ${code} problem${one ? '' : 's'}${kind ? ` (${kind})` : ''} ${one ? 'was' : 'were'} found and ${one ? 'is' : 'are'} not listed: `
    + `a validation lists the first ${MAX_PROBLEMS_PER_KIND} problems of each kind`);
}

function worse(a, b) { return SEVERITY[a] >= SEVERITY[b] ? a : b; }

/**
 * The problems of a payload file's bytes, after any of which the chain check is not run: what it
 * found would follow from them, and bury them under remedies of its own (ZIP-READ: the fresh-eyes
 * review of #441 and #442, M-L1).
 */
const DERIVED_AFTER = new Set(['FILE-HASH-MISMATCH', 'FILE-SIZE-MISMATCH', 'ZIP-READ']);

// ---------------------------------------------------------------- the check

/**
 * `validateArtifact({ file, expectedClientRef })` -> a structured result.
 *
 * Never throws for a bad package: an unreadable or hostile artifact is a finding, not an
 * exception, because every caller of this function is deciding whether to trust something
 * and a thrown error is the easiest thing in the world to catch and ignore.
 */
export function validateArtifact({
  file,
  expectedClientRef = null,
  limits = ZIP_LIMITS,
  schema = null,
  tempRoot = tempBase(),
  heldKeys = [],
} = {}) {
  const errors = [];
  const warnings = [];
  let status = 'PASS';
  let manifest = null;
  let manifestSchemaValid = false;
  let workdir = null;

  // Each problem decides the verdict; at most MAX_PROBLEMS_PER_KIND of one kind are listed (ADR-0263, amended). A
  // code raised for more than one rule passes the rule as `kind`, in words, which the problem does not carry.
  const listed = new Map();     // the code and the kind -> problems listed
  const unlisted = new Map();   // the code and the kind -> { code, kind, count, into } found past the limit
  const list = (into, code, message, { kind = null, ...about } = {}) => {
    const at = JSON.stringify([code, kind]);
    const count = listed.get(at) ?? 0;
    if (count >= MAX_PROBLEMS_PER_KIND) {
      const past = unlisted.get(at) ?? { code, kind, count: 0, into };
      past.count += 1;
      unlisted.set(at, past);
      return;
    }
    listed.set(at, count + 1);
    into.push(problem(code, message, about));
  };
  const reject = (verdict, code, message, about) => {
    status = worse(status, verdict);
    list(errors, code, message, about);
  };
  /** A warning a package can draw many of, listed by the same limit; it decides no verdict. */
  const warn = (code, message, about) => list(warnings, code, message, about);

  // ---- names: every name an extractor writes, judged from the names alone ----------
  // The checks that read a package's names and nothing else: a never-packaged path, a credential file by name, a `.git`,
  // `node_modules` or `.firecrawl` segment, a folder git takes for a repository, and a path the kit reads spelled
  // another way. They inflate nothing, so they run however the container or the manifest is faulty: one entry ending in
  // a space, or a manifest whose digest does not match, ended the validation before them, and the FAIL report named no
  // `.git`, repository or credential the package held, where ADR-0263's amendment said it named every kind (the phase-2
  // review of the remote route, round 4, 2026-11-13, R4-F6; ADR-0263, amended again). Each name is judged as it is
  // written and, where Windows or Info-ZIP's unzip writes another (`namesWritten`: a name the reader refuses for a
  // trailing dot or space, a character Windows does not allow, a NUL or a backslash - round 6, 2026-11-15, R6-F4 - a DEL
  // or a VMS version, and one holding a character past ASCII that unzip writes in ASCII), as that one too, so a hundred
  // names of one rule hide none written as `.git`, `GATE_OFF` or a brief (R4-F7; ADR-0271). And an entry the reader
  // refused for a Unicode Path field naming another file is judged as each name its fields give, and as those are
  // written, which an extractor writes in its place: the refusals were one kind, and a hundred hid a field
  // naming `project/.git/config`, `GATE_OFF` or a second brief (round 5, 2026-11-14, R5-F4; ADR-0263, amended). Run
  // once, where the validation stops or after the inventory.
  let zip = null;
  let carriesRepository = false;
  let spelledOtherwise = false;
  let namesJudged = false;
  const judgeNames = () => {
    if (namesJudged || !zip) return;
    namesJudged = true;
    // What judging the names costs is bounded before it is paid (the phase-2 review of the remote route, round 6,
    // 2026-11-15, R6-F1; ADR-0271, amended). Each name is judged once however many entries carry it, and each name a
    // Unicode Path field gives once - once as a file's and once as a folder's - under the first entry whose field gives
    // it so: gathered under every copy of an entry's name and judged again for each copy, 800 entries of one name sharing
    // a local header of 64 fields held the validator 156 s, and 150 whose records each named 64 other files ran its heap
    // out. And no more is judged than a package within the reader's limits holds: as many names fields give as it may
    // hold entries, and of names longer than an entry name may be - each refused for that, or a field's - as many
    // characters as those entries' names may hold. A name past either is counted and not judged, and one problem says
    // how many: a package that holds one is refused already, for the name or for the field that gives it, and a package
    // whose names the reader admits reaches neither bound. A long name is judged whole, as a long entry name was: left out,
    // a field's name longer than an entry name may be was named only by its refusal, which names a block's first field
    // alone (R6-F4).
    //
    // And the bound is on what judging costs, so a long name is charged what its folds cost (the phase-2 review of the
    // remote route, round 7, 2026-11-27, R7-F4): charged its length, a name of U+FDFA folded to 18 times that, three
    // times for each of its readings - the checks below each folded it again - and the room of 5,120,000 characters held
    // the validator 31 s of CPU for a ZIP of 137 KB. A long name is charged now the most NFKC can make of it and of each
    // of its readings (`foldBound`), and each reading is folded once and its key handed to every check, so what folding
    // the long names judged returns is at most three times the room (`foldBound`, on `pathKey`). A name is measured as the
    // reader measures it, a folder's trailing slash left out: counted, 4,996 folders of 1,024 characters and a slash, a
    // package whose names the reader admits, reached the bound (R7-F6). No set or map here keeps a long name's text: each
    // keeps names by `nameKey`, the reader's keys for the names fields give (R7-F2).
    const keyOf = (name) => nameKey(name, limits.maxNameLength);
    const longRoom = limits.maxEntries * limits.maxNameLength;
    let longUsed = 0;
    const affordable = (text) => {
      const measured = text.endsWith('/') ? text.slice(0, -1) : text;
      if (measured.length <= limits.maxNameLength) return true;
      if (longUsed + foldBound(measured) > longRoom) return false;
      const cost = [measured, ...namesWritten(measured).map(({ as }) => as)].reduce((sum, as) => sum + foldBound(as), 0);
      if (longUsed + cost > longRoom) return false;
      longUsed += cost;
      return true;
    };
    const missed = new Set();   // the keys of the entries' names not judged
    const judgedEntries = new Set();   // and of those judged
    const entryNames = { files: [], folders: [] };
    for (const [names, into] of [[zip.names, entryNames.files], [zip.directories, entryNames.folders]]) {
      const seen = new Set();
      for (const name of names) {
        const key = keyOf(name);
        if (seen.has(key)) continue;
        seen.add(key);
        if (affordable(name)) { into.push(name); judgedEntries.add(key); } else missed.add(key);
      }
    }
    const byField = new Map();   // an entry's name's key -> the names its Unicode Path fields give that no entry of its kind gave before
    const givenAs = { file: new Set(), folder: new Set() };    // the keys of the names fields give judged, as a file's and as a folder's
    const passedAs = { file: new Set(), folder: new Set() };   // and of those passed over
    const pastAs = { file: new Set(), folder: new Set() };     // of those passed over for a bound, which no later entry frees
    let given = 0;
    for (const p of zip.problems) {
      if (!p.written) continue;
      const as = String(p.path).endsWith('/') ? 'folder' : 'file';
      const entryKey = keyOf(p.path);
      const judged = judgedEntries.has(entryKey);
      p.written.forEach((field, i) => {
        const key = p.keys?.[i] ?? keyOf(field);
        if (givenAs[as].has(key) || pastAs[as].has(key)) return;
        if (!judged) { passedAs[as].add(key); return; }
        if (given === limits.maxEntries || !affordable(field)) { passedAs[as].add(key); pastAs[as].add(key); return; }
        givenAs[as].add(key);
        given += 1;
        if (!byField.has(entryKey)) byField.set(entryKey, []);
        byField.get(entryKey).push(field);
      });
    }
    // Each name counted once: an entry's not judged, or one a field gives that no field of an entry of its kind had judged
    // - an entry's own name judged does not judge it, for a field naming a file the package holds writes over that file.
    const unjudged = new Set([...missed, ...['file', 'folder'].flatMap((as) => [...passedAs[as]].filter((key) => !givenAs[as].has(key)))]).size;
    if (unjudged) {
      const one = unjudged === 1;
      reject('FAIL', 'ZIP-PATH', `${unjudged} more ${one ? 'name - an entry\'s, or one a Unicode Path extra field gives - was' : 'names - entries\', or ones Unicode Path extra fields give - were'} not judged as names are: a validation judges as many names fields give as a package may hold entries, ${limits.maxEntries}, and names longer than ${limits.maxNameLength} characters until what NFKC may make of them reaches ${longRoom} characters, the most it makes of ${limits.maxEntries} entries' names; an extractor may write ${one ? 'it' : 'each'} all the same`,
        { kind: 'names past what a validation judges', remedy: 'this package is not safe to extract; regenerate it from the original corpus' });
    }
    // Each reading `{ name, as, by, field, folded }`: `as` the name written, `by` who writes it so where it is not the
    // name given, `field` the field's name it comes from, or null, and `folded` the `pathKey` of `as` without its trailing
    // slash - the one fold of it every check below reads.
    const asWritten = (name) => {
      const readings = [name, ...(byField.get(keyOf(name)) ?? [])].flatMap((given, i) => {
        const field = i === 0 ? null : given;
        return [{ as: given, by: null, field }, ...namesWritten(given).map((reading) => ({ ...reading, field }))];
      });
      const seen = new Set();
      return readings.filter(({ as }) => { const key = keyOf(as); return !seen.has(key) && seen.add(key); })
        .map((reading) => ({ name, ...reading, folded: pathKey(reading.as.replace(/\/$/, '')) }));
    };
    const subject = ({ name, as, by, field }) => {
      if (field === null) return as === name ? name : `${name}, which ${by} writes as ${as},`;
      return `${name}, whose Unicode Path extra field names ${field},${as === field ? '' : ` which ${by} writes as ${as},`}`;
    };
    const files = entryNames.files.flatMap((name) => asWritten(name).map((reading) => ({ ...reading, folder: false })));
    const folders = entryNames.folders.flatMap((name) => asWritten(name).map((reading) => ({ ...reading, folder: true })));

    // By pathKey, and as a folder as well as a file (independent audit 2026-11-04, F03): an
    // extractor on Windows or macOS writes `research/gate_off` onto GATE_OFF, a folder of that
    // name answers the gate's `exists()` as a file does, and a file below it makes the folder.
    const forbidden = new Map(FORBIDDEN_PAYLOAD.map((name) => [pathKey(name), name]));
    const forbiddenPrefixes = PACKAGE_HOLDS.prefixes.map((prefix) => pathKey(`project/${prefix}`));
    for (const reading of [...files, ...folders]) {
      const { name, as, folder, folded: key } = reading;
      let hit = forbidden.get(key);
      for (const [forbiddenKey, forbiddenName] of forbidden) {
        if (hit === undefined && key.startsWith(`${forbiddenKey}/`)) hit = forbiddenName;
      }
      // A recovery claim, as a file or a folder, under any spelling: named as it is spelled.
      const claim = hit === undefined && forbiddenPrefixes.some((prefix) => key.startsWith(prefix));
      if (claim) hit = as;
      if (hit === undefined) continue;
      let named = subject(reading);
      if (as !== hit && key === pathKey(hit)) named = `${named} is ${hit} ${folder ? 'as a folder' : 'where case, Unicode form and compatibility forms are folded and default-ignorable code points dropped'}, and ${hit}`;
      else if (as !== hit) named = `${named} makes a folder ${hit}, and ${hit}`;
      reject('FAIL', 'FILE-UNDECLARED', `${named} must never be packaged - it is machine-local state, not evidence`,
        { kind: claim ? 'a recovery claim, never packaged' : `${hit}, never packaged`, path: name, remedy: 'regenerate the artifact with a producer that excludes it' });
    }
    for (const reading of files) {
      const { name, as } = reading;
      if (name === MANIFEST_PATH || name === MANIFEST_DIGEST_PATH || !PACKAGE_HOLDS.credential.test(as)) continue;
      reject('FAIL', 'SECRET-DETECTED', `${subject(reading)} is a credential file by name and must never be packaged`,
        { kind: 'a credential file by name', path: name, remedy: 'rotate anything this package may have exposed, then regenerate the artifact' });
    }

    // A repository, a dependency tree or a vendor cache - a `.git`, `node_modules` or
    // `.firecrawl` segment at any depth (a candidate finding of #441, while fixing F03). The
    // producer never packages one, but a hostile package can carry `project/.git/config`,
    // which the extracted `project/` would hand to the next git command run there. Checked
    // as a file, a folder entry and a folder prefix, by `pathKey` as the never-packaged
    // paths above are (ADR-0205).
    for (const reading of [...files, ...folders]) {
      const { name, as, folded } = reading;
      const hit = forbiddenSegment(as, folded);
      if (hit === null) continue;
      if (hit === '.git') carriesRepository = true;
      reject('FAIL', 'FILE-UNDECLARED',
        `${subject(reading)} carries a ${hit} segment and must never be packaged - a package is a research corpus, not a repository, dependency tree or vendor cache`,
        { kind: `a ${hit} segment`, path: name, remedy: 'regenerate the artifact with a producer that excludes it' });
    }

    // A repository with no `.git` in it - a folder holding HEAD beside objects and refs, or beside
    // commondir - wherever it sits, the package's own root included: git run in the extracted
    // `project/` walks up to the folder the package was extracted into. ADR-0205 named the shape and
    // left it; such a package validated PASS and authorized building, and `git status` in its
    // extracted `project/` ran the fsmonitor its config named (reproduced 2026-11-09, git 2.55, whose
    // safe.bareRepository is `all`). Judged from the names alone, by `pathKey`, so a file merely named
    // config or HEAD still travels (ADR-0241) - and from the names extractors write, so a name written
    // as HEAD counts as HEAD.
    const listedAs = new Map([...files, ...folders].map((reading) => [keyOf(reading.as.replace(/\/$/, '')), reading]));
    const repositories = gitDirectories(files.map((f) => f.as), folders.map((f) => f.as), { fileKeys: files.map((f) => f.folded), directoryKeys: folders.map((f) => f.folded) });
    for (const { folder, names, paths } of repositories) {
      carriesRepository = true;
      const list = `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
      const respelled = paths.map((p) => listedAs.get(keyOf(p))).filter((r) => r !== undefined && r.name.replace(/\/$/, '') !== r.as.replace(/\/$/, ''));
      const byFields = respelled.filter((r) => r.field !== null).map((r) => r.name);
      const writers = [...new Set(respelled.filter((r) => r.field === null).map((r) => r.by))];
      const how = writers.map((by) => ` (as ${by} writes ${respelled.filter((r) => r.field === null && r.by === by).map((r) => r.name).join(', ')})`).join('')
        + (byFields.length === 1 ? ` (as the Unicode Path extra field of ${byFields[0]} names it)` : '')
        + (byFields.length > 1 ? ` (as the Unicode Path extra fields of ${byFields.join(', ')} name them)` : '');
      reject('FAIL', 'FILE-UNDECLARED',
        `${folder === '' ? 'the package\'s root' : `${folder}/`} holds ${list}, which git takes for a repository though nothing there is named .git${how}: a git command run in it, or in a folder below, obeys that repository's config, which can name a hook or an fsmonitor to run. It must never be packaged - a package is a research corpus, not a repository`,
        { kind: 'a folder git takes for a repository', path: listedAs.get(keyOf(paths[0]))?.name ?? paths[0], remedy: 'regenerate the artifact with a producer that excludes it' });
    }

    // A path the kit reads by name, spelled another way (independent audit 2026-11-04, F03;
    // ADR-0215): `project/Research/brief.md` with no `project/research/BRIEF.md` was the brief
    // to a validator on Windows or macOS, which approved the package, and no brief at all on
    // Linux. Refused, not read as the path it stands for (ADR-0032): an extraction on a
    // filesystem that does not fold case has no such path either. Judged from the names alone,
    // so the verdict is the same on every machine. A name an extractor writes as such a path - its own
    // spelling included, `BRIEF.md.` written as `BRIEF.md` - is that path there and another elsewhere.
    const held = new Map();   // a path the kit reads -> whether the package holds it, asked once for each path
    const holds = (kitPath) => {
      if (!held.has(kitPath)) held.set(kitPath, zip.names.includes(kitPath) || zip.directories.includes(`${kitPath}/`));
      return held.get(kitPath);
    };
    for (const reading of [...files, ...folders]) {
      const { name, as, field, folded } = reading;
      const variant = as === name ? spelledAnotherWay(name, folded) : kitPathWritten(as, folded);
      if (variant === null) continue;
      spelledOtherwise = true;
      // A field naming the path as the kit spells it is that path wherever an extractor reads the field.
      if (field !== null && variant.spelled.replace(/\/$/, '') === variant.path) {
        reject('FAIL', 'ZIP-PATH', `${subject(reading)} is ${variant.path} to an extractor that reads the field, and another file to one that does not, so the package would mean one thing on one machine and another on the next`,
          { kind: `${variant.path}, named by a Unicode Path field`, path: name, remedy: 'this package is not safe to extract; regenerate it from the original corpus' });
        continue;
      }
      // A name extractors end at its NUL, or split at its backslashes, into the path as the kit spells it is that path to
      // them on every system they read it so - a second one where the package holds it - not a spelling that one
      // filesystem folds and another does not: "spelled another way" and its remedy, to spell it exactly, said so of
      // BRIEF.md, a NUL and .txt, which Python's zipfile, tar.exe and UnZip all wrote over the reviewed brief (the phase-2
      // review of the remote route, round 7, 2026-11-27, R7-F8, its runs). Only where the cut and the split alone make the
      // path: one that is the path once Windows trims a dot from it too is the path on Windows alone, and keeps the words
      // below; and a backslash before the NUL makes the path only to those that split at it, which all end a name there.
      const nul = name.indexOf(NUL);
      const before = nul === -1 ? name : name.slice(0, nul);
      const cut = before.split(BACKSLASH).join('/');
      if (field === null && as !== name && cut !== name && cut.replace(/\/$/, '') === variant.path) {
        const readers = before.includes(BACKSLASH) ? BACKSLASH_READERS : NUL_READERS;
        reject('FAIL', 'ZIP-PATH', `${name} is ${variant.path} to ${readers}, so they write it as ${variant.path}${holds(variant.path) ? ', over the one this package holds' : ''}`,
          { kind: `${variant.path}, ended at a NUL or split at a backslash`, path: name, remedy: 'this package is not safe to extract; regenerate it from the original corpus' });
        continue;
      }
      const whole = as === name ? variant.spelled === name.replace(/\/$/, '') : variant.spelled === as;
      const subjectText = as !== name ? subject(reading) : whole ? name : `${name} sits in ${variant.spelled}, and ${variant.spelled}`;
      reject('FAIL', 'ZIP-PATH', `${subjectText} is ${variant.path} spelled another way, ${twoMeanings(variant.path)}`,
        { kind: `${variant.path} spelled another way`, path: name, remedy: field === null ? `spell it exactly ${variant.path}, then package the project again` : 'this package is not safe to extract; regenerate it from the original corpus' });
    }
  };
  // Where the validation stops early once the container is open, the names are judged first (R4-F6, above).
  const judged = () => { judgeNames(); return report(); };

  try {
    if (!file) {
      reject('BLOCKED', 'ZIP-READ', 'no artifact file was given', { remedy: 'pass --file <package.zip>' });
      return report();
    }

    let bytes;
    try {
      bytes = fs.readFileSync(file);
    } catch (err) {
      reject('BLOCKED', 'ZIP-READ', `could not read ${path.basename(String(file))}: ${err.code ?? err.message}`,
        { remedy: 'check the path, and that the download completed' });
      return report();
    }

    // ---- container -------------------------------------------------------------
    try {
      zip = openZip(bytes, { limits });
    } catch (err) {
      const code = err instanceof ZipError ? err.code : 'ZIP-READ';
      reject('FAIL', code, err.message, { path: err?.entry ?? null, remedy: 'download the artifact again, or regenerate it from the original corpus' });
      return report();
    }
    if (zip.problems.length) {
      // Structural faults stop everything: nothing below may inflate an entry from a
      // container that has already been shown to lie about its own shape. A name past ASCII with no UTF-8 flag is how
      // Windows' own writers - Explorer's compressed folder and tar.exe - zip a reviewed package again by hand, so its
      // remedy names the kit's re-package command too (ADR-0052; the phase-2 review of the remote route, round 6,
      // 2026-11-15, R6-F6, and round 7, 2026-11-27, R7-F7; ADR-0271, amended).
      for (const p of zip.problems) {
        reject('FAIL', p.code, p.detail, { kind: p.kind ?? null, path: p.path ?? null, remedy: p.kind === ENCODING_KIND ? REZIPPED : 'this package is not safe to extract; regenerate it from the original corpus' });
      }
      return judged();
    }

    // ---- manifest and its digest ------------------------------------------------
    if (!zip.has(MANIFEST_PATH)) {
      reject('FAIL', 'MANIFEST-MISSING', `${MANIFEST_PATH} is not in the package`,
        { path: MANIFEST_PATH, remedy: 'this is not a Fetchproof artifact; regenerate it with `artifact.mjs create`' });
      return judged();
    }
    if (!zip.has(MANIFEST_DIGEST_PATH)) {
      reject('FAIL', 'MANIFEST-HASH-MISSING', `${MANIFEST_DIGEST_PATH} is not in the package`,
        { path: MANIFEST_DIGEST_PATH, remedy: 'without the digest the manifest cannot be shown to be the one that was written' });
      return judged();
    }

    // A body that does not read - its CRC-32 or its length wrong - is a broken package, as it
    // is for a payload file below, not a validation that could not complete (audit F05).
    let manifestBytes;
    let digestText;
    try {
      manifestBytes = zip.read(MANIFEST_PATH);
      digestText = zip.read(MANIFEST_DIGEST_PATH).toString('utf8');
    } catch (err) {
      if (!(err instanceof ZipError)) throw err;
      reject('FAIL', err.code, err.message, { path: err.entry, remedy: 'download the artifact again, or regenerate it from the original corpus' });
      return judged();
    }
    const declared = (digestText.match(/^([0-9a-f]{64})\s{1,2}manifest\.json\s*$/m) ?? [])[1] ?? null;
    const actual = sha256(manifestBytes);
    if (!declared) {
      reject('FAIL', 'MANIFEST-HASH-MISSING', `${MANIFEST_DIGEST_PATH} does not hold a "<sha256>  manifest.json" line`,
        { path: MANIFEST_DIGEST_PATH, remedy: 'regenerate the artifact' });
      return judged();
    }
    if (declared !== actual) {
      // Said before the manifest is parsed, deliberately. A manifest whose digest does
      // not match is not a manifest to reason about - its contents are exactly what an
      // attacker would have edited.
      reject('FAIL', 'MANIFEST-HASH-MISMATCH', `${MANIFEST_PATH} does not match the digest in ${MANIFEST_DIGEST_PATH}`,
        { path: MANIFEST_PATH, remedy: 'the manifest was modified after it was written; download the artifact again or regenerate it' });
      return judged();
    }

    try {
      manifest = parseJsonNoDuplicates(manifestBytes.toString('utf8'));
    } catch (err) {
      const duplicate = /duplicate object key/.test(err.message);
      reject('FAIL', duplicate ? 'MANIFEST-DUPLICATE-KEY' : 'MANIFEST-JSON',
        `${MANIFEST_PATH} ${duplicate ? 'contains a duplicate key' : 'is not valid JSON'}: ${err.message}`,
        { path: MANIFEST_PATH, remedy: 'regenerate the artifact' });
      return judged();
    }

    // ---- format version, before schema ------------------------------------------
    // A newer MAJOR is reported distinctly from an invalid manifest: such a package
    // is probably correct and simply newer than this reader, and calling that "invalid"
    // would send somebody hunting a corruption that is not there.
    const version = manifest?.formatVersion;
    const major = typeof version === 'string' && /^\d+\.\d+(?:\.\d+)?$/.test(version)
      ? Number(version.split('.')[0]) : NaN;
    if (manifest?.format !== 'fetchproof-artifact') {
      reject('FAIL', 'MANIFEST-SCHEMA', `${MANIFEST_PATH} does not declare format "fetchproof-artifact"`,
        { kind: 'a manifest of another format', path: MANIFEST_PATH, remedy: 'this is not a Fetchproof artifact' });
      return judged();
    }
    if (!Number.isInteger(major) || major < OLDEST_FORMAT_MAJOR) {
      reject('FAIL', 'MANIFEST-SCHEMA', `${MANIFEST_PATH} has a missing, malformed or below-oldest formatVersion`,
        { kind: 'a formatVersion this validator cannot read', path: MANIFEST_PATH, remedy: 'regenerate the artifact' });
      return judged();
    }
    if (major > SUPPORTED_FORMAT_MAJOR) {
      reject('INCOMPLETE', 'FORMAT-UNSUPPORTED',
        `this package declares format version ${version || '(none)'}; this validator reads majors ${OLDEST_FORMAT_MAJOR} to ${SUPPORTED_FORMAT_MAJOR}`,
        { path: MANIFEST_PATH, remedy: `upgrade Fetchproof to a version that reads format ${major || '?'}.x` });
      return judged();
    }

    // ---- schema ------------------------------------------------------------------
    const schemaDoc = schema ?? loadArtifactSchema();
    const schemaErrors = validateJsonSchema(manifest, schemaDoc);
    for (const e of schemaErrors) {
      reject('FAIL', 'MANIFEST-SCHEMA', `${e.path}: ${e.message}`, { kind: 'a value the schema refuses', path: MANIFEST_PATH, remedy: 'regenerate the artifact' });
    }
    if (schemaErrors.length) {
      // The schema already refuses a false authorization claim through its if/then/else,
      // and reports it as `$.buildAuthorized: must equal false` - true, generic, and no
      // use to somebody deciding whether they have just been handed a forged permission.
      //
      // So the authorization rule is ALSO run here and named in its own words before
      // returning. The one rule the whole format exists to carry should never reach a
      // reader disguised as a schema detail, whichever check happened to notice first.
      checkAuthorization();
      return judged();
    }
    manifestSchemaValid = true;

    // Each major carries its own names (ADR-0107). The schema lists both eras' values, so the
    // pairing is checked here, where the message can say which name belongs to which format.
    for (const problem of eraProblems(manifest, major)) {
      reject('FAIL', 'MANIFEST-SCHEMA', problem, { kind: 'a name of the other format major', path: MANIFEST_PATH, remedy: 'regenerate the artifact' });
    }

    // ---- correlation --------------------------------------------------------------
    if (expectedClientRef !== null && expectedClientRef !== undefined) {
      if (manifest.clientRef !== expectedClientRef) {
        reject('FAIL', 'CLIENT-REF-MISMATCH',
          `this package carries clientRef ${JSON.stringify(manifest.clientRef)}, not ${JSON.stringify(expectedClientRef)}`,
          { path: MANIFEST_PATH, remedy: 'you are holding a different job\'s artifact; check source.workflowRunId against the run you dispatched' });
      }
    }

    // ---- the file inventory --------------------------------------------------------
    const declaredFiles = manifest.files ?? [];
    const byPath = new Map();
    for (const entry of declaredFiles) {
      if (byPath.has(entry.path)) {
        reject('FAIL', 'FILE-DUPLICATE', `${entry.path} is declared more than once in the manifest`, { kind: 'a path declared more than once', path: entry.path, remedy: 'regenerate the artifact' });
        continue;
      }
      byPath.set(entry.path, entry);
      if (entry.path === MANIFEST_PATH || entry.path === MANIFEST_DIGEST_PATH) {
        reject('FAIL', 'FILE-DUPLICATE',
          `${entry.path} must not appear in "files" - the manifest cannot carry its own digest and stay correct about it`,
          { kind: 'the manifest or its digest declared in files', path: entry.path, remedy: 'regenerate the artifact' });
      }
    }

    const payload = zip.names.filter((n) => n !== MANIFEST_PATH && n !== MANIFEST_DIGEST_PATH);
    for (const name of payload) {
      if (!byPath.has(name)) {
        reject('FAIL', 'FILE-UNDECLARED', `${name} is in the package but not declared in the manifest`,
          { kind: 'a file the manifest does not declare', path: name, remedy: 'every payload file must be declared; regenerate the artifact' });
      } else if (!isPackageFile(name)) {
        reject('FAIL', 'FILE-UNDECLARED', `${name} is declared, and no Fetchproof package holds such a file: of a project it holds ${PACKAGE_HOLDS.files.join(', ')} and what is below ${PACKAGE_HOLDS.folders.map((folder) => `${folder}/`).join(' and ')}`,
          { kind: 'a file no package holds', path: name, remedy: 'regenerate the artifact from the original corpus with the kit, which packs no other file' });
      }
    }
    for (const [name] of byPath) {
      if (name === MANIFEST_PATH || name === MANIFEST_DIGEST_PATH) continue;
      if (zip.has(name)) continue;
      reject('FAIL', 'FILE-MISSING', `${name} is declared in the manifest but is not in the package`,
        { path: name, remedy: 'the package is incomplete; regenerate it from the original corpus' });
    }

    judgeNames();

    // ---- bytes ---------------------------------------------------------------------
    const bodies = new Map();
    for (const [name, entry] of byPath) {
      if (!zip.has(name)) continue;
      let body;
      try {
        body = zip.read(name);
      } catch (err) {
        // Another download first, since the damage may be the transfer's, then the way on if it reads
        // the same: "download the artifact again" alone left a second failure with no next step (found
        // 2026-11-09, while ADR-0232's remedies were written; ADR-0243).
        reject('FAIL', 'ZIP-READ', `${name} could not be read: ${err.message}`,
          { kind: 'a file whose body does not read', path: name, remedy: 'download the artifact again; if it fails the same way, the package itself is damaged - regenerate it from the original corpus' });
        continue;
      }
      bodies.set(name, body);
      if (body.length !== entry.byteLength) {
        reject('FAIL', 'FILE-SIZE-MISMATCH', `${name} is ${body.length} bytes; the manifest declares ${entry.byteLength}`,
          { path: name, remedy: 'download the artifact again or regenerate it from the original corpus' });
        continue;
      }
      if (sha256(body) !== entry.sha256) {
        reject('FAIL', 'FILE-HASH-MISMATCH', `${name} does not match its declared SHA-256.`,
          { path: name, remedy: 'download the artifact again or regenerate it from the original corpus' });
      }
      if (typeof entry.mediaType !== 'string' || entry.mediaType.trim() === '') {
        reject('FAIL', 'MANIFEST-SCHEMA', `${name} declares an empty mediaType`, { kind: 'a file declaring an empty mediaType', path: name, remedy: 'regenerate the artifact' });
      }
    }

    // A capture or source the ledger names, packaged under another spelling (ADR-0215): the
    // chain check reads it by the ledger's name, so it verified where case folds and was
    // missing where it does not. Compared as names, before anything is written out.
    for (const { seq, named, packaged } of ledgerNamesSpelledAnotherWay(bodies.get(LEDGER_PATH)?.toString('utf8'), zip.names)) {
      spelledOtherwise = true;
      reject('FAIL', 'ZIP-PATH', `seq ${seq} of the ledger names ${named}, and the package holds it only as ${packaged}, ${twoMeanings(named)}`,
        { kind: 'a file the ledger names, packaged under another spelling', path: packaged, remedy: `spell it exactly ${named}, as the ledger does, then package the project again` });
    }

    // ---- secrets, by content ---------------------------------------------------------
    for (const { fails, message, ...about } of credentialsIn(bodies, heldKeys)) {
      if (fails) reject('FAIL', 'SECRET-DETECTED', message, about);
      else warn('CREDENTIAL-SHAPED-TEXT', message, about);
    }
    if (manifest.privacy?.containsSecrets === true) {
      reject('FAIL', 'SECRET-DETECTED', 'the manifest declares privacy.containsSecrets: true',
        { kind: 'a manifest that declares a secret', path: MANIFEST_PATH, remedy: 'a package that knows it carries a secret must not be distributed; rotate and regenerate' });
    }

    // ---- authorization consistency -----------------------------------------------------
    checkAuthorization();

    // The project, written out once, by the first check that reads it from disk - the chain check,
    // the re-derivation of a claimed approval, the portable gate behind the note below - and read by
    // each after it; none of them writes into the copy. Each wrote it out again, so an approved
    // package and every unapproved one that claims evidence and records a gate other than PASS -
    // every freshly collected corpus - were written out twice (the phase-2 review of the remote
    // route, 2026-11-10, F6; ADR-0221, amended).
    let written = null;
    const writtenOut = () => {
      if (written === null) {
        workdir = fs.mkdtempSync(path.join(tempRoot, 'fp-artifact-'));
        written = materializeProject(workdir, bodies);
      }
      return written;
    };

    // ---- provenance -----------------------------------------------------------------
    const ledgerRoles = declaredFiles.filter((f) => f.role === 'PROVENANCE_LEDGER');
    if (ledgerRoles.length > 1) {
      reject('FAIL', 'LEDGER-INVALID', `the manifest declares ${ledgerRoles.length} files with role PROVENANCE_LEDGER; there is exactly one chain`,
        { kind: 'more than one PROVENANCE_LEDGER', path: MANIFEST_PATH, remedy: 'regenerate the artifact' });
    } else if (ledgerRoles.length === 1 && ledgerRoles[0].path !== LEDGER_PATH) {
      reject('FAIL', 'LEDGER-INVALID', `the provenance ledger is declared at ${ledgerRoles[0].path}; it must be ${LEDGER_PATH}`,
        { kind: 'a PROVENANCE_LEDGER at another path', path: ledgerRoles[0].path, remedy: 'regenerate the artifact' });
    }

    // The ledger is required when the package CLAIMS EVIDENCE, not merely when it carries
    // a project directory.
    //
    // A COLLECTION_FAILED package is the case that makes the distinction necessary: it is
    // a scaffolded project and a problem report, collected nothing, and has no chain
    // because there was nothing to chain. Demanding a ledger there would refuse the one
    // package shape whose entire purpose is to carry a diagnosis home, and would do it
    // with a message implying evidence went missing when none was ever fetched.
    //
    // The contents are also evidence: a producer cannot disable the chain check by
    // relabelling captures or declaring their count as zero.
    const packagedEvidence = bodies.get('project/research/EVIDENCE.md');
    const claimsEvidence = declaredFiles.some((f) => f.role === 'RAW_CAPTURE')
      || (manifest.collection?.captures ?? 0) > 0
      || zip.names.some((name) => name.startsWith('project/research/raw/') && name !== LEDGER_PATH && !name.endsWith('/'))
      || (packagedEvidence && parseTable(packagedEvidence.toString('utf8'), HEADERS.evidence).rows.length > 0);
    if (claimsEvidence) {
      if (!zip.has(LEDGER_PATH)) {
        reject('FAIL', 'LEDGER-MISSING', `${LEDGER_PATH} is not in the package, but the package claims collected evidence - a corpus without its chain proves nothing`,
          { path: LEDGER_PATH, remedy: 'the ledger is a dotfile; a producer that copied the corpus by hand probably skipped it' });
      } else if (!errors.some((e) => DERIVED_AFTER.has(e.code)) && !spelledOtherwise && !carriesRepository) {
        // Only materialise once the declared bytes are known to be the packaged bytes.
        // Running the chain check over content that already failed its own digest would
        // report a second, derived failure and bury the first. Nor once a path the kit reads
        // is spelled another way: what the chain check found would depend on this machine's
        // filesystem, and the report on the machine that wrote it (ADR-0215). Nor once a body
        // did not read (ZIP-READ: its CRC-32, its length or its deflate stream wrong): it is not
        // written out, so the chain check found its capture missing, or said the corpus arrived
        // without its ledger, and added a remedy to regenerate a package that another download may
        // well read (the fresh-eyes review of #441 and #442, M-L1). Nor once the package carries a
        // repository - a `.git`, or a folder git takes for one: written out, the copy is that
        // repository, and the chain check's own `git rev-parse` there (handoff's question) read its
        // config whole and opened a path an include in it named (reproduced 2026-11-09; ADR-0241).
        for (const finding of provenanceProblems(writtenOut())) reject('FAIL', finding.code, finding.message, finding);
      }
    }

    if (manifest.buildAuthorized === true && status === 'PASS') {
      const derived = derivePortableState(writtenOut(), { formatMajor: major });
      if (!derived.buildAuthorized) {
        reject('FAIL', 'AUTHORIZATION-INCONSISTENT',
          `the package claims APPROVED_BRIEF, but its corpus derives ${derived.state}`,
          { path: MANIFEST_PATH, remedy: 'complete the packaged corpus gate and review steps, then regenerate the artifact' });
      } else {
        warnings.push(problem('PORTABLE-BASELINE', 'approval was re-derived with unpromoted portable findings and the shared 180-day freshness default; producer or consumer policy and hooks were not used'));
        if (derived.legacyBriefCompatible) warnings.push(problem('BRIEF-LEGACY-COMPATIBLE', 'the format-1 brief has no gate field and its covered inputs match the pre-0069 hash; current gate and review checks also pass'));
        for (const finding of derived.verdict?.warnings ?? []) warnings.push(problem(
          `PREFLIGHT-${finding.rule}`, String(finding.detail ?? finding.rule), { remedy: finding.fix ?? null },
        ));
      }
    } else if (status === 'PASS' && claimsEvidence && manifest.gate?.verdict !== 'PASS') {
      // A package that claims LESS than the portable baseline gives is never upgraded (ADR-0160),
      // and it validated PASS without a word: a strict producer's package, unauthorized where the
      // baseline approves the same corpus, read like any other, so nobody could tell the producer's
      // policy had decided it (independent audit 2026-11-04, FP-085 (H-3)). That the producer's
      // machine policy decides its package is intended (the owner's decision of 2026-11-08, D11 a;
      // ADR-0221); this note says it happened. Only a gate the baseline passes is noted: the policy
      // decides the gate, and the review conditions are the same on every machine. The gate runs on
      // the copy the chain check read, for every such package, the note or not (ADR-0221, amended).
      const derived = derivePortableState(writtenOut(), { formatMajor: major });
      if (derived.gate.verdict === 'PASS') warnings.push(problem('BELOW-PORTABLE-BASELINE', belowBaseline(manifest, derived)));
    }

    return report();
  } catch (err) {
    // Any unexpected throw is BLOCKED, never PASS. A validator that cannot finish has not
    // approved anything, and the one failure mode that must not exist is a crash being
    // read as a clean result.
    reject('BLOCKED', 'ZIP-READ', `validation could not complete: ${err.message}`,
      { remedy: 'report this package and its Fetchproof version' });
    return report();
  } finally {
    if (workdir) { try { removeTree(workdir); } catch { /* a temp dir that will not go is the OS's business */ } }
  }

  /** Called on both routes out - schema-refused and schema-clean - so the wording cannot drift. */
  function checkAuthorization() {
    for (const finding of authorizationProblems(manifest)) {
      reject('FAIL', 'AUTHORIZATION-INCONSISTENT', finding,
        { path: MANIFEST_PATH, remedy: 'do not build from this package; its authorization fields contradict its review and gate state' });
    }
  }

  /** One problem for each kind of `into` that reached the limit. */
  function pastTheLimit(into) {
    return [...unlisted.values()].filter((past) => past.into === into).map(({ code, kind, count }) => unlistedProblems(code, kind, count));
  }

  function report() {
    // `buildAuthorized` is false unless the package says true AND nothing was wrong with
    // it. A failed package cannot authorize a build however its fields read.
    const claimed = manifest?.buildAuthorized === true;
    return {
      status,
      buildAuthorized: status === 'PASS' && claimed,
      // Manifest strings are display metadata only after the schema has established their
      // type and alphabet. Do not echo malformed values through text or JSON consumers.
      packageId: manifestSchemaValid ? manifest.packageId : null,
      clientRef: manifestSchemaValid ? manifest.clientRef : null,
      repository: manifestSchemaValid ? manifest.source?.repository ?? null : null,
      workflowRunId: manifestSchemaValid ? manifest.source?.workflowRunId ?? null : null,
      // A 1.x package's HUMAN_REVIEW_REQUIRED is reported under its 2.0.0 name, so a consumer
      // switches on one state whichever format it was handed (ADR-0107).
      state: !manifestSchemaValid ? null
        : manifest.state === 'HUMAN_REVIEW_REQUIRED' ? 'REVIEW_REQUIRED' : manifest.state,
      // The reviewer's own declaration (format 1.1.0, ADR-0074); a 1.0.0 package has none.
      reviewedBy: manifestSchemaValid ? manifest.review?.by ?? 'undeclared' : 'undeclared',
      // Each kind past the limit is closed by one problem saying how many more were found (ADR-0263, amended).
      errors: [...errors, ...pastTheLimit(errors)],
      warnings: [...warnings, ...pastTheLimit(warnings)],
    };
  }
}

// ---------------------------------------------------------------- credentials in a file's text

/** A word of an address or a file's name: small letters but for a capital first, figures, or the one behind the other, `rfc9110`, `5g`. */
const WORD = '(?:[A-Z]?[a-z]{0,30}\\d*|\\d+[a-z]{1,30})';

/** The shapes a key has, for a package's files here and for a project's in `doctor`'s scan, which says what it covers. */
export const SECRET_PATTERNS = Object.freeze([
  { name: 'firecrawl-key', re: /\bfc-[A-Za-z0-9]{16,}\b/ },
  // Not words joined by hyphens, as an address holds them, `sk-hynix-reports-its-results`, and a capture's name, which ends in a
  // digest - but for a key of Helicone's or Langfuse's, whose groups of small letters and figures may read like words.
  { name: 'openai-style-key', re: new RegExp(`\\bsk-(?!(?!(?:helicone|lf)-)(?:${WORD}[-_]){0,40}(?:${WORD}|[\\da-f]{8})(?![A-Za-z0-9_-]))[A-Za-z0-9_-]{16,}\\b`) },
  { name: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9]{16,}\b/ },
  // The form the kit's own pages ask for, as `redact` (dispatch.mjs) spells it.
  { name: 'github-fine-grained-token', re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { name: 'aws-access-key-id', re: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/ },
  { name: 'google-api-key', re: /\bAIza[A-Za-z0-9_-]{20,}\b/ },
  { name: 'slack-token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'private-key-block', re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { name: 'bearer-in-url', re: /[?&](?:api[_-]?key|access[_-]?token|token)=[A-Za-z0-9._-]{12,}/i },
]);

/** The folder of the captures, their sources and the ledger, as a ZIP path. */
const RAW_FOLDER = 'project/research/raw/';

/**
 * The project's files the kit writes from what it captured, as ZIP paths: the tables the collector fills, the map, the brief
 * and the timeline drafted from them, the witness log and the audits.
 */
const FROM_CAPTURES = Object.freeze([PATHS.evidence, PATHS.sources, PATHS.map, PATHS.brief, PATHS.timeline, PATHS.witnesses, PATHS.audits]
  .map((rel) => `project/${rel}`));

/** Whether `name` is one of them, the copy a redraft kept of one (`keepBackup`), or a file the producer makes, which quotes the gate. */
function fromCaptures(name) {
  return PACKAGE_HOLDS.makes.includes(name) || FROM_CAPTURES.some((at) => name === at || name.startsWith(`${at}/`) || name.startsWith(`${at}.bak-`));
}

/**
 * The text a page printed, of a file below research/raw/: the body of a capture, as the kit reads one (`readCaptures`), and ''
 * of any other. A capture's front matter and the ledger hold the address the page was asked for at, which may carry the
 * operator's own token (ADR-0301).
 */
function printed(name, body) {
  if (!name.startsWith(RAW_FOLDER) || /^\.|\/|\.source\.html$/.test(name.slice(RAW_FOLDER.length))) return '';
  const { front, body: page } = parseCapture(body.toString('utf8'));
  return front.url ? page : '';
}

/** The characters looked at, at most, to find in the captures what the kit's own files hold: sixty texts in 140 MB, a thousand in 8. */
const MAX_COMPARED = 2 ** 33;

/**
 * `text` as its page shows it, for one comparison: without Markdown's marks and invisible characters. The kit takes marks out
 * of the sentence it drafts, and a person types none of them.
 */
const shown = (text) => text.replace(/[*_`~\\\u00AD\u200B-\u200F\u2060\uFEFF]+/g, '');

/**
 * Every match of a credential pattern in `body`, `{ pattern, line, texts }`, a pattern at a time, in order. `texts` is what
 * a page has to print for the match to be its own: the text matched, and after a PEM header, which marks a key and is none,
 * each line of the key below it, up to its last. A body of more than 512 KB is not read, nor a binary one, as `docs/` travels
 * whole, and one vendored DLL carrying the PEM marker it parses had failed a package with no secret in it (ADR-0128).
 */
function* shapesIn(body) {
  if (body.length > 512 * 1024 || looksBinary(body)) return;
  const text = body.toString('utf8');
  for (const { name, re } of SECRET_PATTERNS) {
    let line = 1;
    let from = 0;
    for (const { 0: matched, index } of text.matchAll(new RegExp(re, `${re.flags}g`))) {
      line += text.slice(from, index).split('\n').length - 1;
      from = index;
      const texts = [matched];
      if (matched.endsWith('-----')) {
        const [below] = text.slice(index + matched.length).split('-----', 1);
        texts.push(...below.match(/[A-Za-z0-9+/=]{40,}/g) ?? []);
      }
      yield { pattern: name, line, texts };
    }
  }
}

/**
 * The credentials the text of a package's `files` holds - `[name, body]` each - as `[{ fails, kind, message, path, remedy }]`,
 * none quoted, and a key's shape with its `pattern` and the lines it is `at`: the package fails for one that `fails`, and says the
 * others as warnings (the review from six points of view, 2026-12-24, F-19; ADR-0301). `doctor` judges a project by it too.
 *
 * A match of a key's shape fails it, as ADR-0032 decided - a package has reached a runner's disk and an artifact store by
 * the time it is judged - but for text a page printed: a page may print such a string as its example or its own public key,
 * as `doctor`'s scan leaves `research/raw/` out for (ADR-0140), and a capture is never edited. Every package of such a corpus
 * failed, with "rotate it, then regenerate the artifact without it" for a remedy nobody could follow, and the collector lost
 * a corpus it had paid for. So a match below `research/raw/` is a warning, and so is one in a file the kit writes from there
 * (`fromCaptures`) where a captured page prints the text (`printed`, `shown`). Each match is judged, so none stands behind
 * another. A key this machine holds itself (`heldKeys`, `[{ name, value }]`, which the caller reads) is no example wherever it
 * stands, so that very value fails the package in any file, captures, large files and binaries among them.
 */
export function credentialsIn(files, heldKeys = []) {
  const all = [...files].map(([name, body]) => ({ name, body, holds: heldKeys.filter((held) => body.includes(held.value)) }));
  const unprinted = new Set();
  for (const { name, body } of all) if (fromCaptures(name)) for (const { texts } of shapesIn(body)) for (const text of texts) unprinted.add(shown(text));
  const purse = { left: MAX_COMPARED };
  for (const { name, body, holds } of all) {
    // A capture that holds a key of this machine's is in no package, so it speaks for nothing in one.
    if (!unprinted.size || holds.length) continue;
    const page = shown(printed(name, body));
    if (page.length * unprinted.size > purse.left) break;
    for (const text of unprinted) if (holdsWithin(purse, page, text)) unprinted.delete(text);
  }

  const found = [];
  for (const { name, body, holds } of all) {
    for (const held of holds) {
      found.push({ fails: true, kind: 'a key this machine holds', path: name,
        message: `${name} holds the value of ${held.name}, a key this machine holds`,
        remedy: 'revoke that key where it was issued and set the new one here, then package the project again: nobody edits a capture, and the old value is then no key' });
    }
    const matches = new Map();
    for (const { pattern, line, texts } of shapesIn(body)) {
      const captured = name.startsWith(RAW_FOLDER) || (fromCaptures(name) && !texts.some((text) => unprinted.has(shown(text))));
      const key = `${pattern} ${captured}`;
      if (!matches.has(key)) matches.set(key, { pattern, captured, lines: new Set() });
      matches.get(key).lines.add(line);
    }
    for (const { pattern, captured, lines } of matches.values()) {
      const at = `${name}:${[...lines].slice(0, 10).join(', ')}${lines.size > 10 ? ` (${lines.size} lines in all)` : ''} ${lines.size === 1 ? 'matches' : 'match'}`;
      const message = `${at} the ${pattern} credential pattern`;
      const about = { kind: `the ${pattern} credential pattern in a file's text`, path: name, pattern, at };
      found.push(captured
        ? { ...about, fails: false, message: `${message}, in text research/raw/ holds`, remedy: 'read that text before it goes to anybody else: a page may print such a string as an example, or have one in its address. research/raw/ is never edited, so if it is a credential in use, revoke it where it was issued' }
        : { ...about, fails: true, message, remedy: 'treat the credential as compromised and rotate it, then regenerate the artifact without it' });
    }
  }
  return found;
}

// ---------------------------------------------------------------- format eras

/** Values that belong to the other major (ADR-0107), each named with the one that belongs here. */
function eraProblems(manifest, major) {
  const out = [];
  if (major >= 2 && manifest?.state === 'HUMAN_REVIEW_REQUIRED') {
    out.push('state HUMAN_REVIEW_REQUIRED was renamed REVIEW_REQUIRED in format 2.0.0; a 2.x package cannot carry the old name');
  }
  if (major >= 2 && manifest?.review?.by === 'human') {
    out.push('review.by "human" was retired in format 2.0.0: the review is the agent\'s, and a 2.x package declares "agent" or "undeclared"');
  }
  if (major < 2 && manifest?.state === 'REVIEW_REQUIRED') {
    out.push('state REVIEW_REQUIRED is a format 2.0.0 name; a 1.x package says HUMAN_REVIEW_REQUIRED');
  }
  return out;
}

// ---------------------------------------------------------------- authorization

/**
 * The central rule of this format, in one function so it has one implementation.
 *
 * An AI or application may build only when
 *   state === 'APPROVED_BRIEF' && gate.verdict === 'PASS' && buildAuthorized === true
 * and every supporting field agrees. The schema already refuses most of these through
 * if/then/else; this repeats them because a manifest is checked by more than the schema,
 * and the one rule the whole format exists to carry should not live only in a JSON file.
 */
export function authorizationProblems(manifest) {
  const out = [];
  const approved = manifest.state === 'APPROVED_BRIEF';
  const claims = manifest.buildAuthorized === true || manifest.gate?.buildAuthorized === true;

  if (!approved && claims) {
    out.push(`state is ${manifest.state} but an authorization field is true; only APPROVED_BRIEF may authorize a build`);
    return out;
  }
  if (!approved) return out;

  const required = [
    [manifest.kind === 'APPROVED_RESEARCH', `kind is ${manifest.kind}, but an approved brief must be APPROVED_RESEARCH`],
    [manifest.buildAuthorized === true, 'state is APPROVED_BRIEF but buildAuthorized is not true'],
    [manifest.review?.mapClassified === true, 'the research map has not been classified'],
    [manifest.review?.findingsReviewed === true, 'the collected findings have not been reviewed'],
    [manifest.review?.briefReviewed === true, 'the brief has not been reviewed'],
    [manifest.gate?.verdict === 'PASS', `the gate verdict is ${manifest.gate?.verdict}, not PASS`],
    [manifest.gate?.buildAuthorized === true, 'gate.buildAuthorized is not true'],
    [(manifest.gate?.blockingFindings ?? []).length === 0, `the gate records ${(manifest.gate?.blockingFindings ?? []).length} blocking finding(s)`],
  ];
  for (const [ok, message] of required) if (!ok) out.push(message);
  return out;
}

/**
 * The note on a package whose gate is stricter than the portable baseline's, naming the policy
 * that makes the difference (ADR-0221). Only the kit's own finding names are quoted: a manifest's
 * blocking codes are package text, so they are matched against the baseline's, never echoed.
 */
function belowBaseline(manifest, derived) {
  const codeOf = (finding) => `${finding.rule}${finding.kind ? `/${finding.kind}` : ''}`;
  const policy = (derived.verdict?.warnings ?? []).filter((f) => EVIDENCE_POLICY_CHECKS.includes(f.check));
  const recorded = (manifest.gate?.blockingFindings ?? []).map((f) => f.code);
  const gives = derived.buildAuthorized
    ? `${derived.state} from the same corpus and would authorize building`
    : `${derived.state} from the same corpus, its gate passing`;
  const stands = 'The package\'s own verdict stands: a validator never upgrades one (ADR-0160, ADR-0221).';
  if (recorded.length && recorded.every((code) => policy.some((f) => codeOf(f) === code))) {
    const named = [...new Set(policy.filter((f) => recorded.includes(codeOf(f))).map((f) => `${f.check}/${f.rule}`))];
    return `its producer's machine policy decided this package: the gate failed on ${named.join(', ')}, `
      + `which evidencePolicy strict fails and the portable baseline only reports, so the baseline derives ${gives}. ${stands}`;
  }
  return `the package records gate ${manifest.gate.verdict} where the portable baseline derives ${gives}: `
    + 'its producer judged it by a stricter policy (evidencePolicy strict fails transport-provenance, capture-completeness '
    + `and corroboration warnings the baseline only reports), by a gate that did not run, or by another kit version's checks. ${stands}`;
}

// ---------------------------------------------------------------- provenance

/**
 * Write `project/` out of the buffers, and nothing else. Each file is made, never written over: two names that are one file
 * on this machine are refused by name before this (`pathKey`, ADR-0197), and of a pair those rules miss, the later entry
 * would otherwise be the one the checks read. It is an error here, which blocks the package.
 */
function materializeProject(workdir, bodies) {
  const projectRoot = path.join(workdir, 'project');
  for (const [name, body] of bodies) {
    if (!name.startsWith('project/')) continue;
    const rel = name.slice('project/'.length);
    const target = path.join(projectRoot, ...rel.split('/'));
    // Belt and braces. `checkEntryName` already refused every traversal, but this is the
    // one place bytes become a filesystem path, and a containment check here costs one
    // comparison and removes the need to trust a check made three hundred lines earlier.
    const resolved = path.resolve(target);
    if (resolved !== path.resolve(projectRoot) && !resolved.startsWith(path.resolve(projectRoot) + path.sep)) {
      throw new Error(`refusing to write ${name} outside the temporary project directory`);
    }
    try {
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      fs.writeFileSync(resolved, body, { flag: 'wx' });
    } catch (err) {
      // A file or a folder where this one is to be, or a file where a folder above it is to be. In words, without the
      // temporary path node's own message names.
      if (err?.code !== 'EEXIST' && err?.code !== 'ENOTDIR') throw err;
      throw new Error(`on this machine ${name}, or a folder it is in, is the same file or folder as another entry of the package, so it was not written`);
    }
  }
  return projectRoot;
}

/** Reuse the kit's own chain and handoff logic rather than reimplementing either. */
function provenanceProblems(projectRoot) {
  const out = [];
  let corpus;
  try {
    corpus = readCorpus(projectRoot);
  } catch (err) {
    out.push({ code: 'LEDGER-INVALID', kind: 'a corpus that does not read', message: `the packaged corpus could not be read: ${err.message}`, path: 'project/', remedy: 'regenerate the artifact from a project that passes `handoff.mjs`' });
    return out;
  }

  const handoff = verifyHandoff(projectRoot, { corpus, packaged: true });
  for (const finding of handoff.findings) {
    if (finding.severity !== 'fail') continue;
    const code = finding.name === 'handoff-ledger-missing' ? 'LEDGER-MISSING'
      : finding.name === 'handoff-ledger-empty' ? 'LEDGER-INVALID'
        : finding.name === 'handoff-capture-missing' ? 'CAPTURE-MISSING'
          : finding.kind === 'modified' || finding.kind === 'line-endings' ? 'CAPTURE-HASH-MISMATCH'
            : 'LEDGER-INVALID';
    out.push({
      code,
      // The rule, for the limit (ADR-0263, amended): handoff's finding, and what a chain finding found - its rule, which
      // handoff keeps beside the finding, then the rule's kind. Every rule of the chain check was one kind, so 101 entries
      // naming a missing capture hid one naming a path outside the project (the phase-2 review of the remote route, round
      // 4, 2026-11-13, R4-F8; ADR-0263, amended again). The rules are the chain check's constants, never package text.
      kind: `handoff's ${finding.name}${finding.rule ? `/${finding.rule}` : ''}${finding.kind ? `/${finding.kind}` : ''}`,
      message: finding.detail,
      path: 'project/research/',
      remedy: code === 'CAPTURE-HASH-MISMATCH'
        // Named separately because the cause differs and so does the fix: a rewritten
        // line ending is not tampering, and telling somebody to re-collect for it wastes
        // credits on evidence that is already correct.
        ? 'a capture no longer matches the hash taken when it was fetched; if the package travelled through a tool that rewrites line endings, repackage with the bytes as collected'
        : 'regenerate the artifact from a project that passes `handoff.mjs`',
    });
  }
  return out;
}
