// core.mjs - generic primitives and the artifact constants. Knows no semantics.
//
// Everything here is either a filesystem/path/date/string helper or a name: where an
// artifact lives and what its table header is. No module below this one decides
// anything about research, gates, or evidence.

import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

// ---------------------------------------------------------------- paths

/**
 * Where this process stood when it started, and the names of the environment variables
 * that can move the temp folder. Both exist for `tempBase()` below.
 *
 * The cwd is read once, here, at module load - which is process start for every bin that
 * imports this file - because a relative TMPDIR means "relative to where I was when I
 * typed the command", and a later `chdir` must not change what it resolves to.
 */
const START_CWD = (() => {
  try { return process.cwd(); } catch { return '.'; }   // a deleted cwd makes process.cwd() throw
})();

/** TMPDIR is the POSIX name; TEMP and TMP are what Windows reads. */
const TEMP_ENV_NAMES = Object.freeze(['TMPDIR', 'TEMP', 'TMP']);

/** Every artifact the kit knows, project-relative and POSIX-spelled. */
/**
 * The kit's version - the one place it is stated (ADR-0116). The MCP server announces it, doctor
 * reports it, the changelog has an entry for it, and a release is tagged `v<KIT_VERSION>`.
 */
export const KIT_VERSION = '0.9.5';

/**
 * The one order for identifiers - slugs, file names, ids, ISO dates: by UTF-16 code unit
 * (`lib/release/order.mjs`, so the ported validators may use it too). `localeCompare` with no
 * locale named reads the machine's, and the order then differed from machine to machine
 * (break-test PR #185, 2026-10-01).
 */
export { compareText } from './release/order.mjs';

export const PATHS = Object.freeze({
  agents: 'AGENTS.md',
  architecture: 'docs/ARCHITECTURE.md',
  gitattributes: '.gitattributes',
  kit: 'research/kit.json',

  discovery: 'research/DISCOVERY.md',
  map: 'research/MAP.md',
  evidence: 'research/EVIDENCE.md',
  sources: 'research/SOURCES.md',
  timeline: 'research/TIMELINE.md',
  brief: 'research/BRIEF.md',
  plan: 'research/plan.json',
  // Opt-in third-party witnesses for captures (ADR-0106). Outside raw/ and the ledger, so a
  // witness can never alter or fail a capture; not a dotfile, so it travels with git.
  witnesses: 'research/witnesses.jsonl',

  raw: 'research/raw',
  audits: 'research/audits',

  ledger: 'research/raw/.fetches.jsonl',
  lock: 'research/raw/.fetches.lock',
  usage: 'research/raw/.usage.jsonl',
  failures: 'research/raw/.failures.jsonl',
  diagnostics: 'research/raw/.diagnostics.jsonl',

  overrides: 'research/overrides.log',
  gateOff: 'research/GATE_OFF',
});

/** The table headers the corpus reader and every writer agree on. */
export const HEADERS = Object.freeze({
  unknowns: ['ID', 'Unknown', 'Why it blocks the build', 'Status', 'Evidence'],
  evidence: ['ID', 'Retrieved', 'Type', 'URL', 'Finding', 'Raw'],
  sources: ['URL', 'Type', 'Title', 'Retrieved', 'Used for'],
  subtopics: ['ID', 'Subtopic', 'Why it matters', 'Status', 'Covered by'],
});

export const GENESIS = '0'.repeat(64);

/** Join project-relative POSIX names onto an absolute root. */
export function resolve(root, rel) {
  return path.join(root, ...String(rel).split('/'));
}

/**
 * A path the operator typed: absolute as it is, anything else inside the project. `resolve`
 * joins its argument onto the root, so `--plan /tmp/x/plan.json` became `<root>/tmp/x/...`
 * and "does not exist" (found 2026-09-28; `prior --file` had the same join).
 */
export function operatorPath(root, typed) {
  const text = String(typed);
  return path.isAbsolute(text) ? path.normalize(text) : resolve(root, text);
}

/** The inverse: an absolute path back to its POSIX project-relative name. */
export function relative(root, abs) {
  return path.relative(root, abs).split(path.sep).join('/');
}

/** A name is inside the project when it does not climb out of it. */
/**
 * The user's home directory, absolute. HOME wins when it is set to an absolute path - tests
 * and operators redirect it that way - and otherwise the account's passwd entry is used.
 * os.homedir() returns HOME even when it is EMPTY, which made every machine path relative
 * to whatever folder a command ran in (found 2026-09-28). On Windows, with USERPROFILE
 * empty, it THROWS instead (uv_os_homedir ENOENT, seen on windows-latest CI) - and it was
 * called at import, so every kit command crashed there. Both fall back to the account.
 */
export function homeDir() {
  let home = '';
  try { home = os.homedir(); } catch { /* Windows, empty USERPROFILE: fall back below */ }
  if (home && path.isAbsolute(home)) return home;
  try {
    const passwd = os.userInfo().homedir;
    if (passwd && path.isAbsolute(passwd)) return passwd;
  } catch { /* no passwd entry: nothing better to offer */ }
  return home;
}

export function isInside(root, abs) {
  const rel = path.relative(root, abs);
  // A name that only begins with two dots, `..notes`, is one inside (Fable's review, 2026-12-24, F-86).
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/**
 * The temp folder, ABSOLUTE.
 *
 * `os.tmpdir()` hands back TMPDIR verbatim, and node accepts a RELATIVE one - `TMPDIR=.`,
 * `TMPDIR=./tmp`, a Makefile that exports the folder before it creates it. `fs.mkdtemp`
 * then resolves it against the cwd at the moment of the call, so a relative TMPDIR plus a
 * `process.chdir()` scatters scratch directories: each is created relative to whichever
 * directory was current at that call, and the path handed back is relative to a cwd that
 * has since moved.
 *
 * Worse, it disagrees across processes. Every child this kit spawns - git, sh, python, the
 * kit's own CLIs - re-resolves the same relative TMPDIR against ITS cwd, so the folder the
 * parent just made is not the folder the child looks in. On this kit that was 21 red tests,
 * and one worse than red: `materializeIndex` threw
 * `ENOENT: mkdtemp 'reltmp/fetchproof-index-XXXXXX'`, which the commit gate reports as an
 * internal error and FAILS OPEN on - a machine exporting a relative TMPDIR quietly stopped
 * being gated (found 2026-09-29, break-test).
 *
 * So: resolve against the cwd this process STARTED in, which is what the operator meant and
 * does not drift as the process moves; and publish the absolute answer back through the
 * environment, which is the only channel every descendant reads. With the platform default,
 * or any absolute TMPDIR, this is exactly what `os.tmpdir()` returned.
 *
 * Deliberately not memoised: tests legitimately repoint TMPDIR at a private folder mid-run
 * to count what a verdict leaves behind, and a cached answer would quietly judge a
 * directory nobody was looking at.
 */
export function tempBase() {
  const raw = os.tmpdir();
  if (path.isAbsolute(raw)) return path.resolve(raw);

  const abs = path.resolve(START_CWD, raw);
  for (const name of TEMP_ENV_NAMES) {
    if (process.env[name] !== undefined && !path.isAbsolute(process.env[name])) process.env[name] = abs;
  }
  return abs;
}

/**
 * How much room the temp folder actually has, in words.
 *
 * The probe in `bin/selftest.mjs` answers "can this folder be used at all". A volume that
 * is writable and full answers YES and then fails every test that writes anything - so
 * when a red suite is dominated by ENOSPC this is the number the reader needs, and
 * `statfsSync` is the only way to get it without writing until the disk says stop.
 *
 * It lives here, beside `tempBase()`, because this is the module that owns the temp folder
 * and the only one that already imports `node:os`. It was first written inside
 * `bin/selftest.mjs`, which does NOT - so the branch it exists for threw
 * `ReferenceError: os is not defined` and took the red summary down with it, leaving a
 * stack trace where the diagnosis belonged (found 2026-09-29, break-test, reproduced with
 * a 1 MiB TMPDIR: 659 of 671 failures ENOSPC, then the crash). A function whose whole job
 * is to explain a failure must not be able to fail.
 */
export function tempFreeSpace() {
  const base = tempBase();
  const measured = 'a green run of this suite peaked at 52 MiB of scratch, measured 2026-09-29';
  try {
    const stat = fs.statfsSync(base);
    const mib = (stat.bavail * stat.bsize) / 1048576;
    return `the temp folder ${base} has ${mib < 10 ? mib.toFixed(1) : Math.round(mib)} MiB free, and ${measured}. `
      + 'Point TMPDIR (TEMP and TMP on Windows) at a folder with room, and run again.';
  } catch {
    return `check the free space on the volume holding ${base}; ${measured}. `
      + 'Point TMPDIR (TEMP and TMP on Windows) at a folder with room, and run again.';
  }
}

/** git's four switches for how it reads every pathspec (git(1)): under the first, `:(exclude)` and a glob are plain names. */
export const PATHSPEC_SWITCHES = Object.freeze(['GIT_LITERAL_PATHSPECS', 'GIT_GLOB_PATHSPECS', 'GIT_NOGLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS']);

/**
 * The names that give git another repository, or another part of one, than the folder it is asked in: its folder, its work
 * tree, the folder its worktrees share, its index, its objects and its refs (git(1), "The Git Repository"), and what git hands
 * an alias or a hook beside them: the prefix, and GIT_IMPLICIT_WORK_TREE, which says that GIT_DIR has no work tree. One list
 * for the commit gate's scratch and its suite run, the edit hook, auto-collect and the panel's guard of a key (ADR-0296); each
 * asks about a folder, and none of these is about that folder. The gate and the hook each kept a list of the same seven names,
 * without GIT_REFERENCE_BACKEND, under which the gate's scratch wrote the committer's own refs - a commit made on one branch
 * landed on another; auto-collect and the guard dropped none (the phase-2 review of the tests and harness, round 7,
 * 2026-12-23, findings 1 and 4). And GIT_IMPLICIT_WORK_TREE, left behind once GIT_DIR was taken out, took the work tree from
 * the merge that a pull starts: a panel started by an alias typed in a bare repository's folder never collected for a worktree
 * of it (round 8, 2026-12-24, finding 7).
 *
 * Left out, of the names git(1) documents there: GIT_CEILING_DIRECTORIES and GIT_DISCOVERY_ACROSS_FILESYSTEM, the operator's
 * bounds on where git looks; GIT_INDEX_VERSION, GIT_DEFAULT_HASH and GIT_DEFAULT_REF_FORMAT, the format of what git makes; and
 * GIT_NAMESPACE, which the far end of a push or a pull reads, as it does for the operator's own. Of those git lists as a
 * repository's own (`git rev-parse --local-env-vars`): its config (`git -c` hands one on on purpose), and what changes how a
 * repository's history is read, not which one it is. The harness drops all of git's list, as the suite's own repositories
 * must read as nothing else says (`LEAKED_GIT_CONTEXT`, test/harness.mjs).
 */
export const REPOSITORY_NAMES = Object.freeze(['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_REFERENCE_BACKEND', 'GIT_PREFIX', 'GIT_IMPLICIT_WORK_TREE']);

const CHOOSING_NAMES = Object.freeze(['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR']);

/**
 * The names in `env`, as it spells them, that choose a repository. The rest of `REPOSITORY_NAMES` move a part of one, and a
 * shell that sets such a part alone means the repository it stands in. So where none of these three is set, what asks which
 * repository is a folder's leaves the environment as it is (`repositoryOf`, lib/auto-collect.mjs; `askedOf`, lib/machine.mjs):
 * with the part taken out, a project whose index the shell keeps elsewhere waited for ever, and one whose objects it keeps
 * elsewhere was given a commit that shell's git could not read (the phase-2 review of the tests and harness, round 8,
 * 2026-12-24, finding 6). An index git only lent is the exception (`ownIndex`).
 */
export function repositoryChosenBy(env = process.env) {
  return Object.keys(env).filter((name) => CHOOSING_NAMES.includes(name.toUpperCase()));
}

/**
 * A copy of `env` without `names`, which are given in upper case and removed in any letter case, as Windows reads a name.
 * A copy of the environment is a plain object, whose `delete` takes the one spelling it is given, and git there reads a
 * `git_dir` left in it as GIT_DIR: the commit gate built its scratch over the committer's own repository, and the
 * scratch's `git init` made that repository bare (found beside finding 3 of the phase-2 review of the tests and harness,
 * round 6, 2026-12-23). Elsewhere such a name is one nothing reads, so the rule is one rule everywhere.
 */
export function envWithout(names, env = process.env) {
  const gone = new Set(names);
  return Object.fromEntries(Object.entries(env).filter(([name]) => !gone.has(name.toUpperCase())));
}

/**
 * `env` without an index git only lent: a GIT_INDEX_FILE, in any letter case, whose value ends in `.lock` or names no file. A
 * relative value is read from `top`, the top of the work tree, as git reads it from any folder of one. `git commit -a` and
 * `git commit <path>` hand their editor and their hooks such an index, and it is gone once the commit is over: a panel started in
 * that editor's terminal read every file as deleted and waited for ever, and its pull left the builder's requests staged as
 * deleted (the phase-2 review of the tests and harness, round 9, 2026-12-24, finding 1; ADR-0296).
 */
export function ownIndex(env, top) {
  const lent = (name, value) => name.toUpperCase() === 'GIT_INDEX_FILE' && (value.endsWith('.lock') || !isRegularFile(path.resolve(top, value)));
  return Object.fromEntries(Object.entries(env).filter(([name, value]) => !lent(name, String(value))));
}

/** Which of GIT_DIR and GIT_WORK_TREE `env` gives as no full path. By both in full, git says from any folder whose work tree it is. */
export function notInFull(env) {
  const given = new Map(Object.entries(env).map(([name, value]) => [name.toUpperCase(), String(value)]));
  return ['GIT_DIR', 'GIT_WORK_TREE'].filter((name) => !path.isAbsolute(given.get(name) ?? ''));
}

/**
 * The environment git is asked in wherever the kit reads its answer or its words: `env` without `names`, and without git's
 * traces and redirects, in any letter case. A trace (GIT_TRACE and its kin) stands on standard error beside git's reason, and
 * was taken for it; and GIT_REDIRECT_STDERR, which Git for Windows reads - `2>&1` is the usual advice to a PowerShell that
 * shows git's stderr as errors - puts the reason on standard output, where it was not looked for (the phase-2 review of the
 * tests and harness, round 7, 2026-12-23, findings 7 and 8; ADR-0296).
 */
export function askingGit(names = [], env = process.env) {
  return Object.fromEntries(Object.entries(envWithout(names, env)).filter(([name]) => !/^GIT_(?:TRACE|REDIRECT_)/i.test(name)));
}

/**
 * Does `abs` REALLY land inside `root`, with every symlink on both sides resolved?
 * (ADR-0076.) `isInside` compares spellings; git stores symlinks, so a cloned corpus can
 * spell research/raw/x.md and land on ~/.ssh/id_rsa. Anything that cannot be resolved -
 * a dangling link, a vanished file - is not inside.
 *
 * `realRoot` is `fs.realpathSync(root)`, for a caller that asks about many files under one root
 * and has resolved it once: `verifyLedger` resolved the root again for every entry, each time a
 * walk of every folder above it (independent audit 2026-11-04, FP-016 (E-2); ADR-0220). It is
 * Node's pair's root; the system's resolution of the root is one call, made each time, as
 * `leadsOut` makes it.
 *
 * Both are resolved as a pair, by one engine, as the kit's one rule resolves them (`realPair`, `leadsOut`, ADR-0270), the
 * long-path prefix dropped: with `audit` started in a working folder spelled with it, `fs.realpathSync` threw EISDIR for
 * the root and every file, so every index.json was outside - `--list` listed nothing, and a link at index.json to a file
 * of the project was told "remove the link" (the peer's re-review of 5e8af0b, 2026-11-13, C64-F7). Resolved by Node's
 * walk first, each side alone, a junction to a volume-GUID target at research/raw read as a folder of the project, so the
 * captures outside were read and evidence-context printed one (the peer's re-review of 4b2f412, 2026-11-15, C75-F5); and
 * from a working folder spelled as a share of this machine's own drive an in-project junction on the captures' path led
 * to the drive's spelling, outside the share's, so the captures the collector judged its own were outside to their
 * readers, and every run paid for each page again (the phase-2 review of the locks, round 9, 2026-11-15, F2).
 */
export function realInside(root, abs, { realRoot = null } = {}) {
  const pair = realPair(root, abs, { realRoot });
  return pair !== null && isInside(pair.root, pair.file);
}

/**
 * The real paths of the project at `root` and of `abs`, `{ root, file }`, by one engine: the system's
 * (`fs.realpathSync.native`), and Node's (`realPath`) where the system cannot resolve the root - or null where that
 * engine cannot resolve `abs`, or, under a root the system names by a share, where a link on the way to `abs` is one
 * the system named by its own name (`blindLink`). The pair `leadsOut` judges by where the system resolves both;
 * `realRoot` is Node's root.
 */
export function realPair(root, abs, { realRoot = null } = {}) {
  const top = plainPath(path.resolve(String(root)));
  const rootNative = resolvedBy(fs.realpathSync.native, top);
  if (rootNative.real !== undefined) {
    const at = plainPath(path.resolve(String(abs)));
    const atNative = resolvedBy(fs.realpathSync.native, at);
    if (atNative.real === undefined || blindLink(rootNative.real, top, at) !== null) return null;
    return { root: rootNative.real, file: atNative.real };
  }
  try {
    return { root: realRoot ?? realPath(root), file: realPath(abs) };
  } catch {
    return null;
  }
}

const BACKSLASH = String.fromCharCode(92);

/**
 * `p` without the prefix Windows reads before a path to lift its length limit or to name a device - two backslashes, a
 * question mark or a dot, a backslash - where a drive letter follows, and as two backslashes where `UNC` and a share
 * follow; anywhere else, and off Windows, `p` as it is. Node's `fs.realpathSync` walks a path's names itself and cannot
 * walk one so spelled: it threw EISDIR for a working folder a program started the kit in that way (C64-F7, ADR-0270).
 * `platform` is the tests' seam.
 */
export function plainPath(p, { platform = process.platform } = {}) {
  const text = String(p ?? '');
  if (platform !== 'win32') return text;
  for (const mark of ['?', '.']) {
    for (const sep of [BACKSLASH, '/']) {
      const lead = `${sep}${sep}${mark}${sep}`;
      if (!text.startsWith(lead)) continue;
      const rest = text.slice(lead.length);
      if (/^[A-Za-z]:$/.test(rest.slice(0, 2)) && (rest.length === 2 || rest[2] === BACKSLASH || rest[2] === '/')) return rest;
      if (/^unc$/i.test(rest.slice(0, 3)) && (rest[3] === BACKSLASH || rest[3] === '/')) return `${BACKSLASH}${BACKSLASH}${rest.slice(4)}`;
    }
  }
  return text;
}

/**
 * The real path of `p`, the long-path prefix dropped (`plainPath`): `fs.realpathSync`'s, and where it cannot give one, the
 * system's own (`fs.realpathSync.native`); throws as `fs.realpathSync` throws where neither can. Node's walks a path's
 * names itself and cannot walk a working folder in the volume-GUID form (EISDIR) or the GLOBALROOT form (ENOENT), nor a
 * junction whose target is so spelled, which the system resolves (the peer's re-review of 063a9f6, 2026-11-14, C70-F1).
 */
export function realPath(p) {
  const plain = plainPath(p);
  try {
    return fs.realpathSync(plain);
  } catch (err) {
    try { return fs.realpathSync.native(plain); } catch { throw err; }
  }
}

/** `p`'s real path by `engine` - `fs.realpathSync` or its `.native` - as `{ real }`, or the code it failed with, `{ code }`. */
function resolvedBy(engine, p) {
  try { return { real: engine(p) }; } catch (err) { return { code: err?.code ?? 'EUNKNOWN' }; }
}

/** Is `real` the folder `rootReal` or inside it? Both real paths, of one engine. */
function within(rootReal, real) {
  return real === rootReal || isInside(rootReal, real);
}

/**
 * Under a root the system names by a share - its real path `rootReal` begins with two backslashes, not in the long-path
 * form - the nearest link on the path from `at` up to `top`, not `top` itself, that the system names by its own name,
 * its folder's real path and its name: a link the system did not resolve. Null for any other root, at once. A link is
 * one `lstat` sees, or a folder on another volume than the folder above it - a junction whose target is spelled in the
 * volume-GUID form, which Node reads as a plain folder. Over SMB the system names a junction whose target is on another
 * volume by its own name (MS-SMB2 3.3.5.20.1: the normalized name of a path that is not under the share's own folder is
 * refused, and the client then builds the name from the path's own parts), and for some ten seconds after any such
 * look through the share, by any process, every junction there: so its answer for such a name says nothing of where it
 * leads. Judged by that answer, a cross-volume junction in a project opened by the share of its drive was the project's
 * own: the readers read the folder it names, the package walk packed it, the collector wrote its captures and ledger
 * entries there and a plain install's mirror removed the operator's files through it (the phase-2 review of the locks,
 * round 10, 2026-11-27, F1 and F2). A look that fails here is left to the rule.
 */
function blindLink(rootReal, top, at) {
  const real = String(rootReal);
  if (!real.startsWith(`${BACKSLASH}${BACKSLASH}`) || real.startsWith(`${BACKSLASH}${BACKSLASH}?${BACKSLASH}`)) return null;
  for (let probe = at; probe !== top && isInside(top, probe); probe = path.dirname(probe)) {
    try {
      const up = path.dirname(probe);
      if (!fs.lstatSync(probe).isSymbolicLink() && fs.statSync(probe).dev === fs.statSync(up).dev) continue;
      if (path.relative(path.join(fs.realpathSync.native(up), path.basename(probe)), fs.realpathSync.native(probe)) === '') return probe;
    } catch { /* not on disk, or not to be looked at: the rule judges it */ }
  }
  return null;
}

/** The codes a look the system refused answers with, left to the reading or the writing that follows (ADR-0270). */
const REFUSED_LOOK = Object.freeze(['EACCES', 'EPERM', 'EBUSY']);

/**
 * Where a file or folder the kit reads or writes in the project at `root` leads, judged before a byte of it is read or
 * written (ADR-0270): null where it is the project's own - nothing there yet, under folders of the project; or a file,
 * a folder or a link whose real path is inside the project - else `{ problem, link }`:
 *   'outside'  - its real path, or the real path of the nearest folder above it on disk, is outside the project: a link
 *                at the name (a symbolic link, a junction, any reparse point the system resolves), or one on the path
 *   'dangling' - a link at the name or on the path names nothing: written through, it would create the file it names,
 *                wherever that is, and read through, it holds nothing of the project's
 *   'loop'     - a link at the name or on the path leads back to itself: nothing is behind it, and waiting never ends it
 *   'unresolved' - neither Node's resolution nor the system's gives a real path for the project's folder, or for the
 *                nearest thing on disk at the name, though it is there - or the system's gives none for it under a
 *                root it resolved, and did not refuse the look; or, under a root the system names by a share, a link
 *                on the path is one it named by its own name (`blindLink`): where it leads is not known
 * `link` is the nearest link on the path from the name up to the root - the name itself where the name is one - or null.
 * The name itself is judged by its spelling first: one that climbs out of the project is `outside`.
 *
 * The root and the name are resolved as a pair, by one engine: the system's (`fs.realpathSync.native`), and Node's
 * (`fs.realpathSync`) for both where the system's cannot resolve the root or refuses to look at the name. Node's, judged
 * alone, failed for a working folder spelled in the volume-GUID or the GLOBALROOT form, and every such failure was read
 * as the project's own: from such a working folder a linked-out plan.json was read and `audit --force` wrote outside the
 * project through a junction at research/audits; and it reads a junction whose target is spelled in the volume-GUID form
 * as a plain folder of the project (the peer's re-review of 063a9f6, 2026-11-14, C70-F1). A symbolic link with such a
 * target was called one that names nothing (C70-F3), and with the root spelled as a share of this machine's own drive an
 * in-project junction was outside (C70-F2). A link names nothing only where the system says nothing is there. The
 * system's names the root and the name alike - by the volume's name and the long names, as GetFinalPathNameByHandle
 * gives a final path - so a subst drive, a mapped drive or a short 8.3 name in a working folder's spelling is the same on
 * both sides; the readers that ask whether a file is inside the project by its real path ask by the same pair
 * (`realInside`). But not every link: over a share, the system names a junction whose target is on another volume by
 * its own name - and for some seconds after such a look, every junction on that share - so under a root it names by a
 * share, a link it named so is `unresolved` (`blindLink`), and the readers' pair is none: the share's answer read such a
 * junction as a folder of the project (the phase-2 review of the locks, round 10, 2026-11-27, F1 and F2). And where the
 * system resolves the root and fails at the name with any code but a refusal of the look, the name is `unresolved`:
 * Node's pair there read a junction to a volume-GUID target as a folder of the project (the peer's re-review of 4b2f412,
 * 2026-11-15, C75-F8).
 *
 * One rule for every such file - the tables, the ledger and the logs beside it, the plan, kit.json, the contract, the
 * map, the brief, the override log, research/raw, the audits - shared by the collector, the readers, `doctor
 * --fix-arity`, the audit family and the render. They each judged their own, or nothing: a clone's link at
 * research/EVIDENCE.md or the ledger was written through to a file outside the project, after the page was paid for,
 * and a linked ledger, plan.json or kit.json was read by every reader, which printed JSON.parse's quote of its first
 * characters (the phase-2 review of the locks, round 7, 2026-11-13, F1, F3, F7 and F10; the peer's re-review of
 * 5e8af0b, C64-F2 and C64-F7). A link that stays inside the project is the project's (ADR-0076), and a project that
 * lives under a link is judged by its real path. A system refusal of the look itself (EACCES, EPERM, EBUSY) is not
 * judged here: the reading or the writing that follows names it. `realRoot`: the root's real path as `realPath` resolves
 * it, resolved once by a caller that judges many files (ADR-0220), for Node's pair - Node's walk of every folder above
 * the root; the system's resolution of the root is one call, made each time.
 */
export function leadsOut(root, abs, { realRoot = null } = {}) {
  const top = plainPath(path.resolve(String(root)));
  const at = plainPath(path.resolve(String(abs)));
  if (at !== top && !isInside(top, at)) return { problem: 'outside', link: null };
  let probe = at;
  for (;;) {
    try {
      fs.lstatSync(probe);
      break;
    } catch (err) {
      if (err?.code === 'ELOOP') return { problem: 'loop', link: nearestLink(top, probe) };
      if (err?.code !== 'ENOENT' && err?.code !== 'ENOTDIR') return null;
      const up = path.dirname(probe);
      if (up === probe || probe === top) return null;
      probe = up;
    }
  }
  const found = (problem) => ({ problem, link: nearestLink(top, probe) });
  // The system's pair: where it resolves the root and the name, its answer is the answer - but under a share, not for a
  // link it named by its own name (`blindLink`): where that leads is not known.
  const rootNative = resolvedBy(fs.realpathSync.native, top);
  const atNative = rootNative.real === undefined ? null : resolvedBy(fs.realpathSync.native, probe);
  if (atNative?.real !== undefined) {
    if (!within(rootNative.real, atNative.real)) return found('outside');
    const blind = blindLink(rootNative.real, top, probe);
    return blind === null ? null : { problem: 'unresolved', link: blind };
  }
  if (atNative?.code === 'ELOOP') return found('loop');
  if (atNative?.code === 'ENOENT' || atNative?.code === 'ENOTDIR') return found('dangling');
  // A name under a root the system resolved, which it cannot place for any other reason than a refused look - a
  // filesystem behind a link that gives no final path - is not known: Node's walk there would read a junction to a
  // volume-GUID target as a folder of the project.
  if (atNative && !REFUSED_LOOK.includes(atNative.code)) return found('unresolved');
  // Node's pair, where the system's cannot resolve the root, or refused to look at the name.
  const rootJs = realRoot !== null ? { real: realRoot } : resolvedBy(fs.realpathSync, top);
  if (rootJs.real === undefined && rootNative.real === undefined) return found('unresolved');   // it is there: no "own"
  const atJs = resolvedBy(fs.realpathSync, probe);
  if (rootJs.real !== undefined && atJs.real !== undefined) return within(rootJs.real, atJs.real) ? null : found('outside');
  const code = atJs.code ?? atNative?.code;
  if (code === 'ELOOP') return found('loop');
  if (code === 'ENOENT' || code === 'ENOTDIR') return found('dangling');
  // A refusal of the look itself, by either engine, is left to the reading or the writing that follows; anything else is
  // not known.
  return [atJs.code, atNative?.code].some((failed) => REFUSED_LOOK.includes(failed)) ? null : found('unresolved');
}

/**
 * The nearest name from `at` up to `top`, not `top` itself, that is a link (a junction too), or null - a folder Node
 * reads as a folder that the system resolves elsewhere among them: a junction whose target is spelled in the volume-GUID
 * form, which Node takes for a mount point and reads as a plain folder (C70-F1).
 */
export function nearestLink(top, at) {
  for (let probe = at; probe !== top && isInside(top, probe); probe = path.dirname(probe)) {
    try { if (fs.lstatSync(probe).isSymbolicLink() || resolvedElsewhere(probe)) return probe; } catch { /* not on disk, or not to be looked at */ }
  }
  return null;
}

/** Does the system resolve the folder `p` to anything but its name in its folder's real path? False where it cannot say. */
function resolvedElsewhere(p) {
  try {
    if (!fs.lstatSync(p).isDirectory()) return false;
    return path.relative(path.join(fs.realpathSync.native(path.dirname(p)), path.basename(p)), fs.realpathSync.native(p)) !== '';
  } catch {
    return false;
  }
}

/**
 * What `leadsOut` found, in words: `{ what, fix }` - what the file is, from its project-relative name on, and the step
 * that ends it. They name the kit's own file and the link on its path, as the project names them, and never a byte or
 * a name the link points at.
 */
export function leadsOutWords(root, abs, judged) {
  const top = plainPath(path.resolve(String(root)));
  const name = (p) => relative(top, plainPath(path.resolve(String(p))));
  const link = judged?.link ? name(judged.link) : '';
  const self = Boolean(link) && link === name(abs);
  if (judged?.problem === 'loop') {
    const loop = 'a link that leads back to itself: nothing is behind it, and waiting does not change that';
    return {
      what: self ? `is ${loop}` : `cannot be reached - ${link || 'a link on its path'} is ${loop}`,
      fix: `remove the link ${link || 'on its path'}, or put a folder or a file of the project in its place, then run again`,
    };
  }
  if (judged?.problem === 'dangling') {
    return {
      what: self ? 'is a link that names nothing: written through, it would create the file it names, wherever that is'
        : `lies through the link ${link || 'on its path'}, which names nothing: written through, it would create the file it names, wherever that is`,
      fix: self ? 'remove the link, or put the file of the project in its place, then run again'
        : `remove the link ${link || 'on its path'}, or put a folder of the project in its place, then run again`,
    };
  }
  if (judged?.problem === 'unresolved') {
    return {
      what: `cannot be judged - the system gives no real path for ${link ? `the link ${link}` : 'it or for the project\'s folder'}, so where it leads is not known`,
      fix: link ? `replace the link ${link} with what it names, or open the project by its drive path, then run again`
        : 'open the project by its drive path, then run again',
    };
  }
  return {
    what: self ? 'is a link that leads out of the project'
      : link ? `leads out of the project through the link ${link}` : 'is not a file of this project by its real path',
    fix: self ? 'replace the link with what it names, or remove it, then run again'
      : `make ${link || 'each folder on its path'} a folder of the project, then run again`,
  };
}

/**
 * The refusal of a file `leadsOut` judged: `LINK_OUT`, its message naming the file as the project names it, what it is,
 * that nothing was read from it or written to it, and the step that ends it; `file` its absolute path, `link` the link
 * found and `problem` what was found. A named run refusal (`NAMED_RUN_REFUSALS`): every command that reads or writes
 * the project prints it as its message, exit 2.
 */
export function leadsOutRefusal(root, abs, judged) {
  const { what, fix } = leadsOutWords(root, abs, judged);
  const shown = relative(plainPath(path.resolve(String(root))), plainPath(path.resolve(String(abs))));
  const err = new Error(`${shown} ${what}. The kit reads and writes only the project's own files, so nothing was read from `
    + `it or written to it: ${fix}.`);
  err.code = 'LINK_OUT';
  err.file = path.resolve(String(abs));
  err.unreadable = what;   // as a `FILE_UNREADABLE` refusal says why, for a caller that names the file itself
  err.fix = fix;           // and the step, for one that words it so (auto-collect's waiting row)
  err.link = judged?.link ?? null;
  err.problem = judged?.problem ?? 'outside';
  return err;
}

/**
 * `abs`, the project's own file - or `LINK_OUT` thrown (`leadsOutRefusal`) where `leadsOut` finds it leads out of the
 * project, names nothing or loops. Every writer of a file the kit keeps in a project, and every reader that acts on one,
 * asks this before its first byte (ADR-0270).
 */
export function ownPath(root, abs, { realRoot = null } = {}) {
  const judged = leadsOut(root, abs, { realRoot });
  if (judged) throw leadsOutRefusal(root, abs, judged);
  return abs;
}

// ---------------------------------------------------------------- filesystem

export function exists(p) {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}

export function isDirectory(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** What the filesystem answers when a path does not exist: ENOTDIR is a file where a folder of the path should be. */
const ABSENT_CODES = Object.freeze(['ENOENT', 'ENOTDIR']);

/**
 * Whether `p` is there, with "the filesystem would not say" kept apart from "no":
 * `{ present: true }` when it exists (a directory, with `directory`), `{ present: false }` when it
 * does not - ENOENT, or ENOTDIR (Windows says ENOENT for a path through a file) - and
 * `{ present: null, error }` for any other failure: EACCES or EPERM on a folder this user may not
 * search, EIO, ELOOP. `exists` and `isDirectory` read every failure as absent, which is right for a
 * reader that wants a file it can use and wrong for the gate's question: an unreadable research/
 * answered "not gated", the allow direction (independent audit 2026-11-04, FP-033 (A-9)). Each
 * asks with the syscall they use - access(2), or stat(2) for a directory - so whatever either of
 * them sees, this sees.
 */
export function presence(p, { directory = false } = {}) {
  try {
    if (directory) return { present: fs.statSync(p).isDirectory() };
    fs.accessSync(p);
    return { present: true };
  } catch (error) {
    if (ABSENT_CODES.includes(error?.code)) return { present: false };
    return { present: null, error: error instanceof Error ? error : new Error(String(error)) };
  }
}

/**
 * A file this kit is willing to READ: a regular file, or a symlink pointing at one.
 *
 * Anything else has no end. `readFileSync` on a **fifo** blocks in `open()` until some
 * other process writes to it - forever, silently; on a character device such as
 * `dev/zero` or `dev/urandom` it allocates until the process is killed. Measured, not
 * supposed (found 2026-09-28,
 * break-test): with one fifo sitting in `research/raw/`, every entrypoint - `handoff`,
 * `preflight`, `audit`, `doctor`, `brief` and the commit `gate` - hung until killed, and
 * with the ledger symlinked to `/dev/zero` all of them died inside libstdc++ with
 * `std::bad_alloc` / SIGABRT. No diagnostic in either case: a hang prints nothing, and
 * SIGABRT prints a C++ exception rather than anything a person can act on.
 *
 * `statSync` follows symlinks on purpose. A symlink to a regular file outside the
 * project is still a file with an end, and refusing it here would be a behaviour change
 * for every caller that resolves a link today; what this rejects is only the kinds that
 * cannot be read to completion.
 */
export function isRegularFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

/**
 * Is this file's content binary? A NUL byte never occurs in text, in any encoding the kit
 * reads, so one in the first 8000 bytes - git's own heuristic, and its window - says the
 * bytes are an executable, an image, an archive: not prose to match credential patterns
 * against. Takes the bytes, or the string a UTF-8 read of them produced (NUL survives
 * that decode unchanged). A UTF-16 file reads as binary here, as it does to git without
 * an attribute saying otherwise.
 */
export const BINARY_PROBE_BYTES = 8000;

export function looksBinary(data) {
  if (Buffer.isBuffer(data)) return data.subarray(0, BINARY_PROBE_BYTES).includes(0);
  return String(data).slice(0, BINARY_PROBE_BYTES).includes('\u0000');
}

/**
 * Whether `part` stands in `text`, as `text.includes(part)` says, for what `purse.left` pays: one for each character of `text`, and what
 * is not found by then does not stand there. `includes` skips ahead by the last 250 characters of what it looks for, so over text that
 * repeats itself a longer part takes the product of the two lengths, and one page held a package's credential check, or the collector
 * that had fetched it, for hours (the phase-2 review of the collection, 2026-12-26, F5 and F6). So the first 64 are looked for, and from
 * each place they stand the rest is compared 64 at a time, a step paid as the 256 characters passed over in its time.
 */
export function holdsWithin(purse, text, part) {
  if (part.length > text.length || (purse.left -= text.length) < 0) return false;
  const step = (at) => part.slice(at, at + 64);
  for (let from = text.indexOf(step(0)); from >= 0 && purse.left > 0; from = text.indexOf(step(0), from + 1)) {
    let same = 64;
    for (; same < part.length && purse.left > 0 && text.startsWith(step(same), from + same); same += 64) purse.left -= 256;
    if (same >= part.length) return true;
    purse.left -= 256;
  }
  return false;
}

/**
 * A document of a project - the contract, a table, the map, the brief, the plan - read as `readFileState` reads a file, once
 * its bytes are UTF-8 text: one saved as UTF-16, one with bytes that are not UTF-8 or a NUL (`nul`) is `{ unreadable, encoding, line }`,
 * `line` the first such, 0 for UTF-16; `notText` words it. Decoded as UTF-8 whatever it held, a table saved by PowerShell's `Out-File` was written
 * back with the next row, every letter past ASCII replaced for good; and a file that was one contract as UTF-8 and another to
 * every editor passed the gate (Fable's review, 2026-12-24, F-20 and F-45; ADR-0302). A UTF-8 mark is read, as before. Not for
 * a log the kit appends to: a power loss leaves NULs at a ledger's end, which `doctor --fix-arity` has to read. `lossy` is such bytes
 * read as UTF-8 all the same, for a reader that writes nothing (`readMachineFile`).
 */
export function readDocumentState(p, options = {}) {
  const state = readFileState(p, { ...options, bytes: true });
  if (!state.bytes) return state;
  const { bytes, size } = state;
  // Text that is not the bytes it came from, written out again, held some that are not UTF-8.
  const text = (part) => { const read = part.toString('utf8'); return part.includes(0) || !Buffer.from(read, 'utf8').equals(part) ? null : read; };
  const whole = text(bytes);
  if (whole !== null) return { text: whole, size };
  const lossy = bytes.toString('utf8');
  // UTF-16 by its mark, or by two characters of ASCII at its start, as RFC 4627 (section 3) tells the encodings of JSON apart. A file of
  // NULs alone, as a power loss leaves one, is not.
  const ascii16 = (at) => bytes[at] === 0 && bytes[at + 2] === 0 && bytes[at ^ 1] > 0 && bytes[(at ^ 1) + 2] > 0;
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff) || ascii16(0) || ascii16(1)) return { unreadable: 'is saved as UTF-16', encoding: true, line: 0, lossy };
  let line = 1;
  for (let from = 0; ; line += 1) {
    const end = bytes.indexOf(0x0a, from);
    const part = bytes.subarray(from, end < 0 ? bytes.length : end);
    if (part.includes(0)) return { unreadable: `holds a NUL character at line ${line}`, encoding: true, nul: true, line, lossy };
    if (end < 0 || text(part) === null) return { unreadable: `is not UTF-8 text at line ${line}`, encoding: true, line, lossy };
    from = end + 1;
  }
}

/**
 * Of a document that is no text the kit reads (`readDocumentState`'s `encoding`): why, and the step that ends it. A NUL is no encoding, and
 * stays in a file saved again as UTF-8, which was the one step it got (the phase-2 review of the reader, 2026-12-26, F4).
 */
export const notText = ({ nul }, does = 'reads') => (nul ? { why: 'which no text has', step: 'remove every NUL from it' }
  : { why: `and the kit ${does} UTF-8`, step: 'save it as UTF-8' });

/** `readTextOrAbsent` for a document (`readDocumentState`): what every writer of one reads it with. */
export function readDocument(p, absent = null) {
  const state = readDocumentState(p, { retry: true });
  if (state.text !== undefined) return state.text;
  if (state.absent) return absent;
  throw fileUnreadable(p, state);
}

/** The file a write at `p` makes or changes: what a link there names, there or not, through every further link; else `p` itself. */
export function linkedTo(p) {
  let at = path.resolve(p);
  for (let links = 0; links < 40; links += 1) {
    try { at = path.resolve(fs.realpathSync(path.dirname(at)), fs.readlinkSync(at)); } catch { break; }
  }
  return at;
}

/**
 * A JSON file of this machine's own that the kit reads and writes back whole - its config, the install record, the runtime's
 * settings - read once: `text`, null for none, and `refusal`, the `FILE_UNREADABLE` that a writer of it gives before a run writes
 * anything, its preview too, or null. One rule for the three (the phase-2 review of the gates, the config and the install, round 6,
 * 2026-12-25, findings 3, 9, 17, 21 and 27; ADR-0303, amended). Refused is a file that cannot be read, or whose bytes are not UTF-8 text, as a
 * document's are (`readDocumentState`): written back, each other byte was lost, in the backup too. A link to a file whose folder
 * is not there: read as no config, the save laid a new one over the link, and a strict, fail-closed builder was a fail-open collector. And
 * a file, or a folder, this account may not write: a run met it halfway. A link whose folder is there and whose file is not made
 * yet is written through. A reader that writes nothing takes the text, as every program that reads the file does.
 */
export function readMachineFile(p) {
  const state = readDocumentState(p, { retry: true });
  const text = state.text ?? state.lossy ?? null;
  const read = (refused) => ({ text, refusal: refused ? fileUnreadable(p, refused) : null });
  if (state.unreadable) return read(state);
  const lands = linkedTo(p);
  const folder = path.dirname(lands);
  if (text === null && !isDirectory(folder)) {
    return read(lands === path.resolve(p) ? null : { unreadable: `is a link to ${lands}, whose folder is not there`, fix: 'bring that folder back, or point the link at the file, then run again' });
  }
  try {
    if (text !== null) assertWritable(p);
    fs.accessSync(folder, fs.constants.W_OK);
  } catch (err) {
    return read({ unreadable: `cannot be written (${err.code})`, fix: 'let this account write it and its folder, then run again' });
  }
  return read(null);
}

/** What is wrong with a file at `p` whose `text` is no JSON: the encoding it is saved in, else where it stops parsing. */
export function jsonProblem(p, text) {
  const { encoding, unreadable, line } = readDocumentState(p);
  return encoding ? `${unreadable}${line ? '' : ', where the kit reads UTF-8'}` : `does not parse (${jsonFault(text)})`;
}

/**
 * May a path the corpus RECORDS - a ledger entry's raw, an evidence Raw cell - be read?
 * `{ abs, problem }`: problem is null, or the first rule it breaks, in order:
 *   'outside'  not inside the project by path, or (it exists) by real path - a link out
 *   'missing'  not on disk
 *   'not-file' a directory, fifo or device: no end to read to (ADR-0076, 2026-09-28)
 * One helper, because provenance and warc each re-implemented these steps and each had
 * missed one until 2026-09-30 - a ledger naming ../elsewhere was verified and exported.
 * `realRoot`: the root's real path, resolved once by a caller that asks about many files
 * (`realInside`, ADR-0220).
 */
export function projectFile(root, rel, { realRoot = null } = {}) {
  const abs = resolve(root, String(rel ?? ''));
  if (!isInside(root, abs)) return { abs, problem: 'outside' };
  if (!exists(abs)) return { abs, problem: 'missing' };
  if (!realInside(root, abs, { realRoot })) return { abs, problem: 'outside' };
  if (!isRegularFile(abs)) return { abs, problem: 'not-file' };
  return { abs, problem: null };
}

export function readText(p, fallback = null) {
  // The guard is here rather than at each corpus call site because this is the one
  // funnel every text read in the kit goes through - captures, the ledger, the
  // contract, the config - and a fifo in ANY of those hangs the run just the same.
  if (!isRegularFile(p)) return fallback;
  try {
    return fs.readFileSync(p, 'utf8');
  } catch {
    return fallback;
  }
}

/**
 * The one line-ending fold for the bytes the kit writes and compares: CRLF and a lone CR
 * both become LF. The capture body before it is written and hashed (collect, since
 * e99d0ad), the scaffold template comparison (gate), the brief's draft stamp - one policy in
 * one place, because two folds that disagree are two answers to "is this the same bytes"
 * (ADR-0133). Deliberately NOT used by `provenance.isLineEndingRewrite`, which asks a
 * narrower question - did autocrlf explain this mismatch - and autocrlf never makes a lone
 * CR; nor by the release layer, which is hermetic and keeps its own.
 */
export function foldLineEndings(value) {
  return String(value ?? '').replace(/\r\n?/g, '\n');
}

export function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
  return p;
}

/**
 * Write a file whole, or not at all.
 *
 * `fs.writeFileSync` opens with 'w', which EMPTIES the target before a byte is written, so a
 * write cut short - a full disk, a quota, EFBIG, a killed process - left a partial new file
 * where the old one had been (found 2026-09-28: a 6,300-byte file under a 4 KB limit became
 * 4,096 bytes of the new text). EVIDENCE.md and MAP.md are rewritten through here and hold
 * review work. So the text goes to a scratch dotfile beside the target - a dotfile, so
 * a leftover is never read as a capture - and is renamed over it, which replaces the file
 * in one step within a filesystem. The replaced file's mode is kept (a 0600 config stays
 * 0600); a symlinked target is written through to the file it names; a dangling link is
 * written directly, as before. The scratch file never outlives a failure.
 *
 * Whole after a power cut too: the scratch is on the disk before it takes the name. And a file this user may not write is
 * refused, as a plain write is: a rename asks the folder alone, so on Linux and macOS a file made read-only was written over.
 * `mode` is the file's, there before or not; without it a file keeps its own and a new one gets the umask's. The scratch has
 * it from its first byte (Fable's review, 2026-12-24, F-83 and F-26; ADR-0079, amended).
 */
export function writeText(p, text, options = {}) {
  return writeBytes(p, text, 'utf8', options);
}

/**
 * The same promise for BYTES, because the two files that matter most are not text.
 *
 * `writeText` is used for the corpus, the map and the config. The audit bundle and the
 * artifact package - the two things this kit hands to somebody else - are written as
 * Buffers by `lib/archive.mjs` and `lib/artifact.mjs`, and they went on calling
 * `fs.writeFileSync` directly until 2026-09-28. The same failure the text path was fixed
 * for therefore still applied to them: a full disk, a quota, EFBIG or a killed CI job
 * emptied the target before writing a byte, so a package that already existed was
 * destroyed and replaced by a truncated one. Measured, not supposed: a 2,679,013-byte
 * package re-created under a 512 KB file-size limit was left as 524,288 bytes of the new
 * one, with the package it replaced gone.
 *
 * Bytes and text share one implementation so the promise cannot drift between them.
 */
/**
 * The part of a target's name its scratch carries: at most 100 BYTES, cut on a character
 * boundary. The scratch adds `.` and `.tmp-<pid>-<hex>`, so carrying the whole name made it
 * LONGER than the file it replaces - a name the filesystem accepts (255 bytes on ext4 and
 * tmpfs) failed with ENAMETOOLONG where a plain write succeeded (found 2026-09-30,
 * break-test). Bytes, not characters: 100 characters of a CJK name are 300 bytes.
 */
function scratchStem(name) {
  const bytes = Buffer.from(name, 'utf8');
  if (bytes.length <= 100) return name;
  let end = 100;
  while (end > 0 && (bytes[end] & 0xC0) === 0x80) end -= 1;     // never split a character
  return bytes.subarray(0, end).toString('utf8');
}

/** How many times a held rename is tried again before its error stands. */
export const RENAME_RETRIES = 5;
const HELD = new Set(['EPERM', 'EBUSY', 'EACCES']);

/**
 * `fs.renameSync`, tried again while Windows holds the file for a moment.
 *
 * On Windows an antivirus scanner or the search indexer can open a file it has just seen
 * written, and a rename onto or from it then fails with EPERM, EBUSY or EACCES - where a moment
 * later it would succeed. Every write in this kit ends in this rename, so one such moment was a
 * failed write (break-test PR #182, a static finding: not reproduced, since no CI runner holds
 * files that way). Waits of 20 ms doubling, about 0.6 s in all. Anywhere else those codes are a
 * real refusal, and every other code is one everywhere: both fail at once.
 */
export function renameRetrying(from, to, { rename = fs.renameSync, sleep = sleepSync, platform = process.platform } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return rename(from, to);
    } catch (err) {
      if (platform !== 'win32' || !HELD.has(err?.code) || attempt >= RENAME_RETRIES) throw err;
      sleep(20 * 2 ** attempt);
    }
  }
}

/**
 * A file read once, its three answers told apart (ADR-0252): `{ text, size }`; `{ absent: true }` when
 * nothing is there (`ABSENT_CODES`); or `{ unreadable, code, notFile }`, why a file that is there cannot be read -
 * something other than a file in its place (`notFile`; a fifo would hang the read, which `readText` guards
 * against too), or a look or a reading the system refused, another program holding the file or a
 * permission (`code`, the system's) - which says nothing of what the file holds. `readText` answers its
 * fallback for all three, and a reading another program refused for a moment was taken for a file that is
 * not there or holds nothing (round 4 of the phase-2 review of the locks, 2026-11-10, F1 to F3).
 *
 * `retry` tries a look or a reading refused with EPERM, EBUSY or EACCES again on Windows, as a held rename
 * is (`renameRetrying`): waits of 20 ms doubling, about 0.6 s in all; and `waitMs`, past those, waits out a
 * sharing violation for that long (`heldWait`). `maxBytes` reads nothing of a file larger than that:
 * `{ oversized: true, size }`. `bytes` reads the file's bytes, `{ bytes, size }`, for a hash over them.
 */
export function readFileState(p, { retry = false, maxBytes = Infinity, bytes = false, waitMs = 0, sleep = sleepSync, platform = process.platform } = {}) {
  let waited = 0;
  for (let attempt = 0; ; attempt += 1) {
    const state = readFileOnce(p, maxBytes, bytes);
    const wait = retry ? heldWait(state.code, attempt, waited, { platform, waitMs }) : null;
    if (wait === null) return state;
    sleep(wait);
    waited += wait;
  }
}

/** How long one wait past the first retries is, while `waitMs` lasts (`heldWait`). */
const HELD_STEP_MS = 500;

/**
 * The wait before a step another program's hold refused is tried again, or null when its refusal stands: on Windows
 * only, and for EPERM, EBUSY or EACCES, waits of 20 ms doubling, `RENAME_RETRIES` of them - about 0.6 s, as a held
 * rename's; and past them, for a caller that gives `waitMs`, a sharing violation (EBUSY: another program has the file
 * open, a sync or backup client reading it) every half second until `waitMs` has been waited in all. A refused
 * permission or a read-only file (EPERM, EACCES) does not pass by waiting, and stands after the first 0.6 s.
 */
function heldWait(code, attempt, waited, { platform = process.platform, waitMs = 0 } = {}) {
  if (platform !== 'win32' || !HELD.has(code)) return null;
  if (attempt < RENAME_RETRIES) return 20 * 2 ** attempt;
  return code === 'EBUSY' && waited + HELD_STEP_MS <= waitMs ? HELD_STEP_MS : null;
}

// Nothing is at a path that runs through a file, on Linux and macOS as on Windows, where that is ENOENT too: read as a
// file held by another program, research/raw/.fetches.jsonl below a FILE named research/raw was to be read again later,
// which nothing changes (the review from six points of view, 2026-12-24, F-9). The write that follows names the file.
function readFileOnce(p, maxBytes, bytes = false) {
  let stat;
  try {
    stat = fs.statSync(p);
  } catch (err) {
    return ABSENT_CODES.includes(err?.code) ? { absent: true } : { unreadable: `cannot be looked at (${err?.code ?? err?.message})`, code: err?.code };
  }
  if (!stat.isFile()) return { unreadable: `is ${stat.isDirectory() ? 'a directory' : 'not a file'}`, notFile: true };
  if (stat.size > maxBytes) return { oversized: true, size: stat.size };
  try {
    return bytes ? { bytes: fs.readFileSync(p), size: stat.size } : { text: fs.readFileSync(p, 'utf8'), size: stat.size };
  } catch (err) {
    return ABSENT_CODES.includes(err?.code) ? { absent: true } : { unreadable: `cannot be read (${err?.code ?? err?.message})`, code: err?.code };
  }
}

/**
 * The text of a file the kit reads and then writes over or acts on (ADR-0252) - a table it adds a row to, a
 * ledger it chains an entry onto, a plan it collects from, a map it redrafts - or `absent` when no file is
 * there. A file that is there and cannot be read is tried again as a held rename is, and then refused,
 * `FILE_UNREADABLE`, naming it and why, before anything is written. Read with `readText`, such a reading was
 * the empty text: a writer wrote the whole table over with its header and the one row it added, and the
 * collector committed and pushed it (round 4 of the phase-2 review of the locks, 2026-11-10, F1). `waitMs`
 * waits out a sharing violation past the retry (`readFileState`): the ledger read to chain an entry recording
 * a fetch already paid for (round 6 of the phase-2 review of the locks, 2026-11-13, F1).
 */
export function readTextOrAbsent(p, absent = null, { waitMs = 0, sleep = sleepSync, platform = process.platform } = {}) {
  const state = readFileState(p, { retry: true, waitMs, sleep, platform });
  if (state.text !== undefined) return state.text;
  if (state.absent) return absent;
  throw fileUnreadable(p, state);
}

/** The refusals of a write that no wait ends: the file is read-only, or this account may not write it (`assertWritable`). */
const WRITE_DENIED = new Set(['EPERM', 'EACCES', 'EROFS']);

/**
 * Throws the system's refusal where the file at `p` is there and this account may not append to it - opened as the
 * append opens it and closed again, nothing written, a refusal tried again as a held reading is (`heldWait`): EPERM,
 * EACCES or EROFS, which `writeFailure` names. Nothing there, or a file another program holds (EBUSY) past the retries, is
 * no refusal here: the append makes the one, and waits out or names the other. For a check made before anything is spent,
 * of a file a step after the spend appends to - a read-only ledger was met only once the page was paid for (the phase-2
 * review of the locks, round 8, 2026-11-15, F4). Opened for appending and writing alone, as `fs.appendFileSync` opens it
 * (`O_WRONLY | O_APPEND`, and no `O_CREAT`, so nothing is made): opened for reading and writing (`r+`), it asked for the
 * right to write over the file, which an operator protecting the evidence denies while leaving the append - an
 * append-only ledger, an ACL entry denying "write data" on Windows or `chattr +a` on Linux - and such a ledger was refused
 * before every run and at every append (the phase-2 review of the locks, round 9, 2026-11-15, F4).
 */
export function assertWritable(p, { sleep = sleepSync, platform = process.platform } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    let fd;
    try {
      fd = fs.openSync(p, fs.constants.O_WRONLY | fs.constants.O_APPEND);
    } catch (err) {
      const wait = heldWait(err?.code, attempt, 0, { platform });
      if (wait !== null) { sleep(wait); continue; }
      if (WRITE_DENIED.has(err?.code)) throw err;
      return;
    }
    fs.closeSync(fd);
    return;
  }
}

/** A file as the working folder shows it: relative where the working folder holds it, else absolute. */
export function shownPath(p, cwd = process.cwd()) {
  const abs = path.resolve(String(p));
  return isInside(cwd, abs) ? path.relative(cwd, abs).split(path.sep).join('/') : abs;
}

/**
 * The refusal of a file that is there and cannot be read (`readFileState`'s `unreadable`):
 * `FILE_UNREADABLE`, with the file's absolute path in `file` and why in `unreadable`, its message naming the
 * file as the working folder shows it. Something other than a file in its place is moved out of the way: it said
 * "put the file back" where there never was a file - a folder named research/BRIEF.md in a project with no brief yet,
 * MAP.md before the first decompose - and a file it replaced, if it replaced one, is put back (round 5 of the phase-2
 * review of the locks, 2026-11-13, F8).
 */
export function fileUnreadable(p, state) {
  const abs = path.resolve(String(p));
  const shown = shownPath(abs);
  const { why, step } = state.encoding ? notText(state, 'reads and writes') : {};
  const fix = state.fix ?? (step ? `${step}, then run again` : '');   // the step, where no wait ends it
  const err = new Error(fix
    ? `${shown} ${state.unreadable}${why ? `, ${why}` : ''}. Nothing was written to it; ${fix}.`
    : state.notFile
    ? `${shown} ${state.unreadable}, where the kit reads and writes a file. Nothing was written to it; move it out of the way - `
      + 'putting back the file it replaced, if it replaced one - then run again.'
    : `${shown} ${state.unreadable} - another program may be holding it, or this account may not be allowed to read it. `
      + 'Nothing was written to it; run again once it can be read.');
  err.code = 'FILE_UNREADABLE';
  err.file = abs;
  err.unreadable = state.unreadable;
  if (fix) err.fix = fix;
  return err;
}

/** The two answers for a path with nothing at it: no such name, and a name below a file. */
const NOTHING_THERE = new Set(['ENOENT', 'ENOTDIR']);

/**
 * Remove the file or the link at `p` as `fs.rmSync(p, { force: true })` does: nothing there is no failure, and a folder is
 * refused. By `unlink`, whose refusal Node reports whatever the path holds (`removeTree`).
 */
export function removeFile(p) {
  try {
    fs.unlinkSync(p);
  } catch (err) {
    if (!NOTHING_THERE.has(err?.code)) throw err;
  }
}

/** The refusals `fs.rmSync` tries again where its `maxRetries` allows (Node's fs documentation). */
const REMOVAL_RETRIED = new Set(['EBUSY', 'EMFILE', 'ENFILE', 'ENOTEMPTY', 'EPERM']);

/**
 * Remove what is at `dir` - a folder with everything in it, a file or a link - as `fs.rmSync(dir, { recursive: true, force:
 * true, maxRetries })` does: nothing there is no failure, and a refusal is thrown, with its code, once it has been met
 * `maxRetries` times more, each wait 100 ms longer than the one before.
 *
 * Not by `rmSync` itself. On Windows, Node 24 before 24.22.0 turns the path of a removal that was refused into the ANSI code
 * page to word the error, and a character that page lacks - in a Cyrillic account name on an English Windows, or an emoji -
 * makes that throw inside Node: the process ends, 3221226505, with no message, past every `catch` and exit handler. One
 * scratch folder a program still held then ended a green run of the suite as a failure, and the commit gate with no verdict
 * (the phase-2 review of the tests and harness, round 7, 2026-12-23, finding 5; ADR-0297). `rmdir`, `unlink` and `readdir`
 * report theirs.
 *
 * No link is followed. What a folder holds is read from its listing, in which Windows marks every link as one, where `lstat`
 * calls a junction whose target is spelled by its volume a folder: walked into, that is its target emptied. `dir` itself is
 * asked to go before it is read: a junction goes alone, and a folder that holds something says so. A refused entry keeps the
 * folders above it, and the rest goes. Names are read as bytes, so one that is not UTF-8 goes too.
 */
export function removeTree(dir, { maxRetries = 0, sleep = sleepSync } = {}) {
  // An empty path is nothing there, as `rmSync` takes it; `resolve` would make it the folder the process works in.
  if (dir === '') return;
  const at = path.toNamespacedPath(path.resolve(dir));
  for (let attempt = 0; ; attempt += 1) {
    try {
      const folder = isFolder(at);
      if (folder !== null && !(folder && emptyOrLink(at))) removeEntry(Buffer.from(at), folder);
      return;
    } catch (err) {
      if (attempt >= maxRetries || !REMOVAL_RETRIED.has(err?.code)) throw err;
      sleep(100 * (attempt + 1));
    }
  }
}

/** Whether `lstat` calls what is at `at` a folder, or null where nothing is. */
function isFolder(at) {
  try {
    return fs.lstatSync(at).isDirectory();
  } catch (err) {
    if (NOTHING_THERE.has(err?.code)) return null;
    throw err;
  }
}

/**
 * Whether the folder at `at`, as `lstat` calls it, went when asked: an empty one, or a junction. One that holds something
 * did not; nor did one a program holds, which on Windows is walked into only where the folder above lists it as a folder.
 */
export function emptyOrLink(at) {
  try {
    fs.rmdirSync(at);
    return true;
  } catch (err) {
    if (err?.code === 'ENOENT') return true;
    if (err?.code === 'ENOTEMPTY' || err?.code === 'EEXIST' || process.platform !== 'win32') return false;
    const name = path.basename(at).toLowerCase();
    if (fs.readdirSync(path.dirname(at), { withFileTypes: true }).some((entry) => entry.isDirectory() && entry.name.toLowerCase() === name)) return false;
    throw err;
  }
}

/** One entry of a tree, a `folder` or not as its listing marks it. The first refusal is thrown once the rest has gone. */
function removeEntry(at, folder) {
  let refused = null;
  if (folder) {
    let entries = [];
    try { entries = fs.readdirSync(at, { withFileTypes: true, encoding: 'buffer' }); } catch (err) { refused = err; }
    for (const entry of entries) {
      try { removeEntry(Buffer.concat([at, Buffer.from(path.sep), entry.name]), entry.isDirectory()); } catch (err) { refused ??= err; }
    }
  }
  try {
    if (folder) fs.rmdirSync(at);
    else fs.unlinkSync(at);
  } catch (err) {
    if (err?.code === 'ENOENT') return;
    // A junction spelled by its volume is no file to unlink (EPERM), and rmdir takes it alone. A folder the listing marks as a
    // link for another mark Windows put on it is none: rmdir refuses it for what it holds, and it is walked into.
    if (!folder && process.platform === 'win32' && err?.code === 'EPERM') {
      try { return void fs.rmdirSync(at); } catch (again) { if (again?.code === 'ENOTEMPTY') return removeEntry(at, true); }
    }
    throw refused ?? err;
  }
}

/**
 * Whether a path in `dir` is one the shell of Git for Windows can misread: it holds an apostrophe, or a `{` and no space. That
 * shell takes an argument that came without quotes, as Node gives it a path with no space, for a pattern: it drops the
 * apostrophe, and reads `{x}` as `x`. In quotes it reads both as they are, but an apostrophe still ends a string in a script
 * that a test writes the path into. So the tests that hand such a path on - most of the commit hook's among them - were red on a
 * healthy kit under a temp folder like C:\Users\O'Brien\AppData\Local\Temp (the phase-2 review of the tests and harness, round
 * 7, 2026-12-23, finding 6) or D:\{8F0B-11}\Temp (round 8, 2026-12-24, finding 5), and the commit gate refused every kit commit
 * there. One rule for the runner, which refuses such a temp folder, and for the gate, whose scratch can stand in one that TEMP
 * does not show (`runSuiteOnCommit`). Only on Windows; `platform` is the tests' seam.
 */
export function gitsShellMisreads(dir, { platform = process.platform } = {}) {
  const text = String(dir);
  return platform === 'win32' && (text.includes("'") || (text.includes('{') && !text.includes(' ')));
}

/** How many times a held folder's removal is tried again before it is left. */
export const REMOVE_RETRIES = 6;

/**
 * Remove the folder `dir` and everything in it, tried again while it is held, and never throw:
 * true when it is gone (or `dir` is empty), false when it was left.
 *
 * A render's folder holds the browser's profile and net log (ADR-0185). The browser's helper
 * processes can still hold files in it for a moment after the browser exits - on Windows a
 * removal then fails with EPERM, EBUSY or EACCES, anywhere with ENOTEMPTY when a helper wrote
 * one more file while the folder was emptied. Waits of 25 ms doubling, about 1.6 s in all;
 * `retries: 0` is one try and no wait, for a folder a browser not yet gone still holds.
 * A folder that will not go is left: cleaning a temp folder never changes what a collection
 * found (ADR-0185).
 */
export function removeRetrying(dir, { rm = removeTree, sleep = sleepSync, platform = process.platform, retries = REMOVE_RETRIES } = {}) {
  if (!dir) return true;
  for (let attempt = 0; ; attempt += 1) {
    try {
      rm(dir, { recursive: true, force: true });
      return true;
    } catch (err) {
      const held = err?.code === 'ENOTEMPTY' || (platform === 'win32' && HELD.has(err?.code));
      if (!held || attempt >= retries) return false;
      sleep(25 * 2 ** attempt);
    }
  }
}

// A name Windows reads as another is refused there before anything is written: a device's - CON, PRN, AUX, NUL,
// COM0-9 or LPT0-9, or COM or LPT with a superscript 1 to 3, and CONIN$ and CONOUT$, the console's, the one set
// the ZIP entry rule uses too - alone or with an extension or a colon after it, or one that ends in a dot or a space,
// which Windows drops. Node opens every path through the long-path prefix, which turns both rules off, so
// `export-warc --out NUL` - the Windows way to discard an output - wrote a real file named NUL and said "wrote", and
// that file, `report.` and `report ` were ones cmd's del and PowerShell's Remove-Item could not remove (the phase-2
// review of the tests and harness, round 2, 2026-11-13, finding 6; ADR-0267). Microsoft lists CONIN$ and CONOUT$
// among the DOS device names and says a colon after one is ignored ("RtlIsDosDeviceName_U function", 2023-08-30):
// `--out CONOUT$` said "wrote", and `--out NUL:` reached the scratch file, where Windows answered the rename EINVAL
// and the command ended in a Node stack (round 3, 2026-11-14, finding 1; ADR-0267, amended 2026-11-14). The last
// name only: the writers this reaches are the ones that write a name the operator gives - export-warc --out,
// researcher-release fi-validate --report and artifact create --output - and, of the names the kit derives, a
// request's plan and result files, named by its id, which REQUEST_ID lets be nul, con, aux, prn, com0 to com9 or
// lpt0 to lpt9. `[$]` is a dollar sign, not the end of the name. Exported for the ZIP reader's `checkEntryName`, whose
// set of its own lacked CONIN$ and CONOUT$ (round 3's finding 1 said to mirror the set there; ADR-0197, amended).
const SUPERSCRIPT_DIGITS = String.fromCharCode(0xb9, 0xb2, 0xb3);
export const WINDOWS_DEVICE_NAME = new RegExp(`^(?:con|prn|aux|nul|conin[$]|conout[$]|com[0-9${SUPERSCRIPT_DIGITS}]|lpt[0-9${SUPERSCRIPT_DIGITS}])(?: *[.:].*)?$`, 'i');

/** The code `writeFailure` names it by when Windows would read the last name of `p` as another; else null. */
function nameWindowsReadsAsAnother(p, platform) {
  if (platform !== 'win32') return null;
  const name = path.win32.basename(String(p));
  if (WINDOWS_DEVICE_NAME.test(name)) return 'WINDOWS_DEVICE_NAME';
  if (name !== '.' && name !== '..' && /[. ]$/.test(name)) return 'WINDOWS_TRAILING_DOT';
  return null;
}

/** The rights of `mode` for a file of another group: that group's fall to what everyone has. */
export const ungrouped = (mode) => mode & (~0o070 | (mode & 0o007) << 3);

/**
 * Gives the file the group `gid` and answers its rights: `mode`, or `mode` `ungrouped` where that group is not this account's to give. A
 * config given to another group was, after any save, in the account's own, which could then read the key in it (the phase-2 review of the
 * gates, the config and the install, round 6, 2026-12-25, finding 6). On Windows a mode names no group.
 */
function inGroup(file, mode, gid) {
  if (process.platform === 'win32' || fs.statSync(file).gid === gid) return mode;
  try { fs.chownSync(file, -1, gid); return mode; } catch { return ungrouped(mode); }
}

/**
 * The file keeps its mode and its group. `mode` gives it another; `like`, what `fs.statSync` says of a file, that one's group, and its mode
 * where none is given. `platform` is the tests' seam: Windows's refusal of a name it reads as another is checked on every platform.
 */
export function writeBytes(p, data, encoding = null, { platform = process.platform, mode = null, like = null } = {}) {
  const readAsAnother = nameWindowsReadsAsAnother(p, platform);
  if (readAsAnother) throw Object.assign(new Error(`${readAsAnother}: ${p}`), { code: readAsAnother, target: p });
  ensureDir(path.dirname(p));
  let target = p;
  let there = null;
  try {
    target = fs.realpathSync(p);
    there = fs.statSync(target);
  } catch {
    try {
      if (fs.lstatSync(p).isSymbolicLink()) {                       // dangling link
        fs.writeFileSync(p, data, { encoding, mode: mode ?? 0o666 });
        return p;
      }
    } catch { /* p does not exist yet: a new file */ }
    target = p;
  }
  const as = like ?? there;
  const last = mode ?? (as && as.mode & 0o7777);
  const scratch = path.join(path.dirname(target), `.${scratchStem(path.basename(target))}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
  try {
    if (there !== null) fs.accessSync(target, fs.constants.W_OK);
    fs.writeFileSync(scratch, data, { encoding, mode: last === null ? 0o666 : last & 0o700, flush: true });
    if (last !== null) fs.chmodSync(scratch, as ? inGroup(scratch, last, as.gid) : last);
    renameRetrying(scratch, target);
  } catch (err) {
    try { removeFile(scratch); } catch { /* left: the refusal below is the one to say */ }
    err.target = p;   // the file the caller asked for, not the scratch name a rename reports
    throw err;
  }
  return p;
}

/**
 * Keep what a `--force` rewrite is about to replace: `<rel>.bak-<date>` beside it, then
 * `-2`, `-3` while that name is taken, so two forced rewrites on one day keep both.
 * Returns the backup's project-relative path. `brief --force` has kept the brief it
 * replaced since 2026-09-27; `new-project --force` and `decompose --force` wrote templates
 * over a collected corpus and a judged map and kept nothing (#301), so the three share this.
 */
export function keepBackup(root, rel, text, date = today()) {
  let backup = `${rel}.bak-${date}`;
  for (let n = 2; exists(resolve(root, backup)); n += 1) backup = `${rel}.bak-${date}-${n}`;
  // The project's own file, or nothing is written (`ownPath`, ADR-0270).
  writeText(ownPath(root, resolve(root, backup)), text);
  return backup;
}

/**
 * A stdout whose reader has gone away is not a failure of the command.
 *
 * `node bin/selftest.mjs | head -1` - or `| grep -m1`, or a pager somebody quits - closes
 * the pipe, and Node turns the next write into an unhandled 'error' event: the process
 * died with a raw stack and exit 1 while the suite was still running, so a healthy run
 * reported itself as broken and the result file was never written (found 2026-09-28,
 * break-test; the suite is the only entrypoint measured large enough to hit it - 99 KB of
 * output against a 64 KB pipe buffer). Dropping the writes lets the run finish with its
 * own verdict, which is the only exit code that means anything here.
 */
export function tolerateClosedStdout(stream = process.stdout, { exit = (code) => process.exit(code) } = {}) {
  let reported = false;
  // The write that replaces the stream's once its output is gone. It drops the chunk and
  // still answers the callback, a tick later, as a real write would: `exitAfterFlush` learns
  // that stdout has drained by writing an empty chunk and waiting for exactly that callback,
  // and a replacement that never called it left a green `selftest.mjs | head -1` on an
  // unsettled top-level await - exit 13 (found 2026-10-01, break-test PR #186).
  const dropWrite = (chunk, encoding, callback) => {
    const done = typeof encoding === 'function' ? encoding : callback;
    if (typeof done === 'function') process.nextTick(done);
    return true;
  };
  stream.on('error', (err) => {
    if (err?.code === 'EPIPE') {
      stream.write = dropWrite;
      return;
    }
    // The ENVIRONMENT refusing the OUTPUT - a full disk, a quota, a read-only mount - is
    // not a verdict either. Throwing here surfaces as an uncaught exception in the middle
    // of the report: exit 1 and a raw stack trace, so a healthy run reads as a red suite
    // and the reader goes looking for a failure that is not there (found 2026-09-29,
    // break-test). Named in words instead, and exit 2 - the code that means "this was not
    // a verdict" - exactly as a refused FILE write is reported.
    //
    // An error the kit does NOT recognise is still thrown. Swallowing one nobody can name
    // is how a real defect goes quiet; the difference here is a code this table explains.
    const reason = WRITE_REFUSALS[err?.code];
    if (!reason) throw err;
    if (reported) return;                 // every later write fails the same way
    reported = true;
    stream.write = dropWrite;
    try {
      process.stderr.write(`fetchproof: could not write its output: ${err.code} (${reason}).\n`);
    } catch { /* stderr is gone too, and there is nothing left to say it with */ }
    exit(2);
  });
}

/**
 * Resolves once everything written to `stream` so far has left the process - or once nothing
 * more can, because the reader left or the stream is gone.
 *
 * `process.exit()` does not wait for a pipe. On POSIX, Node writes to one asynchronously: the
 * kernel takes what fits, the rest stays queued in the process, and exit discards it. A reader
 * slower than the writer got the first 65,536 bytes of a larger report and the exit status of
 * a command that succeeded - preflight's verdict, printed last, was the part that went (found
 * 2026-09-30, break-test). Write callbacks run in order, so an empty write's callback runs after
 * every earlier write has been handed to the OS.
 */
export function flushed(stream) {
  return new Promise((done) => {
    if (!stream || stream.destroyed || stream.writableEnded) { done(); return; }
    const settle = () => done();
    // Kept: a failed write reports through its callback first and emits 'error' a tick later,
    // and an unhandled 'error' is the raw stack this exists to prevent. The process exits next.
    stream.on('error', settle);
    stream.once('close', settle);
    try { stream.write('', settle); } catch { settle(); }
  });
}

/**
 * `await exitAfterFlush(code)`: end the process once stdout and stderr have flushed. For the
 * last line of a command that prints a report, where `process.exit(code)` cut it at the pipe.
 * `process.exitCode` is set first, so the status is the same however the wait ends.
 */
export async function exitAfterFlush(code = 0) {
  process.exitCode = code;
  await Promise.all([flushed(process.stdout), flushed(process.stderr)]);
  process.exit(code);
}

/** Why a write was refused, in words, by error code (2026-09-28). */
const WRITE_REFUSALS = Object.freeze({
  EACCES: 'permission denied - the folder or the file is not writable by this user',
  EPERM: 'not permitted - the folder or the file is read-only or locked',
  EROFS: 'the filesystem is read-only',
  ENOSPC: 'no space is left on the disk',
  EDQUOT: 'the disk quota is used up',
  EFBIG: 'the file would exceed the size this process may write',
  EISDIR: 'a folder is where the file should be',
  ENAMETOOLONG: 'the name is longer than the filesystem allows - most allow 255 bytes per name',
  ENOTDIR: 'a file is where a folder should be',
  EEXIST: 'something already exists where a folder should be',
  EBUSY: 'the file is in use by another process',
  OUTSIDE_PROJECT: 'a link in the path leads out of the project, and the kit writes only inside it',
  // The kit's, as OUTSIDE_PROJECT is: `writeBytes` refuses such a name on Windows before it writes (ADR-0267). The device
  // words claim no more than Microsoft's documentation: "so another program opens the device" was untrue on Windows 11 of
  // a name with an extension and of COM0 and LPT0, which it makes as files (the phase-2 review of the tests and harness,
  // round 3, 2026-11-14, finding 6; ADR-0267, amended 2026-11-14). And "alone or with an extension" claimed for the
  // documentation CONIN$, CONOUT$, COM0 and LPT0 with an extension, which neither "RtlIsDosDeviceName_U function" nor
  // "Naming Files, Paths, and Namespaces" gives a device - the kit refuses those as a precaution, and says so (the phase-2
  // review of the remote route, round 6, 2026-11-15, R6-F3; ADR-0197, amended again).
  WINDOWS_DEVICE_NAME: "the name is a Windows device's in Microsoft's documentation - CON, PRN, AUX, NUL, CONIN$, CONOUT$, or COM or LPT with a digit, alone or with a colon after it, and each of them but CONIN$, CONOUT$, COM0 and LPT0 with an extension too - and the kit writes none of them, nor, as a precaution, those four with an extension or any of them with spaces before its extension or colon",
  WINDOWS_TRAILING_DOT: 'Windows drops a dot or a space at the end of a name, so another program opens the name without it, not this file',
});

// A recursive mkdir raises ENOENT only when a component of the path cannot be created, as
// through a dangling symlink (found 2026-09-30, a dead ~/.agents link). ENOENT from any other
// call is not named: a missing copy SOURCE would be blamed on the destination.
const MKDIR_ENOENT = 'a folder on the path cannot be created - most often a link to something that no longer exists';

// One ENOENT is the name's own. Windows holds a name of at most 255 UTF-16 units in a folder, and
// answers a longer one with ENOENT, not ENAMETOOLONG - from open, from rename and from a recursive
// mkdir alike (Node 24.20.0 on Windows 11, 2026-11-09). So `export-warc --out` with a name of 256
// characters wrote its scratch file, failed the rename onto that name, and reached the top as a
// Node stack and exit 1, where Linux and macOS answer ENAMETOOLONG, named above (the fresh-eyes
// review of the test-runner fixes, 2026-11-09, finding 1). It is named so on Windows only, and only
// when the path the error reports holds such a name: no such path can exist there, so the call
// fails whatever else is or is not missing. Every other ENOENT keeps the rule above.
const WINDOWS_NAME_UNITS = 255;
const WINDOWS_NAME_TOO_LONG = `a name in the path is longer than Windows allows - ${WINDOWS_NAME_UNITS} UTF-16 units per name`;
const holdsNameTooLongForWindows = (where) => path.win32.normalize(String(where)).split(path.win32.sep)
  .some((name) => name.length > WINDOWS_NAME_UNITS);

// The same for a character Windows refuses in a name - < > " | ? * or a control character: it answers such a name with
// the same ENOENT, from open, rename and a recursive mkdir, and no such name can exist there either. So `export-warc
// --out <folder>/a?b.warc.gz` still reached the top as a Node stack and exit 1, `researcher-release fi-validate
// --report a?b.json` lost its verdict line to one, and new-project into a folder `p?q` blamed a link; cmd and Windows
// PowerShell 5.1 hand `--out "E:\my exports\"` on as a name ending in a double quote (the phase-2 review of the tests
// and harness, round 2, 2026-11-13, finding 2; ADR-0267). The long-path and device prefixes are no name - their `?`
// and `.` are the prefix's - and a colon is left out: past the drive it names a stream, and Windows answers it EINVAL.
const WINDOWS_REFUSED_IN_A_NAME = '<>"|?*';
const WINDOWS_NAME_CHARACTER = 'a name in the path holds a character Windows does not allow in a name - < > " | ? * or a control character';
function holdsCharacterWindowsRefuses(where) {
  const names = path.win32.normalize(String(where)).split(path.win32.sep);
  if (names[0] === '' && names[1] === '' && (names[2] === '?' || names[2] === '.')) names.splice(0, 3);
  return names.some((name) => [...name].some((c) => c.charCodeAt(0) < 32 || WINDOWS_REFUSED_IN_A_NAME.includes(c)));
}

/** The file at `p`, or where a folder on its way belongs; null where every name on the way is a folder or nothing. */
function fileInTheWay(p) {
  for (let at = p; ; at = path.dirname(at)) {
    try { return fs.statSync(at).isDirectory() ? null : at; } catch { if (path.dirname(at) === at) return null; }
  }
}

/**
 * One line naming a write the environment refused - `could not write <file>: <CODE>
 * (<why>).` - or null when `err` is not such a refusal. Entrypoints that write catch with
 * this and exit 2: an environment fact ("your folder is read-only") reached the top as a
 * Node stack trace, exit 1, which reads as a bug in the kit (found 2026-09-28). Anything
 * else is re-thrown by the caller, so a genuine bug keeps its stack. `platform` is the
 * tests' seam: Windows's rule for a name over its limit is checked on every platform. A writer
 * that knows what the refused write leaves - collectOne, once a page is fetched - sets
 * `err.leaves`, and it is said after: the write refused there told nothing of the capture it left
 * or the row to add (round 6 of the phase-2 review of the locks, 2026-11-13, F5).
 */
export function writeFailure(err, cwd = process.cwd(), { platform = process.platform } = {}) {
  const where = err?.target ?? err?.dest ?? err?.path;
  const enoent = err?.code === 'ENOENT';
  const why = WRITE_REFUSALS[err?.code]
    ?? (enoent && platform === 'win32' && where && holdsNameTooLongForWindows(where) ? WINDOWS_NAME_TOO_LONG : undefined)
    ?? (enoent && platform === 'win32' && where && holdsCharacterWindowsRefuses(where) ? WINDOWS_NAME_CHARACTER : undefined)
    ?? (enoent && err.syscall === 'mkdir' ? MKDIR_ENOENT : undefined);
  if (!why) return null;
  const show = (p) => (isInside(cwd, path.resolve(cwd, p)) ? path.relative(cwd, path.resolve(cwd, p)) : p);
  // Where a folder belongs, the file that stands there is named with the one thing that ends it (F-9, as `readFileOnce`).
  const file = where && (err.code === 'EEXIST' || err.code === 'ENOTDIR') ? fileInTheWay(path.resolve(cwd, where)) : null;
  return `could not write ${where ? show(where) : 'a file'}: ${err.code} (${why}${file ? `: move ${show(file)} out of the way` : ''}).${typeof err.leaves === 'string' && err.leaves ? ` ${err.leaves}` : ''}`;
}

/**
 * The kit's OWN refusals: an error that arrives with its diagnosis and its remedy already
 * written, so all an entrypoint owes the operator is that message and a documented exit code.
 * `writeFailure` answers the environment's refusals by code; these are the kit's, and an
 * entrypoint that runs a collection catches on them for the same reason.
 *
 * Re-thrown instead, they print the sentence under a source line, a caret, six stack frames
 * and Node's version footer, and exit 1 - which this kit's vocabulary reserves for FAIL,
 * checked and wrong (found 2026-10-01, break-test: `research.mjs` on a ledger whose last line
 * was never finished, which is what an interrupted collection leaves behind, dumped its
 * internal `problems` array as a JavaScript object literal; `bin/prior.mjs` already answered
 * the same two refusals with their message and exit 2).
 */
export const NAMED_RUN_REFUSALS = Object.freeze(new Set([
  'LEDGER_DAMAGED',     // appendFetch: the chain holds lines that do not parse
  'LEDGER_TORN_TAIL',   // appendFetch: the last line was never finished
  'LEDGER_CHAIN_BROKEN', // assertAppendable: the hashes no longer link (ADR-0122)
  'LOCK_HELD',          // acquire: the section is held, and the wait ran out
  'LOCK_STUCK',         // acquire: judged stale, and this process cannot remove it
  // runResearch: the Firecrawl CLI on PATH is a major this adapter was not written against;
  // refused before any credit is spent. It was thrown with this code and answered with a
  // stack and an object dump under exit 1 (2026-10-02, break-test pass 3).
  'CLI_INCOMPATIBLE',
  // appendRow, and the checks before a collection: a row would be written where no reader
  // reads it, inside a fence or a comment (ADR-0204).
  'TABLE_HIDDEN',
  // alignToHeader, and the checks before a collection (collect.mjs, `assertHeadersWritable`):
  // the table's header holds a column the writer does not write, so a row would be written
  // into the wrong cells, or lacks one it writes, so a row would lose that cell (ADR-0233).
  // It reached the operator as a stack under exit 1, and only once a page had been fetched
  // (a residual of #442).
  'UNSUPPORTED_HEADER',
  // readTextOrAbsent: a file the kit reads and then writes over or acts on - a table, the ledger, a plan,
  // the map - is there and cannot be read: another program holding it, a permission, a directory in its
  // place. Read as the empty text, a table was written over with its one new row (ADR-0252).
  'FILE_UNREADABLE',
  // ownPath: a file the kit reads or writes in the project leads out of it through a link, or a link on its path names
  // nothing or loops - refused before a byte is read or written (ADR-0270).
  'LINK_OUT',
]));

/**
 * Append one line, creating the file and its directory when absent. `retry` tries an append refused with EPERM, EBUSY or
 * EACCES again on Windows, as a held rename is, and `waitMs` waits out a sharing violation past that (`heldWait`) - each
 * only while nothing of the line was written: a part of it on disk is a torn line, which another append would weld a
 * whole one onto. The ledger's append had no retry, and a program reading the ledger without sharing its writes - a
 * sync client - refused it once a page was paid for (round 6 of the phase-2 review of the locks, 2026-11-13, F1).
 */
export function appendLine(p, line, { retry = false, waitMs = 0, append = fs.appendFileSync, sleep = sleepSync, platform = process.platform } = {}) {
  ensureDir(path.dirname(p));
  const text = line.endsWith('\n') ? line : `${line}\n`;
  let waited = 0;
  for (let attempt = 0; ; attempt += 1) {
    const before = retry ? sizeOf(p) : null;
    try {
      append(p, text, 'utf8');
      return p;
    } catch (err) {
      const wait = retry && sizeOf(p) === before ? heldWait(err?.code, attempt, waited, { platform, waitMs }) : null;
      if (wait === null) throw err;
      sleep(wait);
      waited += wait;
    }
  }
}

/** A file's size in bytes, or -1 when it cannot be looked at. */
function sizeOf(p) {
  try { return fs.statSync(p).size; } catch { return -1; }
}

/**
 * JSON.parse for a file a person may have saved: a leading byte-order mark is dropped.
 * Windows Notepad writes UTF-8 with one, and JSON.parse refuses it - so a plan, kit.json,
 * machine config or settings file saved there was reported as not parsing, with the
 * invisible mark quoted as the bad token (found 2026-09-27).
 */
export function parseJson(text) {
  const t = String(text ?? '');
  return JSON.parse(t.charCodeAt(0) === 0xFEFF ? t.slice(1) : t);
}

/**
 * Where `text` stops being JSON, as an editor counts it - "at line 3, column 14" - and none of what stands there. JSON.parse's own
 * words quote about ten characters each side of the fault: in the machine config that was the start of a key typed without its
 * quotes, and no redaction knows a key of a file that does not parse (Fable's review, 2026-12-24, F-80). A carriage return
 * alone ends a line too.
 */
export function jsonFault(text) {
  const t = String(text ?? '').replace(/^\uFEFF/, '');
  const closing = [];                       // what ends each object and array that is open, the innermost last
  let at = 0;
  const eat = (token) => {
    token.lastIndex = at;
    const there = token.test(t);
    if (there) at = token.lastIndex;
    return there;
  };
  const string = () => eat(/"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*/y) && t[at] === '"' && Boolean(at += 1);
  for (let next = 'value'; ;) {
    eat(/[ \t\r\n]*/y);
    const c = t[at];
    const value = next.startsWith('value');
    if (c !== undefined && c === closing.at(-1) && (next === 'more' || next.endsWith('end'))) { closing.pop(); at += 1; next = 'more'; }
    else if (next === 'more' && c === ',' && closing.length) { at += 1; next = closing.at(-1) === '}' ? 'key' : 'value'; }
    else if (next === 'colon' && c === ':') { at += 1; next = 'value'; }
    else if (next.startsWith('key') && string()) next = 'colon';
    else if (value && c === '{') { closing.push('}'); at += 1; next = 'key or end'; }
    else if (value && c === '[') { closing.push(']'); at += 1; next = 'value or end'; }
    else if (value && (c === '"' ? string() : eat(/(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/y))) next = 'more';
    else break;
  }
  const lines = t.slice(0, at).split(/\r\n|\r|\n/);
  return `at line ${lines.length}, column ${lines.at(-1).length + 1}`;
}

export function readJson(p, fallback = null) {
  const text = readText(p);
  if (text === null) return fallback;
  try {
    return parseJson(text);
  } catch {
    return fallback;
  }
}

export function writeJson(p, value) {
  return writeText(p, `${JSON.stringify(value, null, 2)}\n`);
}

export function listFiles(dir) {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- hashing

export function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/** Hash a file's exact bytes; null when it is not readable. */
export function sha256File(p) {
  // Same guard as readText, for the same measured reason: hashing a fifo hangs here and
  // hashing /dev/zero exhausts memory. A null is "could not hash it", which every caller
  // already handles, rather than a run that never returns.
  if (!isRegularFile(p)) return null;
  try {
    return sha256(fs.readFileSync(p));
  } catch {
    return null;
  }
}

/**
 * Canonical JSON: keys sorted at every depth, no insignificant whitespace.
 * The ledger's entry hash is taken over this rendering, so two writers on two
 * machines produce the same bytes for the same entry.
 *
 * NOT RECURSIVE, and that is a correctness property rather than an optimisation.
 *
 * The recursive form - `[${value.map(canonicalJson).join(',')}]` - overflowed the
 * JavaScript stack at a few thousand levels of nesting. Measured, not supposed: a
 * 3,000-deep object threw `RangeError: Maximum call stack size exceeded`, and the depth
 * at which it did moved with whatever else was on the stack, so it was not even a stable
 * limit to document. This function hashes the fetch ledger, a file that travels between
 * machines through git and that a person may hand-edit, so ONE deeply nested line ended
 * the process - `handoff.mjs`, the first command a builder runs, printed a bare V8 stack
 * trace and exited 1, the code that means "the corpus did not arrive" (found 2026-09-28,
 * break-test). Depth is a property of the input; it must not be able to end the run.
 *
 * The rendering is byte-for-byte what the recursive form produced, corners included,
 * because every hash in the ledger and in the conformance vectors depends on that
 * staying true. The corners are: keys sorted at every depth; an object key whose value is
 * `undefined` dropped; and a member `JSON.stringify` cannot encode rendered as an empty
 * string inside an ARRAY but as the four letters "undefined" inside an OBJECT - which is
 * what `join(',')` and a template literal respectively did, and which a rewrite has to
 * reproduce rather than tidy. Verified differentially against the recursive form over
 * 20,000 generated structures before this replaced it.
 */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);

  /** One frame per open container: its members in canonical order, and how far through them. */
  const frameOf = (node) => (Array.isArray(node)
    ? { keys: null, node, at: 0 }
    : { keys: Object.keys(node).filter((k) => node[k] !== undefined).sort(), node, at: 0 });

  const parts = [];
  const stack = [];
  // The containers open on the way down. The recursive form failed fast on a cycle (a
  // stack overflow); a loop would walk one forever, so a cycle is refused by name. Only
  // ANCESTORS count: a value shared by two siblings is not a cycle and still renders.
  const open = new Set([value]);
  let frame = frameOf(value);
  parts.push(frame.keys === null ? '[' : '{');
  for (;;) {
    const isArray = frame.keys === null;
    const count = isArray ? frame.node.length : frame.keys.length;
    if (frame.at >= count) {
      parts.push(isArray ? ']' : '}');
      open.delete(frame.node);
      frame = stack.pop();
      if (!frame) return parts.join('');
      continue;
    }
    if (frame.at > 0) parts.push(',');
    const key = isArray ? frame.at : frame.keys[frame.at];
    frame.at += 1;
    if (!isArray) parts.push(`${JSON.stringify(key)}:`);
    const child = frame.node[key];
    if (child !== null && typeof child === 'object') {
      if (open.has(child)) throw new TypeError('canonicalJson: the value is cyclic - it contains itself, so it has no JSON rendering');
      open.add(child);
      stack.push(frame);
      frame = frameOf(child);
      parts.push(frame.keys === null ? '[' : '{');
      continue;
    }
    const encoded = JSON.stringify(child);
    // The two container kinds rendered a member JSON cannot encode (a hole in a sparse
    // array, a present `undefined`, a symbol, a function) DIFFERENTLY in the recursive
    // form, and both spellings are load-bearing for byte-equality, so both are kept:
    // an array went through `Array.prototype.join`, which renders `undefined` as an empty
    // string, while an object went through a template literal, which renders it as the
    // four letters "undefined".
    parts.push(encoded === undefined ? (isArray ? '' : 'undefined') : encoded);
  }
}

// ---------------------------------------------------------------- dates and strings

/** YYYY-MM-DD in UTC. */
export function today(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

export function nowIso(now = new Date()) {
  return now.toISOString();
}

/**
 * The calendar day a retrieval date names, `YYYY-MM-DD`, or null when it names none. One grammar,
 * ISO 8601's: a day the calendar has, alone or followed by a time that names its offset -
 * `2026-09-13T17:38:25.128Z`, as captures written before 2026-09-19 and every ledger entry carry.
 * Anything else names no day; of a Retrieved cell, `hygiene/unparseable-date` says so (ADR-0244).
 *
 * Every date went to `Date.parse`, which reads `2026-09-20` as UTC midnight and `2026/09/20`,
 * `Sep 20, 2026` or `2026-9-20` as this machine's midnight, so one cell named two days: east of
 * UTC a correct row drew date-mismatch, and west of it a row was a day younger than the same date
 * written ISO, so stale-evidence flipped at maxAgeDays by the format alone (independent audit
 * 2026-11-04, FP-012 (B-3) and its open question 10). A time with no offset is this machine's time
 * too. And `2026-02-30` rolled over to March 2 (gap audit 2026-10-03, rank 13).
 */
export function isoDay(value) {
  const text = String(value ?? '').trim();
  const day = /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/.exec(text);
  if (!day || Number.isNaN(Date.parse(text))) return null;
  const [year, month, date] = day.slice(1).map(Number);
  const utc = new Date(0);
  utc.setUTCFullYear(year, month - 1, date);
  return utc.getUTCMonth() === month - 1 && utc.getUTCDate() === date ? text.slice(0, 10) : null;
}

/** Whole days between a retrieval date (`isoDay`'s grammar) and now; null when it names no day. */
export function ageInDays(value, now = new Date()) {
  if (!isoDay(value)) return null;
  return Math.floor((now.getTime() - Date.parse(String(value).trim())) / 86400000);
}

/**
 * A filename-safe slug, capped and never ending in a separator.
 *
 * The trim used to run BEFORE the truncation, so a cut that landed on a hyphen left one
 * dangling - which is why every audit file in this repository is named
 * `…-metered-primary--d-1-access-model-…`, with a double hyphen nobody chose. Order
 * matters: slice, then trim.
 */
export function makeSlug(text, fallback = 'topic', limit = 60) {
  const cut = (value) => String(value).slice(0, limit).replace(/-+$/g, '');
  const slug = cut(String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, ''));
  // The fallback keeps the same limit: it came back whole, longer than the caller allowed
  // (2026-09-29, Arena break test).
  const chosen = slug || cut(fallback);
  // A name Windows reserves for a device - `con`, `aux`, `lpt1` - is not creatable there
  // whatever follows it, so a "filename-safe" slug cannot be one (2026-10-01, break-test
  // PR #188; latent, no caller hands a bare slug to the filesystem). Prefixed inside the
  // slug's own alphabet and cut again: `name-` sliced to any limit is never reserved, so the
  // rule holds at every limit, including a cut that lands on one (`console` at 3).
  // Case-insensitive, because the fallback path keeps its case.
  return WINDOWS_RESERVED.test(chosen) ? cut(`name-${chosen}`) : chosen;
}

/** Device names Windows reserves as base names, whatever the extension (Win32 naming rules). */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/** A short, stable id for a URL - used in capture filenames. */
export function urlDigest(url, length = 8) {
  return sha256(String(url)).slice(0, length);
}

export function hostOf(url) {
  try {
    return new URL(String(url)).host.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * Suffixes under which each label belongs to a different owner: `example.co.uk` is a site,
 * `co.uk` is not; `alice.github.io` and `bob.github.io` are two people. A short list, not the
 * Public Suffix List - the kit has no dependencies - covering the suffixes seen in corpora.
 */
const SHARED_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'net.au', 'org.au', 'co.nz', 'co.jp', 'co.in', 'com.br', 'com.cn',
  'github.io', 'gitlab.io', 'pages.dev', 'netlify.app', 'vercel.app', 'herokuapp.com', 'blogspot.com', 'readthedocs.io',
  'substack.com', 'medium.com', 'wordpress.com',
]);

/**
 * The site a URL belongs to - its registrable domain - for judging independence. Hostnames
 * were compared, so docs.firecrawl.dev beside www.firecrawl.dev counted as two witnesses: one
 * company describing itself, "independent on hostname alone" (found 2026-09-28).
 */
export function siteOf(url) {
  // Without its port, which is no part of a site: with it, http://1.2.3.4:8080 was the site "3.4" (Fable's review, 2026-12-24, F-86).
  const host = hostOf(url).toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  if (!host || /^[\d.]+$/.test(host) || host.includes(':')) return host;
  const labels = host.split('.');
  if (labels.length <= 2) return labels.join('.');
  const lastTwo = labels.slice(-2).join('.');
  return SHARED_SUFFIXES.has(lastTwo) ? labels.slice(-3).join('.') : lastTwo;
}

export function titleFromUrl(url) {
  try {
    const u = new URL(String(url));
    const last = u.pathname.split('/').filter(Boolean).pop();
    return makeSlug(last || u.host, 'page');
  } catch {
    return 'page';
  }
}

export function uniq(items) {
  return [...new Set(items)];
}

// ---------------------------------------------------------------- argv

// What parseFlags saw beyond the flags themselves, for the two refusals below: the
// positionals, and each word a flag took from the next argument (#289).
const ARGV = Symbol('argv');

/**
 * Generic `--flag value` / `--flag` / positional splitting. It knows no flag names and
 * no semantics: an entrypoint reads meaning out of what this hands back.
 * Repeated flags collect into an array. A bare `--` ends the options, as POSIX has it:
 * everything after it is positional, even an argument that starts with `--`.
 * The positionals also ride on `flags`, under a symbol no `Object.keys` sees, so that
 * `refuseUnknownFlags` can refuse one a command does not take without every caller
 * having to remember to hand them over (#289). So does each word a flag took as its value
 * from the next argument: this knows no flag names, so `--dry-run word` gives --dry-run the
 * value "word", and only `checkFlagValues`, which knows the CLI's value flags, can give the
 * word back as the argument it was.
 */
export function parseFlags(argv) {
  const flags = Object.create(null);
  const positional = [];
  const took = [];
  Object.defineProperty(flags, ARGV, { value: { positional, took, takes: undefined } });
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') { positional.push(...argv.slice(i + 1)); break; }
    if (!arg.startsWith('--')) { positional.push(arg); continue; }
    const eq = arg.indexOf('=');
    const name = eq > 0 ? arg.slice(2, eq) : arg.slice(2);
    let value;
    if (eq > 0) value = arg.slice(eq + 1);
    else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) {
      value = argv[i + 1];
      took.push({ name, word: value, at: positional.length });
      i += 1;
    } else value = true;
    if (name in flags) flags[name] = [].concat(flags[name], value);
    else flags[name] = value;
  }
  return { flags, positional };
}

/** Every value a flag was given, as an array - for repeatable flags like `--check`. */
export function flagList(value) {
  if (value === undefined || value === true) return [];
  return [].concat(value).filter((v) => typeof v === 'string');
}

/**
 * Refuse a flag this entrypoint does not know, instead of ignoring it.
 *
 * WHY THIS EXISTS, and it is not hypothetical. `parseFlags` deliberately knows no flag
 * names, so an entrypoint that does not check gets silence: the flag is parsed, stored,
 * never read, and the command proceeds to do whatever it does by default.
 *
 * On 2026-09-22 that cost 26 Firecrawl credits. `research.mjs --totally-made-up-flag` was
 * run to find out whether unknown flags were refused. They were not - it ignored the flag,
 * fell through to its default behaviour, and started a real collection against this
 * repository's own corpus. `audit.mjs` did the same and wrote twelve files. Both were
 * discovered by accident, while testing something else.
 *
 * The same survey found a DEAD FLAG this would have caught years earlier: `collect.yml`
 * passed `--max-scrapes` to `research.mjs`, which has no such flag. The page budget it
 * appeared to set was really coming from `plan.maxScrapes`, written by an earlier step. The
 * bound was real; the flag asserting it was decoration, and nothing said so.
 *
 * Three entrypoints already did this by hand (`artifact.mjs`, `collect-remote.mjs`,
 * `disclosure.mjs`). Eight did not. This is that check, in one place.
 *
 * Two more refusals of the same kind live here, because every CLI already calls this with
 * its whole flag list (found 2026-10-11):
 * - A known flag given twice is refused unless `repeatable` names it (#286). parseFlags
 *   collects a repeat into an array, and a CLI that reads `String(flags.out)` got "a,b" -
 *   `collect-remote --out a --out b` created a folder named `a,b`, and `new-project --topic a
 *   --topic b` scaffolded "Untitled topic" because the array was not a string.
 * - An argument the command does not take is refused (#289): `doctor /other/project`
 *   described the cwd in silence. `takes` is how many positionals the command reads. A word
 *   a bare flag took as its value (`--json word`) is given back and judged the same way by
 *   `checkFlagValues`, the one that knows which flags take a value.
 *
 * `report(problems, remedy)` replaces the stderr text - for a CLI whose failures are a JSON
 * payload in its `--json` mode (#294). The process still exits with `exit` if it returns.
 */
export function refuseUnknownFlags(flags, known, { help = '', exit = 2, note = null, repeatable = [], takes = 0, beside = null, report = null } = {}) {
  const allowed = new Set(known);
  const unknown = Object.keys(flags).filter((flag) => !allowed.has(flag));
  const problems = [];
  for (const flag of unknown) {
    problems.push(`unknown option --${flag}`);
    const why = note ? note(flag) : '';
    if (why) problems.push(why);
  }
  problems.push(...repeatedFlags(flags, repeatable));
  const argv = flags[ARGV];
  if (argv) Object.assign(argv, { takes, beside });
  const stray = (argv?.positional ?? []).slice(takes);
  if (stray.length) problems.push(strayArguments(stray, takes, beside));
  if (!problems.length) return;

  const remedy = unknown.length ? `known options: ${[...allowed].map((f) => `--${f}`).join(' ')}` : null;
  if (report) report(problems, remedy);
  else {
    for (const problem of problems) process.stderr.write(`${problem}\n`);
    if (remedy) process.stderr.write(`${remedy}\n`);
    if (remedy && help) process.stdout.write(help);
  }
  process.exit(exit);
}

/**
 * The line that refuses arguments a command does not read. `beside` names the flag that
 * leaves no room for one (`prior --file`, `evidence-context --all`): such a command does
 * take an argument, so "it runs on the current directory" would be the wrong advice.
 */
function strayArguments(stray, takes, beside = null) {
  const command = path.basename(process.argv[1] ?? 'this command', '.mjs');
  const quoted = stray.map((arg) => `"${arg}"`).join(', ');
  if (beside) return `${command} takes no arguments beside ${beside}, and ${quoted} would not be read`;
  return takes
    ? `${command} takes ${takes} argument${takes === 1 ? '' : 's'} at most, and ${quoted} would not be read`
    : `${command} takes no arguments, and ${quoted} would not be read: a gate or corpus command runs on the current directory - cd there first`;
}

// What `--flag=value` means on a flag that takes no value (2026-10-18): `--force=false` had
// read as TRUE, so `new-project --force=false` overwrote the files it was told to keep.
const BARE_ON = ['true', '1', 'yes', 'on'];
const BARE_OFF = ['false', '0', 'no', 'off'];

/**
 * The flags given more than once that are not `repeatable`, one problem line each. Exported
 * for the CLI that refuses unknown flags with its own wording (`artifact.mjs`).
 */
export function repeatedFlags(flags, repeatable = []) {
  return Object.keys(flags)
    .filter((name) => Array.isArray(flags[name]) && !repeatable.includes(name))
    .map((name) => `--${name} was given ${flags[name].length === 2 ? 'twice' : `${flags[name].length} times`} - give it once`);
}

/**
 * Refuse a flag given a bad value, or none, instead of replacing it with a default.
 *
 * `specs` maps a flag name to `'value'` (it must carry one), `{ choices: [...] }` or
 * `{ int: true, min }`. parseFlags reads a flag with no value as `true`, and each CLI
 * then fell back to its default in silence: `research --depth thorough` ran on quick's
 * budget, `install-hooks --mode block` saved a mode the edit gate reads as "ask", and
 * `new-project --topic` scaffolded "Untitled topic" (found 2026-09-27).
 *
 * `{ line: true }` is a value that names something on one line - a topic (#293): blank
 * after trimming is no value, and a line break is refused, because `"   "` scaffolded a
 * project decompose then called untitled, and `"a\nb"` broke the contract's heading in two.
 * The caller stores the trimmed value. `report` is refuseUnknownFlags' (#294).
 *
 * After refuseUnknownFlags, every known flag `specs` does not name takes no value, so a
 * word one of them took from the next argument is given back as the argument it was, in
 * its place, and refused unless the command `takes` it (#289): `doctor --json /other/project`
 * read the path as --json's value and described the cwd, and `new-project --force dir`
 * scaffolded the cwd. `--flag=value` on such a flag is read as asked: true, 1, yes or on
 * set it, false, 0, no or off leave it unset - `--force=false` had read as true and
 * overwritten files - and any other value is refused by name.
 */
export function checkFlagValues(flags, specs, { exit = 2, report = null } = {}) {
  const problems = [];
  const argv = flags[ARGV];
  if (argv?.takes !== undefined) {
    const freed = argv.took.filter(({ name }) => !(name in specs) && typeof flags[name] === 'string');
    for (const { name, word, at } of [...freed].reverse()) {
      flags[name] = true;
      argv.positional.splice(at, 0, word);
    }
    const stray = argv.positional.slice(argv.takes);
    argv.took.length = 0;
    if (stray.length) {
      for (const { name, word } of freed) if (stray.includes(word)) problems.push(`--${name} takes no value, so "${word}" after it is an argument`);
      problems.push(strayArguments(stray, argv.takes, argv.beside));
    }
    // What is left as a string on a bare flag was written `--flag=value`.
    for (const name of Object.keys(flags).filter((key) => !(key in specs) && typeof flags[key] === 'string')) {
      const said = flags[name].trim().toLowerCase();
      if (BARE_ON.includes(said)) flags[name] = true;
      else if (BARE_OFF.includes(said)) delete flags[name];
      else problems.push(`--${name} takes no value (or true or false), not "${flags[name]}"`);
    }
  }
  for (const [name, spec] of Object.entries(specs)) {
    if (!(name in flags)) continue;
    for (const value of [].concat(flags[name])) {
      if (value === true || value === '' || (spec?.line && !value.trim())) { problems.push(`--${name} needs a value`); continue; }
      if (spec?.line && /[\r\n]/.test(value)) {
        problems.push(`--${name} must be one line`);
      } else if (spec?.choices && !spec.choices.includes(value)) {
        problems.push(`--${name} must be one of ${spec.choices.join(', ')}, not "${value}"`);
      } else if (spec?.int && !(/^-?\d+$/.test(String(value)) && Number(value) >= (spec.min ?? -Infinity) && Number(value) <= (spec.max ?? Infinity))) {
        const range = spec.min !== undefined && spec.max !== undefined ? ` from ${spec.min} to ${spec.max}`
          : spec.min !== undefined ? ` of at least ${spec.min}` : spec.max !== undefined ? ` of at most ${spec.max}` : '';
        problems.push(`--${name} must be a whole number${range}, not "${value}"`);
      }
    }
  }
  if (!problems.length) return;
  if (report) report(problems, null);
  else for (const problem of problems) process.stderr.write(`${problem}\n`);
  process.exit(exit);
}

/**
 * Block for `ms`. The fetch adapters are synchronous by contract - they reach the vendor
 * through `spawnSync` - so a rate-limit wait cannot be awaited without changing that
 * contract everywhere. `Atomics.wait` on a private buffer is the sanctioned way to do
 * this; a spin loop would burn a core for the length of the wait.
 */
export function sleepSync(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * A command that runs one of this kit's entrypoints, spelled so it works from any folder:
 * `node <full path of the running kit>/bin/<script>`.
 *
 * Every hint and remedy the kit prints to a terminal is built here. They used to say
 * "node fetchproof/bin/...", which exists only at the repository root - so from a project
 * folder, the very place the kit is used, copying a fix produced MODULE_NOT_FOUND (found
 * 2026-09-27 following the README on a fresh machine). Text written INTO a project's files
 * (the brief, the timeline) is spelled by `documentCommand` instead: those files travel.
 */
export function kitCommand(script, args = '') {
  return spellCommand(fileURLToPath(new URL(`../bin/${script}`, import.meta.url)), args);
}

/**
 * A command written INTO a project file that travels - the brief, the timeline.
 *
 * Those files said "node fetchproof/bin/...", which runs only at the kit repository's root,
 * and an absolute path runs only on the machine that wrote it. When the running kit is the
 * standard install it is spelled `"$HOME/.agents/fetchproof/..."`, which ADR-0050 showed
 * reaches node whole in PowerShell, bash and zsh on any machine with that install. A kit
 * anywhere else - a repository checkout - has only its real path. Compared by real path,
 * because node runs a symlinked kit from its target.
 *
 * The project's recorded spelling (`projectKitPath`) is a project file's text, which a clone, a pull request's branch or
 * a received package carries, so it is named in the command only where every shell the kit names reads it as written, as
 * every value a printed command embeds is (ADR-0273): a `kitPath` holding `$(...)` and a backtick part was written into
 * BRIEF.md's and TIMELINE.md's commands, and pasted into Git Bash both ran, into Windows PowerShell 5.1 the `$(...)` (the
 * phase-2 review of the CLI output and escaping, round 4, 2026-11-15, finding 1). The caller hands in render.mjs's
 * `printsInCommand`, which this module, below every other, does not import - see `recordedInCommand`; a spelling it does not
 * pass, and any spelling where none is handed in, falls back to the running kit's, as a newline or a double quote always
 * did (ADR-0084). And the spelling is the program the command runs, so it is named only where it is the standard
 * install's `$HOME/...` or an absolute path of this machine outside the project: a relative `kitPath` ran a script the
 * project ships, from the project folder where the command is run, and `//host/share/kit` one a network host serves
 * (round 5, 2026-11-26, finding 2; ADR-0273, amended 2026-11-27).
 */
export function documentCommand(script, args = '', { kit = fileURLToPath(new URL('..', import.meta.url)), home = homeDir(), root = null, printsInCommand = null } = {}) {
  // The project's own spelling wins (ADR-0084): new-project records the --kit it wrote into
  // every scaffolded file, and a brief that named this machine's checkout instead sat in a
  // project whose AGENTS.md said $HOME (found 2026-09-28 on MoonAliza).
  const recorded = root && printsInCommand ? projectKitPath(root) : null;
  if (recorded && recordedInCommand(recorded, printsInCommand, { root, home })) return `node "${recorded}/bin/${script}"${args ? ` ${args}` : ''}`;
  const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
  // A kit INSIDE the project - the kit's own repository, or a project that vendors it - travels
  // with the file, so it is spelled from the project root, where the kit's commands are run.
  // The absolute path made the committed research/TIMELINE.md unreproducible on any other
  // checkout (found 2026-09-29, break-test).
  if (root && isInside(real(root), real(kit))) return spellCommand(relative(real(root), path.join(real(kit), 'bin', script)), args);
  if (real(kit) === real(path.join(home, '.agents', 'fetchproof'))) return homeCommand(script, args);
  return spellCommand(path.join(kit, 'bin', script), args);
}

/**
 * How this project spells the kit: `kitPath` in research/kit.json, written by new-project
 * from --kit. Null for a project scaffolded before it was recorded, or an unreadable file -
 * the caller then falls back to the running kit's spelling.
 */
export function projectKitPath(root) {
  try {
    const value = parseJson(readText(path.join(root, ...PATHS.kit.split('/'))) ?? 'null')?.kitPath;
    return typeof value === 'string' && value.trim() && !/[\r\n"]/.test(value) ? value.trim() : null;
  } catch { return null; }
}

/**
 * Whether a project's recorded spelling of the kit is named in `documentCommand`'s command, `node "<it>/bin/<script>"`:
 * `printsInCommand` holds for it with its backslashes read as `/` - a Windows path, as new-project records on Windows
 * by default (this machine's deployed kit) or from a `--kit` given there, which cmd.exe and PowerShell read as written
 * in double quotes, and sh too, where a backslash escapes only `$`, the backtick, `"`, a line end and another
 * backslash - and no two backslashes stand together, which sh reads as one there (a UNC path's `\\server`). A leading
 * `$HOME/` is the travel spelling new-project's `--kit` documents, which sh and PowerShell expand and cmd.exe does not
 * (ADR-0050); what follows it is asked the same.
 *
 * And where it leads, as this machine reads it, its backslashes read as `/`: `$HOME/...`, or a path absolute here that
 * does not begin with `//` - a network share's (`//host/share`, which `\/host` and `/\host` are too) or a device
 * namespace's (`//./`, `//?/`) - and in neither case one that leads into the project at `root`, by its spelling or its
 * real path. A relative spelling (`fetchproof`, `./kit`, `../kit`, `C:kit`) is read from the folder the command is run
 * in, the project's, so the command ran the script the project ships beside it, and pasted into cmd.exe, PowerShell 5.1
 * and Git Bash the project's own `bin/brief.mjs` ran each time; at `//host/share/kit` node opened the script over the
 * network (the phase-2 review of the CLI output and escaping, round 5, 2026-11-26, finding 2).
 */
function recordedInCommand(recorded, printsInCommand, { root, home }) {
  const backslash = String.fromCharCode(92);
  if (recorded.includes(backslash + backslash)) return false;
  const slashed = recorded.split(backslash).join('/');
  const travel = recorded.startsWith('$HOME/');
  const asked = travel ? slashed.slice('$HOME/'.length) : slashed;
  if (!printsInCommand(asked)) return false;
  if (!travel && (!path.isAbsolute(slashed) || slashed.startsWith('//'))) return false;
  const at = travel ? path.join(home, ...asked.split('/')) : path.resolve(slashed);
  const real = (p) => { try { return realPath(p); } catch { return path.resolve(p); } };
  // Inside by `path.relative`, a name that only begins with two dots (`..kit`) a name of the project's.
  const inside = (base, file) => {
    const rel = path.relative(base, file);
    return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
  };
  return ![path.resolve(root), real(root)].some((base) => inside(base, at) || inside(base, real(at)));
}

/** `node "$HOME/.agents/fetchproof/bin/<script>"`: the standard install, spelled for any reader's shell (ADR-0050). */
export function homeCommand(script, args = '') {
  return `node "$HOME/.agents/fetchproof/bin/${script}"${args ? ` ${args}` : ''}`;
}

/** `node <file> [args]`, the file as a printed command names a path (`shellPath`, ADR-0050). */
export function spellCommand(file, args = '') {
  return `node ${shellPath(file)}${args ? ` ${args}` : ''}`;
}

/**
 * A path as a printed command names it: bare where it is letters, digits and `_ . / : -` alone, which every shell takes as they are,
 * else in double quotes, as it is - JSON.stringify doubled every backslash of a Windows path. It was quoted for white space only, so
 * a profile folder such as `C:\Users\O'Brien` opened a string in PowerShell and sh, `&` and `;` ended the command, and Git Bash,
 * the shell of an agent's tool on Windows, dropped every backslash (Fable's review, 2026-12-24, F-85; ADR-0050, amended). In
 * double quotes sh and PowerShell still read a `$` and a backtick, and cmd.exe a `%`: no one spelling reaches all three there.
 */
export const shellPath = (file) => (/^[A-Za-z0-9_./:-]+$/.test(file) ? file : `"${file}"`);

/**
 * One page's identity across its spellings: host without www., path without a trailing
 * slash, query kept. Lives here so the checks can compare a row's URL with its capture's
 * without loading the collector (research-run re-exports it).
 */
export function urlKey(url) {
  try {
    const parsed = new URL(String(url));
    const host = parsed.host.toLowerCase().replace(/^www\./, '');
    const path = parsed.pathname.replace(/\/+$/, '');
    return `//${host}${path}${parsed.search}`;
  } catch {
    return String(url ?? '');
  }
}
