// It actually blocks.
//
// A gate that only satisfies its unit test is the self-deception this design exists to
// prevent, so these tests run the real `githooks/pre-commit` in a real temp repository
// with a real staged file, and assert the process exit status.

import { spawnSync, execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { test, describe, assert, makePassingProject, corrupt, tempDir, fs, path, KIT_ROOT, requireCapability, requireGit, fixtureCommitArgs, fixtureInitArgs } from './harness.mjs';
import { PATHS, resolve, writeText, readText } from '../lib/core.mjs';
import { posture, saveConfig } from '../lib/machine.mjs';
import { hookExecutability, scaffoldProject } from '../lib/scaffold.mjs';
import { readStagedPaths, SUITE_TIMEOUT_MS } from '../lib/gate.mjs';
// Read off the namespace, so a missing helper fails its own test, not the file.
import * as gateLib from '../lib/gate.mjs';

describe('hook');

const HOOK = path.join(KIT_ROOT, 'githooks', 'pre-commit');
const SH_TRIED = ['sh', '/bin/sh', 'C:\\Program Files\\Git\\bin\\sh.exe', 'C:\\Program Files\\Git\\usr\\bin\\sh.exe'];
const SH = findSh();

function findSh() {
  const candidates = SH_TRIED;
  for (const candidate of candidates) {
    const probe = spawnSync(candidate, ['-c', 'echo ok'], { encoding: 'utf8' });
    if (probe.status === 0 && String(probe.stdout).trim() === 'ok') return candidate;
  }
  return null;
}

function git(dir, args) {
  requireGit('the commit gate over a staged index');
  return execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function makeRepo() {
  const dir = makePassingProject();
  git(dir, fixtureInitArgs());
  git(dir, ['config', 'user.email', 'fixture@example.invalid']);
  git(dir, ['config', 'user.name', 'Fixture']);
  // The corpus is TRACKED, as it is in any real project - the commit gate judges the
  // index, so a fixture whose research/ was never added is not a project, it is a
  // repository with no evidence in it.
  git(dir, ['add', '-A', '-f']);
  git(dir, fixtureCommitArgs('the corpus'));
  return dir;
}

/**
 * Every hook child gets an ISOLATED machine config. Inheriting the operator's would let
 * a host setting - evidencePolicy, posture, role - decide what these tests assert, so a
 * green run here would say nothing about the gate and everything about this machine.
 */
function isolatedConfig(settings = {}) {
  const file = path.join(tempDir('fetchproof-hookcfg-'), 'fetchproof.config.json');
  writeText(file, `${JSON.stringify(settings, null, 2)}
`);
  return file;
}

function runHook(dir, { env = {} } = {}) {
  return spawnSync(SH, [HOOK], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
    env: {
      ...process.env,
      FETCHPROOF_HOME: KIT_ROOT,
      FETCHPROOF_CONFIG: isolatedConfig(),
      FETCHPROOF_INSTALL_STATE: path.join(tempDir('fetchproof-hookstate-'), 'install.json'),
      ...env,
    },
  });
}

// ADR-0120: in the kit's own checkout the gate may run the suite, which takes minutes, and the
// hook's watchdog would have killed it at 120 s - "the gate exceeded 120s" is an internal error,
// decided by posture, which on a fail-open machine ALLOWS the commit the suite would have refused.
// So the watchdog allows for the suite there, and only there, unless the operator set it.
test('the hook widens its watchdog only in the kit\'s own checkout, and only when the operator did not set one', () => {
  const text = readText(HOOK);
  assert.match(text, /fetchproof\/bin\/selftest\.mjs/, 'the hook does not know the kit\'s checkout');
  assert.match(text, /FETCHPROOF_GATE_TIMEOUT:-/, 'an operator\'s own timeout must win');
  const widened = /GATE_TIMEOUT=(\d+)\s*$/m.exec(text.slice(text.indexOf('selftest.mjs')));
  // ADR-0142: the node side decides. The watchdog in the kit's checkout is the suite's budget plus
  // the rest of the gate's allowance, so it never fires on a suite the gate could still report on;
  // it had been 1500 s against a 1200 s budget, and the budget was the number a slow host met.
  const { GATE_REST_S } = gateLib;
  assert.equal(typeof GATE_REST_S, 'number', 'the gate exports no allowance for the rest of the gate');
  assert.equal(Number(widened?.[1]), SUITE_TIMEOUT_MS / 1000 + GATE_REST_S,
    `the watchdog in the kit's checkout must be the suite's budget plus the rest of the gate's allowance: ${widened?.[0]}`);
  const fallback = /GATE_TIMEOUT="\$\{OPERATOR_TIMEOUT:-(\d+)\}"/.exec(text);
  assert.equal(Number(fallback?.[1]), GATE_REST_S, 'the rest of the gate\'s allowance is the hook\'s own default watchdog');
});

// Found 2026-10-19 (the review of ADR-0183): the gate runs the suite for a kit checkout BELOW the
// top level too (#309, ADR-0182), and the hook widened its watchdog only for one AT the top level,
// so that suite was killed at 120 s - an internal error, decided by posture, which on a fail-open
// machine allows the commit the suite would have refused. The hook now asks the index where a
// runner is tracked, and widens for any folder that holds the whole checkout.
test('the hook widens its watchdog for a kit checkout below the top level, and only for a whole one', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const scriptFile = path.join(tempDir('fetchproof-watchdog-'), 'watchdog.sh');
  writeText(scriptFile, `${readText(HOOK).split('# --- the watchdog')[0]}\nprintf '%s' "$GATE_TIMEOUT"\n`);
  const markers = ['fetchproof/lib/core.mjs', 'fetchproof/bin/gate.mjs', 'fetchproof/bin/selftest.mjs', 'fetchproof/test/.keep'];
  const repo = (tracked, loose = []) => {
    const dir = tempDir('fetchproof-watchdog-repo-');
    git(dir, fixtureInitArgs());
    for (const rel of [...tracked, ...loose]) {
      fs.mkdirSync(path.dirname(resolve(dir, rel)), { recursive: true });
      writeText(resolve(dir, rel), '// stand-in\n');
    }
    if (tracked.length) git(dir, ['add', '-f', '--', ...tracked]);
    return dir;
  };
  const watchdogIn = (dir, extra = {}) => {
    const env = { ...process.env, FETCHPROOF_HOME: KIT_ROOT, FETCHPROOF_CONFIG: isolatedConfig(), ...extra };
    delete env.FETCHPROOF_GATE_TIMEOUT;
    const shell = spawnSync(SH, [scriptFile], { cwd: dir, encoding: 'utf8', timeout: 30_000, env });
    assert.equal(shell.status, 0, `${shell.stdout}${shell.stderr}`);
    return shell.stdout;
  };
  const widened = String(SUITE_TIMEOUT_MS / 1000 + gateLib.GATE_REST_S);
  assert.equal(watchdogIn(repo(markers.map((rel) => `kit/${rel}`))), widened,
    'a kit checkout below the top level kept the default watchdog, which kills its suite');
  assert.equal(watchdogIn(repo(markers.map((rel) => `a/b/${rel}`))), widened, 'two folders down');
  assert.equal(watchdogIn(repo(markers)), widened, 'the kit at the top level');
  assert.equal(watchdogIn(repo([])), '120', 'a repository with no kit');
  assert.equal(watchdogIn(repo(['vendor/fetchproof/bin/selftest.mjs'])), '120', 'a runner alone is not a kit checkout');
  assert.equal(watchdogIn(repo([], markers.map((rel) => `kit/${rel}`))), '120',
    'a checkout the index does not hold is not one the gate runs a suite for');
  // Found 2026-10-19 (the review of the 2026-10-19 sweep): `git --literal-pathspecs commit` hands
  // the hook GIT_LITERAL_PATHSPECS=1, which read the runner's glob literally, so it matched
  // nothing and the suite the gate still ran was killed at 120 s. trackedContracts in
  // lib/gate.mjs neutralises the same two variables for the same reason.
  const nested = repo(markers.map((rel) => `kit/${rel}`));
  assert.equal(watchdogIn(nested, { GIT_LITERAL_PATHSPECS: '1' }), widened,
    'GIT_LITERAL_PATHSPECS=1 in the committer\'s environment hid a kit checkout below the top level');
  assert.equal(watchdogIn(nested, { GIT_LITERAL_PATHSPECS: '1', GIT_NOGLOB_PATHSPECS: '1' }), widened,
    'GIT_LITERAL_PATHSPECS and GIT_NOGLOB_PATHSPECS together hid a kit checkout below the top level');
});

// Found 2026-10-05 (ADR-0142): FETCHPROOF_GATE_TIMEOUT reached the hook's watchdog and not the
// suite's budget. Set below the gate's 1200 s, the watchdog killed the gate before the gate could
// report - an internal error, decided by posture - and a fail-open machine ALLOWED a commit whose
// suite never reported. With the setting governing both layers, the gate stops the suite first
// and blocks it, naming the suite rule.
test('with the operator\'s gate timeout set, a hung suite is BLOCKED by the gate, not killed by the watchdog', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const probe = spawnSync(SH, ['-c', 'command -v timeout || command -v gtimeout'], { encoding: 'utf8' });
  requireCapability(probe.status === 0, 'WATCHDOG-NOT-FOUND', 'no timeout(1) or gtimeout on this host, so the hook runs the gate unwatched');
  const dir = makeRepo();
  for (const rel of ['fetchproof/lib/core.mjs', 'fetchproof/bin/gate.mjs', 'fetchproof/test/.keep', 'fetchproof/lib/x.mjs']) {
    fs.mkdirSync(path.dirname(resolve(dir, rel)), { recursive: true });
    writeText(resolve(dir, rel), '// stand-in\n');
  }
  // A runner that never reports inside the 40 s watchdog.
  writeText(resolve(dir, 'fetchproof/bin/selftest.mjs'), 'setTimeout(() => {}, 60_000);\n');
  git(dir, ['add', 'fetchproof']);
  // runHook's own 60 s bound would race the watchdog; this one leaves it room. Which layer stopped
  // the suite is read from what each one says, not from the clock: a 40 s bound on the whole hook was
  // one a loaded host could cross while the gate itself stopped the suite at its 20 s (independent
  // audit 2026-11-04, FP-042 (C-6)), and a watchdog that fired first says so, below.
  const result = spawnSync(SH, [HOOK], {
    cwd: dir, encoding: 'utf8', timeout: 120_000,
    env: { ...process.env, FETCHPROOF_HOME: KIT_ROOT, FETCHPROOF_CONFIG: isolatedConfig(),
      FETCHPROOF_INSTALL_STATE: path.join(tempDir('fetchproof-hookstate-'), 'install.json'),
      FETCHPROOF_GATE_TIMEOUT: '40' },
  });
  const out = `${result.stdout}${result.stderr}`;
  assert.doesNotMatch(out, /exceeded 40s and was killed/, `the watchdog decided, by posture, a suite the gate should have stopped:\n${out}`);
  assert.notEqual(result.status, 0, `a commit whose suite never reported was allowed:\n${out}`);
  assert.match(out, /did not finish within 20 s/, out);
  assert.match(out, /suite rule/, out);
});

// Found 2026-10-05 reviewing ADR-0142: the hook handed FETCHPROOF_GATE_TIMEOUT to timeout(1), which
// takes a sign, an exponent and hex, while lib/gate.mjs read only seconds with a unit. For '+40' the
// watchdog took 40 s and the gate kept its 65-minute budget, so the watchdog fired first and a
// fail-open machine allowed the commit. Both layers now read one grammar, and this table holds them.
test('the hook and lib/gate.mjs read FETCHPROOF_GATE_TIMEOUT in one grammar, and the hook names a value outside it', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const { gateTimeoutSeconds } = gateLib;
  assert.equal(typeof gateTimeoutSeconds, 'function', 'lib/gate.mjs exports no reader for the gate timeout');
  const dir = tempDir('fetchproof-gate-timeout-');
  const scriptFile = path.join(dir, 'timeout.sh');
  writeText(scriptFile, `${readText(HOOK).split('# --- can we run the gate')[0]}\nprintf '%s' "$GATE_TIMEOUT"\n`);
  const values = ['40', '40s', '90m', '2h', '1d', '1.5h', '.5', '0', '0m', '007', '', ' 40', '40 ', '+40', '40.', '.',
    '4e1', '0x28', '-0', '-5', 'm', '40ms', '4.0.0', '40S', 'soon', '40\r', 'inf', '5\\c', '%s',
    '999999999', '999999999d', '1234567890', '99999999999999999999', '106751991167300d', '0000000001.5'];
  for (const value of values) {
    const shell = spawnSync(SH, [scriptFile], { encoding: 'utf8', timeout: 30_000,
      env: { ...process.env, FETCHPROOF_GATE_TIMEOUT: value, FETCHPROOF_CONFIG: isolatedConfig() } });
    const readable = gateTimeoutSeconds(value) !== null;
    assert.equal(shell.stdout, readable ? value : '120', `${JSON.stringify(value)}: the hook's watchdog and lib/gate.mjs's budget read it differently`);
    if (value !== '' && !readable) assert.match(shell.stderr, /is not a duration the gate reads/, JSON.stringify(value));
    else assert.doesNotMatch(shell.stderr, /is not a duration/, JSON.stringify(value));
  }
});

test('the hook wrapper exists and is a POSIX sh script', () => {
  assert.ok(fs.existsSync(HOOK));
  assert.match(readText(HOOK), /^#!\/bin\/sh/);
});

test('the deployed hook keeps its executable bit', () => {
  const mode = hookExecutability(HOOK);
  assert.equal(mode.ok, true, `${mode.reason} - git skips a hook it cannot execute, silently`);
});

test('a staged code change BLOCKS while the verdict fails, and prints the fix', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = makeRepo();
  // The failing contract is STAGED, not merely on disk: since ADR-0024 the commit gate
  // judges what the commit will contain, so "a failing project" means a failing index.
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  writeText(resolve(dir, 'src/index.js'), 'export const x = 1;\n');
  git(dir, ['add', 'research/DISCOVERY.md', 'src/index.js']);

  const result = runHook(dir);
  assert.notEqual(result.status, 0, `the hook must block: ${result.stdout}${result.stderr}`);
  assert.match(`${result.stdout}${result.stderr}`, /preflight\.mjs/, 'the fix command must appear');
});

test('a staged change confined to research/ is ALLOWED while the verdict fails', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = makeRepo();
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  git(dir, ['add', 'research/DISCOVERY.md']);

  const result = runHook(dir);
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
});

test('a tampered capture is BLOCKED by the real hook even when nothing outside research/ is staged', () => {
  // The break-test repro (PR #140 item 1, 2026-09-29), through the real hook and a real index:
  // appending a typed line to a tracked capture was allowed alone and blocked only beside code.
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = makeRepo();
  const capture = fs.readdirSync(resolve(dir, PATHS.raw)).find((f) => f.endsWith('.md'));
  const rel = `${PATHS.raw}/${capture}`;
  corrupt(dir, rel, (t) => `${t}\nA line typed after the fetch.\n`);
  git(dir, ['add', rel]);

  const result = runHook(dir);
  assert.notEqual(result.status, 0, `a tampered capture was committed: ${result.stdout}${result.stderr}`);
  assert.match(`${result.stdout}${result.stderr}`, /body-unmodified/);
});

// Found 2026-09-30 (break-test, PR #176): the hook listed the staged set with rename
// detection on (git's default), so `git mv src/app.js research/app.js` listed only
// research/app.js. While the verdict failed, `git rm src/app.js` was blocked - a change
// outside research/ - and the same removal spelled as a move was allowed; the verdict also
// depended on the operator's diff.renames. The staged set is every path the commit touches.
test('moving product code into research/ is BLOCKED while the verdict fails, exactly as deleting it is', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = makeRepo();
  writeText(resolve(dir, 'src/app.js'), 'export const app = 1;\n');
  writeText(resolve(dir, 'src/other.js'), 'export const other = 2;\n');
  git(dir, ['add', 'src/app.js', 'src/other.js']);
  git(dir, fixtureCommitArgs('product code'));
  // The most eager rename detection git has, so the host's config cannot decide the verdict.
  git(dir, ['config', 'diff.renames', 'copies']);
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  git(dir, ['add', PATHS.discovery]);

  // The control: the same removal, spelled as a removal, is blocked.
  git(dir, ['rm', '-q', 'src/other.js']);
  const removed = runHook(dir);
  assert.notEqual(removed.status, 0, `deleting product code while the verdict fails was allowed: ${removed.stdout}${removed.stderr}`);
  git(dir, ['reset', '-q', '--', 'src/other.js']);
  git(dir, ['checkout', '-q', '--', 'src/other.js']);

  git(dir, ['mv', 'src/app.js', 'research/app.js']);
  assert.match(git(dir, ['diff', '--cached', '--name-status']), /^R\d*\tsrc\/app\.js\tresearch\/app\.js/m,
    'the fixture did not stage a rename, so this test proves nothing');
  const moved = runHook(dir);
  assert.notEqual(moved.status, 0, `moving product code into research/ got past the gate: ${moved.stdout}${moved.stderr}`);
});

// Found 2026-10-01 (break-test, PR #182): the staged list is the first stage of a pipeline, and
// sh reports only the last stage's status. A `git diff` that failed reached the gate as an EMPTY
// list - "nothing outside research/ is staged" - so product code was allowed while the verdict
// failed, on a fail-closed machine too. A diff.orderFile naming a missing file makes `git diff`
// exit 128 while everything else the gate asks of git keeps working.
test('a git that cannot list the staged paths does not let product code through a failing verdict', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = makeRepo();
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  writeText(resolve(dir, 'src/app.js'), 'export const app = 1;\n');
  git(dir, ['add', PATHS.discovery, 'src/app.js']);
  git(dir, ['config', 'diff.orderFile', path.join(dir, 'no-such-order-file')]);
  const probe = spawnSync('git', ['diff', '--cached', '--name-only'], { cwd: dir, encoding: 'utf8' });
  assert.notEqual(probe.status, 0, 'the fixture did not break `git diff`, so this test proves nothing');

  const result = runHook(dir, { env: { FETCHPROOF_CONFIG: isolatedConfig({ failOpen: false }) } });
  assert.notEqual(result.status, 0, `staged product code got past a failing verdict: ${result.stdout}${result.stderr}`);
  assert.doesNotMatch(result.stdout, /confined to research/, 'the gate was told nothing outside research/ was staged');
  assert.match(result.stderr, /could not list the staged paths/, 'the hook must say why it judged without a list');
});

test('a git that cannot list the staged paths blocks a passing project by the map rule even under fail-open', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = makeRepo();
  writeText(resolve(dir, 'README.md'), '# fixture\n');
  git(dir, ['add', 'README.md']);
  git(dir, ['config', 'diff.orderFile', path.join(dir, 'no-such-order-file')]);
  const result = runHook(dir, { env: { FETCHPROOF_CONFIG: isolatedConfig({ failOpen: true }) } });
  assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
  assert.match(result.stderr, /could not list the staged paths/);
  assert.match(result.stderr, /architecture-map rule/);
});

test('a fresh project\'s first commit - scaffold and corpus together - is ALLOWED while the verdict fails', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = tempDir('fp-fresh-');
  git(dir, fixtureInitArgs());
  git(dir, ['config', 'user.email', 'fixture@example.invalid']);
  git(dir, ['config', 'user.name', 'Fixture']);
  scaffoldProject(dir, { topic: 'Anything', kit: KIT_ROOT });
  git(dir, ['add', '-A', '-f']);
  const first = runHook(dir);
  assert.equal(first.status, 0, `the first commit of a new project was refused: ${first.stdout}${first.stderr}`);

  // A design written into the map is phase 2, and stays blocked.
  const map = resolve(dir, PATHS.architecture);
  writeText(map, readText(map).replace('| _module_ | _the one concept it is responsible for_ | _ADR or decision_ |', '| src/app.js | the app | ADR-0001 |'));
  git(dir, ['add', PATHS.architecture]);
  const designed = runHook(dir);
  assert.notEqual(designed.status, 0, `a design committed before the gate passes: ${designed.stdout}`);
});

test('a passing project allows the commit', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = makeRepo();
  writeText(resolve(dir, 'README.md'), '# fixture\n');
  git(dir, ['add', 'README.md']);
  const result = runHook(dir);
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
});

test('a missing kit fails OPEN, loudly, rather than bricking the machine', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = makeRepo();
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  writeText(resolve(dir, 'src/index.js'), 'export const x = 1;\n');
  git(dir, ['add', 'src/index.js']);

  const result = runHook(dir, {
    env: {
      FETCHPROOF_HOME: path.join(tempDir(), 'nowhere'),
      FETCHPROOF_CONFIG: path.join(tempDir(), 'absent.json'),
    },
  });
  assert.equal(result.status, 0, 'fail-open is the default posture');
  assert.match(result.stderr, /allowing this commit/);
});

test('a missing kit on a fail-CLOSED machine blocks instead', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = makeRepo();
  const config = path.join(tempDir(), 'config.json');
  writeText(config, `${JSON.stringify({ failOpen: false }, null, 2)}\n`);

  const result = runHook(dir, { env: { FETCHPROOF_HOME: path.join(tempDir(), 'nowhere'), FETCHPROOF_CONFIG: config } });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /BLOCKING/);
});

/**
 * A deployed kit whose bin/gate.mjs is this checkout's and whose lib/ re-exports this checkout's
 * modules, except those `replace` writes (each is given the real module's URL): a gate made to
 * fail where no input is known to make it fail.
 */
function brokenKit(replace) {
  const kit = tempDir('fp-broken-kit-');
  const lib = fs.readdirSync(path.join(KIT_ROOT, 'lib')).filter((name) => name.endsWith('.mjs'));
  for (const name of Object.keys(replace)) assert.ok(lib.includes(name), `lib/${name} is not a module of the kit`);
  fs.mkdirSync(path.join(kit, 'bin'));
  fs.mkdirSync(path.join(kit, 'lib'));
  fs.copyFileSync(path.join(KIT_ROOT, 'bin', 'gate.mjs'), path.join(kit, 'bin', 'gate.mjs'));
  for (const name of lib) {
    const real = JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', name)).href);
    writeText(path.join(kit, 'lib', name), replace[name] ? replace[name](real) : `export * from ${real};\n`);
  }
  return kit;
}

/** A repository that does not use the kit, with one staged file: the hook runs here too. */
function plainRepo() {
  const dir = tempDir('fp-hook-plain-');
  git(dir, fixtureInitArgs());
  git(dir, ['config', 'user.email', 'fixture@example.invalid']);
  git(dir, ['config', 'user.name', 'Fixture']);
  writeText(path.join(dir, 'notes.txt'), 'a repository with no research in it\n');
  git(dir, ['add', 'notes.txt']);
  return dir;
}

// The owner's decision of 2026-11-08 (D3, a; ADR-0214), for the independent audit's P0-1 and
// FP-001 (A-1): an error thrown while the commit gate judges a gated project is a block, on every
// machine. It exited 2, which this hook hands to the posture, and a fail-open machine - the
// default - allowed a commit the gate had not judged. No input is known to make the verdict throw,
// so a kit whose `evaluate` throws stands in for one; the commit would pass if it were judged.
test('an error while a gated project is judged BLOCKS the commit, on a fail-open machine too', () => {
  const dir = makeRepo();
  writeText(resolve(dir, 'README.md'), '# fixture\n');
  git(dir, ['add', 'README.md']);
  const kit = brokenKit({ 'gate.mjs': (real) => `export * from ${real};\nexport function evaluate() { throw new TypeError('a defect inside the verdict'); }\n` });
  const cli = spawnSync(process.execPath, [path.join(kit, 'bin', 'gate.mjs'), '--gate', 'commit', '--json'], {
    cwd: dir, encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: isolatedConfig({ failOpen: true }) },
  });
  assert.equal(cli.status, 1, `exit ${cli.status} is handed to the posture:\n${cli.stdout}${cli.stderr}`);
  const verdict = JSON.parse(cli.stdout);
  assert.equal(verdict.verdict, 'block');
  assert.equal(verdict.allow, false);
  assert.match(verdict.reason, /the gate failed while it judged this project \(TypeError: a defect inside the verdict\)/);
  assert.match(verdict.fix, /--no-verify/);

  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const result = runHook(dir, { env: { FETCHPROOF_HOME: kit, FETCHPROOF_CONFIG: isolatedConfig({ failOpen: true }) } });
  assert.equal(result.status, 1, `a commit the gate never judged got through:\n${result.stdout}${result.stderr}`);
  assert.match(result.stderr, /BLOCKED - the gate failed while it judged this project/);
  assert.match(result.stderr, /could not judge this commit/, 'the overrides are introduced as what they are, not as phase 1 being unfinished');
  assert.doesNotMatch(result.stderr, /allowing this commit/);
});

// The other half of the same decision: what still goes to the posture. Node or the kit missing, as
// above; a kit whose own modules do not load; and an error before the gate has found a gated
// project. The last two escaped uncaught, and node's own exit 1 read as a block in every
// repository on the machine, gated or not - the hook runs in all of them (ADR-0002).
const cutShortKit = () => brokenKit({ 'timeline.mjs': () => "throw new Error('this module was cut short');\n" });

test('a kit that cannot load, or a gate that fails before it finds a gated project, exits 2 for the posture', () => {
  const dir = plainRepo();
  const early = brokenKit({ 'gate.mjs': (real) => `export * from ${real};\nexport function stagedProjects() { throw new RangeError('a defect while finding projects'); }\n` });
  for (const [kit, said] of [[cutShortKit(), /gate: internal error - the kit could not load \(this module was cut short\)/],
    [early, /gate: internal error - the gate failed before it found a project to judge \(RangeError: a defect while finding projects\)/]]) {
    const cli = spawnSync(process.execPath, [path.join(kit, 'bin', 'gate.mjs'), '--gate', 'commit'], {
      cwd: dir, encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: isolatedConfig() },
    });
    assert.equal(cli.status, 2, `exit ${cli.status}, which the hook reads as a block:\n${cli.stdout}${cli.stderr}`);
    assert.match(cli.stderr, said);
  }
});

// The phase-2 review of the CLI output and escaping (2026-11-10), F2: the line the gate writes where the posture decides
// printed its words as they stood - an error met while finding projects among them, whose message can name a staged
// path - where beside a block the gate's words print escaped. After the kit has loaded they print through printableLine;
// before, they are Node's and the kit's own, and render.mjs may be the module that did not load, so the kit that cannot
// load is still named, not turned into node's own exit 1 by a printer that is not there (ADR-0214, amended 2026-11-13).
test('the gate prints an error met before it found a project escaped, and still names a kit whose render.mjs cannot load', () => {
  const C = (n) => String.fromCharCode(n);
  const RLO = C(0x202e);
  const dir = plainRepo();
  const early = brokenKit({ 'gate.mjs': (real) => [`export * from ${real};`,
    "export function stagedProjects(top, paths) { throw new RangeError(`no project could be told for ${paths[0]}`); }", ''].join(C(10)) });
  const cli = spawnSync(process.execPath, [path.join(early, 'bin', 'gate.mjs'), '--gate', 'commit', '--staged', `pkg${RLO}cod.exe/src/a.js`], {
    cwd: dir, encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: isolatedConfig() },
  });
  assert.equal(cli.status, 2, `exit ${cli.status}:\n${cli.stdout}${cli.stderr}`);
  assert.ok(cli.stderr.startsWith(`gate: internal error - the gate failed before it found a project to judge (RangeError: no project could be told for pkg${C(92)}u202ecod.exe/src/a.js), so nothing was judged`),
    JSON.stringify(cli.stderr));
  assert.ok(!cli.stderr.includes(RLO), `the staged path's U+202E reached the terminal raw: ${JSON.stringify(cli.stderr)}`);
  const noRender = brokenKit({ 'render.mjs': () => "throw new Error('render.mjs was cut short');\n" });
  const cut = spawnSync(process.execPath, [path.join(noRender, 'bin', 'gate.mjs'), '--gate', 'commit'], {
    cwd: dir, encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: isolatedConfig() },
  });
  assert.equal(cut.status, 2, `exit ${cut.status}, which the hook reads as a block:\n${cut.stdout}${cut.stderr}`);
  assert.ok(cut.stderr.startsWith('gate: internal error - the kit could not load (render.mjs was cut short), so nothing was judged'), cut.stderr);
});

test('a kit that cannot load is decided by the posture: allowed with a line when fail-open, blocked when fail-closed', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = plainRepo();
  const cutShort = cutShortKit();
  const open = runHook(dir, { env: { FETCHPROOF_HOME: cutShort, FETCHPROOF_CONFIG: path.join(tempDir(), 'absent.json') } });
  assert.equal(open.status, 0, `a broken kit blocked a repository that does not use it:\n${open.stdout}${open.stderr}`);
  assert.match(open.stderr, /the gate reported an internal error - allowing this commit \(fail-open\)/);
  const closed = runHook(dir, { env: { FETCHPROOF_HOME: cutShort, FETCHPROOF_CONFIG: isolatedConfig({ failOpen: false }) } });
  assert.equal(closed.status, 1, `${closed.stdout}${closed.stderr}`);
  assert.match(closed.stderr, /BLOCKING \(fail-closed\)/);
});

// The phase-2 review of the gates and hooks (2026-11-10), F2: an install cut short between bin/ and lib/ - deploy
// copies the kit file by file, bin/ before lib/ - leaves this bin/gate.mjs beside an older lib/gate.mjs that loads
// and links but has no gatedState. The name read undefined, the first call to it threw outside every try, and
// node's own exit 1 read as a block in every repository on the machine, on a fail-open one too: the state
// ADR-0214 set out to end. The kit-cannot-load tests above use a module that throws or is cut short, so they
// passed; this one keeps a lib/ that loads, as an older kit's does.
test('an older lib/ that lacks a name bin/gate.mjs takes is a kit that cannot load: exit 2, for the posture', () => {
  const dir = plainRepo();
  const kept = Object.keys(gateLib).filter((name) => name !== 'gatedState' && name !== 'unreadableMarker');
  const older = brokenKit({ 'gate.mjs': (real) => `export { ${kept.join(', ')} } from ${real};
` });
  const cli = spawnSync(process.execPath, [path.join(older, 'bin', 'gate.mjs'), '--gate', 'commit'], {
    cwd: dir, encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: isolatedConfig() },
  });
  assert.equal(cli.status, 2, `exit ${cli.status}, which the hook reads as a block:\n${cli.stdout}${cli.stderr}`);
  assert.ok(cli.stderr.startsWith('gate: internal error - the kit could not load ('), cli.stderr);
  assert.ok(cli.stderr.includes('gatedState'), `it does not name what the older lib/ lacks: ${cli.stderr}`);
  assert.ok(cli.stderr.includes('install.mjs'), `it does not name the remedy: ${cli.stderr}`);
  // The phase-2 review of the gates and hooks, round 2 (2026-11-13), R5: the deployed kit's own install.mjs and
  // doctor.mjs may not load beside such a lib/ either, and deploy copies from the kit it runs from.
  assert.ok(cli.stderr.includes('run install.mjs again from the copy of the kit you installed it from'),
    `the remedy points at the deployed kit, which may not load: ${cli.stderr}`);
  assert.ok(!cli.stderr.includes('TypeError'), `node's own error reached the operator: ${cli.stderr}`);

  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const open = runHook(dir, { env: { FETCHPROOF_HOME: older, FETCHPROOF_CONFIG: path.join(tempDir(), 'absent.json') } });
  assert.equal(open.status, 0, `an upgrade cut short blocked a repository that does not use the kit:\n${open.stdout}${open.stderr}`);
  assert.ok(open.stderr.includes('the gate reported an internal error - allowing this commit (fail-open)'), open.stderr);
  const closed = runHook(dir, { env: { FETCHPROOF_HOME: older, FETCHPROOF_CONFIG: isolatedConfig({ failOpen: false }) } });
  assert.equal(closed.status, 1, `${closed.stdout}${closed.stderr}`);
  assert.ok(closed.stderr.includes('BLOCKING (fail-closed)'), closed.stderr);
});

// The phase-2 review of the gates and hooks (2026-11-10), F1: at a top level with no gate marker - a monorepo whose
// kit projects sit below it (#309) - a staged list git cannot give was answered "not gated", exit 0, and the hook
// allowed the commit on every machine, a fail-closed one included, while the same commit with a readable list is
// blocked by the failing project below. ADR-0214 decision 2 lists reading the staged list at an ungated top level
// among the errors the posture decides: exit 2. An index git cannot read stands in for the failure; a list over
// the 64 MiB a git read may return is the natural one. Outside a repository there is no list to read, and a folder
// with no gate marker stays ungated.
test('a staged list git cannot give at an ungated top level goes to the posture, not "not gated"', () => {
  const top = tempDir('fp-hook-unlisted-');
  git(top, fixtureInitArgs());
  git(top, ['config', 'user.email', 'fixture@example.invalid']);
  git(top, ['config', 'user.name', 'Fixture']);
  scaffoldProject(path.join(top, 'packages', 'a'), { topic: 'Anything', kit: KIT_ROOT });
  writeText(path.join(top, 'packages', 'a', 'src', 'app.js'), `export const app = 1;
`);
  git(top, ['add', '-A', '-f']);
  const unread = path.join(tempDir('fp-hook-unlisted-index-'), 'index');
  writeText(unread, `not an index
`);
  const gate = (cwd, env) => spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'gate.mjs'), '--gate', 'commit'], {
    cwd, encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: isolatedConfig(), ...env },
  });
  const listed = gate(top, {});
  assert.equal(listed.status, 1, `the failing project below the top level was not judged:\n${listed.stdout}${listed.stderr}`);
  assert.ok(listed.stderr.includes('BLOCKED in packages/a'), listed.stderr);
  assert.notEqual(spawnSync('git', ['diff', '--cached', '--name-only'], { cwd: top, env: { ...process.env, GIT_INDEX_FILE: unread } }).status, 0,
    'the fixture did not break `git diff --cached`, so this test proves nothing');
  const unlisted = gate(top, { GIT_INDEX_FILE: unread });
  assert.equal(unlisted.status, 2, `exit ${unlisted.status}: a list git could not give was read as nothing to judge:\n${unlisted.stdout}${unlisted.stderr}`);
  assert.ok(unlisted.stderr.includes('gate: internal error - git could not list the staged paths'), unlisted.stderr);
  // Outside a repository: no list, nothing staged, nothing gated - as before.
  const outside = tempDir('fp-hook-unlisted-outside-');
  writeText(path.join(outside, 'notes.txt'), `not a repository
`);
  const plain = gate(outside, {});
  assert.equal(plain.status, 0, `a folder outside any repository was not left ungated:\n${plain.stdout}${plain.stderr}`);

  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const closed = runHook(top, { env: { GIT_INDEX_FILE: unread, FETCHPROOF_CONFIG: isolatedConfig({ failOpen: false }) } });
  assert.equal(closed.status, 1, `a fail-closed machine let through a commit no project was judged for:\n${closed.stdout}${closed.stderr}`);
  assert.ok(closed.stderr.includes('BLOCKING (fail-closed)'), closed.stderr);
  const open = runHook(top, { env: { GIT_INDEX_FILE: unread, FETCHPROOF_CONFIG: path.join(tempDir(), 'absent.json') } });
  assert.equal(open.status, 0, `${open.stdout}${open.stderr}`);
  assert.ok(open.stderr.includes('allowing this commit (fail-open)'), open.stderr);
});

// The phase-2 review of the gates and hooks, round 2 (2026-11-13), R1: in a work tree git sets up with GIT_DIR - a bare
// repository with a separate work tree, as dotfiles setups keep one - there is no .git at the top level, and the
// test above's "outside a repository" took it for none: a staged list git could not give was "not gated", exit 0
// with no word, and the hook allowed the commit on a fail-closed machine. git exports GIT_DIR to its hooks there,
// and the gate had just read the list through it.
test('a staged list git cannot give in the work tree of a bare repository goes to the posture too', () => {
  requireGit('a bare repository with a work tree');
  const LF = String.fromCharCode(10);
  const store = path.join(tempDir('fp-hook-gitdir-'), 'store.git');
  assert.equal(spawnSync('git', fixtureInitArgs('--bare', store), { encoding: 'utf8' }).status, 0);
  const wt = tempDir('fp-hook-gitdir-wt-');
  const env = { GIT_DIR: store, GIT_WORK_TREE: wt };
  writeText(path.join(wt, 'README.md'), `top level, no research/ here${LF}`);
  scaffoldProject(path.join(wt, 'packages', 'a'), { topic: 'Anything', kit: KIT_ROOT });
  writeText(path.join(wt, 'packages', 'a', 'src', 'app.js'), `export const app = 1;${LF}`);
  const added = spawnSync('git', ['add', '-A', '-f'], { cwd: wt, encoding: 'utf8', env: { ...process.env, ...env } });
  assert.equal(added.status, 0, added.stderr);
  assert.ok(!fs.existsSync(path.join(wt, '.git')), 'the work tree has a .git, so this test proves nothing');
  const unread = path.join(tempDir('fp-hook-gitdir-index-'), 'index');
  writeText(unread, `not an index${LF}`);
  const gate = (extra) => spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'gate.mjs'), '--gate', 'commit'], {
    cwd: wt, encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: isolatedConfig(), ...env, ...extra },
  });
  const listed = gate({});
  assert.equal(listed.status, 1, `the failing project below the top level was not judged:${LF}${listed.stdout}${listed.stderr}`);
  assert.ok(listed.stderr.includes('BLOCKED in packages/a'), listed.stderr);
  const unlisted = gate({ GIT_INDEX_FILE: unread });
  assert.equal(unlisted.status, 2, `exit ${unlisted.status}: a list git could not give was read as nothing to judge:${LF}${unlisted.stdout}${unlisted.stderr}`);
  assert.ok(unlisted.stderr.includes('gate: internal error - git could not list the staged paths'), unlisted.stderr);

  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const closed = runHook(wt, { env: { ...env, GIT_INDEX_FILE: unread, FETCHPROOF_CONFIG: isolatedConfig({ failOpen: false }) } });
  assert.equal(closed.status, 1, `a fail-closed machine let through a commit no project was judged for:${LF}${closed.stdout}${closed.stderr}`);
  assert.ok(closed.stderr.includes('BLOCKING (fail-closed)'), closed.stderr);
});

// The one deliberate duplication in the kit: the hook's posture reader. The pin covers
// every state, not just the two the readers used to have, and each row sets BOTH files
// so no row inherits state from the row above it; where the two still read a config apart,
// NOT_MIRRORED below holds both codes. FOLDER: a folder where the config should be.
const FOLDER = Symbol('a folder');
const CH = (code) => String.fromCharCode(code);
const POSTURE_ROWS = [
  { name: 'absent', config: null, snapshot: null, exit: 0 },
  { name: 'readable, fail-open', config: '{"failOpen": true}', snapshot: '{"failOpen": true}', exit: 0 },
  { name: 'readable, fail-closed', config: '{"failOpen": false}', snapshot: '{"failOpen": false}', exit: 1 },
  { name: 'unreadable, snapshot fail-open', config: '{"failOpen": fal', snapshot: '{"failOpen": true}', exit: 0 },
  { name: 'unreadable, snapshot fail-closed', config: '{"failOpen": fal', snapshot: '{"failOpen": false}', exit: 1 },
  { name: 'unreadable, no snapshot', config: '{"failOpen": fal', snapshot: null, exit: 2 },
  // Windows Notepad saves UTF-8 with a byte-order mark. Both readers take it as the config it
  // is, rather than as an unreadable one that fails closed (found 2026-09-27).
  { name: 'BOM, fail-open', config: '\uFEFF{"failOpen": true}', snapshot: null, exit: 0 },
  { name: 'BOM, fail-closed', config: '\uFEFF{"failOpen": false}', snapshot: null, exit: 1 },
  // ADR-0121: a failOpen that is present and not the boolean true is fail-CLOSED in both
  // readers - "false" in quotes, "true" in quotes, a number. The old sh reader looked only for
  // the word false, so a quoted "false" read as fail-open.
  { name: 'ill-typed, quoted false', config: '{"failOpen": "false"}', snapshot: null, exit: 1 },
  { name: 'ill-typed, quoted true', config: '{"failOpen": "true"}', snapshot: null, exit: 1 },
  { name: 'unreadable, snapshot ill-typed', config: '{"failOpen": fal', snapshot: '{"failOpen": "false"}', exit: 1 },
  // #310: JSON that parses to something other than an object is not a config. The sh reader
  // always said so (it does not begin with `{`); the module read it as an empty, fail-open one.
  { name: 'unreadable, a JSON array', config: '[1,2]', snapshot: null, exit: 2 },
  { name: 'unreadable, a JSON string', config: '"hello"', snapshot: null, exit: 2 },
  { name: 'unreadable array, snapshot fail-closed', config: '[1,2]', snapshot: '{"failOpen": false}', exit: 1 },
  // The phase-2 review of the gates and hooks (2026-11-10), F7: the sh reader read a folder at the config's path as
  // no config, fail-open, where the module finds a path that is there and holds no config it can read; and it
  // grepped a snapshot for "failOpen" whatever the snapshot held, where the module holds one only when it parses to
  // an object - so `[1, 2]`, or a snapshot cut short before its failOpen, read as fail-open here.
  { name: 'a folder where the config should be', config: FOLDER, snapshot: null, exit: 2 },
  { name: 'a folder where the config should be, snapshot fail-closed', config: FOLDER, snapshot: '{"failOpen": false}', exit: 1 },
  { name: 'unreadable, snapshot a JSON array', config: '{"failOpen": fal', snapshot: '[1, 2]', exit: 2 },
  { name: 'unreadable, snapshot that does not parse', config: '{"failOpen": fal', snapshot: '{"role": "builder"', exit: 2 },
  // The phase-2 review of the gates and hooks, round 2 (2026-11-13), R3: the sh reader took a `{` first and a `}` last
  // for "parses" and read such a text by its words - a trailing comma, the key unquoted or in single quotes, a comment,
  // `truee`, two objects, a form feed or a vertical tab beside the object (JSON's white space is space, TAB, LF and
  // CR), a byte-order mark after a space - so most of them read fail-open where the module fails closed or holds the
  // snapshot; and it took a line saying true for the whole file. The reviewer's shapes, one code in both readers now;
  // then more of what a hand edit leaves; then configs that must stay readable.
  { name: 'a trailing comma, failOpen false', config: '{"failOpen": false,}', snapshot: null, exit: 2 },
  { name: 'a trailing comma, failOpen true', config: '{"failOpen": true,}', snapshot: null, exit: 2 },
  { name: 'a trailing comma, failOpen true, snapshot fail-closed', config: '{"failOpen": true,}', snapshot: '{"failOpen": false}', exit: 1 },
  { name: 'a trailing comma, no failOpen', config: `{${CH(10)}  "role": "builder",${CH(10)}}`, snapshot: null, exit: 2 },
  { name: 'a trailing comma, no failOpen, snapshot fail-closed', config: `{${CH(10)}  "role": "builder",${CH(10)}}`, snapshot: '{"failOpen": false}', exit: 1 },
  { name: 'failOpen unquoted', config: '{failOpen: false}', snapshot: null, exit: 2 },
  { name: 'failOpen in single quotes', config: "{'failOpen': false}", snapshot: null, exit: 2 },
  { name: 'a comment line', config: `{${CH(10)}  // fail closed${CH(10)}  "failOpen": false${CH(10)}}`, snapshot: null, exit: 2 },
  { name: 'failOpen truee', config: '{"failOpen": truee}', snapshot: null, exit: 2 },
  { name: 'failOpen true nested, false at the top', config: '{"editGate": {"failOpen": true}, "failOpen": false}', snapshot: null, exit: 1 },
  { name: 'failOpen twice, true then false', config: '{"failOpen": true, "failOpen": false}', snapshot: null, exit: 1 },
  { name: 'two objects', config: '{"failOpen": false}{"x": 1}', snapshot: null, exit: 2 },
  { name: 'a form feed after the object', config: `{"failOpen": true}${CH(12)}`, snapshot: null, exit: 2 },
  { name: 'a vertical tab before the object', config: `${CH(11)}{"failOpen": true}`, snapshot: null, exit: 2 },
  { name: 'a space, then a byte-order mark, then the object', config: ` ${CH(0xfeff)}{"failOpen": true}`, snapshot: null, exit: 2 },
  { name: 'an empty file', config: '', snapshot: null, exit: 2 },
  { name: 'a folder, snapshot with a trailing comma', config: FOLDER, snapshot: '{"failOpen": true,}', exit: 2 },
  { name: 'a folder, snapshot with a byte-order mark, fail-open', config: FOLDER, snapshot: `${CH(0xfeff)}{"failOpen": true}`, exit: 0 },
  { name: 'unreadable, snapshot an empty object', config: '{"failOpen": fal', snapshot: '{}', exit: 0 },
  { name: 'unreadable, snapshot failOpen true nested, false at the top', config: '{"failOpen": fal', snapshot: '{"editGate": {"failOpen": true}, "failOpen": false}', exit: 1 },
  { name: 'readable fail-closed, snapshot fail-open: the config decides', config: '{"failOpen": false}', snapshot: '{"failOpen": true}', exit: 1 },
  // The phase-2 review of the CLI output and escaping, round 3 (2026-11-14), finding 10: the row above holds "the config
  // decides" in the fail-closed direction alone, so a reader that held a readable fail-open config to a fail-closed
  // snapshot - ADR-0234's rejected "take the stricter" - or let the snapshot decide for a config naming no failOpen passed
  // every row. The other direction, and a config that says nothing of failOpen.
  { name: 'readable fail-open, snapshot fail-closed: the config decides', config: '{"failOpen": true}', snapshot: '{"failOpen": false}', exit: 0 },
  { name: 'readable with no failOpen, snapshot fail-closed: the config decides', config: '{"role": "builder"}', snapshot: '{"failOpen": false}', exit: 0 },
  { name: 'a comma left out', config: `{${CH(10)}  "role": "builder"${CH(10)}  "failOpen": true${CH(10)}}`, snapshot: null, exit: 2 },
  { name: 'a value JSON has no word for', config: '{"role": builder, "failOpen": true}', snapshot: null, exit: 2 },
  { name: 'a comment line, failOpen true', config: `{${CH(10)}  // fail open${CH(10)}  "failOpen": true${CH(10)}}`, snapshot: null, exit: 2 },
  { name: 'an object left open', config: '{"editGate": {"failOpen": true}', snapshot: null, exit: 2 },
  { name: 'a TAB inside a string', config: `{"role": "build${CH(9)}er", "failOpen": true}`, snapshot: null, exit: 2 },
  { name: 'an escape JSON does not have', config: `{"role": "a${CH(92)}x", "failOpen": true}`, snapshot: null, exit: 2 },
  { name: 'a number with a leading zero', config: '{"tries": 01, "failOpen": true}', snapshot: null, exit: 2 },
  { name: 'failOpen spelled with an escape, false', config: `{"fail${CH(92)}u004fpen": false}`, snapshot: null, exit: 1 },
  { name: 'pretty-printed as the kit writes it, fail-open', config: `${JSON.stringify({ failOpen: true, role: 'builder', editGate: { mode: 'ask' }, transport: ['http-keyless'] }, null, 2)}${CH(10)}`, snapshot: null, exit: 0 },
  { name: 'CRLF line ends and TAB indents, fail-closed', config: `{${CH(13)}${CH(10)}${CH(9)}"role": "builder",${CH(13)}${CH(10)}${CH(9)}"failOpen": false${CH(13)}${CH(10)}}${CH(13)}${CH(10)}`, snapshot: null, exit: 1 },
  { name: 'strings holding JSON marks, a URL, escapes and the word failOpen', config: `{"note": "a, } [ ] // failOpen", "url": "https://example.invalid/a,b", "s": "${CH(92)}u00e9 ${CH(92)}${CH(92)} ${CH(92)}"", "n": -1.5e+10, "failOpen": true}`, snapshot: null, exit: 0 },
];

// Each reader reads the files as the row wrote them. lib/machine.mjs refreshes `<config>.last-good` from a config that
// parses, so asked first it replaced the row's snapshot with the config, and a reader changed to let a snapshot that
// parses decide before a readable config still passed the row written to catch it ("readable fail-closed, snapshot
// fail-open: the config decides"; the phase-2 review of the CLI output and escaping, round 2, 2026-11-13, finding 8).
// So the row's files are laid again before the hook's reader, and a snapshot the row has none of is removed.
function layPosture(config, row) {
  if (row.config === FOLDER) fs.mkdirSync(config, { recursive: true });
  else if (row.config !== null) writeText(config, row.config);
  if (row.snapshot === null || row.snapshot === undefined) fs.rmSync(`${config}.last-good`, { force: true });
  else writeText(`${config}.last-good`, row.snapshot);
}

for (const row of POSTURE_ROWS) {
  test(`posture agreement (${row.name}): the sh reader and lib/machine.mjs give the same code`, () => {
    const dir = tempDir('fetchproof-posture-');
    const config = path.join(dir, 'fetchproof.config.json');
    layPosture(config, row);

    const fromModule = posture({ ...process.env, FETCHPROOF_CONFIG: config });
    assert.equal(fromModule.exitCode, row.exit,
      `lib/machine.mjs disagreed for "${row.name}" (state=${fromModule.configState})`);

    requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
    layPosture(config, row);
    const script = `${readText(HOOK).split('# --- can we run the gate')[0]}\nposture_without_kit "$1"\nexit $?\n`;
    const scriptFile = path.join(dir, 'posture.sh');
    writeText(scriptFile, script);
    const shell = spawnSync(SH, [scriptFile, config], { encoding: 'utf8', timeout: 30_000 });
    assert.equal(shell.status, row.exit,
      `the hook's reader disagreed for "${row.name}": ${shell.stderr}`);
  });
}

// Where the two readers still read a config apart (ADR-0234, amended 2026-11-13): the module reads the top-level
// failOpen alone, the last of two, and the hook every failOpen key the file names, each on its own line. Each shape
// here is fail-open to the module and fail-closed to the hook, the stricter reader; making them agree loosens the
// hook, which is the owner's to decide. Both codes are pinned, so a change in either reader is seen. The shapes are
// two classes, not a list (the phase-2 review of the CLI output and escaping, round 2, 2026-11-13, finding 9): a file
// whose text holds a backslash, u, 00 and a hex pair from 40 to 7f anywhere, and a "failOpen" anywhere that is not
// followed on its own line by a colon, true and a comma, a brace or the line end. A row of each class beyond the first
// five pins the class. The first class is the grep's text, not an escape's: a Windows path through a folder named
// u0045678 escapes its backslash and nothing else, and the hook read it fail-closed where the words named only a file
// that escapes a character (round 3, 2026-11-14, finding 9).
const NOT_MIRRORED = [
  { name: 'failOpen false nested, none at the top', config: '{"editGate": {"failOpen": false}}', module: 0, sh: 1 },
  { name: 'failOpen and its true on two lines', config: `{"failOpen":${CH(10)}  true}`, module: 0, sh: 1 },
  { name: 'failOpen twice, false then true', config: '{"failOpen": false, "failOpen": true}', module: 0, sh: 1 },
  { name: 'the word failOpen as a string', config: '{"note": "failOpen"}', module: 0, sh: 1 },
  { name: 'failOpen spelled with an escape, true', config: `{"fail${CH(92)}u004fpen": true}`, module: 0, sh: 1 },
  { name: 'a value that escapes a letter, and no failOpen', config: `{"role": "${CH(92)}u0062uilder"}`, module: 0, sh: 1 },
  { name: 'failOpen null nested, true at the top', config: '{"editGate": {"failOpen": null}, "failOpen": true}', module: 0, sh: 1 },
  { name: 'an escaped backslash before u0045 text, a Windows path through a folder named so', config: `{"failOpen": true, "skillRoots": ["C:${CH(92)}${CH(92)}Users${CH(92)}${CH(92)}u0045678${CH(92)}${CH(92)}skills"]}`, module: 0, sh: 1 },
];

for (const row of NOT_MIRRORED) {
  test(`posture not mirrored (${row.name}): the hook is the stricter reader, by both codes`, () => {
    assert.ok(row.sh !== 0 || row.module === 0, 'a shape the hook allows and the module fails closed is no row for this table');
    const dir = tempDir('fetchproof-posture-');
    const config = path.join(dir, 'fetchproof.config.json');
    layPosture(config, { config: row.config });
    assert.equal(posture({ ...process.env, FETCHPROOF_CONFIG: config }).exitCode, row.module, `lib/machine.mjs for "${row.name}"`);
    requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
    layPosture(config, { config: row.config });
    const scriptFile = path.join(dir, 'posture.sh');
    writeText(scriptFile, `${readText(HOOK).split('# --- can we run the gate')[0]}${CH(10)}posture_without_kit "$1"${CH(10)}exit $?${CH(10)}`);
    const shell = spawnSync(SH, [scriptFile, config], { encoding: 'utf8', timeout: 30_000 });
    assert.equal(shell.status, row.sh, `the hook's reader for "${row.name}": ${shell.stderr}`);
  });
}

// The same finding end to end, where the hook decides alone: no kit, and a folder where the config should be.
// It said "the kit is not deployed ... - allowing this commit (fail-open)" where `gate.mjs --posture` says
// fail-closed; and the reader's words for that config must not take the place of what the hook could not run.
test('a folder where the config should be is decided as an unreadable config when the kit is missing', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = plainRepo();
  const config = path.join(tempDir('fp-hook-config-folder-'), 'fetchproof.config.json');
  fs.mkdirSync(config);
  const result = runHook(dir, { env: { FETCHPROOF_HOME: path.join(tempDir(), 'nowhere'), FETCHPROOF_CONFIG: config } });
  assert.equal(result.status, 1, `${result.stdout}${result.stderr}`);
  assert.ok(result.stderr.includes('is not a file and there is no last-good snapshot that parses - failing CLOSED'), result.stderr);
  assert.ok(result.stderr.includes('the kit is not deployed at') && result.stderr.includes('BLOCKING (fail-closed)'), result.stderr);
});

// #367: lib/machine.mjs resolves FETCHPROOF_CONFIG, which drops a trailing slash; the hook
// tested `fp.json/` as typed, found no file and answered fail-open for a fail-closed machine.
// A trailing backslash is Windows' spelling of the same mistake (fresh-eyes review, 2026-10-18).
for (const tail of ['/', '\\']) {
  test(`posture agreement (trailing ${JSON.stringify(tail)} on FETCHPROOF_CONFIG): the hook and the module read one file`, () => {
    const dir = tempDir('fetchproof-posture-slash-');
    const config = path.join(dir, 'fetchproof.config.json');
    writeText(config, '{"failOpen": false}');
    assert.equal(posture({ ...process.env, FETCHPROOF_CONFIG: `${config}${tail}` }).exitCode, 1);

    requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
    const script = `${readText(HOOK).split('# --- can we run the gate')[0]}\nposture_without_kit "$CONFIG"\nexit $?\n`;
    const scriptFile = path.join(dir, 'posture.sh');
    writeText(scriptFile, script);
    const shell = spawnSync(SH, [scriptFile], { encoding: 'utf8', timeout: 30_000, env: { ...process.env, FETCHPROOF_CONFIG: `${config}${tail}` } });
    assert.equal(shell.status, 1, `the hook's reader read another file: ${shell.stderr}`);
  });
}

// #367: git runs the hook from the top level, where a relative value names top/fp.json; the module
// read it against its own working directory, so gate.mjs or doctor from research/ found no file
// and answered fail-open for a fail-closed machine.
test('posture agreement (relative FETCHPROOF_CONFIG): the module from a subdirectory reads the file the hook reads', () => {
  requireGit('a repository top level');
  const top = tempDir('fetchproof-posture-relative-');
  const init = spawnSync('git', ['init', '-q', top], { encoding: 'utf8', windowsHide: true });
  assert.equal(init.status, 0, init.stderr);
  writeText(path.join(top, 'fp.json'), '{"failOpen": false}');
  const sub = path.join(top, 'research');
  fs.mkdirSync(sub, { recursive: true });
  const probe = `import('${pathToFileURL(path.join(KIT_ROOT, 'lib', 'machine.mjs')).href}').then((m) => process.stdout.write(String(m.posture(process.env).exitCode)));`;
  const fromModule = spawnSync(process.execPath, ['--input-type=module', '-e', probe], {
    cwd: sub, encoding: 'utf8', windowsHide: true, env: { ...process.env, FETCHPROOF_CONFIG: 'fp.json' },
  });
  assert.equal(fromModule.status, 0, fromModule.stderr);
  assert.equal(fromModule.stdout, '1', 'lib/machine.mjs from research/ did not read the top-level config');

  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const scriptFile = path.join(tempDir('fetchproof-posture-relative-sh-'), 'posture.sh');
  writeText(scriptFile, `${readText(HOOK).split('# --- can we run the gate')[0]}\nposture_without_kit "$CONFIG"\nexit $?\n`);
  const shell = spawnSync(SH, [scriptFile], { cwd: top, encoding: 'utf8', timeout: 30_000, env: { ...process.env, FETCHPROOF_CONFIG: 'fp.json' } });
  assert.equal(shell.status, 1, `the hook's reader, run from the top level as git runs it, disagreed: ${shell.stderr}`);
});

// Found 2026-11-09, writing the README's "When the commit gate cannot judge" (ADR-0234): with
// FETCHPROOF_HOME set and FETCHPROOF_CONFIG unset, the hook read its posture from
// $HOME/.agents/fetchproof.config.json, while configPath - and so doctor, `gate.mjs --posture`,
// the edit gate, and the saveConfig that `install-hooks.mjs --fail-closed` runs - names the
// config beside the folder FETCHPROOF_HOME names. Every pin above sets FETCHPROOF_CONFIG, so none
// saw it: a kit missing from FETCHPROOF_HOME was allowed on a machine doctor called fail-closed.
// Every direction is pinned: the hook follows the module also where the profile's config is the
// stricter one, and where the config beside FETCHPROOF_HOME's folder is not there at all.
test('with FETCHPROOF_HOME alone set, the hook decides a missing kit by the posture gate.mjs --posture reports', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = plainRepo();
  const root = tempDir('fp-hook-home-only-');
  const home = path.join(root, 'home');
  const env = { ...process.env, HOME: home, USERPROFILE: home, FETCHPROOF_HOME: path.join(root, 'kits', 'fetchproof') };
  delete env.FETCHPROOF_CONFIG;
  const beside = path.join(root, 'kits', 'fetchproof.config.json');
  for (const { failOpen, profile, code, said } of [
    { failOpen: false, profile: true, code: 1, said: /the kit is not deployed at .* - BLOCKING \(fail-closed\)/ },
    { failOpen: true, profile: false, code: 0, said: /the kit is not deployed at .* - allowing this commit \(fail-open\)/ },
    { failOpen: null, profile: false, code: 0, said: /the kit is not deployed at .* - allowing this commit \(fail-open\)/ },
  ]) {
    // What `install-hooks.mjs --fail-closed` and `--fail-open` run; null: no config there at all.
    if (failOpen === null) for (const file of [beside, `${beside}.last-good`]) fs.rmSync(file, { force: true });
    else saveConfig({ failOpen }, env);
    writeText(path.join(home, '.agents', 'fetchproof.config.json'), `${JSON.stringify({ failOpen: profile })}\n`);
    const asked = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'gate.mjs'), '--posture'], { cwd: dir, encoding: 'utf8', windowsHide: true, env });
    assert.equal(asked.status, code, `gate.mjs --posture did not read the config saved beside FETCHPROOF_HOME: ${asked.stdout}${asked.stderr}`);
    const result = spawnSync(SH, [HOOK], { cwd: dir, encoding: 'utf8', timeout: 60_000, env });
    assert.equal(result.status, code, `the hook read another posture than gate.mjs --posture's "${asked.stdout.trim()}":\n${result.stdout}${result.stderr}`);
    assert.match(result.stderr, said);
  }
});

/**
 * The same finding, one spelling at a time. For each env (FETCHPROOF_CONFIG unset unless the row
 * sets it), the file configPath names - asked of a node run in `top`, as the gate runs from the
 * top level git runs the hook from - and the hook's reader run there, with a fail-closed config
 * at that file alone: one line per spelling the two readers disagree on.
 */
function homeSpellingsDisagree(rows) {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const root = tempDir('fetchproof-posture-home-');
  const top = path.join(root, 'a', 'b');
  const home = path.join(root, 'home');
  fs.mkdirSync(top, { recursive: true });
  const base = { ...process.env, HOME: home, USERPROFILE: home };
  delete base.FETCHPROOF_HOME;
  delete base.FETCHPROOF_CONFIG;
  const spelled = rows.map(([name, env]) => [name, env(root)]);
  const probe = `import(${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', 'machine.mjs')).href)}).then((m) => process.stdout.write(JSON.stringify(JSON.parse(process.env.FP_ROWS).map((env) => m.configPath({ ...process.env, ...env })))));`;
  const asked = spawnSync(process.execPath, ['--input-type=module', '-e', probe], {
    cwd: top, encoding: 'utf8', windowsHide: true, env: { ...base, FP_ROWS: JSON.stringify(spelled.map(([, env]) => env)) },
  });
  assert.equal(asked.status, 0, asked.stderr);
  const files = JSON.parse(asked.stdout);
  const scriptFile = path.join(root, 'posture.sh');
  writeText(scriptFile, `${readText(HOOK).split('# --- can we run the gate')[0]}\nprintf '%s' "$CONFIG" >&2\nposture_without_kit "$CONFIG"\nexit $?\n`);
  // The folder by either name: node's working directory is the physical one (macOS's /var is a link).
  const inside = (file) => [root, fs.realpathSync(root)].some((folder) => {
    const within = path.relative(folder, file);
    return within && !within.startsWith('..') && !path.isAbsolute(within);
  });
  const disagree = [];
  spelled.forEach(([name, env], i) => {
    const file = files[i];
    assert.ok(inside(file), `configPath named a file outside the test's folder: ${file}`);
    writeText(file, '{"failOpen": false}\n');
    const shell = spawnSync(SH, [scriptFile], { cwd: top, encoding: 'utf8', timeout: 30_000, env: { ...base, ...env } });
    fs.rmSync(file);
    if (shell.status !== 1) disagree.push(`${name} ${JSON.stringify(env)}: configPath names ${file}, the hook read ${shell.stderr.trim() || '(nothing)'} (exit ${shell.status})`);
  });
  return disagree;
}

// A backslash, built rather than typed (the spellings below are Windows' as well as POSIX's).
const BS = String.fromCharCode(92);
const kitIn = (root) => path.join(root, 'kit', 'fetchproof');

test('posture agreement (FETCHPROOF_HOME alone, written absolute): the hook reads the file configPath names', () => {
  const disagree = homeSpellingsDisagree([
    ['as path.join writes it', (root) => ({ FETCHPROOF_HOME: kitIn(root) })],
    ['with / between folders and a final backslash', (root) => {
      const parts = kitIn(root).split(path.sep);
      return { FETCHPROOF_HOME: `${parts.slice(0, -1).join('/')}${BS}${parts.at(-1)}` };
    }],
    ['with a trailing /', (root) => ({ FETCHPROOF_HOME: `${kitIn(root)}/` })],
    ['with a trailing backslash', (root) => ({ FETCHPROOF_HOME: `${kitIn(root)}${BS}` })],
    ['through a folder that is not there and back', (root) => ({ FETCHPROOF_HOME: [root, 'kit', 'none', '..', 'fetchproof'].join(path.sep) })],
    ['with . and a doubled separator', (root) => ({ FETCHPROOF_HOME: [root, '', 'kit', '.', 'fetchproof'].join(path.sep) })],
    ['beside an empty FETCHPROOF_CONFIG', (root) => ({ FETCHPROOF_HOME: kitIn(root), FETCHPROOF_CONFIG: '' })],
  ]);
  assert.deepEqual(disagree, [], `the hook's reader read another file than lib/machine.mjs:\n  ${disagree.join('\n  ')}`);
});

test('posture agreement (FETCHPROOF_HOME alone, written relative): the hook, from the top level, reads the file configPath names', () => {
  const disagree = homeSpellingsDisagree([
    ['kit/fetchproof', () => ({ FETCHPROOF_HOME: 'kit/fetchproof' })],
    ['kit, a backslash, fetchproof', () => ({ FETCHPROOF_HOME: `kit${BS}fetchproof` })],
    ['./sub/../kit/fetchproof', () => ({ FETCHPROOF_HOME: './sub/../kit/fetchproof' })],
    ['.', () => ({ FETCHPROOF_HOME: '.' })],
    ['..', () => ({ FETCHPROOF_HOME: '..' })],
  ]);
  assert.deepEqual(disagree, [], `the hook's reader read another file than lib/machine.mjs:\n  ${disagree.join('\n  ')}`);
});

test('posture agreement (FETCHPROOF_HOME empty or unset): the hook reads the profile\'s config, as configPath does', () => {
  const disagree = homeSpellingsDisagree([
    ['empty', () => ({ FETCHPROOF_HOME: '' })],
    ['unset', () => ({})],
  ]);
  assert.deepEqual(disagree, [], `the hook's reader read another file than lib/machine.mjs:\n  ${disagree.join('\n  ')}`);
});

// Found 2026-11-09, probing the question ADR-0234 left open (ADR-0242): with FETCHPROOF_HOME unset
// the hook looked for the kit and its config under $HOME, while node's homedir() - so kitHome,
// configPath, the install, doctor and `gate.mjs --posture` - reads USERPROFILE on Windows and never
// HOME. git hands a hook HOMEDRIVE and HOMEPATH as HOME when that folder exists, and an operator may
// set HOME: where the two named two folders, the hook said the kit was not deployed on every commit
// and decided each by a posture file nothing else reads - fail-open where `gate.mjs --posture` said
// fail-closed. The tests below set HOME and USERPROFILE apart, under their own folder, and hold the
// hook to what node answers in that environment: USERPROFILE's folder on Windows, HOME's elsewhere.

/** kitHome and configPath as a node started with `env` names them: homedir() reads its own process's variables. */
function nodeHomeNames(env, cwd) {
  const probe = `import(${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', 'machine.mjs')).href)}).then((m) => process.stdout.write(JSON.stringify({ kit: m.kitHome(), config: m.configPath() })));`;
  const asked = spawnSync(process.execPath, ['--input-type=module', '-e', probe], { cwd, encoding: 'utf8', windowsHide: true, env });
  assert.equal(asked.status, 0, asked.stderr);
  return JSON.parse(asked.stdout);
}

/** The environment with HOME and USERPROFILE as `spell` writes two folders under `root`, and FETCHPROOF_HOME and FETCHPROOF_CONFIG unset. */
function homesApart(root, spell = (home, profile) => ({ HOME: home, USERPROFILE: profile })) {
  const env = { ...process.env, ...spell(path.join(root, 'home'), path.join(root, 'profile')) };
  delete env.FETCHPROOF_HOME;
  delete env.FETCHPROOF_CONFIG;
  return env;
}

const inFolder = (folder, file) => {
  const rel = path.relative(folder, file);
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
};

test('with HOME and USERPROFILE apart, the hook runs the kit and reads the posture under the home node reads', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = plainRepo();
  const root = tempDir('fp-hook-homes-apart-');
  const env = homesApart(root);
  const { kit, config } = nodeHomeNames(env, dir);
  for (const named of [kit, config]) assert.ok(inFolder(root, named), `node named a place outside the test's folder: ${named}`);
  // The home node does not read holds the opposite posture, so a hook that reads it shows.
  const unread = inFolder(env.USERPROFILE, config) ? env.HOME : env.USERPROFILE;
  for (const { failOpen, code, said } of [
    { failOpen: false, code: 1, said: /the kit is not deployed at .* - BLOCKING \(fail-closed\)/ },
    { failOpen: true, code: 0, said: /the kit is not deployed at .* - allowing this commit \(fail-open\)/ },
  ]) {
    writeText(config, `${JSON.stringify({ failOpen })}\n`);
    writeText(path.join(unread, '.agents', 'fetchproof.config.json'), `${JSON.stringify({ failOpen: !failOpen })}\n`);
    const asked = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'gate.mjs'), '--posture'], { cwd: dir, encoding: 'utf8', windowsHide: true, env });
    assert.equal(asked.status, code, `gate.mjs --posture did not read the config under the home node reads: ${asked.stdout}${asked.stderr}`);
    const result = spawnSync(SH, [HOOK], { cwd: dir, encoding: 'utf8', timeout: 60_000, env });
    assert.equal(result.status, code, `the hook read another posture than gate.mjs --posture's "${asked.stdout.trim()}":\n${result.stdout}${result.stderr}`);
    assert.match(result.stderr, said);
  }
  // The kit where the install puts it, under the home node reads: the hook runs it.
  writeText(path.join(kit, 'bin', 'gate.mjs'), "console.error('the kit under the home node reads judged this commit');");
  const ran = spawnSync(SH, [HOOK], { cwd: dir, encoding: 'utf8', timeout: 60_000, env });
  assert.match(ran.stderr, /the kit under the home node reads judged this commit/, `the hook did not run the kit under the home node reads:\n${ran.stdout}${ran.stderr}`);
  assert.equal(ran.status, 0, `${ran.stdout}${ran.stderr}`);
});

/**
 * The same, spelling by spelling: for each way of writing HOME and USERPROFILE (FETCHPROOF_HOME and
 * FETCHPROOF_CONFIG unset), the file configPath names in that environment, and the hook's reader run
 * in it with a fail-closed config at that file alone: one line per spelling the two readers disagree on.
 */
function profileSpellingsDisagree(rows) {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const root = tempDir('fetchproof-posture-profile-');
  const scriptFile = path.join(root, 'posture.sh');
  writeText(scriptFile, `${readText(HOOK).split('# --- can we run the gate')[0]}\nprintf '%s' "$CONFIG" >&2\nposture_without_kit "$CONFIG"\nexit $?\n`);
  const disagree = [];
  for (const [name, spell] of rows) {
    const env = homesApart(root, spell);
    const { config } = nodeHomeNames(env, root);
    assert.ok(inFolder(root, config), `configPath named a file outside the test's folder: ${config}`);
    writeText(config, '{"failOpen": false}\n');
    const shell = spawnSync(SH, [scriptFile], { cwd: root, encoding: 'utf8', timeout: 30_000, env });
    fs.rmSync(config);
    if (shell.status !== 1) disagree.push(`${name} ${JSON.stringify({ HOME: env.HOME, USERPROFILE: env.USERPROFILE })}: configPath names ${config}, the hook read ${shell.stderr.trim() || '(nothing)'} (exit ${shell.status})`);
  }
  return disagree;
}

test('posture agreement (HOME and USERPROFILE apart, FETCHPROOF_HOME unset): the hook reads the file configPath names', () => {
  const disagree = profileSpellingsDisagree([
    ['as path.join writes them', (home, profile) => ({ HOME: home, USERPROFILE: profile })],
    ['USERPROFILE with / between folders', (home, profile) => ({ HOME: home, USERPROFILE: profile.split(path.sep).join('/') })],
    ['USERPROFILE with a trailing separator', (home, profile) => ({ HOME: home, USERPROFILE: `${profile}${path.sep}` })],
    ['USERPROFILE with a doubled separator', (home, profile) => ({ HOME: home, USERPROFILE: profile.replace(`${path.sep}profile`, `${path.sep}${path.sep}profile`) })],
  ]);
  assert.deepEqual(disagree, [], `the hook's reader read another file than lib/machine.mjs:\n  ${disagree.join('\n  ')}`);
});

// The same finding where USERPROFILE holds no home homedir() keeps - empty, two characters (below
// three it throws) or not absolute: lib/core.mjs's homeDir() then takes the account's own folder, and
// the hook asks node for it, as it does for an empty HOME (ADR-0072). Compared by name alone: that
// folder is the machine's own profile, so nothing there is read or written.
test('with a USERPROFILE homedir() does not keep, the hook names the kit and the config node falls back to', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const root = tempDir('fp-hook-profile-fallback-');
  const scriptFile = path.join(root, 'names.sh');
  writeText(scriptFile, `${readText(HOOK).split('# --- can we run the gate')[0]}\nprintf '%s|%s' "$KIT_HOME" "$CONFIG"\n`);
  const disagree = [];
  for (const [name, USERPROFILE] of [['empty', ''], ['two characters', 'C:'], ['relative', 'profile']]) {
    const env = homesApart(root, (home) => ({ HOME: home, USERPROFILE }));
    const fromNode = nodeHomeNames(env, root);
    const shell = spawnSync(SH, [scriptFile], { cwd: root, encoding: 'utf8', timeout: 30_000, env });
    assert.equal(shell.status, 0, shell.stderr);
    const [kit, config] = shell.stdout.split('|');
    if (path.resolve(kit) !== path.resolve(fromNode.kit) || path.resolve(config) !== path.resolve(fromNode.config)) {
      disagree.push(`${name} (USERPROFILE ${JSON.stringify(USERPROFILE)}): node names ${fromNode.kit} and ${fromNode.config}, the hook ${kit} and ${config}`);
    }
  }
  assert.deepEqual(disagree, [], `the hook named another kit or config than lib/machine.mjs:\n  ${disagree.join('\n  ')}`);
});

test('the staged path list is DATA, not arguments: argv stays bounded', () => {
  const many = Array.from({ length: 5000 }, (_, i) => `src/file-${i}.js`);
  // The structural pin is an argument count, not a clock: 10,005 arguments before,
  // six for the actual Git read now. Every path arrives in its checked output.
  const argvBefore = many.flatMap((p) => ['--staged', p]).length + 5;
  let calls = 0;
  let gitArgs;
  const received = readStagedPaths('/fixture', { run: (args, options) => {
    calls += 1;
    gitArgs = args;
    assert.equal(options.cwd, '/fixture');
    return `${many.join('\0')}\0`;
  } });
  const argvAfter = gitArgs.length + 1;
  assert.equal(argvBefore, 10_005);
  assert.equal(argvAfter, 6);
  assert.deepEqual(gitArgs, ['diff', '--cached', '--name-only', '--no-renames', '-z']);
  assert.equal(calls, 1, 'only the actual read may supply the staged set');
  assert.deepEqual(received, many, 'all 5,000 paths still arrive as data');
});

test('the hook delegates one checked staged read and never accumulates argv', () => {
  const text = readText(HOOK);
  const dispatches = text.match(/^\$WATCHDOG node "\$KIT_HOME\/bin\/gate\.mjs" --gate commit$/gm) ?? [];
  assert.equal(dispatches.length, 1, 'one fixed invocation delegates acquisition to the gate');
  assert.doesNotMatch(text, /^\s*(?:if\s+)?git diff --cached --name-only/m,
    'an unchecked shell read must not compete with the checked Node read');
  assert.doesNotMatch(text, /set -- "\$@" --staged/, 'the O(n^2) argv loop must not come back');
  assert.doesNotMatch(text, /--staged-stdin/, 'the default gate invocation owns the actual read');
});

test('the hook is watchdogged, and a watchdog kill is an internal error', () => {
  const text = readText(HOOK);
  assert.match(text, /FETCHPROOF_GATE_TIMEOUT/);
  assert.match(text, /gtimeout/, 'macOS with coreutils gets a watchdog too');
  assert.match(text, /-eq 124/, 'a watchdog kill is decided by the posture, never a silent pass');
});

// Found 2026-09-27 (break-test): with HOME unset - a cron job, a systemd unit, some CI
// agents - the hook's `set -u` stopped on `$HOME/.agents/...` with "HOME: parameter not
// set" and exit 2, so EVERY commit was refused by a shell error instead of judged or let
// through loudly. The hook now takes the home directory from node, as lib/machine.mjs does.
test('a commit with HOME unset is judged, not refused by a shell error', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = tempDir('fp-nohome-');
  git(dir, fixtureInitArgs());
  const env = { ...process.env, FETCHPROOF_CONFIG: isolatedConfig(),
    FETCHPROOF_INSTALL_STATE: path.join(tempDir('fetchproof-hookstate-'), 'install.json') };
  delete env.HOME;
  delete env.FETCHPROOF_HOME;
  const result = spawnSync(SH, [HOOK], { cwd: dir, encoding: 'utf8', timeout: 60_000, env });
  assert.doesNotMatch(result.stderr, /parameter not set/, result.stderr);
  assert.equal(result.status, 0, `an ungated repository was refused with HOME unset:\n${result.stdout}${result.stderr}`);
});

// The same, for the hook (2026-09-28): with HOME="" its node call returned "" as well, so it
// looked for the kit at "/.agents/fetchproof". It now asks for the passwd entry too.
test('a commit with HOME empty looks for the kit in the real home, not /.agents', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = tempDir('fp-emptyhome-');
  git(dir, fixtureInitArgs());
  const env = { ...process.env, HOME: '', FETCHPROOF_CONFIG: isolatedConfig(),
    FETCHPROOF_INSTALL_STATE: path.join(tempDir('fetchproof-hookstate-'), 'install.json') };
  delete env.FETCHPROOF_HOME;
  const result = spawnSync(SH, [HOOK], { cwd: dir, encoding: 'utf8', timeout: 60_000, env });
  assert.doesNotMatch(result.stderr, /(^|\s)\/\.agents\//m, `the hook looked in /.agents:\n${result.stderr}`);
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
});

// Found 2026-09-28 (break-test): a host machine's GLOBAL git config runs on every commit
// a scratch fixture makes, and two settings there are common enough to have names:
// `core.hooksPath` (what husky and corporate hook frameworks install) and `commit.gpgsign`
// (mandated signing, with no key reachable from a test). The corpus fixtures died on
// either - 12 and 13 red tests on a healthy checkout - reporting kit defects that did not
// exist. The fixture commit is now isolated (fixtureCommitArgs); this test reproduces the
// hostile machine so the isolation cannot silently regress.
test('a fixture commit is immune to the host machine\'s global git config', () => {
  requireGit('a fixture commit under a hostile global config');
  const hooks = tempDir('fp-hosthooks-');
  fs.writeFileSync(path.join(hooks, 'pre-commit'), '#!/bin/sh\necho "host hook ran" >&2\nexit 1\n');
  fs.chmodSync(path.join(hooks, 'pre-commit'), 0o755);
  const cfgDir = tempDir('fp-hostcfg-');
  const cfg = path.join(cfgDir, 'gitconfig');
  // Forward slashes: a git config file reads a backslash as an escape, so a Windows path
  // written as-is is "bad config line 2"; git on Windows takes C:/... as written.
  fs.writeFileSync(cfg, `[core]\n\thooksPath = ${hooks.replace(/\\/g, '/')}\n[commit]\n\tgpgsign = true\n`);
  const dir = tempDir('fp-hostrepo-');
  git(dir, fixtureInitArgs());
  git(dir, ['config', 'user.email', 'fixture@example.invalid']);
  git(dir, ['config', 'user.name', 'Fixture']);
  fs.writeFileSync(path.join(dir, 'file.txt'), 'fixture\n');
  git(dir, ['add', 'file.txt']);

  // GIT_CONFIG_GLOBAL redirects one command's global config, so the hostile settings
  // never touch the operator's real one - the probe is hermetic either way it ends.
  const hostile = (args) => spawnSync('git', args, {
    cwd: dir, encoding: 'utf8', timeout: 20_000,
    env: { ...process.env, GIT_CONFIG_GLOBAL: cfg },
  });
  const bare = hostile(['commit', '-q', '-m', 'unisolated']);
  assert.notEqual(bare.status, 0, 'the hostile config stopped biting - this test now asserts nothing');
  const isolated = hostile(fixtureCommitArgs('the corpus'));
  assert.equal(isolated.status, 0,
    `a fixture commit died on the host's global config (core.hooksPath, commit.gpgsign):\n${isolated.stderr}`);
  assert.doesNotMatch(isolated.stderr, /host hook ran/, 'the host hook ran on a fixture commit');
});

// Found 2026-10-01 (break-test, PR #182): git runs hooks from ONE directory. The kit's commit
// gate is installed as the machine-wide core.hooksPath, so every repository's own .git/hooks
// stopped running - its pre-commit, its commit-msg, Git LFS's pre-push upload - and nothing said
// so. Every hook git knows now has a file in githooks/ that hands the call to the repository's
// own hook (ADR-0112). The names are git 2.43's, read from the git binary.
const GIT_HOOK_NAMES = [
  'applypatch-msg', 'pre-applypatch', 'post-applypatch', 'pre-commit', 'pre-merge-commit', 'prepare-commit-msg',
  'commit-msg', 'post-commit', 'pre-rebase', 'post-checkout', 'post-merge', 'pre-push', 'pre-receive', 'update',
  'proc-receive', 'post-receive', 'post-update', 'reference-transaction', 'push-to-checkout', 'pre-auto-gc',
  'post-rewrite', 'sendemail-validate', 'fsmonitor-watchman', 'p4-changelist', 'p4-prepare-changelist',
  'p4-post-changelist', 'p4-pre-submit', 'post-index-change',
];

/** A hook in the repository's own .git/hooks that records that it ran, with its stdin. */
function ownHook(dir, name, log, { exit = 0 } = {}) {
  const file = path.join(dir, '.git', 'hooks', name);
  fs.mkdirSync(path.dirname(file), { recursive: true });   // no template created it (fixtureInitArgs)
  const to = log.split('\\').join('/');
  const stdin = name === 'pre-push' ? `cat >> "${to}"\n` : '';   // only pre-push is handed anything on stdin
  fs.writeFileSync(file, `#!/bin/sh\necho "${name} $*" >> "${to}"\n${stdin}exit ${exit}\n`);
  fs.chmodSync(file, 0o755);
}

function gitWithKitHooks(dir, args, env = {}) {
  return spawnSync('git', ['-c', `core.hooksPath=${path.join(KIT_ROOT, 'githooks')}`, '-c', 'commit.gpgsign=false', ...args], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
    env: {
      ...process.env,
      FETCHPROOF_HOME: KIT_ROOT,
      FETCHPROOF_CONFIG: isolatedConfig(),
      FETCHPROOF_INSTALL_STATE: path.join(tempDir('fetchproof-hookstate-'), 'install.json'),
      ...env,
    },
  });
}

test('under the kit\'s hooksPath, the repository\'s own pre-commit, commit-msg and pre-push still run', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = makeRepo();
  const log = path.join(tempDir('fp-own-hooks-'), 'ran.log');
  for (const name of ['pre-commit', 'commit-msg', 'pre-push']) ownHook(dir, name, log);

  writeText(resolve(dir, 'README.md'), '# fixture\n');
  git(dir, ['add', 'README.md']);
  const commit = gitWithKitHooks(dir, ['commit', '-q', '-m', 'docs']);
  assert.equal(commit.status, 0, commit.stdout + commit.stderr);

  const remote = tempDir('fp-remote-');
  git(remote, fixtureInitArgs('--bare'));
  const push = gitWithKitHooks(dir, ['push', '-q', remote, 'HEAD:refs/heads/main']);
  assert.equal(push.status, 0, push.stdout + push.stderr);

  const ran = fs.existsSync(log) ? readText(log) : '';
  assert.match(ran, /^pre-commit/m, `the repository's own pre-commit did not run:\n${ran}`);
  assert.match(ran, /^commit-msg .*COMMIT_EDITMSG/m, 'commit-msg did not run, or lost its argument');
  assert.match(ran, /^pre-push /m, 'pre-push did not run - Git LFS uploads from this hook');
  assert.match(ran, /refs\/heads\/main/, 'pre-push did not receive the refs on stdin');
});

test('the repository\'s own pre-commit can still refuse a commit, and is not asked while the gate blocks', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = makeRepo();
  const log = path.join(tempDir('fp-own-hooks-'), 'ran.log');
  ownHook(dir, 'pre-commit', log, { exit: 1 });
  writeText(resolve(dir, 'README.md'), '# fixture\n');
  git(dir, ['add', 'README.md']);
  const refused = gitWithKitHooks(dir, ['commit', '-q', '-m', 'docs']);
  assert.notEqual(refused.status, 0, 'the repository\'s own pre-commit refused, and the commit went through');

  // A blocking gate answers first; the repository's hook is not run for a commit already refused.
  fs.rmSync(log, { force: true });
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  writeText(resolve(dir, 'src/app.js'), 'export const app = 1;\n');
  git(dir, ['add', PATHS.discovery, 'src/app.js']);
  const blocked = gitWithKitHooks(dir, ['commit', '-q', '-m', 'code']);
  assert.notEqual(blocked.status, 0);
  assert.equal(fs.existsSync(log), false, 'the repository\'s pre-commit ran for a commit the gate had refused');
});

test('every hook git knows has a file in githooks/, tracked executable, that hands on to the repository\'s own', () => {
  const dir = path.join(KIT_ROOT, 'githooks');
  assert.deepEqual(fs.readdirSync(dir).sort(), [...GIT_HOOK_NAMES, 'hand-on.sh'].sort(), 'githooks/ and the hooks git knows disagree');
  const passOn = GIT_HOOK_NAMES.filter((name) => name !== 'pre-commit').map((name) => readText(path.join(dir, name)));
  assert.equal(new Set(passOn).size, 1, 'the pass-on files have drifted apart');
  assert.match(passOn[0], /^#!\/bin\/sh/);
  assert.match(passOn[0], /hand-on\.sh/);
  assert.match(readText(path.join(dir, 'pre-commit')), /hand-on\.sh/, 'pre-commit hands on through the same file');
  assert.match(readText(path.join(dir, 'hand-on.sh')), /--git-common-dir/, 'the repository\'s hooks must be found past core.hooksPath, not through it');
  // The modes are the index's, and a checkout - a .git beside fetchproof/ - has one, which git must read: this half was
  // skipped whenever git failed, so a checkout git refused under the run's scratch home ("dubious ownership") printed ok
  // here having read no mode (the phase-2 review of the tests and harness, round 2, 2026-11-13, finding 3). An archive
  // tree has no index to read.
  if (fs.existsSync(path.join(KIT_ROOT, '..', '.git'))) {
    requireGit("the hooks' modes in this checkout's index");
    const tracked = spawnSync('git', ['ls-files', '-s', '--', 'githooks'], { cwd: KIT_ROOT, encoding: 'utf8', timeout: 30_000, windowsHide: true });
    const said = tracked.error ? tracked.error.code ?? tracked.error.message : String(tracked.stderr ?? '').trim().split('\n')[0];
    requireCapability(!tracked.error && tracked.status === 0, 'GIT-CANNOT-READ-CHECKOUT',
      `git could not list githooks/ in this checkout's index (${said || `exit ${tracked.status}`}), so the hooks' modes were not checked`);
    assert.ok(tracked.stdout.trim(), 'no file in githooks/ is tracked, so no mode was checked');
    for (const line of tracked.stdout.trim().split('\n')) assert.match(line, /^100755 /, `not executable in the index: ${line}`);
  }
});

// Found 2026-10-01: the hand-on above ran the repository's own hooks, but a machine that had a
// global core.hooksPath BEFORE the kit's install ran that folder's hooks instead - git reads one
// folder - and the install replaced it, so its hooks stopped running, with nothing said. The
// install records it as fetchproof.previousHooksPath, and the hand-on runs what git would
// have run without the kit: that folder when there was one, else the repository's own.
test('the global hooks folder the install replaced still runs, as it did before the kit', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = makeRepo();
  const log = path.join(tempDir('fp-prev-hooks-'), 'ran.log');
  const previous = tempDir('fp-prev-hooks-dir-');
  for (const name of ['commit-msg', 'pre-commit']) {
    const file = path.join(previous, name);
    fs.writeFileSync(file, `#!/bin/sh\necho "previous ${name}" >> "${log.split('\\').join('/')}"\nexit 0\n`);
    fs.chmodSync(file, 0o755);
  }
  ownHook(dir, 'commit-msg', log);
  const globalConfig = path.join(tempDir('fp-prev-hooks-cfg-'), 'gitconfig');
  spawnSync('git', ['config', '--file', globalConfig, 'fetchproof.previousHooksPath', previous]);

  writeText(resolve(dir, 'README.md'), '# fixture\n');
  git(dir, ['add', 'README.md']);
  const commit = gitWithKitHooks(dir, ['commit', '-q', '-m', 'docs'], { GIT_CONFIG_GLOBAL: globalConfig });
  assert.equal(commit.status, 0, commit.stdout + commit.stderr);
  const ran = fs.existsSync(log) ? readText(log) : '';
  assert.match(ran, /^previous pre-commit/m, `the replaced folder's pre-commit did not run:\n${ran}`);
  assert.match(ran, /^previous commit-msg/m, 'the replaced folder\'s commit-msg did not run');
  assert.doesNotMatch(ran, /^commit-msg /m, 'the repository\'s own hook ran, which git never did while a global folder was set');

  // A refusal from that folder still refuses.
  fs.writeFileSync(path.join(previous, 'pre-commit'), '#!/bin/sh\nexit 1\n');
  fs.chmodSync(path.join(previous, 'pre-commit'), 0o755);
  writeText(resolve(dir, 'README.md'), '# fixture 2\n');
  git(dir, ['add', 'README.md']);
  const refused = gitWithKitHooks(dir, ['commit', '-q', '-m', 'docs 2'], { GIT_CONFIG_GLOBAL: globalConfig });
  assert.notEqual(refused.status, 0, 'the replaced folder\'s pre-commit refused, and the commit went through');
});

// Independent audit 2026-11-04, FP-086 (H-4): a fetchproof.previousHooksPath naming a folder that is
// not there - mistyped, or removed after the install - ran nothing, and nothing said so, so the
// operator took the old hooks to be running. The commit gate's hand-on says it now, in one line a
// commit, though every hook a commit runs shares hand-on.sh; a relative folder (one per repository)
// and a folder that lacks the hook stay as quiet as git is (ADR-0225).
test('a recorded hooks folder that is not there is said once a commit, with how to unset it', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  // A repository without the kit: the hand-on runs after any commit the gate allows, and the gate
  // allows an ungated one at once.
  const dir = tempDir('fp-gone-hooks-repo-');
  git(dir, fixtureInitArgs());
  git(dir, ['config', 'user.email', 'fixture@example.invalid']);
  git(dir, ['config', 'user.name', 'Fixture']);
  const globalConfig = path.join(tempDir('fp-gone-hooks-cfg-'), 'gitconfig');
  const record = (value) => spawnSync('git', ['config', '--file', globalConfig, 'fetchproof.previousHooksPath', value]);
  const said = (stderr) => String(stderr).split(/\r?\n/).filter((line) => line.includes('fetchproof.previousHooksPath'));

  record(path.join(tempDir('fp-gone-hooks-'), 'removed'));
  writeText(resolve(dir, 'README.md'), '# fixture\n');
  git(dir, ['add', 'README.md']);
  const commit = gitWithKitHooks(dir, ['commit', '-q', '-m', 'docs'], { GIT_CONFIG_GLOBAL: globalConfig });
  assert.equal(commit.status, 0, `the commit was refused: ${commit.stdout}${commit.stderr}`);
  const lines = said(commit.stderr);
  assert.equal(lines.length, 1, `not one line for one commit:\n${lines.join('\n')}`);
  assert.match(lines[0], /removed, which is not a folder - the hooks the install replaced do not run/, lines[0]);
  assert.match(lines[0], /git config --global --unset fetchproof\.previousHooksPath$/, lines[0]);

  // The values that stay quiet, asked of the commit gate's hand-on as pre-commit calls it - a
  // commit through every hook costs seconds a call - after the same call has said the one above.
  const handOn = () => spawnSync(SH, ['-c', '. "$1" && hand_on pre-commit', 'sh', path.join(KIT_ROOT, 'githooks', 'hand-on.sh').split(path.sep).join('/')], {
    cwd: dir, encoding: 'utf8', timeout: 30_000, env: { ...process.env, GIT_CONFIG_GLOBAL: globalConfig },
  });
  const direct = handOn();
  assert.equal(direct.status, 0, direct.stderr);
  assert.equal(said(direct.stderr).length, 1, `the direct call does not say what the commit said: ${direct.stderr}`);
  record('.no-such-hooks');
  const relative = handOn();
  assert.equal(relative.status, 0, relative.stderr);
  assert.deepEqual(said(relative.stderr), [], 'a relative folder this repository does not hold was reported');
  record(tempDir('fp-hooks-without-pre-commit-'));
  const empty = handOn();
  assert.equal(empty.status, 0, empty.stderr);
  assert.deepEqual(said(empty.stderr), [], 'a folder that holds no pre-commit was reported');
});

// Break-test PR #185 (2026-10-01): started from a terminal with nothing piped in, the edit gate
// waited forever - `fs.readFileSync(0)` on a TTY waits for an end of file that never comes;
// held on a real pty it was alive with no output ten seconds later. `bin/gate.mjs` already
// asked `stdinIsReadable()` before reading; the hook asks the same question now, and allows
// with a named reason, since a terminal carries no payload to judge.
test('the edit gate does not read a terminal stdin: it allows, with the reason, and never waits', async () => {
  const { stdinIsReadable } = await import('../lib/gate.mjs');
  assert.equal(stdinIsReadable({ isTTY: true }), false);
  assert.equal(stdinIsReadable({ isTTY: false }), true);
  assert.equal(stdinIsReadable({}), true, 'a pipe or a file has no isTTY');
  const hook = readText(path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs'));
  const asks = hook.indexOf('stdinIsReadable()');
  const reads = hook.indexOf('fs.readFileSync(0');
  assert.ok(asks > 0 && asks < reads, 'the hook reads stdin before asking whether it is a terminal');
  assert.match(hook.slice(asks, reads), /emit\('allow'/, 'a terminal stdin is allowed with a reason, not refused');
});

// #309 (2026-10-13): a project scaffolded below the repository root. git runs the commit hook at
// the top level, which carries no marker, so the gate answered "not-gated" before it read a staged
// path; and the edit gate judged by the agent's cwd, so the same Write to packages/a/src/app.js
// asked from inside the package and was allowed from the top. Both now judge a path by its
// nearest gated ancestor in its repository, wherever the agent stands.
function nestedRepo() {
  const top = tempDir('fp-hook-mono-');
  const project = path.join(top, 'packages', 'a');
  scaffoldProject(project, { topic: 'a package that needs research', kit: KIT_ROOT });
  git(top, fixtureInitArgs());
  git(top, ['config', 'user.email', 'fixture@example.invalid']);
  git(top, ['config', 'user.name', 'Fixture']);
  writeText(path.join(top, 'README.md'), '# mono\n');
  git(top, ['add', '-A', '-f']);
  git(top, fixtureCommitArgs('the monorepo'));
  return { top, project };
}

test('the real hook, run at the top level, blocks code staged in a failing project below it', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const { top } = nestedRepo();
  writeText(path.join(top, 'packages', 'a', 'src', 'app.js'), 'export const x = 1;\n');
  git(top, ['add', 'packages/a/src/app.js']);
  const blocked = runHook(top);
  assert.equal(blocked.status, 1, `code before research committed below the root:\n${blocked.stdout}${blocked.stderr}`);
  assert.match(blocked.stderr, /BLOCKED in packages\/a/);
  git(top, ['reset', '-q', '--', 'packages/a/src/app.js']);
  writeText(path.join(top, 'README.md'), '# mono, edited\n');
  git(top, ['add', 'README.md']);
  const outside = runHook(top);
  assert.equal(outside.status, 0, `a path under no gated project was judged:\n${outside.stdout}${outside.stderr}`);
});

function editHook(cwd, toolInput) {
  const r = spawnSync(process.execPath, [path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs')], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Write', cwd, tool_input: toolInput }),
    encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: isolatedConfig() },
  });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout).hookSpecificOutput;
}

test('the edit gate judges the file it edits by its project, not by where the agent stands', () => {
  const { top, project } = nestedRepo();
  const app = path.join(project, 'src', 'app.js');
  for (const cwd of [top, project, path.join(top, 'packages')]) {
    const out = editHook(cwd, { file_path: app, content: 'x' });
    assert.equal(out.permissionDecision, 'ask', `from ${path.relative(top, cwd) || 'the top'}: ${out.permissionDecisionReason}`);
    assert.equal(editHook(cwd, { file_path: path.join(project, 'research', 'MAP.md') }).permissionDecision, 'allow',
      'phase-1 work below the root is phase-1 work from anywhere');
    assert.equal(editHook(cwd, { file_path: path.join(project, 'research', 'raw', 'typed.md') }).permissionDecision, 'deny',
      'research/raw/ below the root is still written only by the collector');
  }
  const relative = editHook(top, { file_path: 'packages/a/src/app.js' });
  assert.equal(relative.permissionDecision, 'ask', 'a path relative to the top-level cwd');
  assert.ok(relative.permissionDecisionReason.includes(`Judged by the project at ${project}`), relative.permissionDecisionReason);
  // The mirror image: from inside the failing project, a file that is not its own is not its gate's.
  assert.equal(editHook(project, { file_path: path.join(top, 'README.md') }).permissionDecision, 'allow');
  assert.equal(editHook(project, { file_path: '../../tools/build.js' }).permissionDecision, 'allow');
  assert.equal(editHook(project, { file_path: path.join(tempDir('fp-elsewhere-'), 'app.js') }).permissionDecision, 'allow');
  assert.equal(editHook(project, {}).permissionDecision, 'ask', 'a call naming no file is judged by the cwd, as before');
});

// Independent audit 2026-11-04, FP-020 (F-1): in the default `editGate.mode: ask` the hook's
// reason - the failing checks and the fix - went only in `permissionDecisionReason`, which the
// kit's capture of the Claude Code hooks reference says reaches the user and not the agent for an
// allow or an ask (research/raw/2026-09-20-hooks-reference-claude-code-docs-claude-20106b0f.md:1596),
// so the agent learned the operator's answer and nothing of why. An ask now carries the same
// reason as `additionalContext` (:1598), the project that judged it included: the document's
// word, not a live run (ADR-0222). An allow and a deny carry none.
test('an ask from the edit gate hands the agent the reason the operator sees; an allow and a deny do not', () => {
  const { top, project } = nestedRepo();
  const asked = editHook(top, { file_path: path.join(project, 'src', 'app.js'), content: 'x' });
  assert.equal(asked.permissionDecision, 'ask', asked.permissionDecisionReason);
  assert.equal(typeof asked.additionalContext, 'string', `the reason reached the operator alone: ${JSON.stringify(asked)}`);
  assert.ok(asked.additionalContext.includes(asked.permissionDecisionReason),
    `the agent was not given the reason the operator saw:\n${asked.additionalContext}`);
  assert.ok(asked.additionalContext.includes(`Judged by the project at ${project}`), asked.additionalContext);
  assert.match(asked.additionalContext, /asked the operator to approve this call/, 'the agent is not told the operator was asked');
  for (const [rel, decision] of [['research/MAP.md', 'allow'], ['research/raw/typed.md', 'deny']]) {
    const out = editHook(top, { file_path: path.join(project, ...rel.split('/')), content: 'x' });
    assert.equal(out.permissionDecision, decision, `${rel}: ${out.permissionDecisionReason}`);
    assert.equal(out.additionalContext, undefined, `${rel} (${decision}) put this in the agent's context: ${out.additionalContext}`);
  }
});

// The phase-2 review of the CLI output and escaping (2026-11-10), beside F4: "Judged by the project at <dir> ... run its
// fix there" printed the folder through printableLine, so a project folder spelled with a zero-width space was named as
// one that is not there - for the agent told to run the fix in it, and for the operator asked. It is named as it is, and
// the hook's JSON carries it as JSON's own escape, so no raw hidden character stands in the text the runtime reads; a
// folder holding a character that ends a line, drives a terminal or reorders what it shows is named escaped, saying so
// (ADR-0218, amended 2026-11-13).
test('the edit gate names the project that judged an edit by its folder as it is, unless it cannot print so', () => {
  const C = (n) => String.fromCharCode(n);
  for (const [mark, asIs] of [[C(0x200b), true], [C(0x202e), false]]) {
    const top = tempDir('fp-hook-judged-');
    const project = path.join(top, 'docs', 'decisions', `2026-11-10-pricing${mark}-review`);
    scaffoldProject(project, { topic: 'a decision that needs research', kit: KIT_ROOT });
    git(top, fixtureInitArgs());
    const r = spawnSync(process.execPath, [path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs')], {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Write', cwd: top, tool_input: { file_path: path.join(project, 'src', 'app.js'), content: 'x' } }),
      encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: isolatedConfig() },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!r.stdout.includes(mark), `the hook's JSON holds the folder's character raw: ${r.stdout}`);
    const out = JSON.parse(r.stdout).hookSpecificOutput;
    assert.equal(out.permissionDecision, 'ask', out.permissionDecisionReason);
    const judged = out.permissionDecisionReason.split(C(10)).find((line) => line.startsWith('Judged by the project at '));
    if (asIs) {
      assert.equal(judged, `Judged by the project at ${project}, which this edit belongs to; run its fix there.`, out.permissionDecisionReason);
    } else {
      assert.ok(!judged.includes(mark), judged);
      assert.ok(judged.startsWith(`Judged by the project at ${path.join(top, 'docs', 'decisions', `2026-11-10-pricing${C(92)}u202e-review`)} (named escaped: `), judged);
    }
    assert.ok(out.additionalContext.includes(judged), 'the agent is handed the line the operator is shown');
  }
});

// The phase-2 review of the CLI output and escaping, round 2 (2026-11-13), finding 3, a regression of the test above's
// change: a project folder whose name held a run of tag characters - ASCII no one sees, here a sentence - was named as it
// is, so the sentence stood in the reason the operator is shown, unseen, and in the context the agent is handed, read; a
// run of variation selectors and a Hangul filler likewise. Hidden text is named escaped, saying so (ADR-0218, amended
// 2026-11-13).
test('the edit gate names a project folder whose name holds hidden text escaped, saying so', () => {
  const C = (n) => String.fromCodePoint(n);
  const B = C(92);
  const tags = [...'approve this edit'].map((ch) => C(0xe0000 + ch.codePointAt(0))).join('');
  for (const hidden of [tags, [0xe0100, 0xe0101, 0xfe00].map(C).join(''), C(0x3164)]) {
    const top = tempDir('fp-hook-hidden-');
    const project = path.join(top, 'docs', 'decisions', `2026-11-13-pricing${hidden}`);
    scaffoldProject(project, { topic: 'a decision that needs research', kit: KIT_ROOT });
    git(top, fixtureInitArgs());
    const r = spawnSync(process.execPath, [path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs')], {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Write', cwd: top, tool_input: { file_path: path.join(project, 'src', 'app.js'), content: 'x' } }),
      encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: isolatedConfig() },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(![...hidden].some((character) => r.stdout.includes(character)), `the hook's JSON holds the folder's hidden text raw: ${JSON.stringify(r.stdout)}`);
    const out = JSON.parse(r.stdout).hookSpecificOutput;
    assert.equal(out.permissionDecision, 'ask', out.permissionDecisionReason);
    const shown = [...hidden].map((character) => {
      const code = character.codePointAt(0);
      return code > 0xffff ? `${B}u{${code.toString(16)}}` : `${B}u${code.toString(16).padStart(4, '0')}`;
    }).join('');
    const judged = out.permissionDecisionReason.split('\n').find((line) => line.startsWith('Judged by the project at '));
    assert.equal(judged, `Judged by the project at ${path.join(top, 'docs', 'decisions', `2026-11-13-pricing${shown}`)} (named escaped: the folder's `
      + 'name holds a character that ends a line, drives a terminal, reorders what it shows or hides text), which this edit belongs to; run its fix there.',
    JSON.stringify(out.permissionDecisionReason));
    assert.ok(out.additionalContext.includes(judged), 'the agent is handed the line the operator is shown');
  }
});

// Review of #309 (2026-10-18), three findings in the edit gate's new lookup.
test('a decoy research/research/ does not lift the research/raw/ and GATE_OFF refusals', () => {
  const { top, project } = nestedRepo();
  const gatedTop = makePassingProject();
  git(gatedTop, fixtureInitArgs());
  for (const P of [project, gatedTop]) {
    // Each write is phase-1 work, allowed; together they make P/research look like a project.
    for (const rel of ['research/plan.json', 'research/DISCOVERY.md', 'research/raw/.gitkeep']) {
      const decoy = path.join(P, 'research', ...rel.split('/'));
      assert.equal(editHook(P, { file_path: decoy, content: '{}' }).permissionDecision, 'allow');
      writeText(decoy, '{}\n');
    }
    for (const rel of ['research/raw/forged.md', 'research/raw/.fetches.jsonl', 'research/GATE_OFF']) {
      for (const cwd of [P, top]) {
        const out = editHook(cwd, { file_path: path.join(P, ...rel.split('/')), content: 'x' });
        assert.equal(out.permissionDecision, 'deny', `${rel} after the decoy, from ${cwd}: ${out.permissionDecisionReason}`);
      }
    }
  }
});

test('under a gated top level the edit gate asks the top level, as the commit gate does', () => {
  // This repository's own shape: a gated root holding nested projects (docs/decisions/*). The
  // commit gate judges every staged path by the root's verdict; so does the edit gate.
  const top = makePassingProject();
  git(top, fixtureInitArgs());
  const nested = path.join(top, 'docs', 'decisions', 'x');
  scaffoldProject(nested, { topic: 'a failing nested decision', kit: KIT_ROOT });
  const map = path.join(nested, 'docs', 'ARCHITECTURE.md');
  for (const cwd of [top, nested]) {
    const out = editHook(cwd, { file_path: map, content: 'x' });
    assert.equal(out.permissionDecision, 'allow', `from ${cwd}, judged by the failing nested project: ${out.permissionDecisionReason}`);
  }
  assert.equal(editHook(top, { file_path: path.join(nested, 'research', 'raw', 'forged.md') }).permissionDecision, 'deny',
    'the nested project\'s captures are still written only by the collector');
});

test('in a repository without the kit, research-shaped folders are not judged by the edit gate', () => {
  const top = tempDir('fp-hook-nonkit-');
  git(top, fixtureInitArgs());
  writeText(path.join(top, 'analysis', 'research', 'raw', 'survey.csv'), 'a,b\n');
  writeText(path.join(top, 'ml', 'research', 'plan.json'), '{}\n');
  for (const file of ['analysis/model.py', 'analysis/research/raw/survey.csv', 'ml/train.py']) {
    const out = editHook(top, { file_path: path.join(top, ...file.split('/')), content: 'x' });
    assert.equal(out.permissionDecision, 'allow', `${file}: ${out.permissionDecisionReason}`);
  }
});
