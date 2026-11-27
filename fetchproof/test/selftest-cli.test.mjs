// The suite must run every requested group, or refuse before any tests start.
import { spawnSync } from 'node:child_process';
import { test, describe, assert, tempDir, path, KIT_ROOT, fs, TEST_TIMEOUT, requireGit, requireCapability } from './harness.mjs';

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

/** The scratch repository's runner, run whole - no group named - with `env` as its environment. */
function runWhole(repo, env) {
  return spawnSync(process.execPath, [path.join(repo, 'fetchproof', 'bin', 'selftest.mjs')], {
    cwd: tempDir('fp-scratch-suite-cwd-'), env, encoding: 'utf8', windowsHide: true, timeout: TEST_TIMEOUT,
  });
}

const LF = String.fromCharCode(10);
const ONE_TEST = ["import { test, describe } from './harness.mjs';", "describe('one');", "test('passes', () => {});", ''].join(LF);

// The phase-2 review of the tests and harness, round 2 (2026-11-13), finding 1: the runner's scrub compared each name
// with the vendor keys and the kit's prefix exactly, and Windows reads a name in any letter case, so `serpapi_api_key`
// was the SerpAPI key there and stayed. The run is given such names, stand-ins and not keys, and lists what it was
// left: none of them in any letter case, and the names that describe the run, in any case, kept (ADR-0123, amended
// 2026-11-13). On every platform: the rule is one rule.
test('the runner removes a vendor key or a kit variable spelled in any letter case, and keeps what describes the run', () => {
  const listing = ["import { test, describe } from './harness.mjs';", "describe('env');",
    "test('lists the names it was given', () => { console.log(JSON.stringify({ names: Object.keys(process.env) })); });", ''].join(LF);
  const repo = scratchSuite({ 'env.test.mjs': listing }, '# Kit\n\n1 tests, offline, no key and no network.\n');
  const given = {
    serpapi_api_key: 'a stand-in, not a key', Firecrawl_Api_Key: 'a stand-in, not a key', tavily_api_key: 'a stand-in, not a key',
    fetchproof_config: path.join(tempDir('fp-scrub-cfg-'), 'none.json'), Fetchproof_Home: tempDir('fp-scrub-home-'),
    fetchproof_live: '1', fetchproof_test_standin: 'kept',
  };
  const result = runWhole(repo, { ...withoutKeysOrKitVariables(process.env), ...given });
  assert.equal(result.status, 0, output(result));
  const line = result.stdout.split(LF).find((text) => text.startsWith('{"names":'));
  assert.ok(line, `the scratch run listed no names:${LF}${output(result)}`);
  const left = JSON.parse(line).names.map((name) => name.toUpperCase());
  for (const name of ['SERPAPI_API_KEY', 'FIRECRAWL_API_KEY', 'TAVILY_API_KEY', 'FETCHPROOF_CONFIG', 'FETCHPROOF_HOME']) {
    assert.ok(!left.includes(name), `${name}, spelled in another letter case, reached the run`);
  }
  for (const name of ['FETCHPROOF_LIVE', 'FETCHPROOF_TEST_STANDIN']) assert.ok(left.includes(name), `${name}, which describes the run, was removed`);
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
