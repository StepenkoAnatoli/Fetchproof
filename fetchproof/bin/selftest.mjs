#!/usr/bin/env node
// bin/selftest.mjs - the whole suite.
//
// The harness AWAITS every test (ADR-0021), so `ok` means the assertions settled and
// the failure count includes async failures. A red suite exits non-zero: a failing test
// is a stop-the-line event, and the cwd is printed with it because some tests are
// cwd-sensitive and a red without a cwd is a failure that cannot be localised.

import '../lib/require-node.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { parseFlags, listFiles, readText, refuseUnknownFlags, checkFlagValues, exists, kitCommand, tolerateClosedStdout, tempFreeSpace, exitAfterFlush, removeTree, PATHSPEC_SWITCHES } from '../lib/core.mjs';
import { runPending, testUnderWay, TEST_TIMEOUT, importTestFiles, describe, test, dominantFailureCause, tempDir, scratchBase, systemName, createTempFolder, folderWindowsReadsAsAnother, gitsShellMisreads, gitRefusesScratch, repositoryOverScratch, findPython } from '../test/harness.mjs';
import { KIT_ROOT } from '../lib/scaffold.mjs';
import { checkNode, REQUIRED_NODE_MAJOR } from '../lib/runtime.mjs';
import { programEnv } from '../lib/programs.mjs';

// Before the first write: a reader that quits early (`| head -1`) must not turn this run
// into an EPIPE crash, because that reads exactly like a red suite (2026-09-28).
tolerateClosedStdout();

const { flags, positional } = parseFlags(process.argv.slice(2));
refuseUnknownFlags(flags, ['help'], { takes: Infinity });
// No flag here takes a value, so a word after one is an argument (#289).
checkFlagValues(flags, {});
const dir = path.join(KIT_ROOT, 'test');

if (flags.help) {
  process.stdout.write(`selftest - run the kit's suite.

  node fetchproof/bin/selftest.mjs [name...]

  name   run only the test files whose name contains this text

Every test runs offline: no key, no credits, no network. The run has a scratch home, no
  vendor key, no FETCHPROOF_* variable but the ones that describe the host or the run,
  and none of the variables that give git a config or a template of their own (ADR-0123).
`);
  process.exit(0);
}

// The README states Node 22.22.1+ or 24.13.1+ (ADR-0159). Below major 22 (`checkNode`) these
// commands refuse by name, exit 3 (`requireRuntime`): artifact, collect-remote, disclosure and
// mcp-server; doctor fails any Node below the stated floor (`nodeLine`), and the other commands
// refuse one that cannot run the kit at all (`require-node.mjs`). This comment said every command refused (independent audit 2026-11-04,
// section 14, item 30; ADR-0230). Nor did the suite refuse, until this check: on Node 20 it
// ran, and 28 tests went red, each carrying the same "this kit needs 22 or newer" where one
// refusal up front would do (break-test 2026-10-02). Exit 2: misuse, not a red suite, as for a
// run outside the checkout. FETCHPROOF_TEST_NODE_VERSION is the harness's seam, so the refusal
// can be exercised on the Node that runs the suite.
const nodeFloor = checkNode(process.env.FETCHPROOF_TEST_NODE_VERSION ?? process.versions.node);
if (!nodeFloor.ok) {
  process.stderr.write(`selftest runs on Node ${REQUIRED_NODE_MAJOR} or newer: ${nodeFloor.detail}.\n${nodeFloor.fix ? `${nodeFloor.fix}\n` : ''}`);
  process.exit(2);
}

const testFiles = listFiles(dir).filter((name) => name.endsWith('.test.mjs'));
const unmatched = positional.filter((needle) => !testFiles.some((name) => name.includes(needle)));
if (unmatched.length) {
  process.stderr.write(`selftest: ${unmatched.map((name) => JSON.stringify(name)).join(', ')} matches no test file in ${dir}; groups are named by file, e.g. warc for warc.test.mjs\n`);
  process.exit(2);
}

const files = testFiles
  .filter((name) => !positional.length || positional.some((needle) => name.includes(needle)))
  .sort();

if (!files.length) {
  process.stderr.write(`no test files in ${dir}\n`);
  process.exit(2);
}

// Tests name kit files as `fetchproof/...`, relative to the repository root, so the suite
// runs from there whatever folder it was started in - otherwise one import-time read from
// another cwd crashed the run before any test ran. A relative result file is the caller's,
// so it is resolved against the folder they started in, before the move.
const invokedFrom = process.cwd();
const resultFile = process.env.FETCHPROOF_RESULT_FILE ? path.resolve(invokedFrom, process.env.FETCHPROOF_RESULT_FILE) : null;
process.chdir(path.resolve(KIT_ROOT, '..'));

// The suite is not portable away from its checkout: its tests judge repository fixtures
// the deploy mirror does not ship - the CI workflows, the ADRs and decision documents, the
// front README and AGENTS.md, this repository's collected corpus. From an INSTALLED kit
// (install.mjs -> ~/.agents/fetchproof) every one of those tests failed ENOENT - 100+
// red on a healthy deployment, indistinguishable from a genuinely broken kit, with doctor
// the only check that verifies an install (found 2026-09-28, break-test). Refuse there,
// naming what is missing and the check to run instead. Exit 2: misuse, not a red suite.
const missingAnchors = ['.github/workflows', 'docs/adr', 'AGENTS.md']
  .filter((rel) => !exists(path.join(KIT_ROOT, '..', rel)));
if (missingAnchors.length) {
  process.stderr.write(`selftest runs in the repository checkout; ${missingAnchors.join(', ')} ${missingAnchors.length === 1 ? 'is' : 'are'} not beside fetchproof/, so the tests that read repository fixtures would fail on a healthy deployment.\n`);
  process.stderr.write(`run it in a clone of the repository. To verify a DEPLOYED kit: ${kitCommand('doctor.mjs')}\n`);
  process.exit(2);
}

// Almost every test needs a scratch folder. When the temp folder cannot be used (a
// read-only TMPDIR, a TMPDIR naming a file) the run used to report hundreds of failures
// with one cause and never say it (found 2026-09-28: 541 x EACCES). Try it once, first,
// and name it. The run is refused there, exit 2 - misuse, not a red suite, as for the
// refusals above: the run's scratch folders, the scratch home below among them, are made
// in that folder, and the run that went on without its scratch home kept the operator's
// real home, so the tests read the machine config and doctor ran the Firecrawl CLI's
// `--status` under the operator's profile (the phase-2 review of the tests and harness,
// round 3, 2026-11-14, finding 3; ADR-0123, amended 2026-11-14). The folder judged is the
// one the harness makes them in (`scratchBase`): the platform default when the temp folder
// is inside this checkout. The temp folder itself had been judged, and made, there, so one
// nothing used refused the run by its name, and a default that could not be used stopped it
// at the home below with a Node stack (round 6, 2026-12-23, finding 7).
// On Windows a temp folder named for a device - NUL, CON, COM1 - or one whose name ends in a
// space passed this try: Node makes such a folder through its long-path spelling, and mkdtemp
// and rm work in it, while git refuses every path through it, so each test that made a
// repository in the scratch failed, with git's "Invalid argument" or no cause at all, and the
// red summary named none (round 5, 2026-11-27, finding 4). So each folder name is judged
// first, by the kit's own rule for a name Windows reads as another (`folderWindowsReadsAsAnother`,
// ADR-0267's set - COM0 and the superscript-digit forms, which git 2.55 takes, are refused
// with the rest, as the kit's writers refuse them), and the refusal says which name and why -
// in the folder's spelling and in its real name, which git is given: a junction, or a short
// name, to such a folder passed the first (round 6, 2026-12-23, finding 8).
// A name ending in a dot was mostly refused already - mkdtemp, which Windows hands the name
// without its dot, answered ENOENT - in words that sent the operator to its permissions.
// And a path that holds an apostrophe, or a brace and no space, is refused there, as the tests
// that hand Git's own shell a scratch path cannot pass (`gitsShellMisreads`; round 7,
// 2026-12-23, finding 6; round 8, 2026-12-24, finding 5): as the folder is spelled, which is
// what they hand it. Under a junction or a short name to such a folder they pass by hand. The
// commit gate's scratch stands in it under its real name, and there the gate names the cause of
// a red run (`runSuiteOnCommit`, lib/gate.mjs; round 8, finding 4).
const tempProblem = (() => {
  const base = scratchBase();
  for (const at of new Set([base, systemName(base)])) {
    const readAsAnother = folderWindowsReadsAsAnother(at);
    if (!readAsAnother) continue;
    const { name, code } = readAsAnother;
    const why = code === 'WINDOWS_DEVICE_NAME'
      ? "is a device's on Windows, or one the kit refuses with those, and git refuses a path through most such names (NUL, CON and COM1 among them)"
      : `ends in ${name.endsWith(' ') ? 'a space' : 'a dot'}, and git refuses a path through it`;
    return `the temp folder ${base} cannot be used: ${at === base ? 'its' : `it is ${at}, whose`} folder name ${JSON.stringify(name)} ${why}, so no test was run. `
      + 'Point TEMP and TMP at a folder whose names are not a device\'s and do not end in a dot or a space, and run again.';
  }
  if (gitsShellMisreads(base)) {
    return `the temp folder ${base} cannot be used: its path holds an apostrophe or a brace, and Git for Windows' shell, which many tests hand a path, can misread such a path, so no test was run. `
      + 'Point TEMP and TMP at a folder whose path holds neither, and run again.';
  }
  try {
    // Through the harness, which removes at exit whatever folder it had to create (and only that).
    createTempFolder(base);
    removeTree(fs.mkdtempSync(path.join(base, 'fp-selftest-')));
    return null;
  } catch (err) {
    return `the temp folder ${base} cannot be used (${err.code ?? err.message}), so no test was run. `
      + 'Point TMPDIR (TEMP and TMP on Windows) at a folder this user can write, and run again.';
  }
})();
if (tempProblem) {
  process.stderr.write(`selftest: ${tempProblem}\n`);
  process.exit(2);
}

// The suite describes the kit, not the machine it runs on (ADR-0123). A test that reads
// the operator's own settings - the machine config under ~/.agents, a deployed kit there,
// the Firecrawl CLI's login, FETCHPROOF_* variables, a vendor key - describes that
// machine, and this container's `transport: http-keyless` config hid, for weeks, that two
// cli tests go red on any host with the CLI installed and not logged in; a `strict`
// posture config turned 18 gate, preflight and cli tests red (found 2026-10-02,
// break-test). So the run gets a scratch home of its own and none of those variables.
// What stays is what describes the HOST or this RUN rather than the operator's setup: the
// unsupported opt-in (this runner's), the browser the operator pointed the kit at, the gate
// timeout, the live-test opt-ins, and the harness's own FETCHPROOF_TEST_* seams. The result
// file's name goes too, read above: this run's result is written by this runner alone, not by
// one a test started (Fable's review, 2026-12-24, F-125; ADR-0120, amended).
const RUN_VARIABLES = new Set(['FETCHPROOF_ALLOW_UNSUP', 'FETCHPROOF_BROWSER', 'FETCHPROOF_GATE_TIMEOUT', 'FETCHPROOF_COLLECTION_ENV']);
const VENDOR_KEYS = new Set(['FIRECRAWL_API_KEY', 'SERPAPI_API_KEY', 'TAVILY_API_KEY']);
const describesTheRun = (name) => RUN_VARIABLES.has(name) || name.startsWith('FETCHPROOF_TEST_') || name.startsWith('FETCHPROOF_LIVE');
// git takes a config or a template from more than the home: XDG_CONFIG_HOME, GIT_CONFIG_GLOBAL, GIT_CONFIG_SYSTEM,
// GIT_CONFIG (read by `git config` as its --file), GIT_CONFIG_COUNT with its GIT_CONFIG_KEY_<n> and GIT_CONFIG_VALUE_<n>,
// and GIT_TEMPLATE_DIR (git-config(1), FILES and ENVIRONMENT; git-init(1), TEMPLATE DIRECTORY). So a file or a template
// of the operator's reached the tests' git: the commit hook's hand-on ran an operator's hook - the previous pre-commit,
// or a template's - in their scratch repositories, and a fixture's `git config user.email` was written into
// GIT_CONFIG's file (the phase-2 review of the tests and harness, round 4, 2026-11-15, finding 2; ADR-0123, amended
// 2026-11-15). They go as the keys do. The system config stays, as PATH does: it is the host's git as installed.
const GIT_CONFIG_NAMES = new Set(['XDG_CONFIG_HOME', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_SYSTEM', 'GIT_CONFIG', 'GIT_CONFIG_COUNT', 'GIT_TEMPLATE_DIR']);
const givesGitAConfig = (name) => GIT_CONFIG_NAMES.has(name) || name.startsWith('GIT_CONFIG_KEY_') || name.startsWith('GIT_CONFIG_VALUE_');
// And it reads every pathspec as its four switches say (`PATHSPEC_SWITCHES`): under GIT_LITERAL_PATHSPECS, `:(exclude)`
// and a glob are plain names and `git check-ignore` dies, exit 128. `git --literal-pathspecs commit`, as Magit commits,
// hands it to the hook, so tests that name a pattern to git were red and the commit gate refused a kit commit that is
// green by hand (round 6, 2026-12-23, finding 5; ADR-0123, amended 2026-12-23).
// Git for Windows sends its output where GIT_REDIRECT_STDOUT and GIT_REDIRECT_STDERR say (git(1)): under a shell that sets
// the second to `2>&1`, against PowerShell's red text for git's stderr, the tests that read git's errors were red (round 7,
// 2026-12-23, finding 8).
// CLAUDE_CONFIG_DIR names the folder the kit registers the edit gate in, and a skill root, in place of the home's (ADR-0063, amended):
// kept, a test wrote the operator's own.
// A name is judged as Windows reads it - in any letter case - on every platform. There `serpapi_api_key` IS
// SERPAPI_API_KEY, which `process.env.SERPAPI_API_KEY` reads, and the comparison by exact name kept it: the key reached
// every test, and the one test that asks for the live collect turned it on, a false red or, with the Firecrawl key
// spelled so too and its CLI on PATH, a real collection at every full run (the phase-2 review of the tests and
// harness, round 2, 2026-11-13, finding 1). Elsewhere such a name is a variable nothing reads, and removing it costs
// nothing, so the rule is one rule everywhere (ADR-0123, amended 2026-11-13).
for (const name of Object.keys(process.env)) {
  const asRead = name.toUpperCase();
  if ((asRead.startsWith('FETCHPROOF_') && !describesTheRun(asRead)) || VENDOR_KEYS.has(asRead) || givesGitAConfig(asRead) || PATHSPEC_SWITCHES.includes(asRead) || asRead.startsWith('GIT_REDIRECT_') || asRead === 'CLAUDE_CONFIG_DIR') delete process.env[name];
}
// The tests start git, node, a shell and Python by name, in this checkout, and a commit to it runs them: none of them is looked
// for in the folder a test works in, nor by a PATH entry that is no full path (ADR-0309).
Object.assign(process.env, programEnv());
// Python is found before the home moves, once, and the tests are given the interpreter's own path (`findPython`).
// python.org's install manager, what its download page gives Windows, finds the Pythons it installed under
// %LocalAppData%\Python, and a version manager's shim its own under the home, so under the scratch home a host with
// Python had none. The manager then installed one, as it does by default for a command that finds none: from the network,
// into the scratch home, with entries in Windows for a folder this run removes and the operator's own versions' entries
// gone. With automatic installs off, every test that needs Python was UNSUP "no python on PATH", which the commit gate
// waives, a red one too (round 6, 2026-12-23, finding 2; ADR-0123, amended 2026-12-23). So no look in this run may
// install one (PYTHON_MANAGER_AUTOMATIC_INSTALL, docs.python.org/3/using/windows.html), and the one look is made here,
// when a chosen test file asks for Python: the suite starts this runner many times for tests that do not.
process.env.PYTHON_MANAGER_AUTOMATIC_INSTALL = 'false';
if (files.some((name) => /\b(?:find|require)Python\b/.test(readText(path.join(dir, name), '')))) findPython();
// The scratch home, through the harness's tempDir, so the run removes it with its other scratch when it ends. Each name
// that names it is written in upper case, every other spelling removed first: Node keeps the spelling an environment
// holds when it sets a value, and a Windows sh reads HOME by its exact case, so under a `Home` it found none. And git,
// given no HOME, takes it from HOMEDRIVE and HOMEPATH on Windows (git(1), HOME), as that sh does, so those name the
// scratch home too (the same finding). A child whose HOME - on Windows, USERPROFILE - is unset, empty or not absolute
// is still given the account's own folder by node, which the kit and the commit hook ask (homeDir, ADR-0072): on Linux
// and macOS hook.test's tests of an unset and an empty HOME run the hook with it.
const home = tempDir('fp-selftest-home-');
const homeNames = { HOME: home, USERPROFILE: home };
if (process.platform === 'win32') {
  const { root } = path.parse(home);
  Object.assign(homeNames, {
    APPDATA: path.join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
    HOMEDRIVE: root.slice(0, -1),
    HOMEPATH: home.slice(root.length - 1),
  });
}
for (const name of Object.keys(process.env)) {
  if (Object.hasOwn(homeNames, name.toUpperCase())) delete process.env[name];
}
for (const [name, value] of Object.entries(homeNames)) process.env[name] = value;
// Last, whether git works in the temp folder, asked of git itself: now, not above, as its config is the run's own only now.
const refusedByGit = gitRefusesScratch();
if (refusedByGit) {
  process.stderr.write(`selftest: the temp folder ${scratchBase()} cannot be used: git refuses to work in it, saying "${refusedByGit}", so no test was run. `
    + 'Point TMPDIR (TEMP and TMP on Windows) at a folder of this user\'s own on a local disk, by its ordinary path, and run again.\n');
  process.exit(2);
}
const over = repositoryOverScratch();
if (over) {
  process.stderr.write(`selftest: the temp folder ${scratchBase()} cannot be used: it is inside the repository at ${over}, and the tests that need a folder in no repository make theirs there, so no test was run. `
    + 'Point TMPDIR (TEMP and TMP on Windows) at a folder in no repository, and run again.\n');
  process.exit(2);
}

/**
 * How much room the temp folder actually has, in words - `tempFreeSpace()` in core.mjs,
 * beside `tempBase()`, which owns the folder and already imports `node:os`.
 *
 * It was written here, and this file does not import `node:os`, so the ENOSPC branch it
 * was written for threw `ReferenceError: os is not defined` and took the red summary down
 * with it: a stack trace where the diagnosis belonged, on the one run that needed a
 * diagnosis (found 2026-09-29, break-test). See the note on the function itself.
 */

const started = Date.now();
// The run ends as its verdict says. A test that ends the process, or kit code it calls, had ended the run with its own code: after
// `process.exit(0)` the later tests never ran and the run was green, with no summary (Fable's review, 2026-12-24, F-126; ADR-0120,
// amended).
let verdict = null;
const end = (code) => { verdict = code; return exitAfterFlush(code); };
process.on('exit', (code) => {
  process.exitCode = verdict || code || (verdict === null ? 1 : 0);
  if (verdict === null) process.stderr.write(`selftest: the run ended before its verdict, with exit ${code}, ${testUnderWay() ? `in the test ${JSON.stringify(testUnderWay())}` : 'while its test files loaded'}.\n`);
});
// A file that throws while loading is a named FAIL, not the end of the run.
for (const { file, error } of await importTestFiles(dir, files)) {
  describe(file.replace(/\.test\.mjs$/, ''));
  test('the test file loads', () => {
    throw new Error(`${file} threw while it was imported, so none of its tests ran: ${error?.message ?? error}`);
  });
}

const { failures, failed, passed, unsupported, blocking: allBlocking, errorCodes } = await runPending();
if (!passed && !failures && !unsupported.length) {
  process.stderr.write(`selftest: no test ran, as ${files.join(', ')} ${files.length === 1 ? 'holds' : 'hold'} none.\n`);
  await end(2);
}

// FETCHPROOF_ALLOW_UNSUP=1 (ADR-0108): a contributor without Python can get a green LOCAL
// run - unsupported tests are still listed, and the last line says the run was not a full
// pass. Only unsupported tests are waived, never a failure; and CI ignores the opt-in, so a
// missing interpreter there still blocks the merge.
const inCi = Boolean(process.env.CI) && process.env.CI !== 'false';
const optIn = process.env.FETCHPROOF_ALLOW_UNSUP === '1';
const waiveUnsupported = optIn && !inCi && failures === 0 && unsupported.length > 0;
const blocking = waiveUnsupported ? 0 : allBlocking;

/**
 * Write the result as DATA, when asked.
 *
 * CI used to scrape this program's stdout for `N passed, M failed`, which cannot tell a
 * failing suite from a suite that died before printing anything - a startup error, an
 * import-time throw, an OOM kill and a truncated log all render as "suite produced no
 * count". A reviewer then sees a generic message and has to go hunting for the real
 * diagnostic.
 *
 * Absence of this file is itself the signal: if the runner crashed before emission there
 * is nothing to read, which is distinguishable from a suite that ran and failed.
 */
function writeResultFile(code) {
  if (!resultFile) return;
  try {
    fs.writeFileSync(resultFile, `${JSON.stringify({
      passed, failures, failed, unsupported: unsupported.length, unsupportedWaived: waiveUnsupported, blocking, exit: code,
      seconds: Number(((Date.now() - started) / 1000).toFixed(1)),
      files: files.length, node: process.versions.node, platform: process.platform,
    }, null, 2)}
`, 'utf8');
  } catch (err) {
    // A report that cannot be written must not fail the run it reports on - but it must
    // not be silent either.
    //
    // CI reads the ABSENCE of this file as "the runner crashed before reporting". If an
    // unwritable path (bad permissions, a full disk, a typo in the variable) produced the
    // same absence, CI would report a crash that did not happen, and the real cause -
    // which is right here - would be invisible. Saying so on stderr costs nothing and
    // makes the two indistinguishable cases distinguishable again.
    //
    // And a green run then exits 2 (2026-10-02, break-test): the report was asked for and
    // not delivered, and a step that exits 0 beside a summary reading "crashed before
    // reporting" is two statements that cannot both be true. A red run keeps its 1 - red is
    // the louder fact, and its cause is in the log either way.
    resultUnwritten = true;
    process.stderr.write(
      `FETCHPROOF_RESULT_FILE was set to ${JSON.stringify(resultFile)} and could not be written: ${err.message}\n`
      + 'The suite result below is still authoritative; only the machine-readable copy is missing - and a green run exits 2 for it.\n');
  }
}
let resultUnwritten = false;

const seconds = ((Date.now() - started) / 1000).toFixed(1);

process.stdout.write(`\n${passed} passed, ${failures} failed${unsupported.length ? `, ${unsupported.length} unsupported` : ''} in ${seconds}s (watchdog ${TEST_TIMEOUT}ms/test)\n`);

if (unsupported.length) {
  // A host that cannot provide a required capability is not falsely green: the report
  // says exactly which capability, and why, and it blocks.
  process.stdout.write('\nThis host could not run:\n');
  for (const entry of unsupported) process.stdout.write(`  ${entry.code}  ${entry.label}\n    ${entry.reason}\n`);
  if (optIn && inCi) process.stdout.write('\nFETCHPROOF_ALLOW_UNSUP is ignored in CI: an unsupported test blocks there.\n');
  else if (!optIn) process.stdout.write('\nTo pass a LOCAL run anyway, set FETCHPROOF_ALLOW_UNSUP=1; CI still blocks.\n');
}
if (blocking) {
  writeResultFile(1);
  if (failures === 0) {
    // Every blocker is a test this host could not run. That is not a red suite, and the
    // runner must not call it one: "A red suite stops work" is the standing protocol's
    // stop-the-line sentence, and an agent that read it over "0 failed, 2 unsupported"
    // stopped a whole break-test at its baseline on a host with no Chromium (2026-10-02).
    // An incomplete run is still not a pass (ADR-0108), so the exit code stays 1.
    process.stdout.write(`\nNo test failed. ${unsupported.length} test${unsupported.length === 1 ? '' : 's'} could not run on this host, and an incomplete run is not a pass (ADR-0108) - this is not a red suite. `
      + 'For a local run here, set FETCHPROOF_ALLOW_UNSUP=1: every test that can run still runs, and CI still blocks. '
      + `cwd: ${process.cwd()} (started in ${invokedFrom})\n`);
    await end(1);
  }
  process.stdout.write(`\nA red suite stops work. cwd: ${process.cwd()} (started in ${invokedFrom})\n`);
  // 653 failures with one cause behind them is one broken machine, not 653 broken tests,
  // and a reader told only the count goes looking in 653 places (found 2026-09-29:
  // a 1 MiB TMPDIR, 646 of 653 failures ENOSPC, no cause named anywhere).
  const cause = dominantFailureCause({ failures, errorCodes });
  if (cause) {
    const percent = Math.round(cause.share * 100);
    process.stdout.write(`Likely single cause: ${cause.count} of ${failures} failures (${percent}%) open with ${cause.code}.\n`);
    process.stdout.write(`  ${cause.code === 'ENOSPC' || cause.code === 'EDQUOT' ? tempFreeSpace() : `one code behind most of a red suite points at one broken thing, not ${failures} broken tests.`}\n`);
  }
  await end(1);
}

// The README states a test count in the present tense, and it has now gone stale TWICE:
// it said 326 when there were 565, and 565 when there were 582. No test could catch it,
// because the true number only exists here - after the run - and a test cannot count a
// suite it is part of without importing every file a second time.
//
// So the check lives where the number is. Only on a FULL run: a filtered run
// (`selftest.mjs gate hook`) legitimately produces a smaller count and must not rewrite
// the claim or fail against it.
//
// The claim is a line that begins with the count and "tests, offline", and a README with no
// such line fails too, naming the line: the check read only that form and did nothing when it
// found none, so a line made bold, reworded or deleted turned it off and the run said "all tests
// passed" over a count nothing checked any more (the phase-2 review of the tests and harness,
// round 2, 2026-11-13, finding 5; ADR-0120, amended 2026-11-13). Every such line is checked.
if (!positional.length) {
  const readme = path.join(KIT_ROOT, 'README.md');
  let text = null;
  let unreadable = null;
  try {
    text = fs.readFileSync(readme, 'utf8');
  } catch (err) {
    // No README (a partial copy) - nothing to keep honest. One that is there and cannot be read is no pass.
    if (err?.code !== 'ENOENT') unreadable = err?.code ?? err?.message;
  }
  const actual = passed + unsupported.length;
  const claims = text === null ? [] : [...text.matchAll(/^(\d[\d,]*) tests, offline/gm)].map((match) => match[1]);
  const stale = claims.find((claim) => Number(claim.replace(/,/g, '')) !== actual);
  let problem = null;
  if (unreadable) {
    problem = `fetchproof/README.md could not be read (${unreadable}), so its test count was not checked; this run has ${actual}.\n`;
  } else if (text !== null && !claims.length) {
    problem = `fetchproof/README.md has no line that begins "<count> tests, offline", so its test count was not checked; this run has ${actual}.\n`
      + `The count is read only in that form: a line reworded out of it would leave the count unchecked.\n`
      + `Fix: begin the line that states the count with "${actual} tests, offline" in fetchproof/README.md\n`;
  } else if (stale !== undefined) {
    problem = `fetchproof/README.md claims ${stale} tests; this run has ${actual}.\n`
      + `A stale count is the first claim a reader checks, and the cheapest one to lose trust over.\n`
      + `Fix: change "${stale} tests, offline" to "${actual} tests, offline" in fetchproof/README.md\n`;
  }
  if (problem) {
    process.stdout.write(`\n${problem}`);
    writeResultFile(1);
    await end(1);
  }
}

writeResultFile(0);
process.stdout.write(waiveUnsupported
  ? `NOT a full pass: every test that ran passed, and ${unsupported.length} could not run on this host (FETCHPROOF_ALLOW_UNSUP=1)\n`
  : 'all tests passed\n');
await end(resultUnwritten ? 2 : 0);
