// It actually blocks.
//
// A gate that only satisfies its unit test is the self-deception this design exists to
// prevent, so these tests run the real `githooks/pre-commit` in a real temp repository
// with a real staged file, and assert the process exit status.

import { spawnSync, execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { test, describe, assert, makePassingProject, corrupt, tempDir, fs, path, KIT_ROOT, requireCapability, requireGit, requireSymlink, fixtureCommitArgs, fixtureInitArgs, editGateAnswer } from './harness.mjs';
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

function runHook(dir, { env = {}, hook = HOOK } = {}) {
  return spawnSync(SH, [hook].flat(), {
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
  // So is one met while it looks for the projects below a gated top level, which is a project found (ADR-0182, amended 2026-12-25).
  const looking = brokenKit({ 'gate.mjs': (real) => `export * from ${real};\nexport function stagedProjects() { throw new RangeError('a defect while finding projects'); }\n` });
  const found = spawnSync(process.execPath, [path.join(looking, 'bin', 'gate.mjs'), '--gate', 'commit', '--json'], {
    cwd: dir, encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: isolatedConfig({ failOpen: true }) },
  });
  assert.equal(found.status, 1, `exit ${found.status} is handed to the posture:\n${found.stdout}${found.stderr}`);
  assert.match(JSON.parse(found.stdout).reason, /the gate failed while it judged this project \(RangeError: a defect while finding projects\)/);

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

// The phase-2 review of the CLI output and escaping, round 4, 2026-11-15, finding 7: where the hook decides alone - the
// kit not deployed, node missing, the watchdog fired - its line said "Run: node $KIT_HOME/bin/doctor.mjs" bare, so a kit
// home holding a space (a Windows profile folder named `Ann Lee`) split the path, and pasted into bash, PowerShell or
// cmd.exe node found no module. The path is in double quotes where it holds white space, as the kit's own commands name
// it, and bare otherwise (ADR-0218, amended 2026-11-15). Round 5 (2026-11-26, finding 6): that line named
// <KIT_HOME>/bin/doctor.mjs where the same line says the kit is not deployed there, so the one command it printed found
// no module. Where KIT_HOME holds no doctor, the line names the doctor of the kit the hook belongs to, which git runs it
// from (<kit>/githooks), and with none there either it names none and says to deploy the kit (ADR-0218, amended
// 2026-11-27). Each kit here is the hook alone, copied, beside a stand-in doctor. White space was the one thing looked for: under
// `O'Brien` the line opened a string in sh and PowerShell (Fable's review, 2026-12-24, F-85; ADR-0050, amended).
test('where the hook decides alone, its Run line names a doctor that is there, in double quotes where some shell would not take its path bare', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = plainRepo();
  const absent = path.join(tempDir(), 'absent.json');
  const own = (folder, { doctor = true } = {}) => {
    fs.mkdirSync(path.join(folder, 'githooks'), { recursive: true });
    fs.copyFileSync(HOOK, path.join(folder, 'githooks', 'pre-commit'));
    if (doctor) {
      fs.mkdirSync(path.join(folder, 'bin'), { recursive: true });
      writeText(path.join(folder, 'bin', 'doctor.mjs'), `// a stand-in for the kit's doctor${CH(10)}`);
    }
    return path.join(folder, 'githooks', 'pre-commit');
  };
  for (const name of ['Ann Lee', "O'Brien", 'annlee']) {
    const kit = path.join(tempDir('fp-hook-own-'), name, 'kit');
    const hook = own(kit);
    const home = path.join(tempDir('fp-hook-home-'), name, 'kit');
    // Named through the environment: Git for Windows' sh takes the apostrophe of an argument node gives it for a quote.
    const open = runHook(dir, { hook: ['-c', 'exec sh "$FP_HOOK"'], env: { FP_HOOK: hook, FETCHPROOF_HOME: home, FETCHPROOF_CONFIG: absent } });
    assert.equal(open.status, 0, `${open.stdout}${open.stderr}`);
    assert.ok(open.stderr.includes('the kit is not deployed at'), open.stderr);
    assert.ok(!open.stderr.includes(`${home.split(path.sep).join('/')}/bin/doctor.mjs`), `the Run line names the doctor of the kit that is not deployed:${CH(10)}${open.stderr}`);
    const doctor = `${kit.split(path.sep).join('/')}/bin/doctor.mjs`;
    const named = /[^A-Za-z0-9_./:-]/.test(doctor) ? `"${doctor}"` : doctor;
    assert.ok(open.stderr.includes(`allowing this commit (fail-open). Run: node ${named} (the kit this hook belongs to)${CH(10)}`), open.stderr);
    if (name !== 'annlee') assert.ok(named.startsWith('"'), `a doctor path holding ${name} was named bare`);
  }
  const none = runHook(dir, { hook: own(path.join(tempDir('fp-hook-bare-'), 'kit'), { doctor: false }), env: { FETCHPROOF_HOME: path.join(tempDir(), 'kit'), FETCHPROOF_CONFIG: absent } });
  assert.equal(none.status, 0, `${none.stdout}${none.stderr}`);
  assert.ok(!none.stderr.includes('Run: node'), none.stderr);
  assert.ok(none.stderr.includes('No doctor node can run is beside this hook or at '), none.stderr);
});

// The same review, findings 6 and 7: the fix for a hook git cannot execute named its path bare, so a kit home holding a
// space split it. It is in double quotes there (ADR-0218, amended 2026-11-15). The platform is set to linux in a child,
// where the mode bits are read, so every host runs it.
test('a hook git cannot execute gets a chmod naming its path in double quotes where some shell would not take it bare', () => {
  const files = ['Ann Lee', "O'Brien", 'annlee'].map((name) => path.join(tempDir('fp-hook-mode-'), name, 'pre-commit'));
  for (const file of files) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeText(file, `#!/bin/sh${CH(10)}`);
    fs.chmodSync(file, 0o644);
  }
  const script = `
    Object.defineProperty(process, 'platform', { value: 'linux' });
    const { hookExecutability } = await import(${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', 'scaffold.mjs')).href)});
    process.stdout.write(JSON.stringify(process.argv.slice(1).map((file) => hookExecutability(file))));
  `;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script, ...files], { encoding: 'utf8', timeout: 60_000, windowsHide: true });
  let states = null;
  try { states = JSON.parse(child.stdout); } catch { /* the child answered nothing: its status and stderr say why */ }
  assert.ok(Array.isArray(states), `exit ${child.status}: ${child.stderr}`);
  files.forEach((file, at) => {
    assert.equal(states[at].reason, 'not-executable', JSON.stringify(states[at]));
    assert.equal(states[at].fix, /[^A-Za-z0-9_./:-]/.test(file) ? `chmod +x "${file}"` : `chmod +x ${file}`, JSON.stringify(states[at]));
  });
  assert.ok(states[0].fix.includes('"') && states[1].fix.includes('"'), 'a path holding a space or an apostrophe was named bare');
});

// The phase-2 review of the gates and hooks, round 3 (2026-11-15), finding 9: a node on PATH that cannot start - a version
// manager's shim with no version set (asdf exits 126), a NODE_OPTIONS this node refuses (exit 9) - stopped before the
// gate ran, and the hook passed its exit on: every commit in every repository on the machine refused, a fail-open one's
// too, against ADR-0214's "fail-open covers a gate that cannot start". node is asked first, under the watchdog,
// whether it runs, and one that does not goes to the posture. A node that dies while it judges a gated project is a block
// still (the first test above): nothing is asked after the gate (ADR-0214, amended 2026-11-15).
test('a node on PATH that cannot start is decided by the posture: allowed with a line when fail-open, blocked when fail-closed', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = plainRepo();
  const absent = path.join(tempDir(), 'absent.json');
  const refused = { NODE_OPTIONS: '--fetchproof-no-such-option' };
  const open = runHook(dir, { env: { ...refused, FETCHPROOF_CONFIG: absent } });
  assert.equal(open.status, 0, `a node that cannot start blocked a repository that does not use the kit:${CH(10)}${open.stdout}${open.stderr}`);
  assert.ok(open.stderr.includes('node is on PATH and could not run here (exit ') && open.stderr.includes('allowing this commit (fail-open)'), open.stderr);
  const closed = runHook(dir, { env: { ...refused, FETCHPROOF_CONFIG: isolatedConfig({ failOpen: false }) } });
  assert.equal(closed.status, 1, `${closed.stdout}${closed.stderr}`);
  assert.ok(closed.stderr.includes('could not run here') && closed.stderr.includes('BLOCKING (fail-closed)'), closed.stderr);
  // A version manager's shim first on PATH, with no version set. PATH is set once, whatever its case on Windows.
  const bin = tempDir('fp-hook-shim-');
  writeText(path.join(bin, 'node'), `#!/bin/sh${CH(10)}echo "No version is set for command node" >&2${CH(10)}exit 126${CH(10)}`);
  fs.chmodSync(path.join(bin, 'node'), 0o755);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'PATH'));
  Object.assign(env, {
    PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}`, FETCHPROOF_HOME: KIT_ROOT, FETCHPROOF_CONFIG: absent,
    FETCHPROOF_INSTALL_STATE: path.join(tempDir('fetchproof-hookstate-'), 'install.json'),
  });
  const shimmed = spawnSync(SH, [HOOK], { cwd: dir, encoding: 'utf8', timeout: 60_000, env });
  assert.equal(shimmed.status, 0, `${shimmed.stdout}${shimmed.stderr}`);
  assert.ok(shimmed.stderr.includes('node is on PATH and could not run here (exit 126)'), shimmed.stderr);
});

// The phase-2 review of the collection, 2026-12-26, F1: git runs a hook from the top level of the repository, and by a PATH entry
// that is no full path the hook's `node`, `sed` or `dirname` was a file committed there: it ran at every commit, and the gate it
// stood in for judged nothing. The hook looks in the folders PATH names in full (ADR-0309), and the repository's own hook, which
// may rely on such an entry, is given PATH as it was.
test('the hooks start nothing that stands in the repository, whatever PATH names besides full folders, and hand PATH on as git gave it', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = makeRepo();
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  writeText(resolve(dir, 'src/app.js'), 'export const app = 1;\n');
  git(dir, ['add', PATHS.discovery, 'src/app.js']);
  const log = path.join(tempDir('fp-hook-own-path-'), 'ran.log').split('\\').join('/');
  const planted = ['node', 'git', 'sed', 'dirname', 'uname', 'timeout', 'gtimeout', 'tail', 'tr'];
  for (const at of [dir, path.join(dir, 'tools')]) {
    for (const name of planted) {
      writeText(path.join(at, name), `#!/bin/sh\necho "planted ${name}" >> "${log}"\n`);
      fs.chmodSync(path.join(at, name), 0o755);
    }
  }
  const own = path.join(dir, '.git', 'hooks', 'post-merge');
  writeText(own, `#!/bin/sh\nprintf '%s' "$PATH" > "${log}.path"\n`);
  fs.chmodSync(own, 0o755);
  const slashes = (file) => file.split(path.sep).join('/');
  // From inside sh, whose PATH a `:` divides on every system, as git hands a hook the PATH it was given.
  const loose = '.::tools';
  const under = (name) => spawnSync(SH, ['-c', 'PATH="$1:$PATH"; export PATH; exec "$2"', 'sh', loose, `${slashes(path.join(KIT_ROOT, 'githooks'))}/${name}`], {
    cwd: dir, encoding: 'utf8', timeout: 60_000,
    env: { ...process.env, FETCHPROOF_HOME: KIT_ROOT, FETCHPROOF_CONFIG: isolatedConfig(), FETCHPROOF_INSTALL_STATE: path.join(tempDir('fetchproof-hookstate-'), 'install.json') },
  });
  for (const name of ['pre-commit', 'post-merge']) {
    const hook = under(name);
    assert.equal(fs.existsSync(log) ? readText(log) : '', '', hook.stderr);
    assert.equal(hook.status, name === 'pre-commit' ? 1 : 0, `${name}: ${hook.stdout}${hook.stderr}`);
    if (name === 'pre-commit') assert.ok(hook.stderr.includes('research gate: BLOCKED'), `the gate did not judge: ${hook.stderr}`);
  }
  assert.ok(readText(`${log}.path`).startsWith(`${loose}:`), `the repository's own hook was given another PATH: ${readText(`${log}.path`).slice(0, 80)}`);
});

// The phase-2 review of the gates and hooks, round 4 (2026-11-15), finding 12: the probe ran node with `-e`, code given as
// text, which a NODE_OPTIONS of --input-type governs, and node refuses that option for a file: under
// --input-type=commonjs the probe passed and the gate's own start exited 1, a block on every commit in every repository on
// the machine, a fail-open one's too; under --input-type=module the probe's require was not there, and the hook said node
// did not find bin/gate.mjs. node is asked to start bin/gate.mjs as a file as well now (`--check`), and a node that
// cannot is a gate that cannot start, decided by the posture (ADR-0214, amended 2026-11-26).
test('a NODE_OPTIONS node refuses for a file is a gate that cannot start, decided by the posture, not a block of every commit', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = plainRepo();
  const absent = path.join(tempDir(), 'absent.json');
  for (const type of ['commonjs', 'module']) {
    const options = { NODE_OPTIONS: `--input-type=${type}` };
    const open = runHook(dir, { env: { ...options, FETCHPROOF_CONFIG: absent } });
    assert.equal(open.status, 0, `--input-type=${type} blocked a repository that does not use the kit:${CH(10)}${open.stdout}${open.stderr}`);
    assert.ok(open.stderr.includes('node runs here and could not start bin/gate.mjs as the gate is started (exit ')
      && open.stderr.includes('allowing this commit (fail-open)'), open.stderr);
    assert.ok(!open.stderr.includes('does not find bin/gate.mjs'), `the hook named a link that is not there: ${open.stderr}`);
    const closed = runHook(dir, { env: { ...options, FETCHPROOF_CONFIG: isolatedConfig({ failOpen: false }) } });
    assert.equal(closed.status, 1, `${closed.stdout}${closed.stderr}`);
    assert.ok(closed.stderr.includes('could not start bin/gate.mjs') && closed.stderr.includes('BLOCKING (fail-closed)'), closed.stderr);
  }
});

// The same finding's kit half, and finding 6's: in a Windows sh a kit folder that is a link the MSYS or Cygwin runtime
// made is one this shell follows and node does not - the hook found bin/gate.mjs, node did not, and node's exit 1 blocked
// every commit. node is asked whether it finds the gate where this shell does, and a kit it does not find goes to the
// posture. Elsewhere such a link is one node follows, and the gate runs through it.
test('a kit folder that is a link node does not follow is decided by the posture, not by node\'s exit 1', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = plainRepo();
  const kit = path.join(tempDir('fp-hook-kit-link-'), 'fetchproof');
  if (!windowsSh()) {
    fs.symlinkSync(KIT_ROOT, kit, 'dir');
    const through = runHook(dir, { env: { FETCHPROOF_HOME: kit } });
    assert.equal(through.status, 0, `${through.stdout}${through.stderr}`);
    assert.ok(!through.stderr.includes('does not find bin/gate.mjs') && !through.stderr.includes('not deployed'), through.stderr);
    return;
  }
  const made = spawnSync(SH, ['-c', 'ln -s "$1" "$2"', 'sh', KIT_ROOT, kit], { encoding: 'utf8', env: { ...process.env, MSYS: 'winsymlinks:sys' } });
  assert.equal(made.status, 0, made.stderr);
  const open = runHook(dir, { env: { FETCHPROOF_HOME: kit, FETCHPROOF_CONFIG: path.join(tempDir(), 'absent.json') } });
  assert.equal(open.status, 0, `a kit link node does not follow blocked a repository that does not use the kit:${CH(10)}${open.stdout}${open.stderr}`);
  assert.ok(open.stderr.includes('node does not find bin/gate.mjs at') && open.stderr.includes('allowing this commit (fail-open)'), open.stderr);
  // Nor its doctor there (the phase-2 review of the CLI output and escaping, round 5, 2026-11-26, finding 6): the Run line
  // names the doctor of the kit the hook belongs to, KIT_ROOT here, not the one behind the link.
  const doctor = `${KIT_ROOT.split(path.sep).join('/')}/bin/doctor.mjs`;
  assert.ok(!open.stderr.includes(`${kit.split(path.sep).join('/')}/bin/doctor.mjs`), open.stderr);
  assert.ok(open.stderr.includes(`Run: node ${/[^A-Za-z0-9_./:-]/.test(doctor) ? `"${doctor}"` : doctor} (the kit this hook belongs to)`), open.stderr);
  const closed = runHook(dir, { env: { FETCHPROOF_HOME: kit, FETCHPROOF_CONFIG: isolatedConfig({ failOpen: false }) } });
  assert.equal(closed.status, 1, `${closed.stdout}${closed.stderr}`);
  assert.ok(closed.stderr.includes('BLOCKING (fail-closed)'), closed.stderr);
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
  // The phase-2 review of the gates and hooks, round 3 (2026-11-15), finding 4, a regression of round 2's escape grep: a
  // Windows path through a profile folder whose name begins u004 to u007 and a hex digit, its backslashes doubled as JSON
  // writes them, escapes a backslash and no letter, and the hook read it fail-closed where the module read it fail-open.
  // Each escaped backslash is taken out before the grep now, as JSON reads them: the reviewer's two configs, and the one
  // NOT_MIRRORED had pinned apart.
  { name: 'an escaped backslash before u0071 text, a Windows path, fail-open', config: `{"failOpen": true, "browserPath": "C:${CH(92)}${CH(92)}Users${CH(92)}${CH(92)}u0071234${CH(92)}${CH(92)}chrome.exe"}`, snapshot: null, exit: 0 },
  { name: 'an escaped backslash before u0045 text, a Windows path, no failOpen', config: `{"skillRoots": ["C:${CH(92)}${CH(92)}Users${CH(92)}${CH(92)}u0045678${CH(92)}${CH(92)}skills"]}`, snapshot: null, exit: 0 },
  { name: 'an escaped backslash before u0045 text, a Windows path through a folder named so, fail-open', config: `{"failOpen": true, "skillRoots": ["C:${CH(92)}${CH(92)}Users${CH(92)}${CH(92)}u0045678${CH(92)}${CH(92)}skills"]}`, snapshot: null, exit: 0 },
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
// that escapes a character from U+0040 to U+007F anywhere - a backslash no backslash escapes, then u, 00 and a hex pair
// from 40 to 7f - and a "failOpen" anywhere that is not followed on its own line by a colon, true and a comma, a brace
// or the line end. A row of each class beyond the first five pins the class. The first class had been the grep's text,
// not an escape's: a Windows path through a folder named u0045678 escapes its backslash and nothing else, and the hook
// read it fail-closed (round 3 of that review, 2026-11-14, finding 9, and a regression the phase-2 review of the gates
// and hooks, round 3, 2026-11-15, finding 4 found); it reads as the module reads it now, a row of POSTURE_ROWS. What the
// two read apart in the file's place - a link, a name a folder lists and does not show - is pinned below these rows.
const NOT_MIRRORED = [
  { name: 'failOpen false nested, none at the top', config: '{"editGate": {"failOpen": false}}', module: 0, sh: 1 },
  { name: 'failOpen and its true on two lines', config: `{"failOpen":${CH(10)}  true}`, module: 0, sh: 1 },
  { name: 'failOpen twice, false then true', config: '{"failOpen": false, "failOpen": true}', module: 0, sh: 1 },
  { name: 'the word failOpen as a string', config: '{"note": "failOpen"}', module: 0, sh: 1 },
  { name: 'failOpen spelled with an escape, true', config: `{"fail${CH(92)}u004fpen": true}`, module: 0, sh: 1 },
  { name: 'a value that escapes a letter, and no failOpen', config: `{"role": "${CH(92)}u0062uilder"}`, module: 0, sh: 1 },
  { name: 'failOpen null nested, true at the top', config: '{"editGate": {"failOpen": null}, "failOpen": true}', module: 0, sh: 1 },
  // An escaped backslash and then the escape of a letter: the backslash that ends an odd run of them escapes, and the hook
  // reads the file fail-closed whatever it says of failOpen (round 3, 2026-11-15, finding 4).
  { name: 'an escaped backslash, then an escaped letter', config: `{"failOpen": true, "note": "a${CH(92)}${CH(92)}${CH(92)}u0041"}`, module: 0, sh: 1 },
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

// The hook's posture reader alone, as the rows above run it: the hook's text before "can we run the gate", then the reader.
// `standIns`, a folder of programs, is put first on PATH by the script itself: `Git\bin\sh.exe`, the sh found where Git's
// `cmd` folder alone is on PATH, puts Git's own folders before the PATH it is given.
function postureScript(dir) {
  const file = path.join(dir, 'posture.sh');
  writeText(file, `[ -z "$2" ] || PATH="$(cd "$2" && pwd):$PATH"${CH(10)}${readText(HOOK).split('# --- can we run the gate')[0]}${CH(10)}posture_without_kit "$1"${CH(10)}exit $?${CH(10)}`);
  return (config, standIns = '') => spawnSync(SH, [file, config, standIns], { encoding: 'utf8', timeout: 30_000, env: process.env });
}
/** Whether SH is a Windows sh - Git for Windows, MSYS2, Cygwin - as the hook asks it: `uname -s` says *_NT*. */
const windowsSh = () => SH !== null && String(spawnSync(SH, ['-c', 'uname -s'], { encoding: 'utf8' }).stdout).includes('_NT');

// The phase-2 review of the gates and hooks, round 3 (2026-11-15), finding 8: a config behind a folder this user may not
// search is there and cannot be read, and both readers had read it as absent, the fail-open default. lib/core.mjs's
// presence tells EACCES and EPERM from ENOENT and ENOTDIR, and the hook asks the nearest folder of the path it sees
// whether this user may search and list it (ADR-0234, amended 2026-11-15).
test('posture agreement (a config behind a folder this user may not search): unreadable to both readers, not absent', () => {
  const dir = tempDir('fetchproof-posture-unsearchable-');
  const folder = path.join(dir, 'locked');
  const config = path.join(folder, 'fetchproof.config.json');
  writeText(config, '{"failOpen": true}');
  // The module, with access(2)'s refusal stood in for: what it is told behind a folder of mode 0, on any host.
  const realAccess = fs.accessSync;
  for (const code of ['EACCES', 'EPERM']) {
    fs.accessSync = function refused(p, ...rest) {
      if (path.resolve(String(p)) === path.resolve(config)) throw Object.assign(new Error(`${code}: refused, access '${p}'`), { code });
      return realAccess.call(this, p, ...rest);
    };
    let read;
    try { read = posture({ ...process.env, FETCHPROOF_CONFIG: config }); } finally { fs.accessSync = realAccess; }
    assert.equal(read.exitCode, 2, `${code}: lib/machine.mjs read a config it could not look at as ${read.configState}`);
  }
  // Both readers behind a real folder of mode 0, where this host refuses this user there (not on Windows, nor as root).
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const shell = postureScript(dir);
  fs.chmodSync(folder, 0o000);
  try {
    let refusedHere = false;
    try { fs.accessSync(config); } catch (error) { refusedHere = error.code === 'EACCES' || error.code === 'EPERM'; }
    const fromHook = shell(config);
    const fromModule = posture({ ...process.env, FETCHPROOF_CONFIG: config }).exitCode;
    assert.equal(fromHook.status, fromModule, `the two readers disagree behind a folder of mode 0: ${fromHook.stderr}`);
    if (refusedHere) {
      assert.equal(fromModule, 2, 'a config this user may not look at read as absent');
      assert.ok(fromHook.stderr.includes('is a folder this user may not search'), fromHook.stderr);
    }
  } finally {
    fs.chmodSync(folder, 0o755);
  }
});

// The same finding, a name its folder lists and the hook cannot see: a link at the config's name that names nothing, or
// that loops. The hook reads both as there and not to be seen, unreadable; lib/machine.mjs reads the second as
// unreadable (ELOOP), and the first, on POSIX, as absent - access(2) follows the link to nothing. A link that names
// nothing is pinned apart there, the hook the stricter reader (ADR-0234, amended 2026-11-15), and so is a folder this
// user may search and not list, which the module reads through to a name that is not there and the hook cannot list.
test('posture not mirrored (a name its folder lists and the hook cannot see): the hook is the stricter reader, by both codes', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = tempDir('fetchproof-posture-unseen-');
  const shell = postureScript(dir);
  // A folder this user may search and not list, holding no config: the module reads it as absent.
  const unlisted = path.join(dir, 'unlisted');
  fs.mkdirSync(unlisted);
  const none = path.join(unlisted, 'fetchproof.config.json');
  fs.chmodSync(unlisted, 0o311);
  try {
    let listRefused = false;
    try { fs.readdirSync(unlisted); } catch (error) { listRefused = error.code === 'EACCES' || error.code === 'EPERM'; }
    assert.equal(shell(none).status, listRefused ? 2 : 0, `the hook's reader for a folder ${listRefused ? 'it may not list' : 'it lists'}`);
    assert.equal(posture({ ...process.env, FETCHPROOF_CONFIG: none }).exitCode, 0, 'lib/machine.mjs for a folder it may search');
  } finally {
    fs.chmodSync(unlisted, 0o755);
  }
  // A link to nothing at the config's name.
  const dangling = path.join(dir, 'dangling', 'fetchproof.config.json');
  fs.mkdirSync(path.dirname(dangling));
  requireSymlink(path.join(dir, 'dangling', 'nowhere.json'), dangling, 'a config that is a link to nothing');
  const unseen = shell(dangling);
  assert.equal(unseen.status, 2, `the hook's reader for a link to nothing: ${unseen.stderr}`);
  assert.ok(unseen.stderr.includes('its folder lists it, and it is not to be seen'), unseen.stderr);
  // access(2) follows it to ENOENT on POSIX, absent; on Windows access answers for the link itself, and the module reads
  // no file there, unreadable - the two agree there.
  assert.equal(posture({ ...process.env, FETCHPROOF_CONFIG: dangling }).exitCode, process.platform === 'win32' ? 2 : 0, 'lib/machine.mjs for a link to nothing');
  // Two links that name each other: unreadable to both.
  const loop = path.join(dir, 'loop');
  fs.mkdirSync(loop);
  const looped = path.join(loop, 'fetchproof.config.json');
  requireSymlink(path.join(loop, 'other.json'), looped, 'a config that is a link in a loop');
  fs.symlinkSync(looped, path.join(loop, 'other.json'), 'file');
  assert.equal(shell(looped).status, 2, 'the hook\'s reader for a link in a loop');
  assert.equal(posture({ ...process.env, FETCHPROOF_CONFIG: looped }).exitCode, 2, 'lib/machine.mjs for a link in a loop');
});

// The phase-2 review of the gates and hooks, round 3 (2026-11-15), finding 6: in a Windows sh the hook followed the links
// the MSYS and Cygwin runtimes make - a `sys` link, a `.lnk` shortcut - which node reads as a file holding the link, or as
// no file, so a link to a fail-open config read fail-open here where lib/machine.mjs failed closed. In a Windows sh a
// snapshot that is a link is not held, and a config that is a link is read through first - a fail-closed file it names is
// fail-closed - and is otherwise unreadable to the hook, held to a snapshot that is a file (ADR-0234, amended 2026-11-15
// and 2026-11-26; the test below, and the README test of round 5, 2026-11-27, finding 8); where node reads such a name
// through - a link Windows makes - or reads no file there - a `.lnk` - the hook is the stricter reader, pinned by both
// codes. Elsewhere a link is one both follow. The hook is asked before the module, which writes a snapshot of a config it
// reads.
test('posture agreement (a config or a snapshot that is a link): no link reads looser in the hook than in lib/machine.mjs', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = tempDir('fetchproof-posture-links-');
  const shell = postureScript(dir);
  const CONFIG = 'fetchproof.config.json';
  const both = (at) => {
    const sh = shell(path.join(at, CONFIG)).status;
    return { module: posture({ ...process.env, FETCHPROOF_CONFIG: path.join(at, CONFIG) }).exitCode, sh };
  };
  const folder = (name) => {
    const at = path.join(dir, name);
    fs.mkdirSync(at);
    writeText(path.join(at, 'open.json'), '{"failOpen": true}');
    return at;
  };
  if (!windowsSh()) {
    const at = folder('posix');
    writeText(path.join(at, 'closed.json'), '{"failOpen": false}');
    fs.symlinkSync('closed.json', path.join(at, CONFIG));
    assert.deepEqual(both(at), { module: 1, sh: 1 }, 'a link both readers follow');
    return;
  }
  // ln -s as the MSYS runtime makes it, by MSYS=winsymlinks:<kind>, inside the test's own folder.
  const link = (kind, at, target, name) => {
    const made = spawnSync(SH, ['-c', 'ln -s "$1" "$2"', 'sh', target, name], { cwd: at, encoding: 'utf8', env: { ...process.env, MSYS: `winsymlinks:${kind}` } });
    assert.equal(made.status, 0, `ln -s (${kind}): ${made.stderr}`);
  };
  let at = folder('sys');
  link('sys', at, 'open.json', CONFIG);
  assert.deepEqual(both(at), { module: 2, sh: 2 }, 'a config that is a sys link to a fail-open file, and no snapshot');
  at = folder('sys-snapshot');
  link('sys', at, 'open.json', CONFIG);
  writeText(path.join(at, `${CONFIG}.last-good`), '{"failOpen": false}');
  assert.deepEqual(both(at), { module: 1, sh: 1 }, 'a config that is a sys link, and a snapshot that is a file');
  at = folder('snapshot-sys');
  writeText(path.join(at, CONFIG), '{"failOpen": fal');
  link('sys', at, 'open.json', `${CONFIG}.last-good`);
  assert.deepEqual(both(at), { module: 2, sh: 2 }, 'a config cut short, and a snapshot that is a sys link to a fail-open file');
  // Not mirrored, the hook the stricter reader.
  at = folder('lnk');
  link('lnk', at, 'open.json', CONFIG);
  assert.deepEqual(both(at), { module: 0, sh: 2 }, 'a config that is a .lnk shortcut: no file to node, a link to this shell');
  at = folder('native');
  requireSymlink('open.json', path.join(at, CONFIG), 'a config that is a link Windows makes');
  assert.deepEqual(both(at), { module: 0, sh: 2 }, 'a config that is a link Windows makes, and no snapshot');
  // The module refreshes the snapshot from a config it reads, and the hook holds that.
  assert.deepEqual(both(at), { module: 0, sh: 0 }, 'a config that is a link Windows makes, beside the snapshot the module wrote');
});

// The phase-2 review of the gates and hooks, round 4 (2026-11-15), finding 1, a regression of round 3's reading of a link:
// in a Windows sh a config that is a link Windows makes was held to the snapshot beside it, which lib/machine.mjs wrote
// while the file the link names said fail-open; that file edited to fail-closed since read fail-open here, where the
// module reads it through the link and fails closed. What the link names is read first now, and a fail-closed config
// there is fail-closed; one that says fail-open holds the snapshot, which is then never looser than the module
// (ADR-0234, amended 2026-11-26). Elsewhere both readers follow the link. The hook is asked before the module, which
// rewrites the snapshot from a config it reads.
test('posture agreement (a config that is a link, edited since its snapshot): a fail-closed file it names is fail-closed to both', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = tempDir('fetchproof-posture-link-edited-');
  const shell = postureScript(dir);
  const config = path.join(dir, 'fetchproof.config.json');
  const named = path.join(dir, 'named.json');
  writeText(named, '{"failOpen": false}');
  requireSymlink('named.json', config, 'a config that is a link Windows makes');
  writeText(`${config}.last-good`, '{"failOpen": true}');
  const fromHook = shell(config);
  assert.equal(fromHook.status, 1, `the hook held a fail-open snapshot over the fail-closed file the link names: ${fromHook.stderr}`);
  assert.equal(posture({ ...process.env, FETCHPROOF_CONFIG: config }).exitCode, 1, 'lib/machine.mjs reads the file the link names');
  // The other way round, a fail-open file and a fail-closed snapshot: in a Windows sh the hook holds the snapshot, the
  // stricter reader there (not mirrored); elsewhere both read the file.
  writeText(named, '{"failOpen": true}');
  writeText(`${config}.last-good`, '{"failOpen": false}');
  assert.equal(shell(config).status, windowsSh() ? 1 : 0, 'the hook for a link to a fail-open file beside a fail-closed snapshot');
  assert.equal(posture({ ...process.env, FETCHPROOF_CONFIG: config }).exitCode, 0, 'lib/machine.mjs for a link to a fail-open file');
});

// The same review, finding 2: in a Windows sh the hook went through a folder that is a link the MSYS or Cygwin runtime
// made - Cygwin's WSL-style reparse point, which this shell follows - to a fail-open config node cannot look at (EACCES),
// and read it fail-open where lib/machine.mjs failed closed. A config and its snapshot are read there only when a Windows
// program opens them, as node is one: git, which runs the hook, is asked (ADR-0234, amended 2026-11-26). Both refusals
// are stood in for, as each reader meets them behind such a folder: EACCES from access(2) and the reads for the module,
// a git that opens nothing for the hook. A sh that is no Windows sh asks nothing of git, and reads the file. Round 5
// (2026-11-27), finding 7: the hook then named such a link as the cause of whatever git refused, where there was no link -
// a file this user may not read, one another program holds - and said no snapshot parsed beside one that did (finding 4).
// The stand-in git was put on the PATH the sh is given, which Git's `bin\sh.exe` puts after Git's own folders: started from
// PowerShell the hook asked the real git, and the suite was red (the phase-2 review of the tests and harness, round 7,
// 2026-12-23, finding 3).
test('posture agreement (a config a Windows program cannot open): unreadable to both readers in a Windows sh', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = tempDir('fetchproof-posture-unopened-');
  const shell = postureScript(dir);
  const behind = path.join(dir, 'behind');
  const config = path.join(behind, 'fetchproof.config.json');
  writeText(config, '{"failOpen": true}');
  writeText(`${config}.last-good`, '{"failOpen": true}');
  const bin = tempDir('fp-hook-git-');
  writeText(path.join(bin, 'git'), `#!/bin/sh${CH(10)}exit 128${CH(10)}`);
  fs.chmodSync(path.join(bin, 'git'), 0o755);
  const fromHook = shell(config, bin);
  if (!windowsSh()) {
    assert.equal(fromHook.status, 0, `a sh that is no Windows sh asked git: ${fromHook.stderr}`);
    return;
  }
  assert.equal(fromHook.status, 2, `the hook read a config a Windows program cannot open: ${fromHook.stderr}`);
  assert.ok(fromHook.stderr.includes('cannot be opened by a Windows program'), fromHook.stderr);
  // No cause that is not known: the stand-in refuses with no link anywhere, and the snapshot beside it parses (round 5,
  // 2026-11-27, findings 7 and 4).
  assert.ok(!fromHook.stderr.includes('reaches it through a link'), `the hook named a link as the cause, and there is none: ${fromHook.stderr}`);
  assert.ok(fromHook.stderr.includes('its last-good snapshot cannot be opened by a Windows program') && !fromHook.stderr.includes('no last-good snapshot that parses'),
    `the hook said no snapshot parses beside a config, and one does: ${fromHook.stderr}`);
  const real = { accessSync: fs.accessSync, readFileSync: fs.readFileSync };
  const inside = (p) => path.resolve(String(p)).toLowerCase().startsWith(`${path.resolve(behind).toLowerCase()}${path.sep}`);
  for (const call of Object.keys(real)) {
    fs[call] = function refused(p, ...rest) {
      if (inside(p)) throw Object.assign(new Error(`EACCES: permission denied, ${call} '${p}'`), { code: 'EACCES' });
      return real[call].call(this, p, ...rest);
    };
  }
  let fromModule;
  try { fromModule = posture({ ...process.env, FETCHPROOF_CONFIG: config }).exitCode; } finally { Object.assign(fs, real); }
  assert.equal(fromModule, 2, 'lib/machine.mjs read a config it could not look at');
  // Not mirrored, the hook the stricter, and the real git asked: behind a folder that is a `sys` link node reads a file and
  // finds no config (absent), and git does not enter it.
  const target = path.join(dir, 'real');
  writeText(path.join(target, 'fetchproof.config.json'), '{"failOpen": true}');
  const made = spawnSync(SH, ['-c', 'ln -s "$1" "$2"', 'sh', 'real', 'sysdir'], { cwd: dir, encoding: 'utf8', env: { ...process.env, MSYS: 'winsymlinks:sys' } });
  assert.equal(made.status, 0, `ln -s (sys): ${made.stderr}`);
  const behindSys = path.join(dir, 'sysdir', 'fetchproof.config.json');
  const sysHook = shell(behindSys);
  assert.equal(sysHook.status, 2, `the hook read a config behind a sys link folder: ${sysHook.stderr}`);
  assert.equal(posture({ ...process.env, FETCHPROOF_CONFIG: behindSys }).exitCode, 0, 'lib/machine.mjs for a config behind a sys link folder');
});

// The same review, finding 3: a config on a network share that is not there - a share renamed, a server that cannot be
// reached - is unreadable to lib/machine.mjs (libuv gives UNKNOWN, not ENOENT), and the hook walked up past the share to
// a folder it could list and read it as absent, the fail-open default. The walk stops at the share, //server/share, and a
// share that is not to be seen is unreadable (ADR-0234, amended 2026-11-26). A UNC path is Windows': elsewhere two slashes
// at the start are the root, so such a path names no share, and each reader reads the file it names or finds none. This
// test and six more asked which platform the host is as a capability, and reported UNSUP on the other one, which CI never
// waives, so no leg of it could pass (the phase-2 review of the tests and harness, round 6, 2026-12-23, finding 1): each
// asserts on both now.
test('posture agreement (a config on a network share that is not there): unreadable to both readers, not absent', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = tempDir('fetchproof-posture-share-');
  const share = `//localhost/fetchproof-no-such-share-${process.pid}`;
  const config = `${share}/agents/fetchproof.config.json`;
  const fromHook = postureScript(dir)(config);
  if (!windowsSh()) {
    assert.equal(fromHook.status, 0, `the hook read a path below the root as a share that cannot be reached: ${fromHook.stderr}`);
    assert.equal(posture({ ...process.env, FETCHPROOF_CONFIG: config }).exitCode, 0, 'lib/machine.mjs for a path below the root that names nothing');
    writeText(path.join(dir, 'fetchproof.config.json'), '{"failOpen": false}');
    const twoSlashes = `/${dir}/fetchproof.config.json`;
    assert.equal(postureScript(dir)(twoSlashes).status, 1, 'the hook did not read a fail-closed config named by two slashes at the start');
    assert.equal(posture({ ...process.env, FETCHPROOF_CONFIG: twoSlashes }).exitCode, 1, 'lib/machine.mjs for the same config');
    return;
  }
  let seen = 'there';
  try { fs.statSync(share); } catch (error) { seen = error.code ?? error.message; }
  requireCapability(seen !== 'there' && seen !== 'ENOENT', 'SHARE-NOT-UNREADABLE',
    `this host reads a share that is not there as ${seen}, so there is no unreadable share to check`);
  assert.equal(fromHook.status, 2, `the hook read a config on a share that is not there as ${fromHook.status === 0 ? 'absent' : fromHook.status}: ${fromHook.stderr}`);
  assert.ok(fromHook.stderr.includes(`the share ${share} cannot be reached`), fromHook.stderr);
  assert.equal(posture({ ...process.env, FETCHPROOF_CONFIG: config }).exitCode, 2, `lib/machine.mjs for a share it reads as ${seen}`);
});

/** The drive letters the Windows sh's runtime lists in its mount table, /proc/mounts. */
const mountedLetters = () => [...String(spawnSync(SH, ['-c', 'cat /proc/mounts'], { encoding: 'utf8' }).stdout).matchAll(/^([A-Za-z]): /gm)]
  .map((m) => m[1].toUpperCase());
/** What node's stat(2) says of a drive's root: 'there', or the code it fails with. */
const driveRoot = (letter) => { try { fs.statSync(`${letter}:/`); return 'there'; } catch (error) { return error.code ?? error.message; } };

// The phase-2 review of the gates and hooks, round 5 (2026-11-27), finding 3, a gap round 4's share stop left: a drive
// letter Windows has and cannot reach - a removable drive with no medium, a mapped drive whose server is gone - is
// unreadable to lib/machine.mjs (libuv gives UNKNOWN, not ENOENT), and the hook's walk reached the drive's root, which has
// no folder above it to list, and read the config there as absent, the fail-open default. The walk stops at a drive root
// the runtime's mount table lists and the shell does not see (ADR-0234, amended 2026-11-27). On any Windows sh: a mount
// table standing in for /proc/mounts lists a letter this host lacks, which the hook then reads as a drive that cannot be
// reached; and the real table, which does not list it, leaves it absent to both readers, as node reads it (ENOENT). Where
// the host has a drive it cannot reach, that one is asked too, and is unreadable to both. Elsewhere a letter and a colon
// name a folder below the working one, whatever a table lists (the phase-2 review of the tests and harness, round 6,
// 2026-12-23, finding 1: this and the test of a real drive, which this one holds now, were UNSUP there).
test('the hook\'s reader stops at the root of a drive the mount table lists and the shell does not see', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const listed = mountedLetters();
  const lacking = [...'QRSTUVWXYZJKLMNOP'].find((letter) => !listed.includes(letter) && driveRoot(letter) === 'ENOENT');
  requireCapability(lacking, 'NO-FREE-DRIVE-LETTER', 'every letter this test tries names a drive on this host');
  const dir = tempDir('fetchproof-posture-drive-');
  const config = `${lacking}:/agents/fetchproof.config.json`;
  const parts = readText(HOOK).split('# --- can we run the gate')[0].split(' /proc/mounts 2>/dev/null');
  assert.equal(parts.length, 2, 'the hook\'s reader does not read the letters Windows has from /proc/mounts, once, so it cannot stop at a drive root');
  const table = path.join(dir, 'mounts');
  writeText(table, `${lacking}: /${lacking.toLowerCase()} unknown binary,noacl,posix=0,user,noumount,auto 1 1${CH(10)}`);
  const standIn = path.join(dir, 'posture-stand-in.sh');
  writeText(standIn, `${parts.join(` "${table.split(CH(92)).join('/')}" 2>/dev/null`)}${CH(10)}posture_without_kit "$1"${CH(10)}exit $?${CH(10)}`);
  const stopped = spawnSync(SH, [standIn, config], { cwd: dir, encoding: 'utf8', timeout: 30_000 });
  if (!windowsSh()) {
    assert.equal(stopped.status, 0, `the hook read a folder below the working one as a drive that cannot be reached: ${stopped.stderr}`);
    writeText(path.join(dir, config), '{"failOpen": false}');
    assert.equal(spawnSync(SH, [standIn, config], { cwd: dir, encoding: 'utf8', timeout: 30_000 }).status, 1, 'the hook did not read the fail-closed config in that folder');
    assert.equal(posture({ ...process.env, FETCHPROOF_CONFIG: path.join(dir, config) }).exitCode, 1, 'lib/machine.mjs for the same config');
    return;
  }
  assert.equal(stopped.status, 2, `the hook read a config on a drive the table lists and it cannot see as ${stopped.status}: ${stopped.stderr}`);
  assert.ok(stopped.stderr.includes(`the drive ${lacking}: cannot be reached`), stopped.stderr);
  assert.equal(postureScript(dir)(config).status, 0, 'the hook read a config on a drive letter Windows does not have as unreadable');
  assert.equal(posture({ ...process.env, FETCHPROOF_CONFIG: config }).exitCode, 0, 'lib/machine.mjs for a drive letter Windows does not have');
  // A drive this host has and cannot reach, where it has one: a removable drive with no medium, a mapped drive whose server is gone.
  const unreachable = listed.find((letter) => !['there', 'ENOENT'].includes(driveRoot(letter)));
  if (unreachable) {
    const there = `${unreachable}:/agents/fetchproof.config.json`;
    const fromHook = postureScript(dir)(there);
    assert.equal(fromHook.status, 2, `the hook read a config on a drive it cannot reach as ${fromHook.status === 0 ? 'absent' : fromHook.status}: ${fromHook.stderr}`);
    assert.ok(fromHook.stderr.includes(`the drive ${unreachable}: cannot be reached`), fromHook.stderr);
    assert.equal(posture({ ...process.env, FETCHPROOF_CONFIG: there }).exitCode, 2, `lib/machine.mjs for a drive node reads as ${driveRoot(unreachable)}`);
  }
});

// The phase-2 review of the gates and hooks, round 5 (2026-11-27), finding 4, a regression of round 4's `windows_reads`:
// git refused what node reads - a config path of 260 characters or more (core.longpaths at its default), a folder it
// cannot enter, and one below a repository it could not set up on its way in - and in a Windows sh the hook read a
// config there, or none there, as one node cannot read: fail-closed, on the default machine too, where lib/machine.mjs
// reads it or finds none. git reads the file with core.longpaths now and sets up no repository, and a folder of 259
// characters or more, which it cannot enter, is read as this shell reads it (ADR-0234, amended 2026-11-27).
test('posture agreement (a config at a long path, or none in a long folder): the hook reads what lib/machine.mjs reads', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = tempDir('fetchproof-posture-long-');
  const shell = postureScript(dir);
  let long = dir;
  while (long.length < 300) long = path.join(long, 'a-folder-of-a-long-path');
  try { fs.mkdirSync(long, { recursive: true }); } catch (error) {
    requireCapability(false, 'LONG-PATH-REFUSED', `this host refuses a folder of ${long.length} characters (${error.code}), so a config there cannot be checked`);
  }
  const config = path.join(long, 'fetchproof.config.json');
  const none = shell(config);
  assert.equal(none.status, 0, `the hook read no config in a folder of ${long.length} characters as ${none.status}: ${none.stderr}`);
  assert.equal(posture({ ...process.env, FETCHPROOF_CONFIG: config }).exitCode, 0, 'lib/machine.mjs for no config in a long folder');
  for (const [text, code] of [['{"failOpen": true}', 0], ['{"failOpen": false}', 1]]) {
    writeText(config, text);
    const fromHook = shell(config);
    assert.equal(fromHook.status, code, `the hook read ${text} at a path of ${config.length} characters as ${fromHook.status}: ${fromHook.stderr}`);
    assert.equal(posture({ ...process.env, FETCHPROOF_CONFIG: config }).exitCode, code, `lib/machine.mjs for ${text} at a long path`);
  }
}, { periods: 2 });

// The same finding: below a .git file naming a folder that is gone - what a pruned linked worktree or a moved submodule
// leaves - or a repository whose config git cannot parse, git died setting the repository up on its way into the folder,
// and the hook read a config absent from it as one node cannot look at, naming a link that was not there.
test('posture agreement (no config below a repository git cannot set up): absent to both readers', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = tempDir('fetchproof-posture-repo-above-');
  const shell = postureScript(dir);
  const stale = path.join(dir, 'stale');
  fs.mkdirSync(path.join(stale, 'agents'), { recursive: true });
  writeText(path.join(stale, '.git'), `gitdir: ${path.join(stale, 'gone').split(CH(92)).join('/')}${CH(10)}`);
  const broken = path.join(dir, 'broken');
  fs.mkdirSync(path.join(broken, 'agents'), { recursive: true });
  git(broken, fixtureInitArgs());
  writeText(path.join(broken, '.git', 'config'), `[core${CH(10)}`);
  for (const at of [stale, broken]) {
    const config = path.join(at, 'agents', 'fetchproof.config.json');
    const fromHook = shell(config);
    assert.equal(fromHook.status, 0, `the hook read no config below the ${path.basename(at)} repository as ${fromHook.status}: ${fromHook.stderr}`);
    assert.equal(posture({ ...process.env, FETCHPROOF_CONFIG: config }).exitCode, 0, `lib/machine.mjs below the ${path.basename(at)} repository`);
  }
});

// The phase-2 review of the gates and hooks, round 5 (2026-11-27), finding 5, a regression of round 4's `windows_reads` and
// share stop: in a Windows sh a FETCHPROOF_CONFIG written with the prefix Windows reads to lift its length limit or name a
// device - `\\?\` or `\\.\`, of either separator - read fail-closed whatever the file said: git opens no file so named,
// and `//./` lost its `.` and read as a share that is not there. The prefix is read as lib/core.mjs's plainPath reads it,
// and the file is the one node opens (ADR-0234, amended 2026-11-27). Elsewhere it is no prefix but names in a path: `//./`
// leads back to the file from the root, and each other spelling names a file that is not there (the phase-2 review of the
// tests and harness, round 6, 2026-12-23, finding 1: this was UNSUP there).
test('posture agreement (FETCHPROOF_CONFIG written with a device prefix): the hook reads the file the module reads', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const B = CH(92);
  const dir = tempDir('fetchproof-posture-device-');
  const script = path.join(dir, 'posture.sh');
  writeText(script, `${readText(HOOK).split('# --- can we run the gate')[0]}${CH(10)}posture_without_kit "$CONFIG"${CH(10)}exit $?${CH(10)}`);
  const config = path.join(dir, 'fetchproof.config.json');
  const slashed = config.split(B).join('/');
  // Each prefix in each separator once: in a Windows sh over a fail-open, a fail-closed and an absent config, elsewhere over
  // a fail-closed one, which the one spelling that names it reads.
  for (const [spelled, text, code] of windowsSh() ? [
    [`//?/${slashed}`, '{"failOpen": true}', 0],
    [`${B}${B}?${B}${config}`, '{"failOpen": false}', 1],
    [`//./${slashed}`, null, 0],
    [`${B}${B}.${B}${config}`, '{"failOpen": true}', 0],
  ] : [
    [`//./${config}`, '{"failOpen": false}', 1],
    [`//?/${config}`, '{"failOpen": false}', 0],
    [`${B}${B}?${B}${config}`, '{"failOpen": false}', 0],
    [`${B}${B}.${B}${config}`, '{"failOpen": false}', 0],
  ]) {
    if (text === null) fs.rmSync(config, { force: true });
    else writeText(config, text);
    fs.rmSync(`${config}.last-good`, { force: true });
    const env = { ...process.env, FETCHPROOF_CONFIG: spelled };
    const fromHook = spawnSync(SH, [script], { encoding: 'utf8', timeout: 30_000, env });
    assert.equal(fromHook.status, code, `the hook read ${text ?? 'no config'} through ${spelled} as ${fromHook.status}: ${fromHook.stderr}`);
    assert.equal(posture(env).exitCode, code, `lib/machine.mjs for ${text ?? 'no config'} through ${spelled}`);
  }
}, { periods: 2 });

// The same finding end to end: FETCHPROOF_HOME so written named no kit the shell found (`//./` lost its `.`), or one node
// could not start (`node --check` of a `//?/` main module: EISDIR), and every commit was decided by the posture - refused
// on a fail-closed machine. The kit is the one the prefix names, and the gate runs. Elsewhere `//./` leads back to the kit
// from the root, and `//?/` names a folder no kit is in (the phase-2 review of the tests and harness, round 6, 2026-12-23,
// finding 1: this was UNSUP there).
test('a FETCHPROOF_HOME written with a device prefix names the kit, and the gate runs', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const B = CH(92);
  const dir = plainRepo();
  if (!windowsSh()) {
    const elsewhere = runHook(dir, { env: { FETCHPROOF_HOME: `//?/${KIT_ROOT}`, FETCHPROOF_CONFIG: isolatedConfig({ failOpen: false }) } });
    assert.equal(elsewhere.status, 1, `the hook took //?/ for a prefix, where it names a folder: ${elsewhere.stdout}${elsewhere.stderr}`);
    assert.ok(elsewhere.stderr.includes(`the kit is not deployed at /?${KIT_ROOT}`), elsewhere.stderr);
  }
  for (const home of windowsSh() ? [`${B}${B}.${B}${KIT_ROOT}`, `//?/${KIT_ROOT.split(B).join('/')}`] : [`//./${KIT_ROOT}`]) {
    const result = runHook(dir, { env: { FETCHPROOF_HOME: home, FETCHPROOF_CONFIG: isolatedConfig({ failOpen: false }) } });
    assert.equal(result.status, 0, `${home}: the gate did not run: ${result.stdout}${result.stderr}`);
    assert.ok(!result.stderr.includes('is not deployed'), `${home}: ${result.stderr}`);
  }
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

// Found beside the phase-2 review of the tests and harness, round 7, 2026-12-23: a config named relative to the repository
// was joined to the working directory as the shell spells it, and Git for Windows' shell hands a Windows program such a path
// unchanged where it holds an apostrophe. So below C:/Users/O'Brien git could open no config so named, and the hook failed
// closed on a fail-open machine wherever it decides alone (ADR-0234, amended 2026-12-23).
test("posture agreement (a relative FETCHPROOF_CONFIG or FETCHPROOF_HOME below a folder named with an apostrophe): the hook reads the file the module reads", () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const scriptFile = path.join(tempDir('fetchproof-posture-quoted-sh-'), 'posture.sh');
  writeText(scriptFile, `${readText(HOOK).split('# --- can we run the gate')[0]}${CH(10)}posture_without_kit "$CONFIG"${CH(10)}exit $?${CH(10)}`);
  const probe = `import(${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', 'machine.mjs')).href)}).then((m) => process.stdout.write(String(m.posture(process.env).exitCode)));`;
  for (const [name, named, file] of [["o'neil", { FETCHPROOF_CONFIG: 'fp.json' }, 'fp.json'], ["a b's", { FETCHPROOF_HOME: 'kits/fetchproof' }, 'kits/fetchproof.config.json']]) {
    const top = path.join(tempDir('fetchproof-posture-quoted-'), name);
    const env = { ...process.env, ...named };
    if (!named.FETCHPROOF_CONFIG) delete env.FETCHPROOF_CONFIG;
    writeText(path.join(top, file), '{"failOpen": true}');
    const fromModule = spawnSync(process.execPath, ['--input-type=module', '-e', probe], { cwd: top, encoding: 'utf8', windowsHide: true, env });
    assert.equal(fromModule.stdout, '0', `lib/machine.mjs for ${JSON.stringify(named)} below ${name}: ${fromModule.stderr}`);
    const fromHook = spawnSync(SH, [scriptFile], { cwd: top, encoding: 'utf8', timeout: 60_000, env });
    assert.equal(fromHook.status, 0, `the hook's reader for ${JSON.stringify(named)} below ${name}: ${fromHook.error?.code ?? ''} ${fromHook.stderr}`);
  }
}, { periods: 2 });

// The phase-2 review of the gates and hooks, round 3 (2026-11-15), finding 5: lib/machine.mjs resolves FETCHPROOF_CONFIG
// and FETCHPROOF_HOME as text - path.resolve - and the hook took them as typed, so a `..` after a name that is not a
// folder (`none/..`, `afile/..`) or a trailing `/.` named no file here while the module read one: the posture decided by
// the default where doctor and `gate.mjs --posture` read the file, and the kit was "not deployed" where the gate ran.
test('posture agreement (FETCHPROOF_CONFIG and FETCHPROOF_HOME spelled with .. and .): the hook reads the file the module names', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = tempDir('fetchproof-posture-spelled-');
  writeText(path.join(dir, 'afile'), `a file, not a folder${CH(10)}`);
  writeText(path.join(dir, 'fp.json'), '{"failOpen": false}');
  const scriptFile = path.join(dir, 'posture.sh');
  writeText(scriptFile, `${readText(HOOK).split('# --- can we run the gate')[0]}${CH(10)}posture_without_kit "$CONFIG"${CH(10)}exit $?${CH(10)}`);
  const sh = (env) => spawnSync(SH, [scriptFile], { encoding: 'utf8', timeout: 30_000, env });
  for (const rest of ['none/../fp.json', 'afile/../fp.json', 'fp.json/.', './/fp.json']) {
    const env = { ...process.env, FETCHPROOF_CONFIG: `${dir}/${rest}` };
    assert.equal(posture(env).exitCode, 1, `lib/machine.mjs for FETCHPROOF_CONFIG=<dir>/${rest}`);
    const shell = sh(env);
    assert.equal(shell.status, 1, `the hook's reader for FETCHPROOF_CONFIG=<dir>/${rest}: ${shell.stderr}`);
  }
  const kits = path.join(dir, 'kits');
  writeText(path.join(kits, 'fetchproof.config.json'), '{"failOpen": false}');
  for (const rest of ['none/../fetchproof', 'fetchproof/.', '/fetchproof']) {
    const env = { ...process.env, FETCHPROOF_HOME: `${kits}/${rest}` };
    delete env.FETCHPROOF_CONFIG;
    assert.equal(posture(env).exitCode, 1, `lib/machine.mjs for FETCHPROOF_HOME=<kits>/${rest}`);
    const shell = sh(env);
    assert.equal(shell.status, 1, `the hook's reader for FETCHPROOF_HOME=<kits>/${rest}: ${shell.stderr}`);
  }
  // The kit itself, named through the same text: the gate runs, where it had been "not deployed".
  const repo = plainRepo();
  const spelled = `${path.dirname(KIT_ROOT)}/none/../${path.basename(KIT_ROOT)}`;
  const ran = runHook(repo, { env: { FETCHPROOF_HOME: spelled } });
  assert.equal(ran.status, 0, `${ran.stdout}${ran.stderr}`);
  assert.ok(!ran.stderr.includes('not deployed'), `the hook found no kit where kitHome names one: ${ran.stderr}`);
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

// Fable's review (2026-12-24), F-40: any program named `timeout` was the watchdog. Windows has one that runs no command: first on PATH,
// it refused node's start, so on a fail-open machine every commit was allowed unjudged, "node ... could not run here (exit 1)". One is
// trusted once it has run a command; with none the gate runs unwatched, as on macOS without coreutils (ADR-0142, amended). The
// stand-ins come first inside the shell, as Git for Windows' own sh puts its folders first.
test('a timeout that runs no command is no watchdog: the gate judges with the next, or without one', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = makeRepo();
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  writeText(path.join(dir, 'src', 'app.js'), `export const x = 1;${CH(10)}`);
  git(dir, ['add', '-A', '-f']);
  const refuses = ['#!/bin/sh', 'echo "ERROR: Invalid syntax. Default option is not allowed more than 1 time(s)." >&2', 'exit 1', ''].join(CH(10));
  const runs = ['#!/bin/sh', 'echo "$@" >> "$FP_WATCHED"', 'shift', 'exec "$@"', ''].join(CH(10));
  // The bound looked for below is the hook's own, and a commit whose operator set another runs this suite with it.
  const own = { ...process.env, FETCHPROOF_HOME: KIT_ROOT, FETCHPROOF_CONFIG: isolatedConfig() };
  delete own.FETCHPROOF_GATE_TIMEOUT;
  for (const [timeout, gtimeout, watched] of [[refuses, refuses, false], [refuses, runs, true]]) {
    const bin = tempDir('fp-hook-timeout-');
    for (const [name, text] of [['timeout', timeout], ['gtimeout', gtimeout]]) {
      writeText(path.join(bin, name), text);
      fs.chmodSync(path.join(bin, name), 0o755);
    }
    const log = path.join(tempDir('fp-hook-watched-'), 'log');
    const judged = spawnSync(SH, ['-c', 'B=$(cygpath -u "$1" 2>/dev/null) || B=$1; PATH="$B:$PATH"; export PATH; exec sh "$2"', 'sh', bin, HOOK], {
      cwd: dir, encoding: 'utf8', timeout: 60_000, env: { ...own, FP_WATCHED: log },
    });
    assert.equal(judged.status, 1, `code before research got through:${CH(10)}${judged.stdout}${judged.stderr}`);
    assert.match(judged.stderr, /research gate: BLOCKED - /);
    const lines = fs.existsSync(log) ? readText(log).split(CH(10)) : [];
    assert.equal(lines.some((line) => /^120 node .*\/bin\/gate\.mjs --gate commit$/.test(line)), watched, lines.join(CH(10)));
  }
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

// The phase-2 review of the gates and hooks, round 4 (2026-11-15), finding 13: on a POSIX sh a HOME that is not absolute -
// `HOME=.`, a `~` no shell expanded - named the kit and the config under the top level git runs the hook from, while
// homeDir() names the account's own folder, so a kit or a config planted in the repository decided its commits. The
// folder is node's answer there, as for an empty HOME; and node is asked in words either --input-type reads (finding 12's
// neighbour). A Windows sh takes the folder from USERPROFILE, whatever HOME says (ADR-0242), and is held to that here: it
// was UNSUP there (the phase-2 review of the tests and harness, round 6, 2026-12-23, finding 1).
test('a commit with HOME relative looks for the kit in the account\'s home, not in the repository', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const dir = tempDir('fp-relhome-');
  git(dir, fixtureInitArgs());
  // A kit in the repository, under the relative HOME, whose gate refuses every commit.
  const planted = path.join(dir, 'rel-home', '.agents', 'fetchproof', 'bin', 'gate.mjs');
  writeText(planted, `process.stderr.write('the planted kit ran${CH(10)}'); process.exit(1);${CH(10)}`);
  for (const options of [{}, { NODE_OPTIONS: '--input-type=module' }]) {
    const env = { ...process.env, ...options, HOME: 'rel-home', FETCHPROOF_CONFIG: isolatedConfig(),
      FETCHPROOF_INSTALL_STATE: path.join(tempDir('fetchproof-hookstate-'), 'install.json') };
    delete env.FETCHPROOF_HOME;
    const result = spawnSync(SH, [HOOK], { cwd: dir, encoding: 'utf8', timeout: 60_000, env });
    assert.ok(!result.stderr.includes('the planted kit ran') && !result.stderr.includes('rel-home'),
      `the hook took the kit under a relative HOME${options.NODE_OPTIONS ? ` (${options.NODE_OPTIONS})` : ''}:${CH(10)}${result.stderr}`);
    assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
    const profile = String(env.USERPROFILE).split(CH(92)).join('/');
    if (windowsSh()) assert.ok(result.stderr.includes(`the kit is not deployed at ${profile}/.agents/fetchproof`), result.stderr);
  }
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

// The phase-2 review of the gates and hooks, round 3 (2026-11-15), finding 1: a merge git commits itself runs
// pre-merge-commit and no pre-commit, and git am runs pre-applypatch, and the kit's two had handed on alone: a clean merge
// or a `git pull` brought code into a failing gated project unjudged, on every machine. They run the commit gate now, and
// the bypass stays git's own and the operator's: `git merge --no-verify` (githooks(5)), `git commit --no-verify` for a
// merge the gate refused, which git leaves for git commit, and `git am --no-verify` (git-am(1), git 2.40 or newer).
// `git rebase --apply` runs pre-applypatch too and its --no-verify skips pre-rebase alone, so a rebase's commits are
// handed on unjudged, as the other rebase's are (ADR-0277). An older git runs no pre-merge-commit (git 2.24 added it), and
// there the merge is not judged, as README's "What the gate does not stop" says.
function gitAtLeast(major, minor) {
  const said = /([0-9]+)[.]([0-9]+)/.exec(spawnSync('git', ['--version'], { encoding: 'utf8' }).stdout ?? '');
  return Boolean(said) && (Number(said[1]) > major || (Number(said[1]) === major && Number(said[2]) >= minor));
}

test('a merge or a git am into a failing gated project is judged as git commit is, and --no-verify still bypasses it', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const LF = CH(10);
  const dir = makeRepo();
  const log = path.join(tempDir('fp-own-hooks-'), 'ran.log');
  for (const name of ['pre-merge-commit', 'pre-applypatch']) ownHook(dir, name, log);
  const ran = () => (fs.existsSync(log) ? readText(log) : '');
  // The kit's judging files and the hand-on, run from a folder of their own: the 25 pass-on files - a rebase's
  // reference-transaction three times a ref, each a shell and git - are ADR-0112's, and had taken the rebase past the bound.
  const hooks = tempDir('fp-hook-judging-');
  for (const name of [...JUDGING_HOOKS, 'hand-on.sh']) {
    fs.copyFileSync(path.join(KIT_ROOT, 'githooks', name), path.join(hooks, name));
    fs.chmodSync(path.join(hooks, name), 0o755);
  }
  const withHooks = (args) => spawnSync('git', ['-c', `core.hooksPath=${hooks}`, '-c', 'commit.gpgsign=false', ...args], {
    cwd: dir, encoding: 'utf8', timeout: 60_000,
    env: { ...process.env, FETCHPROOF_HOME: KIT_ROOT, FETCHPROOF_CONFIG: isolatedConfig(), FETCHPROOF_INSTALL_STATE: path.join(tempDir('fetchproof-hookstate-'), 'install.json') },
  });
  const main = git(dir, ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  // A side branch that leaves the project failing and brings code, committed past the gate as a teammate's may be.
  git(dir, ['checkout', '-q', '-b', 'side']);
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  writeText(resolve(dir, 'src/app.js'), `export const app = 1;${LF}`);
  git(dir, ['add', PATHS.discovery, 'src/app.js']);
  git(dir, fixtureCommitArgs('code before research'));
  const patch = path.join(tempDir('fp-hook-am-'), 'side.patch');
  fs.writeFileSync(patch, git(dir, ['format-patch', '-1', '--stdout', 'side']));
  git(dir, ['checkout', '-q', main]);
  writeText(resolve(dir, 'notes.md'), `a change on ${main}${LF}`);
  git(dir, ['add', 'notes.md']);
  git(dir, fixtureCommitArgs('a change on the main line'));
  const tip = git(dir, ['rev-parse', 'HEAD']).trim();
  const parents = () => git(dir, ['rev-list', '--parents', '-n', '1', 'HEAD']).trim().split(' ').length - 1;

  const merged = withHooks(['merge', '--no-ff', '-q', '-m', 'merge side', 'side']);
  if (!gitAtLeast(2, 24)) {
    assert.equal(merged.status, 0, `${merged.stdout}${merged.stderr}`);
    return;
  }
  assert.notEqual(merged.status, 0, `a merge brought code into a failing gated project unjudged:${LF}${merged.stdout}${merged.stderr}`);
  assert.ok(merged.stderr.includes('research gate: BLOCKED'), merged.stderr);
  assert.ok(fs.existsSync(path.join(dir, '.git', 'MERGE_HEAD')), 'git did not leave the refused merge for git commit');
  assert.ok(!ran().includes('pre-merge-commit'), 'the repository\'s own pre-merge-commit ran for a merge the gate refused');
  // The gate's own override, which git takes for a merge it left: the merge commit is made.
  const completed = withHooks(['commit', '-q', '--no-verify', '-m', 'merge side']);
  assert.equal(completed.status, 0, completed.stderr);
  assert.equal(parents(), 2, 'git commit --no-verify did not make the merge commit');
  git(dir, ['reset', '-q', '--hard', tip]);
  const bypassed = withHooks(['merge', '--no-ff', '--no-verify', '-q', '-m', 'merge side', 'side']);
  assert.equal(bypassed.status, 0, `git merge --no-verify did not bypass the gate:${LF}${bypassed.stderr}`);
  assert.equal(parents(), 2);
  git(dir, ['reset', '-q', '--hard', tip]);

  // git am of the same commit.
  const applied = withHooks(['am', '-q', patch]);
  assert.notEqual(applied.status, 0, `git am brought code into a failing gated project unjudged:${LF}${applied.stdout}${applied.stderr}`);
  assert.ok(applied.stderr.includes('research gate: BLOCKED'), applied.stderr);
  assert.ok(applied.stderr.includes('this is git am\'s commit - git am --skip leaves this patch out and goes on with the rest; git am --abort takes back every patch this git am applied'), applied.stderr);
  assert.ok(!ran().includes('pre-applypatch'), 'the repository\'s own pre-applypatch ran for a patch the gate refused');
  assert.equal(withHooks(['am', '--abort']).status, 0);
  assert.equal(git(dir, ['rev-parse', 'HEAD']).trim(), tip, 'git am --abort did not take the patch back out');
  if (gitAtLeast(2, 40)) {
    const forced = withHooks(['am', '-q', '--no-verify', patch]);
    assert.equal(forced.status, 0, `git am --no-verify did not bypass the gate:${LF}${forced.stderr}`);
    git(dir, ['reset', '-q', '--hard', tip]);
  }

  // git rebase --apply runs pre-applypatch, which its --no-verify does not skip: handed on, not judged.
  const rebased = withHooks(['rebase', '-q', '--apply', main, 'side']);
  assert.equal(rebased.status, 0, `git rebase --apply was judged, and its --no-verify cannot bypass that:${LF}${rebased.stderr}`);
  assert.ok(ran().includes('pre-applypatch'), 'the repository\'s own pre-applypatch did not run for the rebase');
  git(dir, ['checkout', '-q', main]);

  // A merge the gate allows still hands on to the repository's own pre-merge-commit.
  git(dir, ['checkout', '-q', '-b', 'docs', tip]);
  writeText(resolve(dir, 'README.md'), `# fixture${LF}`);
  git(dir, ['add', 'README.md']);
  git(dir, fixtureCommitArgs('docs'));
  git(dir, ['checkout', '-q', main]);
  fs.rmSync(log, { force: true });
  const allowed = withHooks(['merge', '--no-ff', '-q', '-m', 'merge docs', 'docs']);
  assert.equal(allowed.status, 0, `${allowed.stdout}${allowed.stderr}`);
  assert.ok(ran().includes('pre-merge-commit'), `the repository's own pre-merge-commit did not run for a merge the gate allowed:${LF}${ran()}`);
}, { periods: 3 });

/**
 * git run in `dir` under the kit's judging hooks and the hand-on alone, from a folder of their own, as the test above runs
 * them; `env` adds variables to one run.
 */
function underJudgingHooks(dir) {
  const hooks = tempDir('fp-hook-judging-');
  for (const name of [...JUDGING_HOOKS, 'hand-on.sh']) {
    fs.copyFileSync(path.join(KIT_ROOT, 'githooks', name), path.join(hooks, name));
    fs.chmodSync(path.join(hooks, name), 0o755);
  }
  return (args, env = {}) => spawnSync('git', ['-c', `core.hooksPath=${hooks}`, '-c', 'commit.gpgsign=false', ...args], {
    cwd: dir, encoding: 'utf8', timeout: 120_000,
    env: { ...process.env, FETCHPROOF_HOME: KIT_ROOT, FETCHPROOF_CONFIG: isolatedConfig(), FETCHPROOF_INSTALL_STATE: path.join(tempDir('fetchproof-hookstate-'), 'install.json'), ...env },
  });
}

// The phase-2 review of the gates and hooks, round 4 (2026-11-15), finding 5, a regression of round 3's merge gate: `git
// rebase --rebase-merges` with a strategy, a strategy option or an octopus makes each merge again by running `git merge`
// (git's sequencer.c, do_merge), which runs pre-merge-commit, and the gate judged it: the rebase stopped in a failing gated
// project, `git rebase --no-verify` skips pre-rebase alone (git-rebase(1)), and `git rebase --continue` then made the merge
// unjudged anyway. A merge the rebase makes is the rebase's, handed on unjudged as its other commits are: the sequencer
// writes each command to rebase-merge/done before it runs it (ADR-0277, amended 2026-11-26).
test('a merge a rebase makes again through git merge is handed on unjudged, as every commit of a rebase is', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  requireCapability(gitAtLeast(2, 24), 'GIT-TOO-OLD', 'a git older than 2.24 runs no pre-merge-commit');
  const LF = CH(10);
  const dir = makeRepo();
  const log = path.join(tempDir('fp-own-hooks-'), 'ran.log');
  ownHook(dir, 'pre-merge-commit', log);
  const ran = () => (fs.existsSync(log) ? readText(log) : '');
  const withHooks = underJudgingHooks(dir);
  const main = git(dir, ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  const base = git(dir, ['rev-parse', 'HEAD']).trim();
  // side brings code, and topic holds a docs commit and the merge of side, made past the gate as a teammate's may be.
  git(dir, ['checkout', '-q', '-b', 'side']);
  writeText(resolve(dir, 'src/side.js'), `export const side = 1;${LF}`);
  git(dir, ['add', 'src/side.js']);
  git(dir, fixtureCommitArgs('side code'));
  git(dir, ['checkout', '-q', '-b', 'topic', base]);
  writeText(resolve(dir, 'README.md'), `# fixture${LF}`);
  git(dir, ['add', 'README.md']);
  git(dir, fixtureCommitArgs('docs'));
  git(dir, ['-c', 'commit.gpgsign=false', 'merge', '--no-ff', '--no-verify', '-q', '-m', 'merge side', 'side']);
  // The main line goes on with research that leaves the project failing, which the gate allows.
  git(dir, ['checkout', '-q', main]);
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  git(dir, ['add', PATHS.discovery]);
  git(dir, fixtureCommitArgs('research that leaves the project failing'));
  fs.rmSync(log, { force: true });
  const rebased = withHooks(['rebase', '-q', '-r', '-X', 'theirs', main, 'topic']);
  assert.equal(rebased.status, 0, `the gate stopped a rebase at a merge it makes again:${LF}${rebased.stdout}${rebased.stderr}`);
  assert.ok(!rebased.stderr.includes('research gate: BLOCKED'), rebased.stderr);
  assert.equal(git(dir, ['rev-list', '--parents', '-n', '1', 'HEAD']).trim().split(' ').length - 1, 2, 'the rebase did not make the merge again');
  assert.ok(ran().includes('pre-merge-commit'), `the repository's own pre-merge-commit did not run for the rebase's merge:${LF}${ran()}`);
}, { periods: 3 });

// The phase-2 review of the gates and hooks, round 5 (2026-11-27), finding 1, a regression of the hand-on above: done ends
// with a merge command once the rebase has stopped at that merge too, so a `git merge` typed there - after `git merge
// --abort`, the advice `git status` prints at that stop, or after `git reset --hard` - was handed on as the rebase's, and
// code went into a failing gated project with no gate line. A stop leaves a mark the running merge has none of (git's
// sequencer.c, pick_commits and save_todo): rebase-merge/message where the merge conflicted, REBASE_HEAD where it names a
// commit (`merge -C`), and the merge again at the head of git-rebase-todo where it could not start and was rescheduled -
// here a merge line without -C that an untracked file stops. A merge typed at either stop is judged (ADR-0277, amended
// 2026-11-27).
test('a merge typed while a rebase is stopped at one of its own merges is judged, as any typed merge is', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  requireCapability(gitAtLeast(2, 24), 'GIT-TOO-OLD', 'a git older than 2.24 runs no pre-merge-commit');
  const LF = CH(10);
  const dir = makeRepo();
  const withHooks = underJudgingHooks(dir);
  const main = git(dir, ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  writeText(resolve(dir, 'conf.txt'), `base${LF}`);
  git(dir, ['add', 'conf.txt']);
  git(dir, fixtureCommitArgs('conf'));
  const base = git(dir, ['rev-parse', 'HEAD']).trim();
  // side changes conf.txt and brings code; topic changes conf.txt too, and holds its merge of side, resolved by hand.
  git(dir, ['checkout', '-q', '-b', 'side']);
  writeText(resolve(dir, 'conf.txt'), `side${LF}`);
  writeText(resolve(dir, 'src/side.js'), `export const side = 1;${LF}`);
  git(dir, ['add', 'conf.txt', 'src/side.js']);
  git(dir, fixtureCommitArgs('side code'));
  git(dir, ['checkout', '-q', '-b', 'topic', base]);
  writeText(resolve(dir, 'conf.txt'), `topic${LF}`);
  git(dir, ['add', 'conf.txt']);
  git(dir, fixtureCommitArgs('topic change'));
  spawnSync('git', ['-c', 'commit.gpgsign=false', 'merge', '--no-ff', '--no-verify', '-q', '--no-edit', 'side'], { cwd: dir, encoding: 'utf8' });
  writeText(resolve(dir, 'conf.txt'), `resolved${LF}`);
  git(dir, ['add', 'conf.txt']);
  git(dir, ['-c', 'commit.gpgsign=false', 'commit', '-q', '--no-verify', '--no-edit']);
  // The main line goes on with research that leaves the project failing, and side2 brings code onto it.
  git(dir, ['checkout', '-q', main]);
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  git(dir, ['add', PATHS.discovery]);
  git(dir, fixtureCommitArgs('research that leaves the project failing'));
  git(dir, ['checkout', '-q', '-b', 'side2']);
  writeText(resolve(dir, 'src/side2.js'), `export const side2 = 2;${LF}`);
  git(dir, ['add', 'src/side2.js']);
  git(dir, fixtureCommitArgs('side2 code'));
  git(dir, ['checkout', '-q', 'topic']);
  const gitPath = (name) => path.resolve(dir, git(dir, ['rev-parse', '--git-path', name]).trim());
  const lastDone = () => readText(gitPath('rebase-merge/done')).trimEnd().split(LF).pop();
  const typed = (why) => {
    const before = git(dir, ['rev-parse', 'HEAD']).trim();
    const merged = withHooks(['merge', '--no-ff', '--no-edit', '-q', 'side2']);
    assert.notEqual(merged.status, 0, `${why}: a merge typed at the rebase's stop went through unjudged:${LF}${merged.stdout}${merged.stderr}`);
    assert.ok(merged.stderr.includes('research gate: BLOCKED'), `${why}: ${merged.stderr}`);
    assert.equal(git(dir, ['rev-parse', 'HEAD']).trim(), before, `${why}: HEAD moved`);
    git(dir, ['merge', '--abort']);
  };

  // A conflict at the merge: the rebase stops at `merge -C <sha> side`.
  const stopped = withHooks(['rebase', '-q', '-r', main, 'topic']);
  assert.notEqual(stopped.status, 0, `the rebase did not stop at the merge it could not make:${LF}${stopped.stdout}${stopped.stderr}`);
  assert.match(lastDone(), /^merge -C /, 'the rebase stopped somewhere other than at its merge, so this test proves nothing');
  git(dir, ['merge', '--abort']);
  typed('after git merge --abort');
  git(dir, ['reset', '-q', '--hard']);
  typed('after git reset --hard');
  git(dir, ['rebase', '--abort']);

  // A merge line without -C that cannot start, an untracked file in its way, is rescheduled.
  const editor = path.join(tempDir('fp-hook-sequence-editor-'), 'edit.mjs');
  writeText(editor, [
    "import fs from 'node:fs';",
    'const NL = String.fromCharCode(10);',
    "const lines = fs.readFileSync(process.argv[2], 'utf8').split(NL);",
    "const out = lines.flatMap((line) => (line.startsWith('merge ') ? ['exec mkdir -p src && echo x > src/side.js', line.replace(/^merge -C [0-9a-f]+ /, 'merge ')] : [line]));",
    'fs.writeFileSync(process.argv[2], out.join(NL));',
    '',
  ].join(LF));
  const slashed = (p) => p.split(CH(92)).join('/');
  const rescheduled = withHooks(['rebase', '-q', '-i', '-r', main, 'topic'], { GIT_SEQUENCE_EDITOR: `"${slashed(process.execPath)}" "${slashed(editor)}"` });
  assert.notEqual(rescheduled.status, 0, `the rebase did not stop at the merge it could not start:${LF}${rescheduled.stdout}${rescheduled.stderr}`);
  const next = readText(gitPath('rebase-merge/git-rebase-todo')).split(LF)[0];
  assert.ok(lastDone().startsWith('merge side') && next === lastDone(),
    `the merge was not rescheduled (done ends ${JSON.stringify(lastDone())}, the todo begins ${JSON.stringify(next)}), so this test proves nothing`);
  if (spawnSync('git', ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { cwd: dir, encoding: 'utf8' }).status === 0) git(dir, ['merge', '--abort']);
  typed('after a merge without -C was rescheduled');
}, { periods: 3 });

// The same review, finding 8: refused at one patch of a series, the am line said "git am --abort takes the patch back out",
// and --abort takes back every patch the session applied, the ones the gate allowed too; `git am --skip`, which leaves
// this patch out and keeps the rest (git-am(1)), was not named. The line names both (ADR-0277, amended 2026-11-26).
test('a git am series refused at one patch names --skip for that patch, and --skip keeps the patches the gate allowed', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const LF = CH(10);
  const dir = makeRepo();
  const withHooks = underJudgingHooks(dir);
  const main = git(dir, ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  const tip = git(dir, ['rev-parse', 'HEAD']).trim();
  // Research that leaves the project failing, which the gate allows, and then code, which it refuses.
  git(dir, ['checkout', '-q', '-b', 'series']);
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  git(dir, ['add', PATHS.discovery]);
  git(dir, fixtureCommitArgs('research'));
  writeText(resolve(dir, 'src/app.js'), `export const app = 1;${LF}`);
  git(dir, ['add', 'src/app.js']);
  git(dir, fixtureCommitArgs('code'));
  const mbox = path.join(tempDir('fp-hook-am-series-'), 'series.mbox');
  fs.writeFileSync(mbox, git(dir, ['format-patch', '--stdout', `${tip}..series`]));
  git(dir, ['checkout', '-q', main]);
  const since = () => git(dir, ['rev-list', '--count', `${tip}..HEAD`]).trim();
  const applied = withHooks(['am', '-q', mbox]);
  assert.notEqual(applied.status, 0, `git am brought code into a failing gated project:${LF}${applied.stdout}${applied.stderr}`);
  assert.ok(applied.stderr.includes('research gate: BLOCKED'), applied.stderr);
  assert.equal(since(), '1', 'the research patch the gate allowed was not committed');
  for (const said of ['git am --skip leaves this patch out and goes on with the rest',
    'git am --abort takes back every patch this git am applied, the ones the gate allowed included']) {
    assert.ok(applied.stderr.includes(said), `the am line does not say: ${said}${LF}${applied.stderr}`);
  }
  const skipped = withHooks(['am', '--skip']);
  assert.equal(skipped.status, 0, `${skipped.stdout}${skipped.stderr}`);
  assert.equal(since(), '1', 'git am --skip did not keep the patch the gate allowed');
  assert.ok(!fs.existsSync(resolve(dir, 'src/app.js')), 'git am --skip kept the patch the gate refused');
}, { periods: 3 });

// The same review, round 5 (2026-11-27), finding 9: the am line said `git am --continue --no-verify` "makes this commit
// anyway", and git am keeps --no-verify for every patch that --continue goes on to commit before it stops again
// (builtin/am.c): a code patch after the refused one went in unjudged and unrecorded. The line says so, and names the way
// to make this one alone - `git commit --no-verify` with a message of its own, then `git am --skip`, which judges the rest
// (ADR-0277, amended 2026-11-27).
test('the am line says --continue --no-verify makes every later commit of that run unjudged, and how to make this one alone', () => {
  requireCapability(SH, 'SHELL-NOT-FOUND', `no POSIX sh on this host (tried: ${SH_TRIED.join(', ')})`);
  const LF = CH(10);
  const dir = makeRepo();
  const withHooks = underJudgingHooks(dir);
  const main = git(dir, ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  const tip = git(dir, ['rev-parse', 'HEAD']).trim();
  // Research that leaves the project failing, which the gate allows, and then three code patches, which it refuses.
  git(dir, ['checkout', '-q', '-b', 'series']);
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  git(dir, ['add', PATHS.discovery]);
  git(dir, fixtureCommitArgs('research'));
  for (const name of ['app', 'more', 'extra']) {
    writeText(resolve(dir, `src/${name}.js`), `export const ${name} = 1;${LF}`);
    git(dir, ['add', `src/${name}.js`]);
    git(dir, fixtureCommitArgs(`code: ${name}`));
  }
  const mbox = path.join(tempDir('fp-hook-am-run-'), 'series.mbox');
  fs.writeFileSync(mbox, git(dir, ['format-patch', '--stdout', `${tip}..series`]));
  git(dir, ['checkout', '-q', main]);
  const since = () => git(dir, ['rev-list', '--count', `${tip}..HEAD`]).trim();
  const applied = withHooks(['am', '-q', mbox]);
  assert.notEqual(applied.status, 0, `git am brought code into a failing gated project:${LF}${applied.stdout}${applied.stderr}`);
  assert.equal(since(), '1', 'the research patch the gate allowed was not committed');
  for (const said of [
    'git am --continue --no-verify (git 2.40 or newer) makes this commit, and every later one that git am --continue goes on to make before it stops again, without the gate',
    'git commit --no-verify, with a message of its own, commits this one alone, and git am --skip then goes on with the rest, judged',
  ]) assert.ok(applied.stderr.includes(said), `the am line does not say: ${said}${LF}${applied.stderr}`);
  // This one alone, as the line says: committed by hand at the stop, then --skip, and the next code patch is judged and
  // refused.
  const own = withHooks(['commit', '-q', '--no-verify', '-m', 'code, committed past the gate']);
  assert.equal(own.status, 0, `${own.stdout}${own.stderr}`);
  const skipped = withHooks(['am', '--skip']);
  assert.notEqual(skipped.status, 0, `git am --skip went on with the rest unjudged:${LF}${skipped.stdout}${skipped.stderr}`);
  assert.ok(skipped.stderr.includes('research gate: BLOCKED'), skipped.stderr);
  assert.equal(since(), '2', 'more than the research patch and the commit made by hand went in');
  if (!gitAtLeast(2, 40)) return;
  // And --continue --no-verify at that stop, as git does it: the refused patch and the code patch after it, which the gate
  // never saw.
  const forced = withHooks(['am', '--continue', '--no-verify']);
  assert.equal(forced.status, 0, `${forced.stdout}${forced.stderr}`);
  assert.equal(since(), '4', 'git am --continue --no-verify did not go on with the rest of the run');
}, { periods: 3 });

// The words the same finding asked for: README says which commits the gate judges and which it hands on unjudged, and
// its install step no longer says every commit (ADR-0277). And the commits git makes with no hook at all - `git subtree
// add` commits with `git commit-tree` - which the list read as complete without (the same review, round 4, 2026-11-15,
// finding 14).
test('README names the commits the gate judges - git commit, a merge, git am - and those it does not', () => {
  const readme = readText(path.join(KIT_ROOT, '..', 'README.md')).split(CH(10)).map((line) => line.trim()).join(' ');
  for (const said of [
    'git runs `pre-merge-commit` (git 2.24 or newer) and `pre-applypatch` for them',
    '`git merge --no-verify` and `git am --no-verify` (git 2.40 or newer) skip those',
    'A cherry-pick, a revert and a rebase make commits the gate does not judge',
    'every commit git lets a hook refuse',
    'Commits git makes with no hook at all - `git subtree add`',
    'a tool that runs no git hook are not judged either',
  ]) assert.ok(readme.includes(said), `README.md does not say: ${said}`);
  assert.ok(!readme.includes('so every commit and every Claude Code edit'), 'README.md still says the gate judges every commit');
});

// The phase-2 review of the gates and hooks, round 5 (2026-11-27), finding 8: README said a config the hook reads as a link
// in a Windows sh is held to the last config that parsed beside it, and since round 4 the file a link names is read first
// and blocks where it says fail-closed, whatever the snapshot says (ADR-0234, amended 2026-11-26). README says so, and
// names the states both readers read as unreadable that it left out: a file this user may not read or another program
// holds, a folder a Windows program does not enter, a share or a drive that cannot be reached.
test('README says the file a config link names is read first and blocks where it says fail-closed', () => {
  const readme = readText(path.join(KIT_ROOT, '..', 'README.md')).split(CH(10)).map((line) => line.trim()).join(' ');
  for (const said of [
    'a link, whose file is read first and blocks where it says fail-closed - is held to the last config that parsed beside it',
    'a file this user may not read or another program holds',
    'a Windows program does not enter, on a share or a drive that cannot be reached',
  ]) assert.ok(readme.includes(said), `README.md does not say: ${said}`);
});

// The hooks of a commit git makes without pre-commit, which the kit's run the commit gate in before they hand on (the
// phase-2 review of the gates and hooks, round 3, 2026-11-15, finding 1; ADR-0277): pre-commit itself, pre-merge-commit
// for a merge git commits, and pre-applypatch for git am's.
const JUDGING_HOOKS = ['pre-commit', 'pre-merge-commit', 'pre-applypatch'];

test('every hook git knows has a file in githooks/, tracked executable, that hands on to the repository\'s own', () => {
  const dir = path.join(KIT_ROOT, 'githooks');
  assert.deepEqual(fs.readdirSync(dir).sort(), [...GIT_HOOK_NAMES, 'hand-on.sh'].sort(), 'githooks/ and the hooks git knows disagree');
  const passOn = GIT_HOOK_NAMES.filter((name) => !JUDGING_HOOKS.includes(name)).map((name) => readText(path.join(dir, name)));
  assert.equal(new Set(passOn).size, 1, 'the pass-on files have drifted apart');
  assert.match(passOn[0], /^#!\/bin\/sh/);
  assert.match(passOn[0], /hand-on\.sh/);
  assert.match(readText(path.join(dir, 'pre-commit')), /hand-on\.sh/, 'pre-commit hands on through the same file');
  for (const name of ['pre-merge-commit', 'pre-applypatch']) {
    const text = readText(path.join(dir, name));
    assert.ok(text.startsWith('#!/bin/sh'), `${name} is no sh script`);
    assert.ok(text.includes('/pre-commit"') && text.includes('. "$gate"'), `${name} does not run the commit gate beside it`);
    assert.ok(text.includes('hand-on.sh') && text.includes('hand_on "${0##*/}" "$@"'), `${name} does not hand on to the repository's own`);
  }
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
test('the edit gate does not read a terminal stdin: it holds nothing back, says why, and never waits', async () => {
  const { stdinIsReadable } = await import('../lib/gate.mjs');
  assert.equal(stdinIsReadable({ isTTY: true }), false);
  assert.equal(stdinIsReadable({ isTTY: false }), true);
  assert.equal(stdinIsReadable({}), true, 'a pipe or a file has no isTTY');
  const hook = readText(path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs'));
  const asks = hook.indexOf('stdinIsReadable()');
  const reads = hook.indexOf('fs.readFileSync(0');
  assert.ok(asks > 0 && asks < reads, 'the hook reads stdin before asking whether it is a terminal');
  assert.match(hook.slice(asks, reads), /edit gate: stdin is a terminal[^]+noObjection\(\)/, 'a terminal stdin is not refused, and the reason is said');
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
  return editGateAnswer(r);
}

test('the edit gate judges the file it edits by its project, not by where the agent stands', () => {
  const { top, project } = nestedRepo();
  const app = path.join(project, 'src', 'app.js');
  for (const cwd of [top, project, path.join(top, 'packages')]) {
    const out = editHook(cwd, { file_path: app, content: 'x' });
    assert.equal(out.permissionDecision, 'ask', `from ${path.relative(top, cwd) || 'the top'}: ${out.permissionDecisionReason}`);
    assert.equal(editHook(cwd, { file_path: path.join(project, 'research', 'MAP.md') }).permissionDecision, 'none',
      'phase-1 work below the root is phase-1 work from anywhere');
    assert.equal(editHook(cwd, { file_path: path.join(project, 'research', 'raw', 'typed.md') }).permissionDecision, 'deny',
      'research/raw/ below the root is still written only by the collector');
  }
  const relative = editHook(top, { file_path: 'packages/a/src/app.js' });
  assert.equal(relative.permissionDecision, 'ask', 'a path relative to the top-level cwd');
  assert.ok(relative.permissionDecisionReason.includes(`Judged by the project at ${project}`), relative.permissionDecisionReason);
  // The mirror image: from inside the failing project, a file that is not its own is not its gate's.
  assert.equal(editHook(project, { file_path: path.join(top, 'README.md') }).permissionDecision, 'none');
  assert.equal(editHook(project, { file_path: '../../tools/build.js' }).permissionDecision, 'none');
  assert.equal(editHook(project, { file_path: path.join(tempDir('fp-elsewhere-'), 'app.js') }).permissionDecision, 'none');
  assert.equal(editHook(project, {}).permissionDecision, 'ask', 'a call naming no file is judged by the cwd, as before');
});

// The phase-2 review of the gates and hooks, round 3 (2026-11-15), finding 7: a file in a repository git refuses to name -
// "detected dubious ownership" on a WSL or network share, a git config git cannot parse - outside the cwd's project was
// no project's to the edit gate: repositoryTop read every git failure as "not a repository", and a capture typed into
// the project's research/raw/ was allowed as "not a gated project", under hard-block too. A git that answers and names no
// repository is told apart from "not a git repository" now: every project above the file guards it, and what it would
// be is the posture's (ADR-0214, amended 2026-11-15). git's refusal is stood in for by a global config it cannot parse.
test('a file in a repository git will not name is guarded by every project above it, and the rest is the posture\'s', () => {
  const { top, project } = nestedRepo();
  const outside = tempDir('fp-hook-refused-cwd-');
  const broken = path.join(tempDir('fp-hook-refused-git-'), 'gitconfig');
  writeText(broken, `[core${CH(10)}`);
  const refused = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: top, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: broken } });
  assert.notEqual(refused.status, 0, 'git named the repository through a config it cannot parse, so this test proves nothing');
  const edit = (file, config, env = { GIT_CONFIG_GLOBAL: broken }) => {
    const r = spawnSync(process.execPath, [path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs')], {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Write', cwd: outside, tool_input: { file_path: file, content: 'x' } }),
      encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: isolatedConfig(config), ...env },
    });
    assert.equal(r.status, 0, r.stderr);
    return editGateAnswer(r);
  };
  const app = path.join(project, 'src', 'app.js');
  // Control: git names the repository, and the project judges the file.
  assert.equal(edit(app, {}, {}).permissionDecision, 'ask', 'the failing project did not judge its own code from outside the repository');
  for (const config of [{}, { failOpen: false }, { failOpen: false, editGate: { mode: 'hard-block' } }]) {
    for (const rel of ['research/raw/typed.md', 'research/GATE_OFF']) {
      const out = edit(path.join(project, ...rel.split('/')), config);
      assert.equal(out.permissionDecision, 'deny', `${rel} under ${JSON.stringify(config)}: ${out.permissionDecisionReason}`);
    }
  }
  const open = edit(app, {});
  assert.equal(open.permissionDecision, 'none', open.permissionDecisionReason);
  assert.ok(open.permissionDecisionReason.includes('is one git would not name') && !open.permissionDecisionReason.includes('not a gated project'),
    `a file no project could be told for was allowed as one outside every project: ${open.permissionDecisionReason}`);
  assert.equal(edit(app, { failOpen: false }).permissionDecision, 'ask');
  assert.equal(edit(app, { failOpen: false, editGate: { mode: 'hard-block' } }).permissionDecision, 'deny');
});

// The phase-2 review of the gates and hooks, round 4 (2026-11-15), finding 6, a regression of round 3's reading above: in a
// repository's .git, or in a bare repository, `git rev-parse --show-toplevel` says "this operation must be run in a work
// tree", and that was read as a repository git would not name - so on a fail-closed machine a Write into another
// repository's .git or into a bare mirror below a passing gated project was denied from outside it, and allowed from
// inside it. git names the repository there and has no top level to give: no refusal, and the edit reads as it did
// (ADR-0214, amended 2026-11-26).
test('a file in a repository\'s .git or in a bare repository is no refusal, and is read as it was wherever the agent stands', () => {
  const dir = makeRepo();
  fs.mkdirSync(path.join(dir, 'vendor'));
  git(path.join(dir, 'vendor'), fixtureInitArgs('--bare', 'mirror.git'));
  const elsewhere = tempDir('fp-hook-sibling-');
  const config = { failOpen: false, editGate: { mode: 'hard-block' } };
  const edit = (cwd, file) => {
    const r = spawnSync(process.execPath, [path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs')], {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Write', cwd, tool_input: { file_path: file, content: 'x' } }),
      encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: isolatedConfig(config) },
    });
    assert.equal(r.status, 0, r.stderr);
    return editGateAnswer(r);
  };
  for (const rel of ['.git/info/exclude', '.git/hooks/pre-commit', 'vendor/mirror.git/description']) {
    const file = path.join(dir, ...rel.split('/'));
    for (const cwd of [elsewhere, dir]) {
      const out = edit(cwd, file);
      assert.equal(out.permissionDecision, 'none', `${rel} from ${cwd === dir ? 'inside' : 'outside'} the project: ${out.permissionDecisionReason}`);
      assert.ok(!String(out.permissionDecisionReason ?? '').includes('would not name'), `${rel}: ${out.permissionDecisionReason}`);
    }
  }
});

/** The edit gate's answer to a Write of `file`, the agent standing in `cwd`, on a machine whose config is `config`. */
function editAnswer(cwd, file, config, env = {}) {
  const r = spawnSync(process.execPath, [path.join(KIT_ROOT, 'hooks', 'edit-gate.mjs')], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Write', cwd, tool_input: { file_path: file, content: 'x' } }),
    encoding: 'utf8', env: { ...process.env, FETCHPROOF_CONFIG: isolatedConfig(config), ...env },
  });
  assert.equal(r.status, 0, r.stderr);
  return editGateAnswer(r);
}

// The phase-2 review of the gates and hooks, round 5 (2026-11-27), finding 2, a regression of round 4's reading above: in
// the work tree of a repository whose config says core.bare=true, git says "this operation must be run in a work tree"
// too, and that was read as no work tree - so from a cwd outside a failing gated project, a Write of its code, of a
// capture, of the ledger and of research/GATE_OFF was allowed as no project's, under hard-block on a fail-closed machine,
// and the ledger and GATE_OFF on the default machine. It is no work tree only where git says the folder is inside the
// repository's own (`--is-inside-git-dir`); a work tree git will not work in is a repository git would not name, as before
// round 4, and the repository's own folder stays no refusal (ADR-0214, amended 2026-11-27).
test('a Write into the work tree of a repository marked core.bare is judged as in one git will not name, not as no project\'s', () => {
  const dir = makeRepo();
  corrupt(dir, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  git(dir, ['config', 'core.bare', 'true']);
  const elsewhere = tempDir('fp-hook-sibling-');
  const closed = { failOpen: false, editGate: { mode: 'hard-block' } };
  for (const config of [closed, {}]) {
    for (const rel of ['research/raw/typed.md', 'research/raw/.fetches.jsonl', 'research/GATE_OFF']) {
      const out = editAnswer(elsewhere, path.join(dir, ...rel.split('/')), config);
      assert.equal(out.permissionDecision, 'deny', `${rel} from outside under ${JSON.stringify(config)}: ${out.permissionDecisionReason}`);
    }
  }
  const app = path.join(dir, 'src', 'app.js');
  const denied = editAnswer(elsewhere, app, closed);
  assert.equal(denied.permissionDecision, 'deny', `code from outside on a fail-closed machine: ${denied.permissionDecisionReason}`);
  assert.ok(denied.permissionDecisionReason.includes('would not name'), denied.permissionDecisionReason);
  const open = editAnswer(elsewhere, app, {});
  assert.ok(open.permissionDecisionReason.includes('would not name') && !open.permissionDecisionReason.includes('not a gated project'),
    `code from outside on the default machine: ${open.permissionDecisionReason}`);
  assert.equal(editAnswer(dir, app, closed).permissionDecision, 'deny', 'code from inside the failing project');
  const exclude = editAnswer(elsewhere, path.join(dir, '.git', 'info', 'exclude'), closed);
  assert.equal(exclude.permissionDecision, 'none', `the repository's own folder: ${exclude.permissionDecisionReason}`);
}, { periods: 2 });

// The same review, finding 6, a gap round 4's reading above left: under safe.bareRepository=explicit (git's docs recommend
// it; git 3.0 makes it the default) git says "cannot use bare repository" in a bare repository it finds, and a Write into
// a bare mirror below a passing gated project was denied from outside it on a fail-closed machine again, as one git would
// not name. A bare repository is no work tree, whoever refuses to use it; a gitdir that names its work tree
// (core.worktree, as vcsh and yadm lay one out) stays one git would not name (ADR-0214, amended 2026-11-27).
test('under safe.bareRepository=explicit a bare repository is no refusal either, and a gitdir naming its work tree is one', () => {
  const explicit = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'safe.bareRepository', GIT_CONFIG_VALUE_0: 'explicit' };
  const dir = makeRepo();
  fs.mkdirSync(path.join(dir, 'vendor'));
  git(path.join(dir, 'vendor'), fixtureInitArgs('--bare', 'mirror.git'));
  const mirror = path.join(dir, 'vendor', 'mirror.git');
  const said = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: mirror, encoding: 'utf8', env: { ...process.env, ...explicit, LC_ALL: 'C' } });
  requireCapability(String(said.stderr).includes('cannot use bare repository'), 'GIT-NO-SAFE-BARE',
    'this git does not refuse a bare repository under safe.bareRepository=explicit (git 2.38 or newer does), so the setting cannot be checked');
  const elsewhere = tempDir('fp-hook-sibling-');
  const closed = { failOpen: false, editGate: { mode: 'hard-block' } };
  for (const cwd of [elsewhere, dir]) {
    const out = editAnswer(cwd, path.join(mirror, 'description'), closed, explicit);
    assert.equal(out.permissionDecision, 'none', `a bare mirror from ${cwd === dir ? 'inside' : 'outside'} the project: ${out.permissionDecisionReason}`);
    assert.ok(!String(out.permissionDecisionReason ?? '').includes('would not name'), out.permissionDecisionReason);
  }
  // A project whose gitdir is not named .git and names the project as its work tree.
  const layout = makePassingProject();
  git(layout, fixtureInitArgs());
  fs.renameSync(path.join(layout, '.git'), path.join(layout, 'sep.git'));
  git(layout, ['--git-dir', path.join(layout, 'sep.git'), 'config', 'core.worktree', layout.split(CH(92)).join('/')]);
  const refused = editAnswer(elsewhere, path.join(layout, 'sep.git', 'info', 'exclude'), closed, explicit);
  assert.equal(refused.permissionDecision, 'deny', `a gitdir that names its work tree: ${refused.permissionDecisionReason}`);
  assert.ok(refused.permissionDecisionReason.includes('would not name'), refused.permissionDecisionReason);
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
  for (const [rel, decision] of [['research/MAP.md', 'none'], ['research/raw/typed.md', 'deny']]) {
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
    const out = editGateAnswer(r);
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
    const out = editGateAnswer(r);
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
      assert.equal(editHook(P, { file_path: decoy, content: '{}' }).permissionDecision, 'none');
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

// Fable's review (2026-12-24), F-81: the two refusals compared the path as it was spelled, so a write through a link in the project, which
// a clone can carry, or by a name Windows reads as another, reached research/raw/ and GATE_OFF: phase-1 work, or an ask that did not say
// where it goes. Where a write lands is judged beside its spelling, for every project above either (ADR-0182, amended). And in any letter
// case, on every platform: a Windows drive takes one for the other under Linux too (the phase-2 review of the gates, the config and the install, round 6 (2026-12-25), finding 30).
test('a write that lands in research/raw/ or at research/GATE_OFF is refused, whatever link or spelling leads there', () => {
  const { top, project } = nestedRepo();
  const elsewhere = tempDir('fp-hook-landing-');
  const link = (to, at) => { fs.symlinkSync(to, at, 'junction'); return at; };
  const notes = link(path.join(project, 'research'), path.join(project, 'notes'));
  const shots = link(path.join(project, 'research', 'raw'), path.join(project, 'research', 'shots'));
  const away = link(project, path.join(elsewhere, 'away'));
  link(path.join(project, 'research', 'raw'), path.join(elsewhere, 'shots'));
  link(path.join(project, 'research'), path.join(elsewhere, 'notes'));
  const second = path.join(top, 'packages', 'b');
  const captures = path.join(second, 'captures');
  scaffoldProject(second, { topic: 'a project whose captures lie in another of its folders', kit: KIT_ROOT });
  fs.renameSync(path.join(second, 'research', 'raw'), captures);
  link(captures, path.join(second, 'research', 'raw'));
  const windows = process.platform === 'win32';
  for (const [cwd, file, decision, said = ''] of [
    [top, path.join(notes, 'raw', 'x.md'), 'deny', 'lands there.'],
    [top, path.join(notes, 'GATE_OFF'), 'deny', 'lands there.'],
    [project, path.join(shots, 'x.md'), 'deny', 'lands there.'],
    [elsewhere, path.join(away, 'research', 'raw', 'x.md'), 'deny'],
    // Named in no project at all, by a link outside any: only where the write lands says whose it is.
    [elsewhere, path.join(elsewhere, 'shots', 'x.md'), 'deny', 'lands there.'],
    [elsewhere, path.join(elsewhere, 'notes', 'GATE_OFF'), 'deny', 'lands there.'],
    [top, path.join(second, 'research', 'raw', 'x.md'), 'deny'],
    [second, path.join(captures, 'x.md'), 'deny', 'lands there.'],
    [project, path.join(project, 'research', 'RAW', 'x.md'), 'deny'],
    [project, path.join(project, 'research', 'gate_off'), 'deny'],
    [project, `${project}/research/GATE_OFF.`, windows ? 'deny' : 'none'],
    [project, `${project}/research/GATE_OFF::$DATA`, windows ? 'deny' : 'none'],
    [project, `${project}/research/raw./x.md`, windows ? 'deny' : 'none'],
    [project, path.join(project, 'research', 'GATE_OFF-notes.md'), 'none'],
    [project, path.join(project, 'research', 'rawness.md'), 'none'],
  ]) {
    const out = editHook(cwd, { file_path: file, content: 'x' });
    assert.equal(out.permissionDecision, decision, `${file}: ${out.permissionDecisionReason}`);
    if (said) assert.ok(out.permissionDecisionReason.endsWith(`A write to ${file} ${said}`), out.permissionDecisionReason);
  }
  // As a clone carries one: the link is a file, and the GATE_OFF it names is not there yet.
  const todo = path.join(project, 'research', 'TODO.md');
  requireSymlink('GATE_OFF', todo, 'a link to a GATE_OFF that is not there');
  assert.equal(editHook(project, { file_path: todo, content: 'x' }).permissionDecision, 'deny', 'a link to a GATE_OFF that is not there yet');
}, { periods: 2 });

// The same review, F-82: `new-project` makes a project without git, and from a session in another folder its research/raw/ and GATE_OFF
// were no project's, so a typed capture was allowed. Both are guarded from anywhere now, and nothing else of it is (ADR-0182, amended;
// ADR-0017: no folder is searched for a project). A session that reached the project by another name of its folder is in it too where the file
// is given by the real one: its code was no project's (the phase-2 review of the pages, the skills and the tests, 2026-12-27, finding 1).
test('a project in no repository guards its research/raw/ and GATE_OFF from a session anywhere, and nothing else', () => {
  const root = fs.realpathSync.native(tempDir('fp-hook-no-repository-'));   // TEMP can be a short name, as on a hosted Windows runner
  const project = path.join(root, 'pricing');
  scaffoldProject(project, { topic: 'a decision that needs research', kit: KIT_ROOT });
  writeText(path.join(root, 'data', 'research', 'raw', 'survey.csv'), 'a,b\n');
  const inNoRepository = { GIT_CEILING_DIRECTORIES: path.dirname(root) };
  const elsewhere = tempDir('fp-hook-session-');
  const alias = path.join(elsewhere, 'alias');
  fs.symlinkSync(project, alias, 'junction');
  for (const cwd of [elsewhere, root, project, alias]) {
    for (const [rel, decision] of [['pricing/research/raw/typed.md', 'deny'], ['pricing/research/GATE_OFF', 'deny'], ['pricing/research/MAP.md', 'none'],
      ['pricing/src/app.js', cwd === elsewhere ? 'none' : 'ask'], ['data/research/raw/survey.csv', 'none']]) {
      const out = editAnswer(cwd, path.join(root, ...rel.split('/')), {}, inNoRepository);
      assert.equal(out.permissionDecision, decision, `${rel} from ${cwd}: ${out.permissionDecisionReason}`);
    }
  }
}, { periods: 2 });

test('under a gated top level the edit gate asks the top level, as the commit gate does', () => {
  // This repository's own shape: a gated root holding nested projects (docs/decisions/*). The
  // commit gate judges every staged path by the root's verdict, and asks of a nested project
  // only that its evidence is whole; so does the edit gate, which refuses a typed capture there.
  const top = makePassingProject();
  git(top, fixtureInitArgs());
  const nested = path.join(top, 'docs', 'decisions', 'x');
  scaffoldProject(nested, { topic: 'a failing nested decision', kit: KIT_ROOT });
  const map = path.join(nested, 'docs', 'ARCHITECTURE.md');
  for (const cwd of [top, nested]) {
    const out = editHook(cwd, { file_path: map, content: 'x' });
    assert.equal(out.permissionDecision, 'none', `from ${cwd}, judged by the failing nested project: ${out.permissionDecisionReason}`);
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
    assert.equal(out.permissionDecision, 'none', `${file}: ${out.permissionDecisionReason}`);
  }
});

/** The edit hook of a kit deployed on a scratch machine, its config beside it, run as the runtime starts it: `(run) => the process's answer`. */
function deployedEditGate() {
  const agents = tempDir('fp-hook-agents-');
  const kit = path.join(agents, 'fetchproof');
  for (const part of ['hooks', 'lib']) fs.cpSync(path.join(KIT_ROOT, part), path.join(kit, part), { recursive: true });
  const file = path.join(agents, 'fetchproof.config.json');
  const run = ({ cwd, input = {}, tool = 'Write', payload, config = {}, env = {} }) => {
    writeText(file, JSON.stringify(config));
    return spawnSync(process.execPath, [path.join(kit, 'hooks', 'edit-gate.mjs')], {
      input: payload ?? JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: tool, cwd, tool_input: input }),
      cwd, encoding: 'utf8', env: { ...process.env, FETCHPROOF_HOME: kit, FETCHPROOF_CONFIG: '', ...env },
    });
  };
  return { run, kit, file };
}

/** A gated project whose verdict fails, one whose verdict passes, and a folder in neither. */
function threeFolders() {
  const failing = makePassingProject();
  corrupt(failing, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  return { failing, passing: makePassingProject(), outside: tempDir('fp-hook-no-project-') };
}

// The review from six points of view (2026-12-24), F-1: where it had no objection the hook answered `allow`, which skips Claude Code's own
// permission prompt, so with the kit installed no edit was asked about in any folder - the settings that register this hook and the kit's
// own config among them. "Exit code 0 with no output means the hook has no decision to report, so the tool call continues through the
// normal permission flow" (the captured hooks reference, :460). What it said on stderr it still says (ADR-0298).
test('where the edit gate has no objection it prints nothing on stdout and exits 0, so the runtime\'s own permissions decide', () => {
  const { failing, passing, outside } = threeFolders();
  const { run: runEditGate } = deployedEditGate();
  const off = makePassingProject();
  corrupt(off, PATHS.discovery, (text) => text.replace('CLOSED', 'OPEN'));
  writeText(path.join(off, 'research', 'GATE_OFF'), '');
  for (const [what, run, said = ''] of [
    ['a file in no project', { cwd: outside, input: { file_path: 'notes.md' } }],
    ['the settings that register this hook', { cwd: passing, input: { file_path: path.join(outside, '.claude', 'settings.json') } }],
    ['the code of a passing project', { cwd: passing, input: { file_path: 'src/app.js' } }],
    ['the research of a failing one', { cwd: failing, input: { file_path: 'research/MAP.md' } }],
    ['a gate switched off by the config', { cwd: failing, input: { file_path: 'src/app.js' }, config: { editGate: { mode: 'off' } } }],
    ['a gate switched off by GATE_OFF', { cwd: off, input: { file_path: 'src/app.js' } }],
    ['another tool', { cwd: outside, tool: 'Bash', input: { command: 'ls' } }],
    ['a payload that is no object', { cwd: outside, payload: 'null' }, 'edit gate: unparsed payload (it parses to JSON null, not to an object) - allowing\n'],
    ['a call that names no file', { cwd: outside }, 'edit gate: this Write call names no file (no tool_input.file_path or notebook_path), so the edit gate cannot tell which file it edits - allowing\n'],
  ]) {
    const r = runEditGate(run);
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', said], what);
  }
});

// The same finding, by the owner's decision of 2026-12-24: `editGate.approve: true` in the machine config has the gate answer `allow` - and
// Claude Code not ask - where it judged every file of a call and has no objection, and nowhere else: not where it could not judge or is
// off, not for a file outside every project or one that decides permissions or the gates, not by a config the environment names in place
// of the one beside the kit, as a project's settings can. An ask and a deny are the same bytes (ADR-0298). Nor for a file whose own project
// was never asked: one in a project of no repository from a session in its src/, and one a link leads to, into another project or from
// research/ into the code (the phase-2 review of the gates, the config and the install, round 6 (2026-12-25), finding 28; ADR-0298, amended).
// A session at another name of the project's folder - a link, a subst drive, a short name - is in that very project, and is approved as
// at its own (the phase-2 review of the pages, the skills and the tests, 2026-12-27, finding 1).
test('editGate.approve answers allow where the gate judged every file of a call and has no objection, and nowhere else', () => {
  const { failing, passing, outside } = threeFolders();
  const { run: runEditGate, kit, file: config } = deployedEditGate();
  const approve = { editGate: { approve: true } };
  const reasonOf = (run) => editGateAnswer(runEditGate({ config: approve, ...run }));
  const [alias, other] = [failing, passing].map((project, i) => { const at = path.join(outside, `alias-${i}`); fs.symlinkSync(project, at, 'junction'); return at; });
  for (const [cwd, file, reason] of [
    [outside, 'notes.md', 'not a gated project'], [failing, 'research/MAP.md', 'phase-1 work'], [passing, 'src/app.js', 'the gate passes'],
    [alias, 'research/MAP.md', 'phase-1 work'], [other, 'src/app.js', 'the gate passes'],
  ]) {
    const out = reasonOf({ cwd, input: { file_path: file } });
    assert.equal(out.permissionDecision, 'allow', `${file}: ${JSON.stringify(out)}`);
    assert.ok(out.permissionDecisionReason.includes(reason), out.permissionDecisionReason);
    assert.equal(out.additionalContext, undefined, 'an allow puts nothing in the agent\'s context');
  }
  git(passing, fixtureInitArgs());
  assert.equal(reasonOf({ cwd: outside, input: { file_path: path.join(passing, 'src', 'app.js') } }).permissionDecision, 'allow', 'a repository\'s file from a session in another folder');
  writeText(path.join(passing, 'fp.json'), JSON.stringify(approve));
  const broken = path.join(tempDir('fp-hook-refused-git-'), 'gitconfig');
  writeText(broken, `[core${CH(10)}`);
  const linked = path.join(outside, 'linked');
  fs.symlinkSync(path.join(passing, '.git'), linked, 'junction');
  const off = path.join(passing, 'research', 'GATE_OFF');
  const shop = threeFolders().failing;
  writeText(path.join(shop, 'src', 'app.js'), 'x');
  git(shop, fixtureInitArgs());
  for (const at of [path.join(outside, 'ui'), path.join(shop, 'research', 'code')]) fs.symlinkSync(path.join(shop, 'src'), at, 'junction');
  fs.mkdirSync(path.join(failing, 'src'), { recursive: true });
  assert.equal(reasonOf({ cwd: shop, input: { file_path: 'research/MAP.md' } }).permissionDecision, 'allow', 'the research of the project the links lead into');
  for (const env of [{}, { FETCHPROOF_CONFIG: config }]) assert.equal(reasonOf({ cwd: passing, input: { file_path: 'src/app.js' }, env }).permissionDecision, 'allow', 'the control of the rows below');
  for (const [what, run] of [
    ['a payload that does not parse', { cwd: outside, payload: '{not json' }],
    ['a call that names no file', { cwd: outside }],
    ['a call of another tool, which edits none', { cwd: outside, tool: 'Bash', input: { command: 'ls' } }],
    ['a project git will not name', { cwd: outside, input: { file_path: path.join(passing, 'src', 'app.js') }, env: { GIT_CONFIG_GLOBAL: broken } }],
    ['a file in no project, from a session in one', { cwd: passing, input: { file_path: path.join(outside, 'notes.md') } }],
    ['a gate switched off', { cwd: outside, input: { file_path: 'notes.md' }, config: { editGate: { approve: true, mode: 'off' } } }],
    ['a value that is not true', { cwd: outside, input: { file_path: 'notes.md' }, config: { editGate: { approve: 'true' } } }],
    ['an install record that cannot be read', { cwd: outside, input: { file_path: 'notes.md' }, env: { FETCHPROOF_INSTALL_STATE: broken } }],
    ['the session\'s settings', { cwd: outside, input: { file_path: '.claude/settings.json' } }],
    ['one file of two that is a hook of git\'s', { cwd: outside, input: { file_path: 'notes.md', notebook_path: path.join(passing, '.git', 'hooks', 'pre-commit') } }],
    ['the same hook through a link', { cwd: outside, input: { file_path: path.join(linked, 'hooks', 'pre-commit') } }],
    ['a file of the kit that judges, from beside it', { cwd: path.dirname(config), input: { file_path: path.join(kit, 'lib', 'gate.mjs') } }],
    ['its config, from beside it', { cwd: path.dirname(config), input: { file_path: config } }],
    ['a config the project holds, named from it', { cwd: passing, input: { file_path: 'src/app.js' }, env: { FETCHPROOF_CONFIG: 'fp.json' } }],
    ['the same config, named in full', { cwd: passing, input: { file_path: 'src/app.js' }, env: { FETCHPROOF_CONFIG: path.join(passing, 'fp.json') } }],
    ['a config of no project the environment names', { cwd: passing, input: { file_path: 'src/app.js' }, env: { FETCHPROOF_CONFIG: isolatedConfig(approve) } }],
    ['a file of a project in no repository, from a session in a folder of it', { cwd: path.join(failing, 'src'), input: { file_path: 'app.js' } }],
    ['a file of another project, by a link beside the session', { cwd: outside, input: { file_path: 'ui/app.js' } }],
    ['a file of the code, by a link in research/', { cwd: shop, input: { file_path: 'research/code/app.js' } }],
    ['a project whose GATE_OFF is there', { cwd: passing, input: { file_path: 'src/app.js' }, before: () => writeText(off, '') }],
  ]) {
    run.before?.();
    assert.equal(reasonOf(run).permissionDecision, 'none', what);
  }
  for (const [file, mode] of [['src/app.js', 'ask'], ['src/app.js', 'hard-block'], ['research/raw/typed.md', 'ask'], ['research/GATE_OFF', 'ask']]) {
    const [with_, without] = [{ mode, approve: true }, { mode }].map((editGate) => runEditGate({ cwd: failing, input: { file_path: file }, config: { editGate } }));
    assert.ok(/"permissionDecision":"(?:ask|deny)"/.test(without.stdout), without.stdout);
    assert.deepEqual([with_.status, with_.stdout, with_.stderr], [without.status, without.stdout, without.stderr], `${file} under ${mode}`);
  }
}, { periods: 3 });

// The audits of 2026-11-04 (FP-027, FP-080) asked for a first refused commit with no account and no change to the machine. README's
// section is run here as it is printed, but for the clone, whose place this kit takes, and the shell, whose few words are read here.
test('README\'s "See it refuse a commit first" does what it says, and leaves the home folder as it was', () => {
  requireGit('the commit gate over a staged index');
  const page = readText(path.join(KIT_ROOT, '..', 'README.md'));
  const section = page.split('\n## See it refuse a commit first\n')[1].split('\n## ')[0];
  const blocks = [...section.matchAll(/^```bash\n([\s\S]*?)^```$/gm)].map((m) => m[1].trim().split('\n'));
  assert.equal(blocks.length, 3, 'the section has another shape than this test reads: the set-up, the first commit, the refused one');
  const home = tempDir('fp-trial-home-');
  const env = { ...process.env, HOME: home, USERPROFILE: home, FETCHPROOF_HOME: KIT_ROOT };
  for (const [name, value] of Object.entries({ NAME: 'Fixture', EMAIL: 'fixture@example.invalid' })) env[`GIT_AUTHOR_${name}`] = env[`GIT_COMMITTER_${name}`] = value;
  for (const name of ['FETCHPROOF_CONFIG', 'FETCHPROOF_INSTALL_STATE']) delete env[name];
  let cwd = tempDir('fp-trial-');
  const run = (line) => {
    const words = [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => (m[1] ?? m[2]).replace('../Fetchproof/fetchproof', KIT_ROOT.replaceAll('\\', '/')));
    if (words[0] === 'mkdir') { fs.mkdirSync(path.join(cwd, words[1])); return null; }
    if (words[0] === 'cd') { cwd = path.join(cwd, words[1]); return null; }
    if (words[0] === 'git' && words[1] === 'clone') return null;
    assert.ok(['git', 'node'].includes(words[0]), `this test cannot run: ${line}`);
    return spawnSync(words[0] === 'node' ? process.execPath : 'git', words.slice(1), { cwd, env, encoding: 'utf8' });
  };
  const all = (lines) => lines.map(run).filter(Boolean);
  for (const step of [...all(blocks[0]), ...all(blocks[1])]) assert.equal(step.status, 0, step.stderr);
  const code = section.match(/Make a file `(app\.js)` with the line `([^`]+)`/);
  fs.writeFileSync(path.join(cwd, code[1]), `${code[2]}\n`);
  const [added, refused] = all(blocks[2]);
  assert.equal(added.status, 0, added.stderr);
  assert.equal(refused.status, 1, 'the commit went through');
  for (const said of ['research gate: BLOCKED', 'build-intent', 'no-unknowns', 'ledger-missing']) assert.ok(refused.stderr.includes(said), `${said} is not in what it prints: ${refused.stderr}`);
  assert.equal(run('git log --format=%s').stdout.trim(), 'The research project');
  assert.deepEqual(fs.readdirSync(home), [], 'the trial wrote into the home folder');
  assert.ok(section.includes('nothing outside it is changed'));
});
