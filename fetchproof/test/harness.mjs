// test/harness.mjs - the runner, and the project fixture.
//
// A TEST VERDICT IS EARNED, NOT PRINTED (ADR-0021). `runPending` is async and AWAITS
// every test, so `ok` is printed only once the assertions have settled and the returned
// failure count includes async failures.
//
// The old runner was synchronous and caught only a synchronous throw, so an async test
// printed `ok` the instant it returned its promise - before any assertion inside it had
// run - its failure arrived later as an unhandled rejection, and the runner's own
// `process.exit(0)` pre-empted even that.
//
// Each test is raced against a watchdog, because an awaited test that never settles
// would hang the suite printing nothing - the trap the commit gate fell into before it
// got one.

import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createEmptyProject, scaffoldProject, KIT_ROOT } from '../lib/scaffold.mjs';
import { appendFetch, entryHash } from '../lib/provenance.mjs';
import { writeRaw } from '../lib/collect.mjs';
import { PATHS, resolve, writeText, appendLine, today, tempBase, kitCommand, askingGit, removeTree, isInside, WINDOWS_DEVICE_NAME } from '../lib/core.mjs';
/** The rule for a temp folder whose path Git's own shell can misread: the kit's, as the commit gate asks it of its scratch too. */
export { gitsShellMisreads } from '../lib/core.mjs';
import { checkPython } from '../lib/runtime.mjs';

// --- a test file runs only through the suite's runner ----------------------------------
//
// `test()` queues a test and only bin/selftest.mjs calls `runPending`, so a test file run on
// its own - `node fetchproof/test/provenance.test.mjs`, or the file or its folder under
// `node --test` - registered its tests, ran none of them and exited 0, and node's runner printed
// `pass 1` for the file: the false green ADR-0021 exists to prevent, at the entry instead of in
// the runner (independent audit 2026-11-04, FP-013 (C-1)). The harness refuses there now, before
// the test file's own code runs, and names the command that runs it: exit 2, misuse, as the
// runner's own refusals exit. It asks about the ENTRY, never about who imports it: harness.test.mjs
// runs child scripts that import the harness and call runPending themselves, and those must run.

/**
 * Why this process must not load the suite's tests, or null when it may: `{ reason, group }`.
 *
 * Refused: an entry module named `*.test.mjs`, and any process node's test runner drives - a
 * child it started for a file (`NODE_TEST_CONTEXT`), or itself, which imports every file in one
 * process under `--test-isolation=none` (`--test` among node's own flags). Under `-e` or `-p`
 * there is no entry file, and `argv[1]` is the script's first argument, whatever it is called.
 */
export function directRunRefusal({ argv = process.argv, execArgv = process.execArgv, env = process.env } = {}) {
  const evaluated = execArgv.some((flag) => /^(?:-[ep]{1,2}|--eval|--print)(?:=|$)/.test(flag));
  const entry = !evaluated && typeof argv[1] === 'string' ? path.basename(argv[1]) : '';
  const group = /\.test\.mjs$/i.test(entry) ? entry.replace(/\.test\.mjs$/i, '') : '';
  if (env.NODE_TEST_CONTEXT || execArgv.includes('--test')) {
    const how = env.NODE_TEST_CONTEXT ? `NODE_TEST_CONTEXT is ${JSON.stringify(env.NODE_TEST_CONTEXT)}` : 'node --test';
    return { group, reason: `node's test runner is running this process (${how}), and it cannot run this kit's tests: test() queues each one for the kit's own runner, so every file would load, run nothing and read as a pass. If NODE_TEST_CONTEXT came from somewhere else, unset it.` };
  }
  if (group) return { group, reason: `${entry} was run on its own, and alone a test file of this suite runs nothing: test() queues each test for the suite's runner, so the run would end 0 having asserted nothing.` };
  return null;
}

const directRun = directRunRefusal();
if (directRun) {
  process.stderr.write(`${directRun.reason}\n`
    + `Run ${directRun.group ? 'its tests' : 'the suite'} through the runner: ${kitCommand('selftest.mjs', directRun.group)}\n`);
  process.exit(2);
}

// --- this suite does not inherit the git context it was started in -----------------
//
// GIT_DIR, GIT_WORK_TREE and their kin are how git redirects EVERY child git process to
// a repository other than the one its cwd names. From git's own mouth - a hook, which
// receives GIT_INDEX_FILE and is judged on that index - they are the data path. Arriving
// in THIS process they are ambient state from wherever the suite was started: a wrapper
// that exported GIT_DIR once and never unset it, a hook that runs the tests, an editor
// integration. Every scratch repository the suite builds is then bypassed, and its
// fixture commits land in the repository the variables name instead (found 2026-09-28,
// break-test: with GIT_DIR and GIT_WORK_TREE exported, `git add -A -f` in hook.test.mjs's
// fixture staged this repository's own __pycache__ and COMMITTED to it - 16 red tests,
// and a "the corpus" commit on a branch nobody asked for).
//
// So the suite removes them from its own process before any test runs, and says so on
// stderr: a variable silently ignored is a variable nobody learns to unset. The commit
// gate itself (bin/gate.mjs) deliberately still honours these - it runs from inside
// git's hook, where they point at the repository being committed. The suite is the
// opposite case: it judges this checkout and its own scratch repositories, never a
// repository named by the environment it happened to be started in.
//
// The list is git's own: every name `git rev-parse --local-env-vars` prints on any git from
// 2.9, the oldest doctor accepts, to 2.55 - "the GIT_* environment variables that are local to
// the repository" (git-rev-parse(1)), the ones git clears itself when it runs in another
// repository - but GIT_CONFIG and GIT_CONFIG_COUNT, which bin/selftest.mjs removes with git's
// other config names, in any letter case. Git 2.55's list alone lacks GIT_INTERNAL_SUPER_PREFIX,
// which 2.11 to 2.39 print, so on Debian 12 and Ubuntu 22.04 the test that asks git for its list
// was red and the commit gate refused every kit commit (round 6, 2026-12-23, finding 4). Beside
// git's list it holds GIT_REFERENCE_BACKEND, which git(1) documents with GIT_COMMON_DIR under
// "The Git Repository" and git 2.55 does not print, and GIT_CEILING_DIRECTORIES. It held
// eight names, and GIT_COMMON_DIR was not one: git took every fixture's config, hooks and
// objects from the repository it names, so a fixture's `git init` rewrote that repository's
// [core] (a bare one's core.bare became false), a fixture's `git config user.email` the
// operator's identity, a `core.hooksPath` a test set named a folder the run deletes, so git
// ran no hook there afterwards, and a fixture commit ran that repository's pre-commit - under
// "all tests passed" (the phase-2 review of the tests and harness, round 5, 2026-11-27,
// finding 1). GIT_REFERENCE_BACKEND put a fixture's branch and its reflog into the folder it
// names, and GIT_SHALLOW_FILE made a fixture read as shallow (by run, git 2.55.0.windows.5).
// selftest-cli asks git for its list and gives the runner every name on it. The kit's own list,
// REPOSITORY_NAMES in core.mjs, is shorter: it is what gives git another repository than the one
// it is asked about, where a fixture must also read as if nobody had set any of these.
export const LEAKED_GIT_CONTEXT = Object.freeze([
  'GIT_DIR',                       // redirects the repository itself
  'GIT_WORK_TREE',                 // redirects the working tree git operates on
  'GIT_INDEX_FILE',                // redirects the index (also how `git add -A -f` escapes)
  'GIT_OBJECT_DIRECTORY',          // redirects where objects are written
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_COMMON_DIR',                // redirects the config, the hooks and the objects (gitrepository-layout(5))
  'GIT_REFERENCE_BACKEND',         // redirects the refs and their logs (git(1), extensions.refStorage)
  'GIT_GRAFT_FILE',                // redirects info/grafts: every git that parses a commit, when the file is there, prints git's grafts hint
  'GIT_SHALLOW_FILE',              // redirects the shallow file: a fixture reads as shallow
  'GIT_REPLACE_REF_BASE',          // moves the replace refs: under refs/heads/ every branch warns
  'GIT_NO_REPLACE_OBJECTS',        // turns the replace refs off
  'GIT_IMPLICIT_WORK_TREE',        // git's note to a child it gives GIT_DIR, read only beside one
  'GIT_INTERNAL_SUPER_PREFIX',     // git 2.11 to 2.39's note to a child it runs in a submodule
  'GIT_PREFIX',                    // a hook's cwd prefix, wrong for every scratch spawn
  'GIT_CEILING_DIRECTORIES',       // can stop discovery of the very checkout being judged
  'GIT_CONFIG_PARAMETERS',         // an outer `git -c ...` speaking to its own children
]);

/**
 * Remove the leaked git context from `env`, returning the names that were there. Until the name is gone: Windows holds one
 * twice when a Windows sh exported it in two spellings, `git_dir` and GIT_DIR, and one delete took one of them, so git
 * read the other and a fixture's commit landed in the repository it named (round 6, 2026-12-23, finding 3).
 */
export function stripLeakedGitContext(env) {
  const removed = [];
  for (const name of LEAKED_GIT_CONTEXT) {
    if (name in env) removed.push(name);
    while (name in env) delete env[name];
  }
  return removed;
}

const leakedGitContext = stripLeakedGitContext(process.env);
if (leakedGitContext.length) {
  process.stderr.write(
    `${leakedGitContext.join(', ')} found in the environment and removed for this run. `
    + 'git takes each in place of what the repository its cwd names would give - that repository, a part of it, '
    + 'or how it is read - so the suite would judge, and could commit to, another repository than this checkout '
    + 'and its own scratch ones.\n');
}

/**
 * The per-test watchdog, in milliseconds.
 *
 * Validated rather than coerced. `Number(...)` accepted anything: `0` made every test
 * time out instantly and report as a mass product failure, `not-a-number` produced `NaN`
 * — and `setTimeout(fn, NaN)` fires immediately, so a typo in an environment variable
 * turned a green suite red with no indication that the cause was the typo. A malformed
 * knob should be a named configuration error, not a hundred confusing failures.
 *
 * Bounds are deliberate, and the lower one is 50ms rather than something comfortable:
 * harness.test.mjs drives the watchdog itself with 150ms and 300ms, because a test that
 * proves a timeout works must be allowed to time out quickly. The floor exists to reject
 * 0 - which fires instantly and reports as a mass product failure - not to enforce taste.
 */
export const TEST_TIMEOUT = (() => {
  const raw = process.env.FETCHPROOF_TEST_TIMEOUT;
  if (raw === undefined || raw === '') return 60_000;
  const value = Number(raw);
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 50 || value > 3_600_000) {
    process.stderr.write(
      `FETCHPROOF_TEST_TIMEOUT=${JSON.stringify(raw)} is not usable. `
      + 'It must be a whole number of milliseconds between 50 and 3600000.\n'
      + 'Unset it to use the default of 60000.\n');
    process.exit(2);
  }
  return value;
})();

/**
 * Half the watchdog, in whole milliseconds: the bound a test gives a child process it waits for
 * synchronously, so the one setting that bounds a hang (FETCHPROOF_TEST_TIMEOUT) bounds the
 * child too, and the test still has time to say what the child did. A whole number, because
 * `spawnSync` takes its `timeout` as an unsigned integer and throws ERR_OUT_OF_RANGE before it
 * spawns anything: `TEST_TIMEOUT / 2`, written at each such test, was 30000.5 for a watchdog
 * of 60001 - one this check accepts - and five tests failed on a number, not on what they
 * test (the fresh-eyes review of the test-runner fixes, 2026-11-09, finding 2).
 */
export const CHILD_TIMEOUT = Math.floor(TEST_TIMEOUT / 2);

const pending = [];
let currentFile = '';

/**
 * A capability this host cannot provide - a missing POSIX shell, an absent git.
 *
 * It is NOT a skip. A test that returns early on a missing prerequisite prints `ok`
 * having asserted nothing, which is the same false green ADR-0021 exists to prevent,
 * one layer up: the suite goes green on a host where the thing under test never ran.
 * An unsupported capability is reported under its own label, with the reason code, and
 * it BLOCKS - `runPending` counts it and the runner exits non-zero.
 */
export class Unsupported extends Error {
  constructor(code, reason) {
    super(`${code}: ${reason}`);
    this.name = 'Unsupported';
    this.code = code;
    this.reason = reason;
  }
}

/** `requireCapability(SH, 'SHELL-NOT-FOUND', 'no POSIX sh on this host')` */
export function requireCapability(value, code, reason) {
  if (value) return value;
  throw new Unsupported(code, reason);
}

let pythonLook;
/**
 * What `checkPython` says of this host, asked once, with the interpreter's own path as its `exe`: `python3` on PATH may be
 * an install manager's command or a version manager's shim, which finds its runtimes under the home, and the runner moves
 * the home after this look (bin/selftest.mjs). In isolated mode (`-I`), so nothing beside the checkout is imported, and as
 * JSON, so a path past ASCII arrives whole. An interpreter that cannot name itself keeps the name that found it.
 */
function lookForPython() {
  // Test fixture only: a host with no Python, simulated on every platform, so the
  // FETCHPROOF_ALLOW_UNSUP test needs no PATH surgery (ADR-0108).
  if (process.env.FETCHPROOF_TEST_NO_PYTHON === '1') return { ok: false, detail: 'no python on PATH' };
  if (pythonLook === undefined) {
    pythonLook = checkPython();
    if (pythonLook.exe) {
      const asked = spawnSync(pythonLook.exe, ['-I', '-S', '-c', 'import json, sys; print(json.dumps(sys.executable))'], { encoding: 'utf8', timeout: 20_000, windowsHide: true });
      let own = null;
      try { own = asked.status === 0 ? JSON.parse(asked.stdout) : null; } catch { /* not an answer */ }
      if (typeof own === 'string' && path.isAbsolute(own) && fs.existsSync(own)) pythonLook.exe = own;
    }
  }
  return pythonLook;
}

/**
 * The Python interpreter the tests need on this host, or null: whichever
 * `checkPython` chooses - `python3` first, then `python`, each only at 3.11 or newer. Stock
 * Ubuntu and macOS ship only `python3`, and three conformance tests that called `python` by
 * name went red there (break-test, 2026-09-27); the fix took the first that answered, so an
 * old `python` alias hid a usable `python3` (Arena break test 7). `run` is for tests.
 */
export function findPython({ run } = {}) {
  return (run ? checkPython({ run }) : lookForPython()).exe ?? null;
}

let gitProbe;
/** Is git on this host? Probed once. A test that needs a repository requires it. */
export function requireGit(what) {
  if (gitProbe === undefined) {
    const probe = spawnSync('git', ['--version'], { encoding: 'utf8', timeout: 20_000, windowsHide: true });
    gitProbe = !probe.error && probe.status === 0;
  }
  return requireCapability(gitProbe, 'GIT-NOT-FOUND', `git is not on PATH, so ${what} cannot be checked`);
}

/**
 * Git for Windows' own `bash` or `sh` on Windows, else the one on PATH, or null. On Windows the bare name `bash` may be
 * WSL's, which can open no path a test hands it, so Git's is asked first, found from the folder git runs its programs from
 * (the phase-2 review of the tests and harness, round 7, 2026-12-23, finding 3). `run` and `platform` are for tests.
 */
export function gitsOwnShell(name, { run = spawnSync, platform = process.platform } = {}) {
  const said = (program, args) => String(run(program, args, { encoding: 'utf8', timeout: 20_000, windowsHide: true }).stdout ?? '').trim();
  const from = platform === 'win32' ? [said('git', ['--exec-path']), 'C:/Program Files/Git/mingw64/libexec/git-core'].filter(Boolean) : [];
  const own = from.flatMap((folder) => ['bin', 'usr/bin'].map((bin) => path.win32.resolve(folder, '../../..', bin, `${name}.exe`)));
  return [...own, name].find((candidate) => said(candidate, ['-c', 'echo ok']) === 'ok') ?? null;
}

/**
 * The interpreter to run, or UNSUPPORTED (it blocks) naming what could not be checked - and
 * what WAS found: "python3 3.8.10; the test suite needs 3.11+" sends the operator to
 * the right place, "no python on this host" sent them to the wrong one when a too-old or
 * broken interpreter was on PATH (break-test pass 4, F2, 2026-10-04). The detail is
 * checkPython's own, so the suite and the kit describe the host in the same words.
 */
export function requirePython(what, { run } = {}) {
  const look = run ? checkPython({ run }) : lookForPython();
  return requireCapability(look.exe, 'PYTHON-NOT-FOUND', `${look.detail}, so ${what} cannot be checked`);
}

/**
 * A FILE symlink the test under way needs, or UNSUPPORTED (it blocks) naming what could not
 * be checked. On Windows a file symlink needs Developer Mode or an elevated shell, and
 * `fs.symlinkSync(..., 'file')` throws EPERM without either; an outside review ran the collect
 * group on such a machine (2026-10-02) and read the EPERM as a red test, which it is not: the
 * code under test never ran. The privilege is a host prerequisite like Python or git
 * (ADR-0108), so it is reported under the UNSUP label with the reason, and CI, whose Windows
 * runner has the privilege, still runs the test. A junction needs no privilege, so a test
 * that links a DIRECTORY calls `fs.symlinkSync(..., 'junction')` directly.
 *
 * `FETCHPROOF_TEST_NO_SYMLINK=1` is the harness's seam: it makes the refusal reproducible
 * on every platform, as `FETCHPROOF_TEST_NO_PYTHON` does for the interpreter.
 */
export function requireSymlink(target, at, what) {
  const refuse = () => { throw new Unsupported('SYMLINK-NOT-PERMITTED', `this host refuses to create a file symlink (on Windows: Developer Mode or an elevated shell), so ${what} cannot be checked`); };
  if (process.env.FETCHPROOF_TEST_NO_SYMLINK === '1') refuse();
  try {
    fs.symlinkSync(target, at, 'file');
  } catch (err) {
    if (err?.code === 'EPERM') refuse();
    throw err;
  }
}

/**
 * Import each test file, and RETURN the ones that throw while loading.
 *
 * An import-time throw - an unwritable TMPDIR under a module-scope tempDir(), a missing
 * fixture, a read at module scope - used to abort the RUNNER: no test ran, no count was
 * printed, and CI reported "crashed before reporting" for one file's problem (found
 * 2026-09-28). The runner reports each broken file as a named failure instead, and runs
 * everything that did load.
 */
export async function importTestFiles(dir, files) {
  const broken = [];
  for (const file of files) {
    try {
      await import(pathToFileURL(path.join(dir, file)).href);
    } catch (error) {
      broken.push({ file, error });
    }
  }
  return broken;
}

/**
 * Queue a test. `periods` is how many watchdog periods it is given, 1 unless it says otherwise.
 *
 * One period fits a test that does one thing. A test that drives several collection cycles,
 * each of them about as long as a test of its own, is given one per cycle: the #325 delivery
 * test runs three, took 29-38 s alone against the 60 s watchdog, and timed out at 60 s under
 * load (independent audit 2026-11-04, FP-042 (C-6)). Splitting it into one test per cycle would
 * have made each later test depend on the one before it. The periods scale with
 * FETCHPROOF_TEST_TIMEOUT, so the operator's setting still governs every test, and a malformed
 * count is a named error, as a malformed timeout is.
 */
export function test(name, fn, { periods = 1 } = {}) {
  if (!Number.isInteger(periods) || periods < 1 || periods > 10) {
    throw new Error(`test ${JSON.stringify(name)}: periods must be a whole number from 1 to 10, not ${JSON.stringify(periods)}`);
  }
  pending.push({ name, fn, file: currentFile, periods });
}

export function describe(file) {
  currentFile = file;
}

function watchdog(name, promise, periods = 1) {
  const ms = TEST_TIMEOUT * periods;
  let timer;
  const bound = new Promise((_, reject) => {
    // Deliberately NOT unref'd: a test that never settles leaves the watchdog as the
    // only work in the loop, and an unref'd timer would let node exit 13 ("await never
    // settled") before it fired - a hang reported as a runtime error instead of as the
    // named test that hung. It is cleared in the `finally` below either way.
    timer = setTimeout(() => reject(new Error(`test timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, bound]).finally(() => clearTimeout(timer));
}

/**
 * The error code a failure message opens with, or null.
 *
 * A libuv/Node system error renders as `CODE: message, syscall 'path'` - `ENOSPC: no space
 * left on device, write`. An assertion renders as prose. Telling the two apart is what
 * lets a red suite say whether it found 653 broken behaviours or one broken machine.
 */
export function errorCodeOf(err) {
  const match = /^([A-Z][A-Z0-9]{2,}): /.exec(String(err?.message ?? ''));
  return match ? match[1] : null;
}

/**
 * When one error code sits behind most of a red suite, name it - otherwise null.
 *
 * Found 2026-09-29 (break-test): with TMPDIR on a 1 MiB volume - a full disk, a small
 * tmpfs, a CI runner out of space - the suite printed `585 passed, 653 failed`, 646 of
 * those failures `ENOSPC`, and NOTHING named the cause. stderr was empty and the temp
 * probe passed, because it only created and removed an EMPTY directory, which fits in no
 * room at all. That is the same defect the read-only-TMPDIR fix closed on 2026-09-28
 * (541 x EACCES, one cause, never stated), reached by capacity instead of permission.
 *
 * So the failures are grouped by the code they open with and the runner can say which one
 * dominates. Thresholds are deliberately high: two failures are not a pattern, and three
 * of 653 are not one cause. A shared code is evidence, never a verdict - the failures
 * still print, and the suite is still red.
 */
export function dominantFailureCause({ failures = 0, errorCodes = [] } = {}) {
  if (!Array.isArray(errorCodes) || !errorCodes.length) return null;
  const [top] = [...errorCodes].sort((a, b) => b.count - a.count);
  if (failures < 3 || top.count < 3) return null;
  const share = top.count / failures;
  if (share < 0.5) return null;
  return { code: top.code, count: top.count, share };
}

/** The test `runPending` is running, by its label; null before the first. */
export const testUnderWay = () => underWay;
let underWay = null;

/**
 * Runs every queued test, awaiting each. Returns the failure count and, since 2026-10-04
 * (break-test pass 5), the failing tests' labels: a count cannot show one test starting to
 * fail while another starts to pass, and the result file CI publishes carried only the count.
 *
 * An error no test awaited - a promise it left behind, a throw in its timer - fails the test under way, and one that comes after
 * the last fails the run: the first ended it with node's stack, no test named and no result file, and the second was never seen,
 * "all tests passed" (Fable's review, 2026-12-24, F-126; ADR-0120, amended). So a test is judged one turn of the loop after it ends.
 */
export async function runPending({ log = (line) => process.stdout.write(`${line}\n`) } = {}) {
  let failures = 0;
  let passed = 0;
  const failed = [];
  const unsupported = [];
  const codes = new Map();
  const fail = (label, err) => {
    failures += 1;
    failed.push(label);
    const code = errorCodeOf(err);
    if (code) codes.set(code, (codes.get(code) ?? 0) + 1);
    log(`FAIL  ${label}\n        ${String(err?.message ?? err).split('\n').join('\n        ')}`);
  };
  const strays = [];
  const stray = (err) => { strays.push(new Error(`an error no test awaited, left behind here or by a test before: ${err?.message ?? err}`)); };
  process.on('unhandledRejection', stray);
  process.on('uncaughtException', stray);
  for (const entry of pending.splice(0)) {
    const label = entry.file ? `${entry.file} > ${entry.name}` : entry.name;
    underWay = label;
    const errors = [];
    try {
      const settled = entry.fn();
      // A timed-out test's promise is swallowed, so its late rejection cannot crash the
      // runner over a test already judged and attributed.
      if (settled && typeof settled.then === 'function') settled.catch(() => {});
      await watchdog(label, Promise.resolve(settled), entry.periods);
    } catch (err) {
      errors.push(err);
    }
    await new Promise((done) => { setImmediate(done); });
    const [err] = errors;
    if (err instanceof Unsupported && !strays.length) {
      // Reported separately from a product assertion failure, and still blocking.
      unsupported.push({ label, code: err.code, reason: err.reason });
      log(`UNSUP ${label}\n        ${err.code}: ${err.reason}`);
      continue;
    }
    errors.push(...strays.splice(0));
    if (errors.length) fail(label, errors.find((one) => !(one instanceof Unsupported)));
    else {
      passed += 1;
      log(`ok    ${label}`);
    }
  }
  underWay = 'after the last test';
  await new Promise((done) => { setTimeout(done, 50); });
  if (strays.length) fail(underWay, strays[0]);
  process.off('unhandledRejection', stray);
  process.off('uncaughtException', stray);
  return {
    failures, failed, passed, unsupported, blocking: failures + unsupported.length,
    errorCodes: [...codes].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count),
  };
}

/** Blocks the thread for `ms`: a timed measurement is synchronous, and so is the wait between two. */
export function sleepSync(ms) {
  if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Does `heavy()` take at most `bound` times as long as `light()`? Timed against each other, never
 * against a number.
 *
 * An absolute bound - "the reader takes under 2 s" - is the flake an independent audit named
 * (2026-11-04, FP-042 (C-6)): a loaded host crosses it on linear code (the corpus reader's 2 s bound
 * read 2.4 s on the operator's two cores while the commit hook ran the suite), and a fast host
 * passes code that a slower one would expose. Two jobs the test expects to cost about the same are
 * slowed alike by a busy host, so their ratio is what is read.
 *
 * A measurement is sampled as http-linear.test.mjs samples the extractor (`equalWorkMs`): `light()`
 * once, untimed, then three rounds, alternating, the fastest of each side kept, because noise only
 * ever adds time. The warm-up takes off the light side what a first call alone pays - compiling the
 * code, a cold cache, the first read of a file the test has just written - and the rounds take off
 * either side a delay that came once. Noise on the light side shrinks the ratio, so a reading within
 * the bound needs it as much as one over it: answered on one round, as it was, a single slow light
 * run read work 6x as costly as within 4x (the fresh-eyes review of the test-runner fixes, 2026-11-09,
 * finding 3). A measurement over the bound after two rounds ends there, as http-linear's does, so a
 * superlinear regression does not repeat its slow side; still over, the whole is measured again
 * `apartMs` later, from scratch, and only a second reading over the bound is reported: one slow
 * stretch of the host can cover both rounds (http-linear's BT2-1). So work within the bound costs a
 * warm-up and three rounds, and work over it a warm-up and two rounds, twice.
 * Returns `{ over, result }`: null, or both readings in `say(ratio, lightMs, heavyMs)`'s words; and
 * what the last `heavy()` returned, for the test's own assertions. `now` and `sleep` are the clock;
 * harness.test.mjs replaces them to check this sampling.
 */
export function withinCost(heavy, light, { bound = 4, apartMs = 5_000, now = () => performance.now(), sleep = sleepSync,
  say = (ratio, lightMs, heavyMs) => `the heavy side took ${ratio}x as long as the light one (${lightMs} ms -> ${heavyMs} ms)` } = {}) {
  let result;
  const measure = () => {
    light();
    let low = Infinity;
    let high = Infinity;
    for (let round = 0; round < 3; round += 1) {
      let started = now();
      light();
      low = Math.min(low, now() - started);
      started = now();
      result = heavy();
      high = Math.min(high, now() - started);
      if (round >= 1 && high > bound * Math.max(low, 1)) break;
    }
    // A floor of 1 ms: below it a ratio is the clock's resolution, not the work.
    return { low: Math.max(low, 1), high };
  };
  const said = ({ low, high }) => say((high / low).toFixed(1), low.toFixed(0), high.toFixed(0));
  const first = measure();
  if (first.high <= bound * first.low) return { over: null, result };
  sleep(apartMs);
  const again = measure();
  if (again.high <= bound * again.low) return { over: null, result };
  return { over: `${said(again)}; measured ${apartMs / 1000} s earlier: ${said(first)}`, result };
}

/**
 * Does `run` take time in proportion to its input? Measured against itself, as http-linear.test.mjs
 * measures the extractor: EQUAL WORK, `parts` runs over `make(size / parts)` against one run over
 * `make(size)`, through withinCost. Linear work takes about as long for both sides; work quadratic
 * in its input takes about `parts` times as long for the one. Returns `{ superlinear, result }`:
 * null or what was read, and what the last run over the whole input returned.
 */
export function equalWork(make, run, { size, parts = 8, bound = 4, apartMs = 5_000, now, sleep } = {}) {
  if (!(Number.isInteger(size) && size >= parts && parts >= 2)) throw new Error(`equalWork: size ${size} cannot be cut into ${parts} parts`);
  const small = make(Math.round(size / parts));
  const large = make(size);
  const { over, result } = withinCost(() => run(large), () => { for (let i = 0; i < parts; i += 1) run(small); }, {
    bound, apartMs, now, sleep,
    say: (ratio, many, one) => `one input ${parts} times the size took ${ratio}x as long as ${parts} of the smaller (${many} ms -> ${one} ms)`,
  });
  return { superlinear: over, result };
}

export { assert };

/**
 * Two helpers that came with the ported validator tests (ADR-0029), which are gone (ADR-0310); others use them now.
 *
 * They come from the tree those tests were written in. Reproduced here rather than
 * imported, because that tree is not a dependency of this one and must not become one -
 * a port that leaves an import pointing at an unprovenanced directory has not ported
 * anything.
 *
 *  is strict equality with a readable message. Deliberately NOT an alias
 * for : the ported tests pass a message as the third argument and read
 * the JSON of both sides on failure, and silently changing that would make their
 * failures harder to read than they were at home.
 */
export function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(`${message ?? 'assertEqual'}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

/** Remove a temp directory a test made.  here tracks nothing, so this is the whole job. */
export function cleanup(dir) {
  removeTree(dir);
}

// ---------------------------------------------------------------- fixtures

/**
 * The folder this run's scratch goes in. Computed once, and never inside the checkout.
 *
 * A TMPDIR that resolves INSIDE the repository - `TMPDIR=.` is the plainest spelling -
 * puts the suite's scratch in the tree it is JUDGING. That is not a tidy point:
 * `doctor`'s secret scan, which F26 asserts stays clean about the kit itself, then
 * reports the credential-shaped fixtures every test writes, and the suite goes red on a
 * machine that simply exports an unusual temp folder (found 2026-09-29, break-test).
 *
 * The product must not second-guess TMPDIR - an operator who points it at a folder means
 * it - but the suite's scratch is the suite's own business, and it cannot live in the
 * thing being judged. It moves to the platform default, and says so once: a variable
 * silently ignored is a variable nobody learns to unset.
 */
let scratchRoot;
export function scratchBase() {
  if (scratchRoot !== undefined) return scratchRoot;

  const repoRoot = path.resolve(KIT_ROOT, '..');
  const asked = tempBase();
  const [repo, at] = [systemName(repoRoot), systemName(asked)];

  if (path.relative(repo, at) !== '' && !isInside(repo, at)) {
    scratchRoot = asked;
    return asked;
  }

  // The platform default: whatever os.tmpdir() answers with the temp variables unset.
  const saved = { TMPDIR: process.env.TMPDIR, TEMP: process.env.TEMP, TMP: process.env.TMP };
  for (const name of Object.keys(saved)) delete process.env[name];
  let fallback;
  try { fallback = path.resolve(os.tmpdir()); } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  // Published, so every child agrees - the same reason tempBase() does it.
  for (const name of Object.keys(saved)) {
    if (saved[name] !== undefined) process.env[name] = fallback;
  }
  process.stderr.write(
    `the temp folder ${asked} is inside this checkout, so this run's scratch goes to ${fallback} instead. `
    + 'Point TMPDIR (TEMP and TMP on Windows) outside the repository and this stops.\n');
  scratchRoot = fallback;
  return fallback;
}

export function tempDir(prefix = 'fetchproof-') {
  // TMPDIR is allowed to name a directory that does not exist yet - a container with a
  // cleaned /tmp, a CI job that exports RUNNER_TEMP before creating it. `mkdtemp` then
  // throws ENOENT, and where that call sits at module scope it aborts the RUNNER rather
  // than failing a test: no result file, no count, just a stack trace. Creating the
  // parent first costs one syscall and turns a suite-wide abort into nothing at all.
  //
  // tempBase(), not os.tmpdir(): a RELATIVE TMPDIR is legal and, resolved per call against
  // whichever cwd is current, scatters scratch directories across the filesystem - and it
  // made the COMMIT GATE's index snapshot throw ENOENT and fail open (2026-09-29).
  const base = scratchBase();
  createTempFolder(base);
  const dir = fs.mkdtempSync(path.join(base, prefix));
  scratchDirs.push(dir);
  return dir;
}

// Every directory this process made through tempDir(), so the run can take its scratch
// with it when it ends (found 2026-09-28, break-test: a full run made ~1,400 scratch
// directories - about 100 MB - and removed almost none of them, so /tmp grew without
// bound on a machine that runs the suite, and where /tmp is tmpfs that growth is RAM).
// Only the directories THIS process created are touched, each by the exact path
// mkdtemp returned, so two suites running at once cannot sweep each other's scratch.
// On 'exit', not at the end of the test list: an import-time throw, a red run and a
// process.exit(1) all pass through here too, and none of those should leak either.
const scratchDirs = [];

/**
 * Create the temp folder when it does not exist yet, and remember what was created.
 *
 * A folder the run created is the run's to remove, and ONLY that: the ancestors that did
 * not exist are recorded, deepest first, and each goes with the scratch at exit through a
 * non-recursive rmdir, which refuses a folder holding anything else. A TMPDIR that existed
 * is never touched, and one something else used meanwhile stays. Until 2026-10-04 the
 * created chain was left behind, empty: `TMPDIR=/nonexistent/dir/xyz` left
 * /nonexistent/dir/xyz, and a relative TMPDIR an empty folder inside the checkout
 * (break-test pass 4, F3). The runner's temp probe creates its folder through here too.
 */
const createdDirs = [];
export function createTempFolder(dir, { mkdir = (p) => fs.mkdirSync(p) } = {}) {
  const missing = [];
  for (let p = path.resolve(dir); !fs.existsSync(p); p = path.dirname(p)) {
    missing.push(p);
    if (path.dirname(p) === p) break;
  }
  // Shallowest first, one non-recursive mkdir each, and ONLY a mkdir that succeeded is
  // recorded: ownership is the creation, not the existence check before it. Recording from
  // the check left a window in which another process created the same chain and this run,
  // having made nothing, removed that process's empty folder at exit (found 2026-10-04 by
  // an external review of the fix). EEXIST is that other process; anything else is the
  // caller's to hear about, as before.
  // Each created folder goes to the FRONT, so the list is deepest first at every moment - a
  // sort after the loop was skipped by a mkdir that threw part-way, and the parent already
  // recorded was then tried before its child and left behind, empty (found 2026-10-04 by
  // the second external review).
  for (const p of missing.reverse()) {
    try {
      mkdir(p);
      createdDirs.unshift(p);
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
    }
  }
}

/**
 * The first folder name of `dir` that Windows reads as another, as `{ name, code }`, or null: a device's name, or one the
 * kit refuses with those (`WINDOWS_DEVICE_NAME`, the one set the kit's writers and its ZIP reader refuse, ADR-0267), or
 * one that ends in a dot or a space (`WINDOWS_TRAILING_DOT`), which Windows drops from a last name - the rule writeBytes
 * asks of a last name, asked here of every name after the root, as git refuses such a name anywhere in a path. Node makes
 * such a folder through its long-path spelling, so createTempFolder, mkdtemp and rm all worked in a temp folder named NUL,
 * CON or `x `, and git refused every path through it (core.protectNTFS): the tests that make a repository in the scratch
 * failed, and the red summary named no cause (the phase-2 review of the tests and harness, round 5, 2026-11-27, finding
 * 4). The runner's temp check asks this first. Only on Windows; `platform` is the tests' seam, and `dir` is read as
 * Windows reads a path, so the rule is checked on every platform.
 */
export function folderWindowsReadsAsAnother(dir, { platform = process.platform } = {}) {
  if (platform !== 'win32') return null;
  const normal = path.win32.normalize(String(dir));
  const { root } = path.win32.parse(normal);
  for (const name of normal.slice(root.length).split(path.win32.sep)) {
    if (WINDOWS_DEVICE_NAME.test(name)) return { name, code: 'WINDOWS_DEVICE_NAME' };
    if (name !== '.' && name !== '..' && /[. ]$/.test(name)) return { name, code: 'WINDOWS_TRAILING_DOT' };
  }
  return null;
}

/**
 * `dir` by the name the system has for it, as git is given the folder it works in: the real path of its nearest folder that
 * is there - through a link or a junction, a short name written out - with the names below that as they are.
 */
export function systemName(dir) {
  const below = [];
  for (let at = path.resolve(dir); ; at = path.dirname(at)) {
    try { return path.join(fs.realpathSync.native(at), ...below); } catch { /* not there: the folder above it */ }
    if (path.dirname(at) === at) return dir;
    below.unshift(path.basename(at));
  }
}

/**
 * What git says when it refuses to work in the scratch folder, or null: asked to make a repository in a folder of it, by its
 * path as the fixtures name one, and to read it. On a network share git refuses a repository it made there as another
 * account's, and by a path written with the long-path prefix it makes none; the folder's names show neither, so every test
 * that made a repository failed, with no cause named in the red summary (round 6, 2026-12-23, finding 8). Only a line that
 * names the folder is git's refusal of it: a git that is not there, or broken for a cause of its own, stops no run here.
 *
 * What it asks and reads was too wide in four ways (round 7, 2026-12-23, findings 7, 8, 10 and 11). A trace of git's names
 * the folder too, and GIT_REDIRECT_STDERR takes git's words elsewhere, so git is asked without either (`askingGit`). On a
 * folder with no room git's line names it and not the cause, so a file larger than the repository is written first: where
 * that fails the run goes on, to the summary that names the cause and the room there is (`dominantFailureCause`). git's reason
 * can stand on the lines below the one that names the folder, down to a blank one, so those are quoted with it. And with
 * `core.fsmonitor` on in the system config, `git status` left git's monitor running in the scratch home, which then could not
 * be removed, so it is asked with the monitor off.
 */
export function gitRefusesScratch() {
  const dir = tempDir('fp-selftest-git-');
  try { fs.writeFileSync(path.join(dir, 'room'), Buffer.alloc(65_536)); } catch { return null; }
  const repo = path.join(dir, 'repo');
  for (const [args, cwd] of [[fixtureInitArgs(repo), dir], [['-c', 'core.fsmonitor=false', 'status', '--porcelain'], repo]]) {
    const asked = spawnSync('git', args, { cwd, env: askingGit(), encoding: 'utf8', timeout: 20_000, windowsHide: true });
    const said = asked.error || asked.status === 0 ? [] : String(asked.stderr).split(/\r?\n/);
    const at = said.findIndex((line) => line.includes(path.basename(dir)));
    if (at === -1) continue;
    const refusal = said.slice(at, at + 6);
    if (refusal.includes('')) refusal.length = refusal.indexOf('');
    // The last line before the blank one is the head of git's advice ("... call:"), not of its reason.
    if (refusal.length > 1 && refusal.at(-1).endsWith(':')) refusal.pop();
    return refusal.map((line) => line.trim()).join(' ');
  }
  return null;
}

/**
 * The git repository this run's scratch would stand in, as git names it, or null. A test that needs a folder in no repository
 * makes one in the scratch, and where the temp folder is itself in one - a profile folder kept in git, on Windows, holds it -
 * git finds that one from every folder there: at least five tests were red on a healthy kit, with no cause named (the phase-2
 * review of the tests and harness, round 8, 2026-12-24, finding 9). One that git will not work in for its owner, as the run's
 * own home hides the config that trusts it, is read from git's refusal. A git that says anything else stops no run here.
 */
export function repositoryOverScratch() {
  const asked = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: scratchBase(), env: { ...askingGit(), LC_ALL: 'C' }, encoding: 'utf8', timeout: 20_000, windowsHide: true });
  if (asked.status === 0) return asked.stdout.trim() || null;
  return /dubious ownership in repository at '(.+)'/.exec(String(asked.stderr))?.[1] ?? null;
}

function removeScratch() {
  for (const dir of scratchDirs.splice(0)) {
    try { removeTree(dir); } catch { /* a scratch dir that cannot be removed must not fail the run's own exit */ }
  }
  // Deepest first, as recorded. rmdir is deliberately not recursive: a folder that holds
  // anything the run did not make stays, with what it holds.
  for (const dir of createdDirs.splice(0)) {
    try { fs.rmdirSync(dir); } catch { /* not empty, or already gone: either way not this run's to remove */ }
  }
}
process.on('exit', removeScratch);
// 'exit' does not run when a signal ends the process, so one Ctrl-C left every scratch dir the
// run had made (found 2026-09-29, Arena break test: 110 directories). A listener replaces the
// default action, so it exits with the code the shell would have reported: 128 + the signal.
for (const [signal, number] of [['SIGINT', 2], ['SIGTERM', 15], ['SIGHUP', 1]]) {
  process.once(signal, () => { removeScratch(); process.exit(128 + number); });
}

/** The fixture and the scaffolder are the same call, which is what stops them drifting. */
export function makeProject(dir = tempDir(), { topic = 'Fixture topic', content = false } = {}) {
  if (content) scaffoldProject(dir, { topic, kit: KIT_ROOT });
  else createEmptyProject(dir);
  return dir;
}

/**
 * What the edit gate answered, from a run of its hook: the decision with its reason, or, where it printed nothing - no objection, so the
 * runtime's own permissions decide (ADR-0298) - the decision `none`, with what it said on stderr as the reason.
 */
export function editGateAnswer(run) {
  assert.equal(run.status, 0, `the edit gate exited ${run.status}: ${run.stderr}`);
  return run.stdout === '' ? { permissionDecision: 'none', permissionDecisionReason: run.stderr } : JSON.parse(run.stdout).hookSpecificOutput;
}

/**
 * The argv for a fixture's own corpus commit, immune to the host machine's git config.
 *
 * A scratch repository reads the operator's GLOBAL config unless a command says otherwise,
 * and two settings there run on every commit: `core.hooksPath` (what `husky install` and
 * corporate hook frameworks write) and `commit.gpgsign` (a mandated-signing machine with
 * no key reachable from a test). A fixture commit that dies on either reports a kit
 * defect that does not exist - 12 and 13 red tests respectively on an otherwise healthy
 * checkout (found 2026-09-28, break-test). The fixture is not signed and runs no hooks:
 * the gate is exercised by running the hook file directly, and a corpus commit is setup,
 * not the thing under test.
 *
 * The `-c` precedes the subcommand because after it, `git commit -c <arg>` means "take
 * that commit's message as a template" - a different, quiet kind of breakage.
 */
export function fixtureCommitArgs(message) {
  return ['-c', 'commit.gpgsign=false', 'commit', '-q', '--no-verify', '-m', message];
}

/**
 * The argv for a fixture's `git init`, immune to the host machine's `init.templateDir`.
 *
 * `git init` copies the template folder the global config names into every new repository.
 * `pre-commit init-templatedir` and corporate setups point it at a folder whose `hooks/`
 * holds a hook, so a fixture repository carried the host's hook; the kit's own hook hands
 * on to the repository's (ADR-0112), and seven hook tests reported the kit refusing a
 * commit it had allowed. A custom template ships no `info/exclude` either, and two handoff
 * tests died on ENOENT (found 2026-10-02, break-test: GIT_CONFIG_GLOBAL naming such a
 * template). An empty templateDir copies nothing - no hooks, no description, no
 * `info/exclude` - and a fixture that needs one of those creates it.
 */
export function fixtureInitArgs(...extra) {
  return ['-c', 'init.templateDir=', 'init', '-q', ...extra];
}

/** What git answers the collector, where a test stands in for it, of a branch level with the upstream it pushes to; nothing else is answered. */
export function levelWithUpstream(args) {
  if (args[0] === 'rev-list') return { code: 0, output: '0\t0\n' };
  if (args.includes('@{push}')) return { code: 0, output: 'refs/remotes/origin/main\nrefs/remotes/origin/main\n' };
  return { code: 1, output: 'not answered by the offline fixture' };
}

/** A folder with a stand-in for the Firecrawl CLI, logged in to an account with no credits left: it refuses all but its version and status. */
export function emptyAccountCli() {
  const bin = tempDir('fp-empty-account-');
  const refusal = 'Insufficient credits to perform this request.';
  if (process.platform === 'win32') {
    fs.writeFileSync(path.join(bin, 'firecrawl.cmd'), ['@echo off', 'if "%1"=="--version" (echo 1.25.3& exit /b 0)', 'if "%1"=="--status" (echo Authenticated& exit /b 0)', `echo ${refusal} 1>&2`, 'exit /b 1', ''].join('\r\n'));
  } else {
    fs.writeFileSync(path.join(bin, 'firecrawl'), ['#!/bin/sh', 'case "$1" in --version) echo 1.25.3; exit 0;; --status) echo Authenticated; exit 0;; esac', `echo '${refusal}' >&2`, 'exit 1', ''].join('\n'), { mode: 0o755 });
  }
  return bin;
}

/** A project that passes the gate: one unknown, one row, one capture, one ledger entry. */
export function makePassingProject(dir = tempDir(), { date = today() } = {}) {
  makeProject(dir, { content: true });

  const entry = writeRaw(dir, {
    url: 'https://example.invalid/docs/limits',
    title: 'Limits',
    markdown: `# Limits\n\n${'The free plan allows 10 requests per minute and includes 1,000 credits. '.repeat(30)}`,
    cmd: 'firecrawl scrape https://example.invalid/docs/limits --only-main-content --json',
    statusCode: 200,
    transport: 'firecrawl-cli',
    completeness: 'full',
  }, { date });

  appendFetch(dir, {
    op: 'scrape',
    url: entry.url,
    type: 'P',
    raw: entry.file,
    bodySha256: sha256Of(path.join(dir, ...entry.file.split('/'))),
    transport: 'firecrawl-cli',
    completeness: 'full',
    cmd: entry.command,
    at: `${date}T00:00:00.000Z`,
  });

  writeText(resolve(dir, PATHS.discovery), `# Discovery Contract - Fixture topic

## Build intent

A fixture project that passes its own gate, so a test can prove the gate says PASS for a
corpus that deserves it.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-1 | What does the free tier allow? | Sets the collector's budget | CLOSED | E-01: 10 requests per minute, 1,000 credits |
`);

  writeText(resolve(dir, PATHS.evidence), `# Evidence

| ID | Retrieved | Type | URL | Finding | Raw |
|---|---|---|---|---|---|
| E-01 | ${date} | P | ${entry.url} | The free plan allows 10 requests per minute and includes 1,000 credits. | ${entry.file} |
`);

  writeText(resolve(dir, PATHS.map), `# MAP - topic decomposition

## Topic

Fixture topic

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Decides the collection design | COVERED | U-1 |
| D-2 | Auth and credentials | Who holds the key | COVERED | U-1 |
| D-3 | Rate limits and quotas | Caps every cadence | COVERED | U-1 |
| D-4 | ToS, licensing, legality of the intended use | A prohibition ends the design | DISMISSED | public docs, personal research, no redistribution |
| D-5 | Data schema and its stability | Shape drift | DISMISSED | captures are frozen point-in-time; there is no extraction layer |
| D-6 | Freshness and staleness | What staleness costs | DISMISSED | handled structurally by retrieval dates and --refresh-days |
| D-7 | Cost at expected volume | Decides viability | COVERED | U-1 |
| D-8 | Runtime and platform limits | Where this executes | DISMISSED | one runtime, one machine, fixed by the fixture |
| D-9 | Output obtainability | Load-bearing | COVERED | U-1 |
`);

  writeText(resolve(dir, PATHS.sources), `# Sources

| URL | Type | Title | Retrieved | Used for |
|---|---|---|---|---|
| ${entry.url} | P | Limits | ${date} | U-1 |
`);

  return dir;
}

function sha256Of(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

/** Append a line to a project file, for tests that need to break something. */
export function corrupt(dir, rel, transform) {
  const file = resolve(dir, rel);
  const text = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, transform(text), 'utf8');
  return file;
}

export function here(url) {
  return path.dirname(fileURLToPath(url));
}

/**
 * A project's ledger rewritten entry by entry, `more` added after the last, and chained again with the kit's own hash, as a hand
 * or another tool would leave it: the chain verifies, and only the edit differs.
 */
export function rechained(dir, edit = () => ({}), more = []) {
  corrupt(dir, PATHS.ledger, (text) => {
    const held = text.split('\n').filter(Boolean).map((line) => JSON.parse(line));
    let prev = '0'.repeat(64);
    return `${[...held.map((entry) => ({ ...entry, ...edit(entry) })), ...more.map((entry, i) => ({ seq: held.length + i + 1, ...entry }))].map((made) => {
      const { entrySha256, ...entry } = { ...made, prev };
      prev = entryHash(entry);
      return JSON.stringify({ ...entry, entrySha256: prev });
    }).join('\n')}\n`;
  });
}

export { fs, path, os, appendLine, KIT_ROOT };
