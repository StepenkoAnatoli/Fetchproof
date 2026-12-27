// The suite must run every requested group, or refuse before any tests start.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { test, describe, assert, tempDir, path, KIT_ROOT, fs, TEST_TIMEOUT, requireGit, requireCapability, fixtureInitArgs, fixtureCommitArgs, gitsShellMisreads } from './harness.mjs';
import { suiteBreach } from '../lib/gate.mjs';

describe('selftest-cli');

// The child runs two small groups that read only the kit (a few seconds) and gets the suite's
// own per-test time: a fixed 60 s around warc and similarity (31-34 s idle) ran out under the
// gate's load (2026-10-21).
const GROUPS = ['ordering', 'witness'];

function runGroups(groups, env = process.env) {
  // The parent's result file is left out in any letter case: Windows reads `fetchproof_result_file` as
  // FETCHPROOF_RESULT_FILE, and a delete by the exact name passed it on, so the child wrote its report over the
  // parent's (the phase-2 review of the tests and harness, round 3, 2026-11-14, finding 2).
  const childEnv = Object.fromEntries(Object.entries(env).filter(([name]) => name.toUpperCase() !== 'FETCHPROOF_RESULT_FILE'));
  return spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'selftest.mjs'), ...groups], {
    cwd: tempDir('fp-selftest-groups-'), env: childEnv, encoding: 'utf8', windowsHide: true, timeout: TEST_TIMEOUT,
  });
}

function output(result) {
  const error = result.error ? `${result.error.code ?? result.error.message}\n` : '';
  return `${error}${result.stdout}\n${result.stderr}`;
}

test('unknown groups are named and refused, alone or mixed with valid groups', () => {
  for (const groups of [['no-such-group'], ['warc', 'no-such-group'], ['no-such-group', 'warc']]) {
    const result = runGroups(groups);
    assert.equal(result.status, 2, output(result));
    assert.match(result.stderr, /no-such-group/);
    assert.match(result.stderr, /matches no test file/);
    assert.doesNotMatch(result.stdout, /^ok\s|all tests passed|passed, \d+ failed/m);
  }
});

test('multiple valid groups still run every matching test file', () => {
  const result = runGroups(GROUPS);
  assert.equal(result.status, 0, output(result));
  assert.match(result.stdout, /^ok\s+ordering >/m);
  assert.match(result.stdout, /^ok\s+witness >/m);
  assert.match(result.stdout, /all tests passed/);
});

// The parent's result file is given by its name and spelled in lower case too, which on Windows is the same variable
// (the phase-2 review of the tests and harness, round 3, 2026-11-14, finding 2); elsewhere the lower-case name is one the
// child does not read, and the file stays either way.
test('regression subprocesses cannot overwrite the parent suite report', () => {
  const folder = tempDir('fp-parent-report-');
  const file = path.join(folder, 'parent-report.json');
  const lower = path.join(folder, 'parent-report-lower-case.json');
  fs.writeFileSync(file, 'PARENT REPORT\n');
  fs.writeFileSync(lower, 'PARENT REPORT\n');
  const result = runGroups(GROUPS, { ...process.env, FETCHPROOF_RESULT_FILE: file, fetchproof_result_file: lower });
  assert.equal(result.status, 0, output(result));
  assert.equal(fs.readFileSync(file, 'utf8'), 'PARENT REPORT\n');
  assert.equal(fs.readFileSync(lower, 'utf8'), 'PARENT REPORT\n', 'the result file, named in lower case, reached the child');
});

// Independent audit 2026-11-04, section 14, item 30: which code path enforces the Node floor the
// README states? The comment above selftest's own refusal said the kit's commands refuse below it
// by name, and four of the 28 other entrypoints do, through `requireRuntime`; doctor reports the
// floor and the rest do not check. The comment names them now (ADR-0230), and this keeps its list
// and the entrypoints that call `requireRuntime` in step, in both directions.
test('the commands the selftest comment says refuse an old Node are the entrypoints that call requireRuntime', () => {
  const bin = path.join(KIT_ROOT, 'bin');
  const comment = fs.readFileSync(path.join(bin, 'selftest.mjs'), 'utf8').split(String.fromCharCode(10))
    .map((line) => line.trim()).filter((line) => line.startsWith('//')).map((line) => line.slice(2).trim()).join(' ');
  const claim = comment.match(/refuse by name[^:]*: ([a-z-]+(?:, [a-z-]+)* and [a-z-]+)/);
  assert.ok(claim, 'the selftest comment does not name the commands that refuse below the Node floor');
  const named = claim[1].split(/, | and /).sort();
  const refusing = fs.readdirSync(bin).filter((name) => name.endsWith('.mjs') && name !== 'selftest.mjs')
    .filter((name) => [...fs.readFileSync(path.join(bin, name), 'utf8').matchAll(/requireRuntime[(]([^)]*)[)]/g)]
      .some(([, args]) => !/node:[ ]*false/.test(args)))
    .map((name) => name.slice(0, -'.mjs'.length)).sort();
  assert.ok(refusing.length, 'no entrypoint calls requireRuntime: this reader no longer finds the calls');
  assert.deepEqual(named, refusing, 'the selftest comment and the entrypoints that refuse an old Node disagree');
});

/**
 * The parent's environment for a child runner, less every name that is a vendor key or a kit variable in any letter
 * case - Windows reads `serpapi_api_key` as SERPAPI_API_KEY - and less the names the caller sets itself. A key or a
 * result file of the parent's never reaches the child, whatever the runner's own scrub does.
 */
function withoutKeysOrKitVariables(env, set = []) {
  const setHere = new Set(set.map((name) => name.toUpperCase()));
  return Object.fromEntries(Object.entries(env).filter(([name]) => {
    const asRead = name.toUpperCase();
    return !asRead.startsWith('FETCHPROOF_') && !asRead.endsWith('_API_KEY') && !setHere.has(asRead);
  }));
}

// The fresh-eyes review of the test-runner fixes (2026-11-09), finding 6: live-collect.test.mjs said
// `FETCHPROOF_LIVE=1 SERPAPI_API_KEY=... node fetchproof/bin/selftest.mjs` runs the live collect, and
// the runner keeps the opt-in and removes the key (ADR-0123), so the file's OFF test passed and the run
// ended "all tests passed", exit 0, having run nothing live. Asked for, it is UNSUP now, by name
// (ADR-0247). The phase-2 review of the tests and harness, round 2 (2026-11-13), finding 1: this test
// deleted the keys by their exact names, and so did the runner, so on Windows a key spelled
// `serpapi_api_key` - that key there - reached the child, and the live collect turned on in every full
// run: a false red, or with the Firecrawl key spelled so too and its CLI on PATH, a real collection. The
// child is given none of the parent's keys or kit variables, in any letter case, a home of its own and a
// PATH that holds nothing, so no vendor CLI can run from it - nothing here can spend, whatever the
// parent holds or the runner does - and a stand-in, not a key, under the lower-case name, which the
// runner must remove as Windows reads it (ADR-0247, amended 2026-11-13).
test('a live collect asked for under the runner is reported as not run, never as a pass', () => {
  const home = tempDir('fp-live-asked-home-');
  const set = { FETCHPROOF_LIVE: '1', HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, PATH: tempDir('fp-live-asked-path-') };
  const env = { ...withoutKeysOrKitVariables(process.env, Object.keys(set)), ...set, serpapi_api_key: 'a stand-in, not a key' };
  const result = runGroups(['live-collect'], env);
  assert.equal(result.status, 1, output(result));
  assert.match(result.stdout, /^UNSUP live-collect > LIVE COLLECT was asked for, and cannot run without a SerpAPI key$/m, output(result));
  assert.match(result.stdout, /NO-LIVE-KEY/);
  assert.match(result.stdout, /removes SERPAPI_API_KEY and FIRECRAWL_API_KEY and gives the run a scratch home/);
  assert.match(result.stdout, /0 passed, 0 failed, 1 unsupported/);
  assert.doesNotMatch(result.stdout, /LIVE COLLECT: a real run|all tests passed|NOT a full pass/, output(result));
});

// The phase-2 review of the tests and harness, round 4 (2026-11-15), finding 1: support-policy's Node-floor and
// result-file tests ran canonical-float-policy, a group that needs Python, in a child runner whose environment leaves out
// the unsupported opt-in, so on a host without Python 3.11+ the opt-in - and the commit gate, which sets it - still got a
// red suite: two failures that named the runner, not the missing Python. They run a group with no host prerequisite now.
// Here support-policy runs as such a host runs it, under the harness's no-Python seam and the opt-in; it has no
// unsupported test of its own, so it waives nothing and passes whole (ADR-0108; ADR-0247, amended 2026-11-15).
test('support-policy passes whole on a host without Python, under the unsupported opt-in', () => {
  const result = runGroups(['support-policy'], { ...process.env, FETCHPROOF_TEST_NO_PYTHON: '1', FETCHPROOF_ALLOW_UNSUP: '1' });
  assert.equal(result.status, 0, output(result));
  assert.match(result.stdout, /^[0-9]+ passed, 0 failed in /m, output(result));
  assert.match(result.stdout, /^all tests passed$/m, output(result));
});

// ---------------------------------------------------------------- a full run, in a repository of its own

/**
 * A repository holding the kit's runner, its harness and lib/, the anchors the runner looks for beside fetchproof/, the
 * README given, and only the test files given. A full run of it takes seconds, so what the runner does on a full run -
 * its scrub of the environment, its check of the README's count - is tested as it runs, not read off its text.
 */
function scratchSuite(tests, readme) {
  const repo = tempDir('fp-scratch-suite-');
  const kit = path.join(repo, 'fetchproof');
  fs.cpSync(path.join(KIT_ROOT, 'lib'), path.join(kit, 'lib'), { recursive: true });
  for (const [from, to] of [['bin', 'selftest.mjs'], ['test', 'harness.mjs']]) {
    fs.mkdirSync(path.join(kit, from), { recursive: true });
    fs.copyFileSync(path.join(KIT_ROOT, from, to), path.join(kit, from, to));
  }
  for (const [name, text] of Object.entries(tests)) fs.writeFileSync(path.join(kit, 'test', name), text);
  if (readme !== null) fs.writeFileSync(path.join(kit, 'README.md'), readme);
  fs.mkdirSync(path.join(repo, '.github', 'workflows'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'docs', 'adr'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'AGENTS.md'), '# Agents\n');
  return repo;
}

/** The scratch repository's runner, run whole - no group named - with `env` as its environment, and node's own `flags`. */
function runWhole(repo, env, flags = []) {
  return spawnSync(process.execPath, [...flags, path.join(repo, 'fetchproof', 'bin', 'selftest.mjs')], {
    cwd: tempDir('fp-scratch-suite-cwd-'), env, encoding: 'utf8', windowsHide: true, timeout: TEST_TIMEOUT,
  });
}

/**
 * Node's flags that preload a stand-in for `programs`: the runner's spawnSync of one runs `body`, the lines of a function of
 * `exe`, `args` and `options`, and every other program is started as it is. The same on every platform, where an executable
 * standing in for one would be each platform's own. A program is known by its name, in whatever folder: the kit gives its full path.
 */
function answersFor(programs, body) {
  const file = path.join(tempDir('fp-stand-in-'), 'preload.mjs');
  fs.writeFileSync(file, ["import cp from 'node:child_process';", "import fs from 'node:fs';", "import path from 'node:path';", "import { syncBuiltinESMExports } from 'node:module';", 'const real = cp.spawnSync;',
    'cp.spawnSync = (exe, args, options) => {', `  if (!${JSON.stringify(programs)}.includes(path.parse(exe).name)) return real(exe, args, options);`, ...body, '};', 'syncBuiltinESMExports();', ''].join(LF));
  return ['--import', pathToFileURL(file).href];
}

const LF = String.fromCharCode(10);
const ONE_TEST = ["import { test, describe } from './harness.mjs';", "describe('one');", "test('passes', () => {});", ''].join(LF);

// The phase-2 review of the tests and harness, round 2 (2026-11-13), finding 1: the runner's scrub compared each name
// with the vendor keys and the kit's prefix exactly, and Windows reads a name in any letter case, so `serpapi_api_key`
// was the SerpAPI key there and stayed. The run is given such names, stand-ins and not keys, and lists what it was
// left: none of them in any letter case, and the names that describe the run, in any case, kept (ADR-0123, amended
// 2026-11-13). On every platform: the rule is one rule. The same run is given the four switches that change how git reads
// every pathspec (git(1)), which a hook's git hands on - `git --literal-pathspecs commit`, as Magit commits: under them
// tests that name a pattern to git were red, and the commit gate refused a kit commit that is green by hand (round 6,
// 2026-12-23, finding 5; ADR-0123, amended 2026-12-23). And the names by which Git for Windows sends its output elsewhere:
// under GIT_REDIRECT_STDERR=2>&1 the tests that read git's errors were red (round 7, 2026-12-23, finding 8). And CLAUDE_CONFIG_DIR, where
// the kit registers its edit gate now, which a test that installs would have written the operator's own in (2026-12-25).
test("the runner removes a vendor key, a kit variable or a name that changes how git reads or answers, spelled in any letter case, and keeps what describes the run", () => {
  const listing = ["import { test, describe } from './harness.mjs';", "describe('env');",
    "test('lists the names it was given', () => { console.log(JSON.stringify({ names: Object.keys(process.env) })); });", ''].join(LF);
  const repo = scratchSuite({ 'env.test.mjs': listing }, '# Kit\n\n1 tests, offline, no key and no network.\n');
  const given = {
    serpapi_api_key: 'a stand-in, not a key', Firecrawl_Api_Key: 'a stand-in, not a key', tavily_api_key: 'a stand-in, not a key',
    fetchproof_config: path.join(tempDir('fp-scrub-cfg-'), 'none.json'), Fetchproof_Home: tempDir('fp-scrub-home-'),
    fetchproof_live: '1', fetchproof_test_standin: 'kept',
    GIT_LITERAL_PATHSPECS: '1', git_glob_pathspecs: '1', Git_NoGlob_Pathspecs: '1', GIT_ICASE_PATHSPECS: '1',
    GIT_REDIRECT_STDERR: '2>&1', git_redirect_stdin: 'off', Claude_Config_Dir: tempDir('fp-scrub-claude-'),
  };
  const result = runWhole(repo, { ...withoutKeysOrKitVariables(process.env), ...given });
  assert.equal(result.status, 0, output(result));
  const line = result.stdout.split(LF).find((text) => text.startsWith('{"names":'));
  assert.ok(line, `the scratch run listed no names:${LF}${output(result)}`);
  const left = JSON.parse(line).names.map((name) => name.toUpperCase());
  for (const name of ['SERPAPI_API_KEY', 'FIRECRAWL_API_KEY', 'TAVILY_API_KEY', 'FETCHPROOF_CONFIG', 'FETCHPROOF_HOME',
    'GIT_LITERAL_PATHSPECS', 'GIT_GLOB_PATHSPECS', 'GIT_NOGLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS', 'GIT_REDIRECT_STDERR', 'GIT_REDIRECT_STDIN', 'CLAUDE_CONFIG_DIR']) {
    assert.ok(!left.includes(name), `${name}, in some letter case, reached the run`);
  }
  for (const name of ['FETCHPROOF_LIVE', 'FETCHPROOF_TEST_STANDIN']) assert.ok(left.includes(name), `${name}, which describes the run, was removed`);
});

// Fable's review (2026-12-24), F-125: the result file's path stayed in the environment, so a test, or a runner one starts, could write the
// run's result, which the commit gate reads. The runner reads the name and takes it out, in any letter case, before a test file loads
// (ADR-0120, amended).
test("the runner alone writes the run's result: no test file, test or child of one is given the file's name", () => {
  const listing = ["import { spawnSync } from 'node:child_process';", "import { test, describe } from './harness.mjs';", "describe('env');",
    "const named = (names) => names.filter((name) => name.toUpperCase() === 'FETCHPROOF_RESULT_FILE');", 'const atLoad = named(Object.keys(process.env));',
    "test('lists the names it was given', () => {", "  const child = spawnSync(process.execPath, ['-p', 'JSON.stringify(Object.keys(process.env))'], { encoding: 'utf8', windowsHide: true });",
    '  console.log(JSON.stringify({ seen: [atLoad, named(Object.keys(process.env)), named(JSON.parse(child.stdout))] }));', '});', ''].join(LF);
  const repo = scratchSuite({ 'env.test.mjs': listing }, '# Kit\n\n1 tests, offline, no key and no network.\n');
  const file = path.join(tempDir('fp-result-name-'), 'result.json');
  const result = runWhole(repo, { ...withoutKeysOrKitVariables(process.env), FETCHPROOF_RESULT_FILE: file, ...(process.platform === 'win32' ? {} : { fetchproof_result_file: `${file}.other` }) });
  assert.equal(result.status, 0, output(result));
  assert.ok(result.stdout.includes(`{"seen":[[],[],[]]}${LF}`), output(result));
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).passed, 1, 'the run left no result of its own');
});

// Fable's review (2026-12-24), F-126: "all tests passed" of a run in which no test ran; a test that ends the process ended the run, green
// after `process.exit(0)`, with the later tests unrun and nothing said; an error that came after the last test was never seen; and one
// that a test left behind, or `throw null`, ended the run with node's stack, no test named and no result file. A run ends as its
// verdict says, and each of these is one (ADR-0120, amended).
test('a run in which no test ran, or that a test ends, is no pass, and an error no test awaited is a named failure', () => {
  const suite = (...lines) => ["import { test, describe } from './harness.mjs';", "describe('s');", ...lines, ''].join(LF);
  const second = "test('two', async () => { await new Promise((done) => setTimeout(done, 40)); });";
  // A timer set one turn on: set in the test itself it can fire before the runner's own turn on a loaded machine.
  const later = (words) => `test('one', () => { setImmediate(() => setTimeout(() => { throw new Error('${words}'); }, 1)); });`;
  const stray = (label, words) => new RegExp(`^FAIL {2}${label}\\n {8}an error no test awaited, left behind here or by a test before: ${words}$`, 'm');
  for (const [label, text, status, out, err, failed] of [
    ['no test', suite(), 2, /^$/, /^selftest: no test ran, as a\.test\.mjs holds none\.\n$/, null],
    ['process.exit(0) in a test', suite("test('one', () => {});", "test('two', () => process.exit(0));"), 1, /^ok {4}s > one\n$/, /^selftest: the run ended before its verdict, with exit 0, in the test "s > two"\.\n$/, null],
    ['process.exit(0) as a file loads', suite('process.exit(0);'), 1, /^$/, /^selftest: the run ended before its verdict, with exit 0, while its test files loaded\.\n$/, null],
    ['a throw after the last test', suite(later('late')), 1, stray('after the last test', 'late'), /^$/, ['after the last test']],
    ['a promise left behind', suite("test('one', () => { Promise.reject(new Error('left')); });", second), 1, stray('s > one', 'left'), /^$/, ['s > one']],
    ['a throw in a timer', suite(later('timer'), second), 1, stray('s > two', 'timer'), /^$/, ['s > two']],
    ['throw null', suite("test('one', () => { throw null; });", second), 1, /^FAIL {2}s > one\n {8}null$/m, /^$/, ['s > one']],
  ]) {
    const repo = scratchSuite({ 'a.test.mjs': text }, `# Kit${LF}${LF}${text.split("test('").length - 1} tests, offline, no key and no network.${LF}`);
    const file = path.join(repo, 'result.json');
    const result = runWhole(repo, { ...withoutKeysOrKitVariables(process.env), FETCHPROOF_RESULT_FILE: file });
    assert.equal(result.status, status, `${label}: ${output(result)}`);
    assert.match(result.stdout, out, label);
    assert.match(result.stderr, err, label);
    assert.doesNotMatch(result.stdout, /all tests passed/, label);
    assert.deepEqual(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).failed : null, failed, label);
  }
});

// The phase-2 review of the tests and harness, round 6, 2026-12-23, finding 2: python.org's install manager - what its
// download page gives Windows - finds the Pythons it installed under %LocalAppData%\Python, and the first look at Python
// came after the runner had moved that folder to the scratch home. So on a host with Python the manager's `python3` found
// none and at its default installed one, from the network and into the scratch home, and Windows was left entries for a
// folder the run then removed, the operator's own versions' entries gone; with automatic installs off each Python test
// was UNSUP "no python on PATH", and the commit gate waived it, a red one too. Python is looked for before the home moves
// now, once, no look may install, and the tests are given the interpreter's own path (ADR-0123, amended 2026-12-23). A
// preload stands in for what `python3` and `python` answer, there only under the home the run was started with, and
// writes down each look: every platform asks the same, and nothing here can start an install.
test('Python is looked for once, under the home the run was started with, and no look may install one', () => {
  const given = tempDir('fp-python-home-');
  const looks = path.join(tempDir('fp-python-looks-'), 'looks.jsonl');
  const standIn = answersFor(['python3', 'python'], [
    '  const env = options?.env ?? process.env;',
    `  const there = [env.HOME, env.USERPROFILE].every((home) => home === ${JSON.stringify(given)});`,
    `  fs.appendFileSync(${JSON.stringify(looks)}, JSON.stringify({ exe, there, install: env.PYTHON_MANAGER_AUTOMATIC_INSTALL ?? null, args }) + String.fromCharCode(10));`,
    "  if (!there) return { status: 1, stdout: '', stderr: 'No runtimes are installed.' };",
    "  return { status: 0, stdout: args[0] === '--version' ? 'Python 3.12.1' : JSON.stringify(process.execPath), stderr: '' };",
  ]);
  const asks = ["import { spawnSync } from 'node:child_process';", "import { test, describe, requirePython } from './harness.mjs';", "describe('python');",
    "for (const name of ['one test', 'another']) {",
    '  test(`${name} runs the interpreter it is given`, () => {',
    "    const python = requirePython('the stand-in');",
    "    console.log(JSON.stringify({ python, home: process.env.HOME, said: spawnSync(python, ['-p', '6 * 7'], { encoding: 'utf8', windowsHide: true }).stdout.trim() }));",
    '  });', '}', ''].join(LF);
  const repo = scratchSuite({ 'python.test.mjs': asks }, ['# Kit', '', '2 tests, offline, no key and no network.', ''].join(LF));
  const set = { HOME: given, USERPROFILE: given, APPDATA: path.join(given, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(given, 'AppData', 'Local') };
  const env = { ...withoutKeysOrKitVariables(process.env, [...Object.keys(set), 'PYTHON_MANAGER_AUTOMATIC_INSTALL']), ...set };
  const result = runWhole(repo, env, standIn);
  assert.equal(result.status, 0, output(result));
  const ran = result.stdout.split(LF).filter((text) => text.startsWith('{"python":')).map((text) => JSON.parse(text));
  assert.deepEqual(ran.map(({ python, said }) => [python, said]), [[process.execPath, '42'], [process.execPath, '42']], 'the tests were not given the interpreter\'s own path');
  assert.ok(ran.every(({ home }) => home !== given), 'the premise: a test ran in the home the run was started with');
  const made = fs.readFileSync(looks, 'utf8').split(LF).filter(Boolean).map((text) => JSON.parse(text));
  assert.deepEqual(made.filter((look) => !look.there), [], 'Python was looked for under the scratch home, where an install manager has none');
  assert.deepEqual(made.filter((look) => look.install !== 'false'), [], 'a look at Python could have installed one');
  assert.equal(made.filter((look) => look.args[0] === '--version').length, 1, `Python was looked for more than once: ${JSON.stringify(made)}`);
});

// The phase-2 review of the tests and harness, round 2 (2026-11-13), finding 5: the count check read the README with
// one pattern, "<count> tests, offline" at the start of a line, and checked only when it matched, so a line made bold,
// reworded or deleted turned it off: the full run said "all tests passed", exit 0, and the commit gate read that as
// green over a count nothing checked. A full run fails now, naming the line it reads (ADR-0120, amended 2026-11-13).
test('a full run whose README states its count in another form, or not at all, fails and names the line it reads', () => {
  const readme = (line) => `# Kit${LF}${LF}## Tests${LF}${LF}${line}${LF}`;
  const kept = runWhole(scratchSuite({ 'one.test.mjs': ONE_TEST }, readme('1 tests, offline, no key and no network.')), withoutKeysOrKitVariables(process.env));
  assert.equal(kept.status, 0, `the line in its form, and true, failed the run:${LF}${output(kept)}`);
  assert.match(kept.stdout, /^all tests passed$/m);
  for (const line of ['**1** tests, offline, no key and no network.', 'The suite has no count here.']) {
    const result = runWhole(scratchSuite({ 'one.test.mjs': ONE_TEST }, readme(line)), withoutKeysOrKitVariables(process.env));
    assert.equal(result.status, 1, `${JSON.stringify(line)}: ${output(result)}`);
    assert.match(result.stdout, /fetchproof\/README\.md has no line that begins "<count> tests, offline", so its test count was not checked; this run has 1\./, output(result));
    assert.match(result.stdout, /Fix: begin the line that states the count with "1 tests, offline" in fetchproof\/README\.md/);
    assert.doesNotMatch(result.stdout, /all tests passed/);
  }
});

// The phase-2 review of the tests and harness, round 3 (2026-11-14), finding 3: the runner gives the run a scratch home
// made in the temp folder (in the platform default when that folder is inside the checkout: round 4, 2026-11-15,
// finding 3), and when that folder could not be used it said so and ran on in the operator's real home, so the tests
// read the machine config and doctor ran the Firecrawl CLI under the operator's profile. The run is refused now, exit 2,
// before any test (ADR-0123, amended 2026-11-14). The scratch run is given a temp folder that is a file and a home that
// holds a machine config; its one test would print the home it was run in.
test('a run whose temp folder cannot be used is refused before any test, and no test runs in the home it was given', () => {
  const printsHome = ["import { test, describe } from './harness.mjs';", "describe('home');",
    "test('prints its home', () => { console.log(JSON.stringify({ home: process.env.HOME ?? null })); });", ''].join(LF);
  const repo = scratchSuite({ 'home.test.mjs': printsHome }, ['# Kit', '', '1 tests, offline, no key and no network.', ''].join(LF));
  const given = tempDir('fp-temp-refused-home-');
  fs.mkdirSync(path.join(given, '.agents'));
  fs.writeFileSync(path.join(given, '.agents', 'fetchproof.config.json'), `{ "role": "collector" }${LF}`);
  const aFile = path.join(tempDir('fp-temp-refused-'), 'a-file');
  fs.writeFileSync(aFile, `a file, not a folder${LF}`);
  const set = { TEMP: aFile, TMP: aFile, TMPDIR: aFile, HOME: given, USERPROFILE: given, APPDATA: given, LOCALAPPDATA: given };
  const result = runWhole(repo, { ...withoutKeysOrKitVariables(process.env, Object.keys(set)), ...set });
  assert.equal(result.status, 2, output(result));
  assert.ok(result.stderr.includes(`selftest: the temp folder ${aFile} cannot be used (`), output(result));
  assert.ok(result.stderr.includes('so no test was run. Point TMPDIR (TEMP and TMP on Windows) at a folder this user can write, and run again.'), output(result));
  assert.doesNotMatch(result.stdout, /"home":|passed, \d+ failed|all tests passed/, `a test ran: ${output(result)}`);
});

// The phase-2 review of the tests and harness, round 5 (2026-11-27), finding 4: on Windows a temp folder named for a
// device, or one whose name ends in a space - cmd's `set TEMP=E:\Temp & ...` keeps the space - passed the runner's temp
// check: Node makes such a folder, and git refuses every path through it, so each test that made a repository in the
// scratch failed and the red summary named no cause. The run is refused there now, exit 2, before any test, naming the
// folder and why (ADR-0123, amended 2026-11-27). Off Windows such a name is a folder like any other, and the run goes
// on. On every platform no folder of that name is left behind. The words claim no more than is so (round 6, 2026-12-23,
// finding 9): Windows drops a last name's space and keeps it in a name on the way, and git refuses both.
const RAN = ["import { test, describe } from './harness.mjs';", "describe('ran');", "test('says it ran', () => { console.log('the one test ran'); });", ''].join(LF);
const ONE_TEST_README = ['# Kit', '', '1 tests, offline, no key and no network.', ''].join(LF);
/** The scratch run of `repo` with `folder` as its temp folder, under every name the platform reads. */
function runWithTemp(repo, folder, more = {}, flags = []) {
  const set = { TEMP: folder, TMP: folder, TMPDIR: folder, ...more };
  return runWhole(repo, { ...withoutKeysOrKitVariables(process.env, Object.keys(set)), ...set }, flags);
}
/** The run was refused, exit 2, saying `why`, and its one test did not run; else that it ran whole. */
function assertRefused(result, refused, why, label) {
  if (!refused) {
    assert.equal(result.status, 0, `${label}: ${output(result)}`);
    assert.match(result.stdout, /^the one test ran$/m, `${label}: ${output(result)}`);
    return;
  }
  assert.equal(result.status, 2, `${label}: ${output(result)}`);
  assert.ok(result.stderr.includes(why), `${label}: ${output(result)}`);
  assert.doesNotMatch(result.stdout, /the one test ran|passed, \d+ failed|all tests passed/, `${label}: a test ran: ${output(result)}`);
}
test('a temp folder named for a Windows device, or ending in a space, is refused there before any test, naming why', () => {
  const repo = scratchSuite({ 'ran.test.mjs': RAN }, ONE_TEST_README);
  const parent = tempDir('fp-temp-device-');
  for (const [name, rest, why] of [['NUL', [], "is a device's on Windows, or one the kit refuses with those,"], ['x ', [], 'ends in a space, and git refuses a path through it'],
    ['y ', ['inner'], 'ends in a space, and git refuses a path through it']]) {
    const folder = path.join(parent, name, ...rest);
    const result = runWithTemp(repo, folder);
    const label = `${JSON.stringify(name)}${rest.length ? ' on the way' : ''}`;
    assertRefused(result, process.platform === 'win32', `selftest: the temp folder ${folder} cannot be used: its folder name ${JSON.stringify(name)} ${why}`, label);
    if (process.platform === 'win32') {
      assert.ok(result.stderr.includes('so no test was run. Point TEMP and TMP at a folder whose names are not a device'), output(result));
      assert.doesNotMatch(result.stderr, /Windows drops/, `${label}: Windows keeps the space of a name that is not the last`);
    }
    assert.equal(fs.existsSync(path.join(parent, name)), false, `${label}: a folder of that name was left behind`);
  }
});

// The phase-2 review of the tests and harness, round 6, 2026-12-23, finding 7, a regression of round 5's check above: for a
// temp folder inside the checkout the harness makes every scratch folder in the platform default, and the check judged -
// and, before it, made - the folder nothing uses, so `set TEMP=. & ...` at the checkout's root, which had run, was
// refused. The check judges the folder the scratch goes in now, on every platform: the run goes on, says where its
// scratch went, and makes no folder in the checkout. That folder is the platform's default, and where it cannot be used the
// run is refused by its name, which this test took for a fault of the kit's (round 7, 2026-12-23, finding 9).
test('a temp folder inside the checkout is not judged, or made, for the scratch goes elsewhere', () => {
  const repo = scratchSuite({ 'ran.test.mjs': RAN }, ONE_TEST_README);
  for (const name of ['tmp ', 'NUL']) {
    const folder = path.join(repo, name);
    const result = runWithTemp(repo, folder);
    const moved = result.stderr.split(`the temp folder ${folder} is inside this checkout, so this run's scratch goes to `)[1]?.split(' instead. ')[0];
    assert.ok(moved, output(result));
    const why = `selftest: the temp folder ${moved} cannot be used`;
    assertRefused(result, result.stderr.includes(why), why, JSON.stringify(name));
    assert.deepEqual(fs.readdirSync(repo).sort(), ['.github', 'AGENTS.md', 'docs', 'fetchproof'], `${JSON.stringify(name)}: a folder was left in the checkout`);
  }
});

// The same round, finding 8, the gap round 5's finding 4 left: the check read the temp folder's spelling, and git takes the
// folder it works in from the system by its real name. A temp folder reached through a junction - or a short name, an
// account folder `con.oleary` handed over as CON~1.OLE - to a name git refuses passed it, and one on a share, or written
// with the long-path prefix, holds no such name, so every test that made a repository failed and the red summary named no
// cause. The folder's real name is judged with its spelling, and git itself is asked, once the run has its scratch home,
// whether it makes a repository in the folder and reads it: where git refuses the folder by name, the run is refused, in
// git's own words (ADR-0123, amended 2026-12-23).
test('a temp folder that leads to a name git refuses is refused there before any test, by its real name', () => {
  const repo = scratchSuite({ 'ran.test.mjs': RAN }, ONE_TEST_README);
  const parent = tempDir('fp-temp-real-name-');
  fs.mkdirSync(path.join(parent, 'con.d'));
  const link = path.join(parent, 'link');
  fs.symlinkSync(path.join(parent, 'con.d'), link, 'junction');
  for (const folder of [link, path.join(link, 'not-made-yet')]) {
    const result = runWithTemp(repo, folder);
    const real = folder.replace(link, () => path.join(fs.realpathSync.native(parent), 'con.d'));
    assertRefused(result, process.platform === 'win32', `selftest: the temp folder ${folder} cannot be used: it is ${real}, whose folder name "con.d" is a device's on Windows`, folder);
  }
  assert.deepEqual(fs.readdirSync(path.join(parent, 'con.d')), [], 'the run left something in the folder');
});

// The same finding, asked of git: another account's folder, as git's own switch for it stands in for one on every
// platform - what git makes of a share - and, on Windows, a folder written with the long-path prefix, which git cannot make
// a repository in by its path. No system config is read for the first: GitHub's hosted runners' trusts every folder
// (`safe.directory = *`, actions/runner-images, install-git), so git would refuse none there, and the test would be UNSUP
// on every leg of CI. A git that fails for a cause of its own names no folder of the run's, and stops nothing.
test('a temp folder git refuses to work in is refused before any test, in git\'s own words, and a git broken otherwise is not', () => {
  requireGit('what git says of the temp folder');
  const repo = scratchSuite({ 'ran.test.mjs': RAN }, ONE_TEST_README);
  const folder = tempDir('fp-temp-git-asked-');
  const owned = spawnSync('git', fixtureInitArgs(), { cwd: folder, encoding: 'utf8', windowsHide: true, timeout: 20_000 });
  assert.equal(owned.status, 0, owned.stderr);
  const other = { GIT_TEST_ASSUME_DIFFERENT_OWNER: '1', GIT_CONFIG_NOSYSTEM: '1', LC_ALL: 'C' };
  const simulated = spawnSync('git', ['status'], { cwd: folder, env: { ...process.env, ...other }, encoding: 'utf8', windowsHide: true, timeout: 20_000 });
  requireCapability(simulated.status !== 0, 'GIT-OWNER-NOT-SIMULATED',
    'this git reads a repository under GIT_TEST_ASSUME_DIFFERENT_OWNER=1 with no config trusting it, so a folder git refuses cannot be made here');
  // A trace names the folder on lines of its own, before git's words, and a redirect takes those elsewhere: the first refused
  // a run for a git broken otherwise, or quoted the trace for the reason, and under the second no folder was refused (round
  // 7, 2026-12-23, findings 7 and 8).
  const noise = { GIT_TRACE: '1', GIT_TRACE2: '1', Git_Redirect_Stderr: '2>&1' };
  for (const [more, how] of [[{}, ''], [noise, ', under a trace and a redirect']]) {
    assertRefused(runWithTemp(repo, folder, { ...other, ...more }), true,
      `selftest: the temp folder ${folder} cannot be used: git refuses to work in it, saying "fatal: detected dubious ownership in repository at `, `another account's folder${how}`);
    if (process.platform === 'win32') {
      const BS = String.fromCharCode(92);
      const prefixed = `${BS}${BS}?${BS}${folder}`;
      assertRefused(runWithTemp(repo, prefixed, { LC_ALL: 'C', ...more }), true, `selftest: the temp folder ${prefixed} cannot be used: git refuses to work in it, saying "fatal: `, `the long-path prefix${how}`);
    }
  }
  const broken = answersFor(['git'], ["  return { status: 128, stdout: '', stderr: 'fatal: bad config line 1 in file /etc/gitconfig' };"]);
  // In a folder of their own: the one above is a repository, and a run whose temp folder is in one is refused for that (below).
  const plain = tempDir('fp-temp-git-broken-');
  assertRefused(runWithTemp(repo, plain, {}, broken), false, '', 'a git broken for a cause of its own');
  assertRefused(runWithTemp(repo, plain, { GIT_DEFAULT_HASH: 'no-such-hash', GIT_TRACE: '1' }), false, '', 'a git broken for a cause of its own, under a trace');
});

// The phase-2 review of the tests and harness, round 8, 2026-12-24, finding 9: where the temp folder is in a git repository -
// on Windows it is in the profile folder, which some keep in git - git finds that one from every folder a test makes to be in
// none, and at least five tests were red on a healthy kit, with no cause named. The run is refused there, naming it. A
// repository of another account's, whose trust the run's own home hides, is named by git's refusal alone.
test('a temp folder in a git repository is refused before any test, naming the repository', () => {
  requireGit('a repository around the temp folder');
  const repo = scratchSuite({ 'ran.test.mjs': RAN }, ONE_TEST_README);
  const around = tempDir('fp-temp-in-a-repository-');
  const made = spawnSync('git', fixtureInitArgs(), { cwd: around, encoding: 'utf8', windowsHide: true, timeout: 20_000 });
  assert.equal(made.status, 0, made.stderr);
  const folder = path.join(around, 'AppData', 'Temp');
  fs.mkdirSync(folder, { recursive: true });
  const says = (at, named) => `selftest: the temp folder ${at} cannot be used: it is inside the repository at ${named}, and the tests that need a folder in no repository make theirs there, so no test was run. Point TMPDIR (TEMP and TMP on Windows) at a folder in no repository, and run again.`;
  assertRefused(runWithTemp(repo, folder), true, says(folder, fs.realpathSync.native(around).split(path.sep).join('/')), 'a folder in a repository');
  assert.deepEqual(fs.readdirSync(folder), [], 'the run left something in the folder');
  // Its words are read, so it is asked in English, as a git set to another language has others (round 9, 2026-12-24, finding 11).
  const another = answersFor(['git'], ["  if (!args.includes('--show-toplevel')) return real(exe, args, options);",
    `  const said = options?.env?.LC_ALL === 'C' ? ${JSON.stringify(`fatal: detected dubious ownership in repository at 'C:/Users/another'${LF}To add an exception for this directory, call:${LF}`)}`,
    `    : ${JSON.stringify(`Schwerwiegend: Zweifelhafte Eigentumsverhältnisse im Repository unter 'C:/Users/another' entdeckt${LF}`)};`,
    "  return { status: 128, stdout: '', stderr: said };"]);
  const plain = tempDir('fp-temp-in-anothers-');
  assertRefused(runWithTemp(repo, plain, {}, another), true, says(plain, 'C:/Users/another'), "a folder in another account's repository");
});

/** `git init <folder>` answered as git answers where it cannot write the config: the line that names the folder, then its reason. */
const CANNOT_WRITE_A_CONFIG = answersFor(['git'], ["  if (!args.includes('init')) return real(exe, args, options);",
  "  return { status: 128, stdout: '', stderr: `error: failed to write new configuration file ${args.at(-1)}/.git/config.lock\\nfatal: could not set 'core.repositoryformatversion' to '0'\\n` };"]);

// The phase-2 review of the tests and harness, round 7, 2026-12-23, finding 10: on a volume with no room git's first line
// names the folder and not the cause, so the run was refused as one git will not work in, where it had gone on and ended
// with ENOSPC and the room there is. A file is written first now, and a folder that takes none is the tests' to report. Where
// the folder has room and git still cannot write its config there, the refusal quotes git's reason with that first line.
test("a temp folder with no room is not said to be one git refuses, and git's reason is quoted with the line that names the folder", () => {
  const writes = ["import { test, describe, tempDir, fs, path } from './harness.mjs';", "describe('writes');",
    "for (const n of [1, 2, 3]) test(`writes a file, ${n}`, () => { fs.writeFileSync(path.join(tempDir('fp-writes-'), 'a.txt'), 'x'); });", ''].join(LF);
  const repo = scratchSuite({ 'writes.test.mjs': writes }, ['# Kit', '', '3 tests, offline, no key and no network.', ''].join(LF));
  const folder = tempDir('fp-temp-full-');
  const preload = path.join(tempDir('fp-no-room-'), 'preload.mjs');
  fs.writeFileSync(preload, ["import fs from 'node:fs';", "import path from 'node:path';", "import { syncBuiltinESMExports } from 'node:module';", 'const real = fs.writeFileSync;',
    'fs.writeFileSync = (file, ...rest) => {',
    `  if (!path.relative(${JSON.stringify(folder)}, path.resolve(String(file))).startsWith('..')) throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });`,
    '  return real(file, ...rest);', '};', 'syncBuiltinESMExports();', ''].join(LF));
  const full = runWithTemp(repo, folder, {}, [...CANNOT_WRITE_A_CONFIG, '--import', pathToFileURL(preload).href]);
  assert.equal(full.status, 1, output(full));
  assert.match(full.stdout, /Likely single cause: 3 of 3 failures \(100%\) open with ENOSPC\./, output(full));
  assert.doesNotMatch(full.stderr, /git refuses to work in it/, output(full));
  const roomy = runWithTemp(repo, folder, {}, CANNOT_WRITE_A_CONFIG);
  assert.equal(roomy.status, 2, output(roomy));
  assert.match(roomy.stderr, /git refuses to work in it, saying "error: failed to write new configuration file .+config\.lock fatal: could not set 'core\.repositoryformatversion' to '0'", so no test was run\./, output(roomy));
});

// The same round, finding 11: with `core.fsmonitor` on in the system config, which the run keeps, the runner's own
// `git status` started git's file monitor, which stands in the scratch home from then on, so on Windows every start of the
// runner left that folder behind. The status is asked with the monitor off.
test("the runner's own git status starts no file monitor", () => {
  const repo = scratchSuite({ 'ran.test.mjs': RAN }, ONE_TEST_README);
  const calls = path.join(tempDir('fp-git-calls-'), 'calls.jsonl');
  const records = answersFor(['git'], [`  fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(args) + String.fromCharCode(10));`, '  return real(exe, args, options);']);
  assertRefused(runWithTemp(repo, tempDir('fp-temp-monitor-'), {}, records), false, '', 'a recorded git');
  const statuses = fs.readFileSync(calls, 'utf8').split(LF).filter(Boolean).map((line) => JSON.parse(line)).filter((args) => args.includes('status'));
  assert.ok(statuses.length > 0, 'the runner asked git for no status, so this test asserts nothing');
  for (const args of statuses) assert.equal(args.slice(0, args.indexOf('status')).join(' '), '-c core.fsmonitor=false', JSON.stringify(args));
});

/** What the commit gate says of `repo`, a kit checkout, with `folder` as this process's temp folder. */
function breachWithTemp(repo, folder) {
  fs.writeFileSync(path.join(repo, 'fetchproof', 'bin', 'gate.mjs'), `// a stand-in, so the gate knows a kit checkout${LF}`);
  const names = ['TEMP', 'TMP', 'TMPDIR'];
  const saved = names.map((name) => process.env[name]);
  try {
    for (const name of names) process.env[name] = folder;
    return suiteBreach(repo, ['fetchproof/lib/core.mjs']);
  } finally {
    names.forEach((name, at) => { if (saved[at] === undefined) delete process.env[name]; else process.env[name] = saved[at]; });
  }
}

// The same round, finding 6: Git for Windows' shell drops an apostrophe from a path Node hands it without quotes, so under
// C:\Users\O'Brien\AppData\Local\Temp more than eighty tests that start a script there were red on a healthy kit, and the
// commit gate refused every kit commit. The run is refused there before any test, saying why, and the gate, which runs this
// runner, says the same. By the folder's spelling: under a junction to such a folder those tests pass by hand. The shell
// misreads a brace too, but not in a path with a space, which Node gives it in quotes (round 8, 2026-12-24, finding 5).
test("a temp folder whose path holds an apostrophe or a brace is refused on Windows before any test, and the commit gate says why", () => {
  const repo = scratchSuite({ 'ran.test.mjs': RAN }, ONE_TEST_README);
  const parent = tempDir('fp-temp-apostrophe-');
  const folder = path.join(parent, "o'neil");
  const braces = path.join(parent, '{8F0B-11}');
  const link = path.join(parent, 'link');
  fs.mkdirSync(folder);
  fs.mkdirSync(braces);
  fs.symlinkSync(folder, link, 'junction');
  const refused = process.platform === 'win32';
  const why = (at) => `selftest: the temp folder ${at} cannot be used: its path holds an apostrophe or a brace, and Git for Windows' shell, which many tests hand a path, can misread such a path, so no test was run. Point TEMP and TMP at a folder whose path holds neither, and run again.`;
  assertRefused(runWithTemp(repo, folder), refused, why(folder), folder);
  assertRefused(runWithTemp(repo, braces), refused && !braces.includes(' '), why(braces), braces);
  assertRefused(runWithTemp(repo, link), false, '', link);
  assert.deepEqual(fs.readdirSync(folder), [], 'the run left something in the folder');
  assert.equal(breachWithTemp(repo, folder)?.detail, refused ? `the suite was run and the runner produced no result - it said: ${why(folder)}` : undefined);
});

// The phase-2 review of the tests and harness, round 8, 2026-12-24, finding 4: where TEMP does not show the apostrophe - it
// names a junction to such a folder, or Windows' short name for one, `PATRIC~1` for `Patrick O'Brien` - the run above goes on.
// The commit gate's scratch stands in the folder under its real name, though, so its tests that hand that shell a file of the
// kit, or write its path into a script of their own, were red, and the block named them, which pass by hand, and no cause. It
// names the folder, and what to point elsewhere.
test('the commit gate names a temp folder whose real path holds an apostrophe that TEMP does not show, where the suite is red in it', () => {
  requireGit('a commit to build the scratch from');
  const stands = ["import { test, describe, assert, KIT_ROOT } from './harness.mjs';", "describe('stands');",
    "test('stands in a path with no apostrophe', () => { assert.ok(!KIT_ROOT.includes(String.fromCharCode(39))); });", ''].join(LF);
  const repo = scratchSuite({ 'stands.test.mjs': stands }, ONE_TEST_README);
  // git keeps no empty folder, and the runner refuses a checkout without these two.
  for (const folder of ['.github/workflows', 'docs/adr']) fs.writeFileSync(path.join(repo, folder, 'keep.txt'), 'x');
  for (const args of [fixtureInitArgs(), ['add', '-A']]) {
    const git = spawnSync('git', args, { cwd: repo, encoding: 'utf8', windowsHide: true, timeout: 20_000 });
    assert.equal(git.status, 0, git.stderr);
  }
  const parent = tempDir('fp-temp-real-apostrophe-');
  const link = path.join(parent, 'link');
  fs.mkdirSync(path.join(parent, "o'neil"));
  fs.symlinkSync(path.join(parent, "o'neil"), link, 'junction');
  const breach = breachWithTemp(repo, link);
  const red = 'the suite is red: 1 failed, 0 passed; failing tests: "stands > stands in a path with no apostrophe" - a red suite stops work (ADR-0120)';
  const fix = 'make the suite green (node fetchproof/bin/selftest.mjs), then commit again; ';
  if (process.platform !== 'win32') {
    assert.equal(breach?.detail, red);
    assert.ok(breach.fix.startsWith(fix), breach.fix);
    return;
  }
  assert.equal(breach?.detail, `${red}. It ran in a folder of ${path.join(fs.realpathSync.native(parent), "o'neil")}, the temp folder's real path, which holds an apostrophe or a brace: Git for Windows' shell, or a script a test writes it into, can misread such a path, so tests that pass by hand can fail there`);
  assert.ok(breach.fix.startsWith(`point TEMP and TMP at a folder whose real path holds no apostrophe and no brace, then commit again; if the suite is red there too, ${fix}`), breach.fix);
  // Where this run's own temp folder is such a one, there is no other to commit from.
  if (!gitsShellMisreads(fs.realpathSync.native(parent))) assert.equal(breachWithTemp(repo, parent), null, 'the same commit is refused from a temp folder that shell reads');
});

// The same round, finding 5: Node 24 before 24.22.0 ends the process, past every handler, where `fs.rmSync` is refused a path
// holding a character the Windows code page lacks. The run's scratch goes as the process exits, so one program a test had
// left standing in it made a green run exit 3221226505. The folder it stands in is left, and the run ends as its tests did.
test('a run whose scratch a program still stands in ends as its tests did, whatever its folder is named', () => {
  const leaves = ["import { spawn } from 'node:child_process';", "import { test, describe, tempDir } from './harness.mjs';", "describe('leaves');",
    "test('leaves a program standing in its scratch folder', async () => {",
    '  const child = spawn(process.execPath, [\'-e\', "console.log(1); setTimeout(() => {}, 50000)"], { cwd: tempDir(\'fp-stood-in-\'), stdio: [\'ignore\', \'pipe\', \'ignore\'], windowsHide: true });',
    "  await new Promise((resolve) => child.stdout.once('data', resolve));",
    '  console.log(JSON.stringify({ left: child.pid }));',
    '  child.stdout.destroy();', '  child.unref();', '});', ''].join(LF);
  const repo = scratchSuite({ 'leaves.test.mjs': leaves }, ONE_TEST_README);
  const folder = path.join(tempDir('fp-temp-stood-in-'), String.fromCodePoint(0x418, 0x432, 0x430, 0x43d, 0x1f600));
  fs.mkdirSync(folder);
  const result = runWithTemp(repo, folder);
  const { left } = JSON.parse(result.stdout.split(LF).find((text) => text.startsWith('{"left":')) ?? '{}');
  assert.ok(left, output(result));
  try { process.kill(left); } catch { /* it has ended */ }
  assert.equal(result.status, 0, output(result));
  assert.match(result.stdout, /^all tests passed$/m, output(result));
  assert.deepEqual(fs.readdirSync(folder).map((name) => name.replace(/.{6}$/, '')), process.platform === 'win32' ? ['fp-stood-in-'] : [], 'more than the folder stood in was left');
});

/** A POSIX sh, found as hook.test finds one: on PATH, else one of the two Git for Windows ships. */
const SH_TRIED = ['sh', '/bin/sh', 'C:/Program Files/Git/bin/sh.exe', 'C:/Program Files/Git/usr/bin/sh.exe'];
function findSh() {
  return SH_TRIED.find((candidate) => {
    const probe = spawnSync(candidate, ['-c', 'echo ok'], { encoding: 'utf8', windowsHide: true, timeout: 20_000 });
    return probe.status === 0 && String(probe.stdout).trim() === 'ok';
  }) ?? null;
}

/** A name git takes a config or a template from beside the home (git-config(1), git-init(1)), in any letter case. */
const GIT_ROUTES = ['XDG_CONFIG_HOME', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_SYSTEM', 'GIT_CONFIG', 'GIT_CONFIG_COUNT', 'GIT_TEMPLATE_DIR'];
function isGitRoute(name) {
  const asRead = name.toUpperCase();
  return GIT_ROUTES.includes(asRead) || asRead.startsWith('GIT_CONFIG_KEY_') || asRead.startsWith('GIT_CONFIG_VALUE_');
}

/**
 * A scratch run's one test: the names it was given, the home they name, what git answers for the stand-ins' key - with
 * HOME and without, directly and under `sh` - and whether `git init` copied a stand-in template.
 */
function reportsGit(sh) {
  return ["import { spawnSync } from 'node:child_process';", "import fs from 'node:fs';", "import path from 'node:path';",
    "import { test, describe, tempDir } from './harness.mjs';", "describe('git');",
    `const SH = ${JSON.stringify(sh)};`,
    'const ask = (command, args, env) => {',
    "  const r = spawnSync(command, args, { cwd: tempDir('fp-git-asked-'), env, encoding: 'utf8', windowsHide: true, timeout: 20000 });",
    "  return { status: r.status, said: String(r.stdout ?? '').trim() };",
    '};',
    "test('reports what git reads', () => {",
    "  const noHome = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'HOME'));",
    "  const get = ['config', '--get-all', 'fetchproof.standin'];",
    "  const viaSh = ['-c', 'git config --get-all fetchproof.standin'];",
    "  const repo = tempDir('fp-git-init-');",
    "  const init = spawnSync('git', ['init', '-q'], { cwd: repo, encoding: 'utf8', windowsHide: true, timeout: 20000 });",
    '  console.log(JSON.stringify({ report: {',
    "    names: Object.keys(process.env), home: process.env.HOME ?? null, pair: (process.env.HOMEDRIVE ?? '') + (process.env.HOMEPATH ?? ''),",
    "    asked: { git: ask('git', get, process.env), gitNoHome: ask('git', get, noHome), sh: ask(SH, viaSh, process.env), shNoHome: ask(SH, viaSh, noHome) },",
    "    init: init.status, template: fs.existsSync(path.join(repo, '.git', 'standin-template')),",
    '  } }));',
    '});', ''].join(LF);
}

// The phase-2 review of the tests and harness, round 4 (2026-11-15), finding 2: the runner pointed HOME, USERPROFILE,
// APPDATA and LOCALAPPDATA at its scratch home, and git finds a config by more names than those. Given no HOME, git on
// Windows takes it from HOMEDRIVE and HOMEPATH, and so does a Windows sh, which reads HOME by its exact case and found
// none under a `Home`; XDG_CONFIG_HOME, GIT_CONFIG_GLOBAL, GIT_CONFIG_SYSTEM, GIT_CONFIG, GIT_CONFIG_COUNT's pairs and
// GIT_TEMPLATE_DIR give git a config or a template of their own. So the kit's hook ran an operator's hook - the
// previous pre-commit, or a template's - in the tests' scratch repositories (ADR-0123, amended 2026-11-15). The scratch
// run is given a stand-in behind each name, some names spelled in another letter case, and HOME spelled `Home`; each
// stand-in behind a git name, and on Windows the pair's, is first shown to be one git reads, so the test cannot pass on
// a stand-in git ignores.
test('git under the runner reads no config or template the environment names, and HOME is spelled in upper case alone', () => {
  requireGit('what git reads under the runner');
  const sh = findSh();
  requireCapability(sh, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const standins = tempDir('fp-git-standins-');
  const config = (file, route) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `[fetchproof]${LF}  standin = ${route}${LF}`);
    return file;
  };
  const pairHome = path.dirname(config(path.join(standins, 'pair-home', '.gitconfig'), 'HOMEDRIVE and HOMEPATH'));
  const spelledHome = path.dirname(config(path.join(standins, 'spelled-home', '.gitconfig'), 'Home'));
  const template = path.join(standins, 'template');
  fs.mkdirSync(template);
  fs.writeFileSync(path.join(template, 'standin-template'), `a stand-in template file${LF}`);
  const { root } = path.parse(pairHome);
  const pair = { HOMEDRIVE: root.slice(0, -1), HOMEPATH: pairHome.slice(root.length - 1) };
  const routes = {
    XDG_CONFIG_HOME: path.dirname(path.dirname(config(path.join(standins, 'xdg', 'git', 'config'), 'XDG_CONFIG_HOME'))),
    GIT_CONFIG_GLOBAL: config(path.join(standins, 'global'), 'GIT_CONFIG_GLOBAL'),
    GIT_CONFIG_SYSTEM: config(path.join(standins, 'system'), 'GIT_CONFIG_SYSTEM'),
    GIT_CONFIG: config(path.join(standins, 'file'), 'GIT_CONFIG'),
  };
  const count = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'fetchproof.standin', GIT_CONFIG_VALUE_0: 'GIT_CONFIG_COUNT' };

  // Each stand-in alone, under its own name and over a home that holds nothing: git reads it. GIT_CONFIG_NOSYSTEM, which
  // the runner keeps, is left out here: it would skip GIT_CONFIG_SYSTEM's file too.
  const empty = tempDir('fp-git-empty-home-');
  const clean = Object.fromEntries(Object.entries(process.env).filter(([name]) => !isGitRoute(name) && !['HOME', 'GIT_CONFIG_NOSYSTEM'].includes(name.toUpperCase())));
  const answer = (env) => String(spawnSync('git', ['config', '--get-all', 'fetchproof.standin'], {
    cwd: empty, env, encoding: 'utf8', windowsHide: true, timeout: 20_000,
  }).stdout ?? '').trim();
  for (const [route, given] of [...Object.entries(routes).map(([name, value]) => [name, { [name]: value }]), ['GIT_CONFIG_COUNT', count]]) {
    assert.equal(answer({ ...clean, HOME: empty, USERPROFILE: empty, ...given }), route, `git does not read ${route} here, so this test asserts nothing about it`);
  }
  if (process.platform === 'win32') {
    assert.equal(answer({ ...clean, USERPROFILE: empty, ...pair }), 'HOMEDRIVE and HOMEPATH', 'git given no HOME does not read HOMEDRIVE and HOMEPATH here, so this test asserts nothing about them');
  }
  const copied = tempDir('fp-git-template-');
  spawnSync('git', ['init', '-q'], { cwd: copied, env: { ...clean, HOME: empty, USERPROFILE: empty, GIT_TEMPLATE_DIR: template }, windowsHide: true, timeout: 20_000 });
  assert.ok(fs.existsSync(path.join(copied, '.git', 'standin-template')), 'git init does not copy the template GIT_TEMPLATE_DIR names, so this test asserts nothing about it');

  // All of them at once, to a scratch run.
  const given = {
    Home: spelledHome, USERPROFILE: spelledHome, ...pair, XDG_CONFIG_HOME: routes.XDG_CONFIG_HOME,
    git_config_global: routes.GIT_CONFIG_GLOBAL, Git_Config_System: routes.GIT_CONFIG_SYSTEM, GIT_CONFIG: routes.GIT_CONFIG,
    git_config_count: '1', git_config_key_0: 'fetchproof.standin', git_config_value_0: 'GIT_CONFIG_COUNT', GIT_TEMPLATE_DIR: template,
  };
  const repo = scratchSuite({ 'git.test.mjs': reportsGit(sh) }, ['# Kit', '', '1 tests, offline, no key and no network.', ''].join(LF));
  const result = runWhole(repo, { ...withoutKeysOrKitVariables(process.env, Object.keys(given)), ...given });
  assert.equal(result.status, 0, output(result));
  const line = result.stdout.split(LF).find((text) => text.startsWith('{"report":'));
  assert.ok(line, `the scratch run reported nothing:${LF}${output(result)}`);
  const { report } = JSON.parse(line);
  const read = Object.entries(report.asked).filter(([, answered]) => answered.status !== 1 || answered.said !== '');
  assert.deepEqual(read, [], `git read a stand-in the run was given, or did not answer as git does for a key it finds nowhere (exit 1):${LF}${JSON.stringify(report.asked, null, 2)}`);
  assert.equal(report.init, 0, 'git init failed in the scratch run');
  assert.equal(report.template, false, 'git init copied the template GIT_TEMPLATE_DIR names');
  assert.deepEqual(report.names.filter(isGitRoute), [], 'a name git takes a config or a template from reached the run, in some letter case');
  assert.deepEqual(report.names.filter((name) => name.toUpperCase() === 'HOME'), ['HOME'], 'the run\'s home is not named by HOME, in upper case, alone');
  assert.match(String(report.home), /fp-selftest-home-/, `HOME is ${report.home}, not the run's scratch home`);
  if (process.platform === 'win32') assert.equal(report.pair, report.home, 'HOMEDRIVE and HOMEPATH do not name the run\'s scratch home');
});

/**
 * The names git ties to a repository: what `git rev-parse --local-env-vars` prints - "the GIT_* environment variables that
 * are local to the repository" (git-rev-parse(1)) - GIT_REFERENCE_BACKEND, which git(1) documents beside GIT_COMMON_DIR
 * under "The Git Repository" and git 2.55 does not print, and GIT_INTERNAL_SUPER_PREFIX, which git 2.11 to 2.39 print, so
 * every host gives it to the run (round 6, 2026-12-23, finding 4).
 */
function gitRepositoryNames() {
  const listed = spawnSync('git', ['rev-parse', '--local-env-vars'], { cwd: tempDir('fp-git-local-names-'), encoding: 'utf8', windowsHide: true, timeout: 20_000 });
  const names = String(listed.stdout ?? '').split(LF).map((line) => line.trim()).filter(Boolean);
  return { status: listed.status, names: [...new Set([...names, 'GIT_REFERENCE_BACKEND', 'GIT_INTERNAL_SUPER_PREFIX'])] };
}

/** Every file under `dir` with the hash of its bytes, in order: what a repository holds, to compare before and after. */
function snapshot(dir) {
  return fs.readdirSync(dir, { recursive: true }).map(String).sort()
    .filter((rel) => fs.statSync(path.join(dir, rel)).isFile())
    .map((rel) => `${rel.split(path.sep).join('/')} ${crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, rel))).digest('hex')}`);
}

/** A scratch run's one test: a fixture repository made as the kit's tests make one, a commit in it with hooks on, and what it read. */
function makesAFixture() {
  return ["import { spawnSync } from 'node:child_process';", "import fs from 'node:fs';", "import path from 'node:path';",
    "import { test, describe, tempDir, fixtureInitArgs } from './harness.mjs';", "describe('fixture');",
    'const git = (args, cwd) => {',
    "  const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, timeout: 20000 });",
    "  return { args: args.join(' '), status: r.status, said: String(r.stdout ?? '').trim() };",
    '};',
    "test('makes a fixture repository and commits in it with hooks on', () => {",
    "  const repo = tempDir('fp-fixture-');",
    "  fs.writeFileSync(path.join(repo, 'f.txt'), 'a fixture file');",
    "  const steps = [git(fixtureInitArgs(), repo), git(['config', 'user.email', 'fixture@example.invalid'], repo),",
    "    git(['config', 'user.name', 'fixture'], repo), git(['add', 'f.txt'], repo), git(['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'fixture'], repo)];",
    "  const asked = git(['config', '--get-all', 'fetchproof.standin'], repo);",
    '  console.log(JSON.stringify({ report: { names: Object.keys(process.env), steps, asked } }));',
    '});', ''].join(LF);
}

// The phase-2 review of the tests and harness, round 5 (2026-11-27), findings 1 and 2: the harness's list of the git
// context it removes held eight names, and GIT_COMMON_DIR was not one. Exported, it reached every test, and git took each
// fixture's config, hooks and objects from the repository it names: a fixture's `git init` rewrote that repository's
// [core], its `git config user.email` the operator's identity, a fixture commit ran that repository's pre-commit and left
// its objects there - under "all tests passed", while the runner's words said no variable gave the tests' git a config,
// hook or template of its own. GIT_REFERENCE_BACKEND, documented beside it, put a fixture's branch and reflog into the
// repository it names. The harness removes every name git lists as local to a repository, but the two config names the
// runner removes, and that one (ADR-0123, amended 2026-11-27). The scratch run is given every name git lists here and the
// two gitRepositoryNames adds, with GIT_COMMON_DIR and GIT_REFERENCE_BACKEND naming a stand-in repository whose config
// holds a key and whose pre-commit leaves a marker; GIT_COMMON_DIR is first shown, on a copy of the stand-in, to be one
// git honours, so the test cannot pass on a git that ignores it. Shown by reading a repository made without it: `git init`
// under it fails before git 2.44, whose refs/files-backend.c is the first to make the new repository's own refs folder, so
// the test was red on Ubuntu 24.04's 2.43 (the review from six points of view, 2026-12-24, F-3).
test("git under the runner keeps a fixture's repository its own: no name git ties to a repository reaches the run", () => {
  requireGit("which repository a fixture's git uses under the runner");
  const { status, names } = gitRepositoryNames();
  assert.equal(status, 0, 'git rev-parse --local-env-vars failed');
  assert.ok(names.includes('GIT_DIR') && names.includes('GIT_COMMON_DIR'), `git did not list its repository names: ${names.join(', ')}`);
  const run = (args, cwd, env = process.env) => spawnSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true, timeout: 20_000 });
  const standins = tempDir('fp-git-repository-standins-');
  const marker = path.join(standins, 'marker.txt');
  const target = path.join(standins, 'target');
  fs.mkdirSync(target);
  fs.writeFileSync(path.join(target, 'kept.txt'), `the stand-in's own file${LF}`);
  for (const args of [['init', '-q'], ['config', 'user.email', 'operator@example.invalid'], ['config', 'user.name', 'operator'],
    ['config', 'fetchproof.standin', 'the stand-in repository'], ['add', 'kept.txt'], fixtureCommitArgs('the stand-in')]) {
    const made = run(args, target);
    assert.equal(made.status, 0, `git ${args.join(' ')} failed in the stand-in: ${made.stderr}`);
  }
  const hook = path.join(target, '.git', 'hooks', 'pre-commit');
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, `#!/bin/sh${LF}echo ran >> "${marker.split(path.sep).join('/')}"${LF}`, { mode: 0o755 });

  const copy = path.join(standins, 'copy');
  fs.cpSync(target, copy, { recursive: true });
  const shown = tempDir('fp-git-common-dir-shown-');
  run(fixtureInitArgs(), shown);
  assert.equal(String(run(['config', '--get', 'fetchproof.standin'], shown, { ...process.env, GIT_COMMON_DIR: path.join(copy, '.git') }).stdout ?? '').trim(),
    'the stand-in repository', 'a fixture under GIT_COMMON_DIR does not read the repository it names here, so this test asserts nothing about it');

  const before = snapshot(path.join(target, '.git'));
  const given = Object.fromEntries(names.map((name) => [name, path.join(standins, 'absent', name)]));
  Object.assign(given, {
    GIT_COMMON_DIR: path.join(target, '.git'),
    GIT_REFERENCE_BACKEND: `files://${path.join(target, '.git').split(path.sep).join('/')}`,
    GIT_CONFIG_PARAMETERS: "'fetchproof.standin=GIT_CONFIG_PARAMETERS'",
  });
  const repo = scratchSuite({ 'fixture.test.mjs': makesAFixture() }, ['# Kit', '', '1 tests, offline, no key and no network.', ''].join(LF));
  const result = runWhole(repo, { ...withoutKeysOrKitVariables(process.env, names), ...given });
  assert.equal(result.status, 0, output(result));
  const line = result.stdout.split(LF).find((text) => text.startsWith('{"report":'));
  assert.ok(line, `the scratch run reported nothing:${LF}${output(result)}`);
  const { report } = JSON.parse(line);
  assert.deepEqual(report.names.filter((name) => names.includes(name.toUpperCase())), [], 'a name git ties to a repository reached the run');
  assert.deepEqual(report.steps.filter((step) => step.status !== 0), [], 'a step of the fixture failed in the scratch run');
  assert.deepEqual([report.asked.status, report.asked.said], [1, ''], 'the fixture read a key it never set: the stand-in\'s, or the environment\'s');
  assert.equal(fs.existsSync(marker), false, 'the stand-in\'s pre-commit ran for the fixture\'s commit');
  assert.deepEqual(snapshot(path.join(target, '.git')), before, 'the stand-in repository changed: git wrote a fixture\'s config, refs or objects into it');
  assert.match(result.stderr, /GIT_COMMON_DIR.* found in the environment and removed for this run/, 'the harness did not say what it removed');
});

// The phase-2 review of the tests and harness, round 6, 2026-12-23, finding 3: on Windows a program holds a name twice when
// the sh that started it exported it in two spellings, which no node, cmd or PowerShell can hand a child, and the harness
// removed one of them: the run said GIT_DIR was removed, git read `git_dir`, and a fixture's commit and identity went into
// the repository it names, under "all tests passed". The scratch run is started from the sh with both, each naming a
// stand-in repository, and a child of that sh is first shown to hold them as this platform does: two entries of one name
// on Windows, two names elsewhere, where git reads GIT_DIR alone.
test("a repository name exported in two spellings leaves the run in both, and a fixture's commit stays its own", () => {
  requireGit("which repository a fixture's git uses under the runner");
  const sh = findSh();
  requireCapability(sh, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const target = tempDir('fp-git-two-spellings-');
  for (const args of [fixtureInitArgs(), ['config', 'fetchproof.standin', 'the stand-in repository']]) {
    const made = spawnSync('git', args, { cwd: target, encoding: 'utf8', windowsHide: true, timeout: 20_000 });
    assert.equal(made.status, 0, `git ${args.join(' ')} failed in the stand-in: ${made.stderr}`);
  }
  const slashed = (p) => p.split(path.sep).join('/');
  const underSh = (args) => spawnSync(sh, ['-c', 'git_dir=$1 GIT_DIR=$1; export git_dir GIT_DIR; shift; exec "$@"', 'sh',
    slashed(path.join(target, '.git')), slashed(process.execPath), ...args], {
    cwd: tempDir('fp-scratch-suite-cwd-'), env: withoutKeysOrKitVariables(process.env), encoding: 'utf8', windowsHide: true, timeout: TEST_TIMEOUT,
  });
  const inAnyCase = (names) => names.filter((name) => name.toUpperCase() === 'GIT_DIR').sort();
  const held = underSh(['-e', 'console.log(JSON.stringify(Object.keys(process.env)))']);
  assert.equal(held.status, 0, output(held));
  assert.deepEqual(inAnyCase(JSON.parse(held.stdout)), ['GIT_DIR', 'git_dir'], 'the sh did not hand its child both spellings, so this test asserts nothing');
  const before = snapshot(path.join(target, '.git'));
  const repo = scratchSuite({ 'fixture.test.mjs': makesAFixture() }, ['# Kit', '', '1 tests, offline, no key and no network.', ''].join(LF));
  const result = underSh([slashed(path.join(repo, 'fetchproof', 'bin', 'selftest.mjs'))]);
  assert.equal(result.status, 0, output(result));
  const line = result.stdout.split(LF).find((text) => text.startsWith('{"report":'));
  assert.ok(line, `the scratch run reported nothing:${LF}${output(result)}`);
  const { report } = JSON.parse(line);
  assert.deepEqual(inAnyCase(report.names), process.platform === 'win32' ? [] : ['git_dir'], 'a name git reads as GIT_DIR reached the run');
  assert.deepEqual(report.steps.filter((step) => step.status !== 0), [], 'a step of the fixture failed in the scratch run');
  assert.deepEqual([report.asked.status, report.asked.said], [1, ''], 'the fixture read the stand-in\'s key');
  assert.deepEqual(snapshot(path.join(target, '.git')), before, 'the stand-in repository changed: git wrote a fixture\'s commit or identity into it');
});
