// The runner's own test, in child processes: the false green must not come back
// unnoticed (ADR-0021).
//
// The old runner was synchronous. A fixture holding one FAILING async test printed `ok`,
// then `all tests passed`, then exited 0. That is the defect these tests pin, with the
// old runner standing beside the new one so the difference is demonstrated, not asserted
// from memory.

import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { test, describe, assert, tempDir, fs, path, KIT_ROOT, importTestFiles, LEAKED_GIT_CONTEXT, stripLeakedGitContext, findPython, requirePython, errorCodeOf, dominantFailureCause, requireGit, fixtureInitArgs, folderWindowsReadsAsAnother } from './harness.mjs';
// Read off the namespace, so a missing helper fails its own test, not the file.
import * as harness from './harness.mjs';
import { writeBytes } from '../lib/core.mjs';

describe('harness');

const HARNESS = pathToFileURL(path.join(KIT_ROOT, 'test', 'harness.mjs')).href;

// `env` is merged over this process's own, so a probe can be run under a hostile
// environment (a TMPDIR pointing into the checkout) without losing PATH or HOME.
function runChild(source, env = null) {
  const dir = tempDir('fetchproof-harness-');
  const file = path.join(dir, 'child.mjs');
  fs.writeFileSync(file, source, 'utf8');
  const result = spawnSync(process.execPath, [file], {
    encoding: 'utf8',
    timeout: 30_000,
    windowsHide: true,
    ...(env ? { env: { ...process.env, ...env } } : {}),
  });
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

/** The runner as it used to be: synchronous, catching only a synchronous throw. */
const OLD_RUNNER = `
function runPendingSync(pending, log) {
  let failures = 0;
  for (const entry of pending) {
    try { entry.fn(); log('ok    ' + entry.name); }
    catch (err) { failures += 1; log('FAIL  ' + entry.name); }
  }
  return failures;
}
`;

test('the OLD runner prints ok for a failing async test and exits 0 - the defect', () => {
  const child = runChild(`${OLD_RUNNER}
const pending = [{ name: 'an async test that fails', fn: async () => { throw new Error('boom'); } }];
const failures = runPendingSync(pending, (l) => console.log(l));
console.log(failures ? 'red' : 'all tests passed');
process.exit(0);
`);
  assert.equal(child.status, 0);
  assert.match(child.stdout, /ok {4}an async test that fails/);
  assert.match(child.stdout, /all tests passed/);
});

test('the CURRENT runner awaits it, reports FAIL, and returns a non-zero count', () => {
  const child = runChild(`
import { test, runPending } from ${JSON.stringify(HARNESS)};
test('an async test that fails', async () => { throw new Error('boom'); });
const { failures, failed } = await runPending({ log: (l) => console.log(l) });
console.log('failures=' + failures);
console.log('failed=' + JSON.stringify(failed));
process.exit(failures ? 1 : 0);
`);
  assert.match(child.stdout, /FAIL {2}an async test that fails/);
  assert.match(child.stdout, /failures=1/);
  // The NAMES, not only the count (break-test pass 5, 2026-10-04): a count cannot show one
  // test starting to fail while another starts to pass, and the result file CI publishes
  // carried only the count.
  assert.match(child.stdout, /failed=\["an async test that fails"\]/);
  assert.equal(child.status, 1, 'a red suite must exit non-zero');
});

test('an async assertion that fails after a tick is still caught', () => {
  const child = runChild(`
import { test, runPending, assert } from ${JSON.stringify(HARNESS)};
test('settles late, then fails', async () => {
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(1, 2);
});
const { failures } = await runPending({ log: (l) => console.log(l) });
process.exit(failures ? 1 : 0);
`);
  assert.equal(child.status, 1);
  assert.match(child.stdout, /FAIL {2}settles late, then fails/);
});

test('a test that never settles is killed by the watchdog and attributed', () => {
  const child = runChild(`
process.env.FETCHPROOF_TEST_TIMEOUT = '300';
const { test, runPending } = await import(${JSON.stringify(HARNESS)});
test('never settles', () => new Promise(() => {}));
const { failures } = await runPending({ log: (l) => console.log(l) });
console.log('failures=' + failures);
process.exit(failures ? 1 : 0);
`);
  assert.equal(child.status, 1, 'a hung test must not hang the suite printing nothing');
  assert.match(child.stdout, /FAIL {2}never settles/);
  assert.match(child.stdout, /timed out/);
});

test("a timed-out test's late rejection cannot crash the runner afterwards", () => {
  const child = runChild(`
process.env.FETCHPROOF_TEST_TIMEOUT = '150';
const { test, runPending } = await import(${JSON.stringify(HARNESS)});
test('rejects long after it was judged', () => new Promise((_, reject) => setTimeout(() => reject(new Error('late')), 400)));
test('a healthy test after it', () => {});
const { failures, passed } = await runPending({ log: (l) => console.log(l) });
await new Promise((r) => setTimeout(r, 500));
console.log('survived failures=' + failures + ' passed=' + passed);
process.exit(0);
`);
  assert.match(child.stdout, /survived failures=1 passed=1/);
  assert.equal(child.status, 0);
});

test('a passing suite still passes, and the count is earned', () => {
  const child = runChild(`
import { test, runPending, assert } from ${JSON.stringify(HARNESS)};
test('sync', () => assert.equal(1, 1));
test('async', async () => { await new Promise((r) => setTimeout(r, 10)); assert.equal(2, 2); });
const { failures, passed } = await runPending({ log: () => {} });
console.log('passed=' + passed + ' failures=' + failures);
process.exit(failures ? 1 : 0);
`);
  assert.equal(child.status, 0);
  assert.match(child.stdout, /passed=2 failures=0/);
});

// Found 2026-09-28 (gap sweep): a test file that throws while it is being imported - an
// unwritable TMPDIR, a missing fixture, a read at module scope - aborted the whole RUNNER,
// so no test ran, no count printed, and CI saw "crashed before reporting". The loader now
// returns the failure, and the runner reports it as a named FAIL and runs everything else.
test('a test file that throws at import is returned as broken, not thrown', async () => {
  const dir = tempDir('fp-import-');
  fs.writeFileSync(path.join(dir, 'fine.test.mjs'), 'export const loaded = true;\n');
  fs.writeFileSync(path.join(dir, 'boom.test.mjs'), "throw new Error('boom at import');\n");
  const broken = await importTestFiles(dir, ['boom.test.mjs', 'fine.test.mjs']);
  assert.deepEqual(broken.map((b) => b.file), ['boom.test.mjs']);
  assert.match(broken[0].error.message, /boom at import/);
});

// Found 2026-09-28 (break-test): with GIT_DIR and GIT_WORK_TREE exported - a wrapper that
// saved `git rev-parse --git-dir` once, a hook that runs the tests - every scratch
// repository the suite built was bypassed and the fixture commits landed in the
// repository the variables named instead: a "the corpus" commit appeared on the host
// repository's own branch, carrying its __pycache__. The harness now strips the leaked
// git context from its process before any test runs; this pins the strip of the list as
// written. It said it pinned the list against a variable git adds, and the list lacked
// GIT_COMMON_DIR, under which git took every fixture's config, hooks and objects from the
// repository it names (the phase-2 review of the tests and harness, round 5, 2026-11-27,
// finding 1): selftest-cli's test of a fixture's repository asks git for its own list. That
// list differs by git: 2.11 to 2.39 print GIT_INTERNAL_SUPER_PREFIX, which the harness's lacked,
// so on such a git every full run was red and the commit gate refused every kit commit (round 6,
// 2026-12-23, finding 4).
test('the suite strips a leaked git context, and only that', () => {
  const env = {
    PATH: '/usr/bin',
    GIT_DIR: '/elsewhere/.git',
    GIT_WORK_TREE: '/elsewhere',
    GIT_INDEX_FILE: '/elsewhere/index',
    GIT_COMMON_DIR: '/elsewhere/.git',
    GIT_REFERENCE_BACKEND: 'files:///elsewhere/.git',
    GIT_CONFIG_PARAMETERS: "'core.hooksPath=/elsewhere'",
    GIT_INTERNAL_SUPER_PREFIX: 'elsewhere/',
    UNRELATED: 'kept',
  };
  const removed = stripLeakedGitContext(env);
  assert.deepEqual(removed.sort(),
    ['GIT_COMMON_DIR', 'GIT_CONFIG_PARAMETERS', 'GIT_DIR', 'GIT_INDEX_FILE', 'GIT_INTERNAL_SUPER_PREFIX', 'GIT_REFERENCE_BACKEND', 'GIT_WORK_TREE'],
    "the names removed are not the list's names this environment holds: one is missing from the list, or one absent from the environment was reported");
  for (const name of LEAKED_GIT_CONTEXT) {
    assert.equal(name in env, false, `${name} survived the strip`);
  }
  assert.equal(env.UNRELATED, 'kept', 'the strip touches nothing but git context');
  assert.equal(env.PATH, '/usr/bin', 'the strip touches nothing but git context');

  // The module already applied itself to the real process this run is part of, so a
  // leaked context cannot survive into any git child the suite spawns.
  for (const name of LEAKED_GIT_CONTEXT) {
    assert.equal(name in process.env, false,
      `${name} is still in this process's environment: the strip at module scope did not run`);
  }
});

// The phase-2 review of the tests and harness, round 6, 2026-12-23, finding 3: a Windows sh hands a program a name it
// exported in two spellings - `git_dir` and GIT_DIR - as two entries, and node's delete takes one, so the strip said
// GIT_DIR was removed while git read the other: a fixture's commit and identity landed in the repository it named. Such an
// environment is stood in for here as process.env answers for one on Windows - a name in any letter case, one entry a
// delete - so every host asks it; selftest-cli's test makes the real one through a Windows sh.
test('the strip removes every spelling of a name Windows holds twice, and reports the name once', () => {
  const held = [['git_dir', '/elsewhere/.git'], ['PATH', '/usr/bin'], ['GIT_DIR', '/elsewhere/.git'], ['Git_Common_Dir', '/elsewhere/.git']];
  const at = (name) => held.findIndex(([spelled]) => spelled.toUpperCase() === String(name).toUpperCase());
  const env = new Proxy({}, {
    has: (_, name) => at(name) !== -1,
    deleteProperty: (_, name) => { if (at(name) !== -1) held.splice(at(name), 1); return true; },
  });
  assert.deepEqual(stripLeakedGitContext(env), ['GIT_DIR', 'GIT_COMMON_DIR']);
  assert.deepEqual(held, [['PATH', '/usr/bin']], 'a spelling git reads as the name is still there');
});

// Found 2026-09-28 (break-test): a full run made ~1,400 scratch directories - about
// 100 MB - and removed almost none, so /tmp grew without bound on a machine that runs
// the suite (and where /tmp is tmpfs, the growth is RAM). The harness now removes
// exactly the directories its own process created, on exit, whatever the exit was.
test('a run takes its scratch with it when it ends', () => {
  const child = runChild(`
import { tempDir, fs } from ${JSON.stringify(HARNESS)};
const dir = tempDir('fp-leakprobe-');
fs.writeFileSync(dir + '/proof.txt', 'scratch');
console.log(dir);
`);
  assert.equal(child.status, 0, `the probe child failed:\n${child.stderr}`);
  // Any absolute path: a Windows temp dir is C:\...\fp-leakprobe-*, often in 8.3 short form,
  // and console.log ends its line with CRLF there.
  const dir = child.stdout.trim().split(/\r?\n/).pop();
  assert.ok(path.isAbsolute(dir) && dir.includes('fp-leakprobe-'), `the probe child did not report its scratch dir: ${child.stdout}`);
  assert.equal(fs.existsSync(dir), false,
    `the scratch dir ${dir} outlived the process that made it - every run leaks its scratch`);
});

// Found 2026-09-29 (break-test). A TMPDIR that resolves INSIDE the checkout - `TMPDIR=.`
// is the plainest spelling - put the suite's scratch in the tree the suite JUDGES, and
// `doctor`'s own secret scan then reported the credential-shaped fixtures every test
// writes: F26 went red on a machine that had merely exported an unusual temp folder. The
// suite's scratch cannot live in the thing being judged, so it moves to the platform
// default and says so.
//
// Where that default cannot be used - a read-only container, a Windows image whose users may
// not write C:\Windows\Temp - the child can make no scratch at all, and this was red on a
// healthy kit, after the operator had pointed TMPDIR elsewhere as the runner told them to. It
// may say so there, naming the default, and still puts nothing in the checkout (the phase-2
// review of the tests and harness, round 7, 2026-12-23, finding 9). And the notice names the
// variables Windows reads: Node there takes TEMP and TMP, and no TMPDIR (finding 15).
test('scratch never lands inside the checkout, whatever TMPDIR points at', () => {
  const repoRoot = path.resolve(KIT_ROOT, '..');
  const listed = () => fs.readdirSync(repoRoot).sort();
  const before = listed();
  const child = runChild(`
import { tempDir, fs } from ${JSON.stringify(HARNESS)};
const dir = tempDir('fp-inside-probe-');
fs.writeFileSync(dir + '/proof.txt', 'scratch');
console.log(dir);
`, { TMPDIR: repoRoot, TEMP: repoRoot, TMP: repoRoot });

  assert.deepEqual(listed(), before, 'something was left in the checkout');
  const moved = /is inside this checkout, so this run's scratch goes to (.+) instead\. (.+)/.exec(child.stderr);
  assert.ok(moved, `the move was silent, so nobody learns why their TMPDIR was not used:\n${child.stderr}`);
  assert.equal(moved[2].trim(), 'Point TMPDIR (TEMP and TMP on Windows) outside the repository and this stops.');
  if (child.status !== 0) {
    const refused = /^\w*Error: [A-Z]+: .*?, \w+ '(.+)'/m.exec(child.stderr);
    assert.ok(refused?.[1].startsWith(moved[1]), `the probe child failed, and not for the default temp folder:\n${child.stderr}`);
    return;
  }
  const dir = child.stdout.trim().split(/\r?\n/).pop();
  assert.ok(path.isAbsolute(dir) && dir.includes('fp-inside-probe-'), `the probe child did not report its scratch dir: ${child.stdout}`);
  // Not realpath'd: the child takes its scratch with it when it ends, so the directory is
  // already gone by now. mkdtemp hands back an absolute path with no symlink in it, and the
  // question is only whether it sits under the checkout.
  const rel = path.relative(repoRoot, dir);
  const inside = rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  assert.equal(inside, false, `scratch went to ${dir}, inside the checkout the suite judges`);
});

// Found 2026-10-04 (break-test pass 4, F3). A TMPDIR naming a folder that does not exist yet
// is created on purpose - a CI job exports RUNNER_TEMP before creating it, and mkdtemp at
// module scope would otherwise abort the runner - and the run left the folder behind, empty:
// `TMPDIR=/nonexistent/dir/xyz` left /nonexistent/dir/xyz, and a relative TMPDIR an empty
// folder inside the checkout. What the run created is the run's to remove, and only that:
// a folder that existed before is never touched, and one something else used meanwhile stays.
test('a temp folder the run had to create goes with its scratch, and only while empty', () => {
  const outside = tempDir('fp-created-base-');
  const asked = path.join(outside, 'missing', 'deeper');
  const env = { TMPDIR: asked, TEMP: asked, TMP: asked };
  const probe = (extra) => runChild(`
import { tempDir, fs, path } from ${JSON.stringify(HARNESS)};
const dir = tempDir('fp-created-probe-');
fs.writeFileSync(path.join(dir, 'proof.txt'), 'scratch');
${extra}
console.log(path.dirname(dir));
`, env);

  let child = probe('');
  assert.equal(child.status, 0, `the probe child failed:\n${child.stderr}`);
  const used = path.resolve(child.stdout.trim().split(/\r?\n/).pop());
  assert.equal(used, path.resolve(asked), 'the probe did not use the folder it was given');
  assert.equal(fs.existsSync(path.join(outside, 'missing')), false, 'the run left the folder it created');
  assert.ok(fs.existsSync(outside), 'a folder that existed before the run is not the run\'s to remove');

  // Something else put a file in the created folder meanwhile: the folder stays, with it.
  child = probe(`fs.writeFileSync(path.join(path.dirname(dir), 'somebody-elses.txt'), 'kept');`);
  assert.equal(child.status, 0, `the probe child failed:\n${child.stderr}`);
  assert.equal(fs.readFileSync(path.join(asked, 'somebody-elses.txt'), 'utf8'), 'kept', 'a folder holding somebody else\'s file was removed');
});

// Found 2026-10-04 by an external review of the fix above: the folders were recorded as
// created BEFORE the mkdir, from an existence check, so a process that created the same
// missing chain in between was never seen - this run made nothing, recorded everything, and
// removed the other process's empty folder at exit. A non-recursive rmdir protects contents,
// not ownership. Ownership is the mkdir that succeeded, so that is what gets recorded.
test('a folder another process created between the check and the mkdir is not this run\'s to remove', () => {
  const outside = tempDir('fp-raced-base-');
  const asked = path.join(outside, 'missing', 'deeper');
  const child = runChild(`
import { createTempFolder, fs } from ${JSON.stringify(HARNESS)};
// The other process wins the race: the folder exists by the time this run's mkdir runs.
createTempFolder(${JSON.stringify(asked)}, { mkdir: (p) => { fs.mkdirSync(p); fs.mkdirSync(p); } });
console.log('made');
`);
  assert.equal(child.status, 0, `the probe child failed:\n${child.stderr}`);
  assert.ok(fs.existsSync(asked), 'the run removed a folder another process created');
});

// Found 2026-10-04 by the second external review: a mkdir that failed part-way (ENOSPC on
// the third of three missing ancestors) threw before the deepest-first sort ran, so the two
// folders already recorded were tried shallowest first - the parent refused while its child
// stood, the child went, and the parent was left behind, empty.
test('ancestors created before a mkdir failed part-way are still removed, deepest first', () => {
  const outside = tempDir('fp-partial-base-');
  const asked = path.join(outside, 'one', 'two', 'three');
  const child = runChild(`
import { createTempFolder, fs } from ${JSON.stringify(HARNESS)};
try {
  createTempFolder(${JSON.stringify(asked)}, { mkdir: (p) => {
    if (p.endsWith('three')) { const err = new Error('no room'); err.code = 'ENOSPC'; throw err; }
    fs.mkdirSync(p);
  } });
} catch (err) { console.log('threw ' + err.code); }
`);
  assert.equal(child.status, 0, `the probe child failed:\n${child.stderr}`);
  assert.match(child.stdout, /threw ENOSPC/, 'the failure still reaches the caller');
  assert.equal(fs.existsSync(path.join(outside, 'one')), false, 'the run left an ancestor it created');
});

// The phase-2 review of the tests and harness, round 5 (2026-11-27), finding 4: the runner's temp check passed a temp
// folder named for a Windows device, or one whose name ends in a space - Node makes such a folder through its long-path
// spelling, and git refuses every path through it - so each test that made a repository in the scratch failed, and the
// red summary named no cause. The check judges each folder name first, by the kit's own rule for a name Windows reads
// as another (ADR-0267): asked here as Windows on every platform, as writeBytes' tests ask it, and held to writeBytes'
// answer for a last name, so the two cannot part. Asked of a fixed folder, not the host's: there it was red off Windows
// where the temp folder's path holds such a name, `/aux/tmp`, though the run goes on there (round 6, 2026-12-23,
// finding 6) - so the names are written below a folder of such a name, on every host.
test('a folder name Windows reads as another is found anywhere in the temp folder, by the rule the kit writes by', () => {
  const B = String.fromCharCode(92);
  const win = (dir) => folderWindowsReadsAsAnother(dir, { platform: 'win32' });
  const found = [
    [`E:${B}Temp${B}NUL`, 'NUL', 'WINDOWS_DEVICE_NAME'],
    ['E:/Temp/nul', 'nul', 'WINDOWS_DEVICE_NAME'],
    [`E:${B}Temp${B}CON${B}inner`, 'CON', 'WINDOWS_DEVICE_NAME'],
    [`E:${B}aux.d${B}Temp`, 'aux.d', 'WINDOWS_DEVICE_NAME'],
    [`E:${B}Temp${B}CONOUT$`, 'CONOUT$', 'WINDOWS_DEVICE_NAME'],
    [`E:${B}Temp${B}COM1`, 'COM1', 'WINDOWS_DEVICE_NAME'],
    [`${B}${B}server${B}share${B}Temp${B}LPT0`, 'LPT0', 'WINDOWS_DEVICE_NAME'],
    [`${B}${B}?${B}E:${B}Temp${B}PRN`, 'PRN', 'WINDOWS_DEVICE_NAME'],
    ['/tmp/fp/NUL', 'NUL', 'WINDOWS_DEVICE_NAME'],
    [`E:${B}Temp${B}x `, 'x ', 'WINDOWS_TRAILING_DOT'],
    [`E:${B}Temp${B}NUL ${B}inner`, 'NUL ', 'WINDOWS_TRAILING_DOT'],
    ['E:/Temp/dot./inner', 'dot.', 'WINDOWS_TRAILING_DOT'],
  ];
  for (const [dir, name, code] of found) {
    assert.deepEqual(win(dir), { name, code }, `${JSON.stringify(dir)} asked as Windows`);
    assert.equal(folderWindowsReadsAsAnother(dir, { platform: 'linux' }), null, `off Windows ${JSON.stringify(dir)} is an ordinary path`);
  }
  for (const dir of [`E:${B}Temp`, 'E:/Temp/nulx/con-x', `E:${B}Temp${B}.hidden`, `E:${B}Temp${B}a.b`, `E:${B}`, `${B}${B}server${B}share`, `${B}${B}?${B}E:${B}Temp`]) {
    assert.equal(win(dir), null, `${JSON.stringify(dir)} asked as Windows`);
  }
  const scratch = path.join(tempDir('fp-temp-names-'), 'aux.d');
  fs.mkdirSync(scratch);
  for (const name of ['NUL', 'nul.txt', 'CON .txt', 'COM0', 'conout$', 'x ', 'dot.', 'ordinary', 'nulx', '.hidden']) {
    let refused = null;
    try { writeBytes(path.join(scratch, name), 'x', null, { platform: 'win32' }); } catch (err) { refused = err.code; }
    assert.equal(win(`E:${B}Temp${B}${name}`)?.code ?? null, refused, `${JSON.stringify(name)}: the temp check and writeBytes judge it apart`);
  }
});

// The phase-2 review of the tests and harness, round 7, 2026-12-23, finding 6: Git for Windows' shell drops an apostrophe
// from a path Node hands it without quotes, so under a temp folder like C:\Users\O'Brien\AppData\Local\Temp the tests
// that start a script there were red on a healthy kit. The runner refuses such a folder, on Windows alone. A brace is read
// there as the start of a pattern, `{x}` as `x`, but not in a path with a space, which Node gives it in quotes (round 8,
// 2026-12-24, finding 5).
test("a temp folder whose path holds an apostrophe, or a brace and no space, is one Git for Windows' shell can misread, on Windows alone", () => {
  assert.equal(typeof harness.gitsShellMisreads, 'function', 'the harness cannot tell a folder that shell can misread');
  for (const [dir, misread] of [["C:/Users/O'Brien/AppData/Local/Temp", true], ["E:/a b's/Temp", true], ['C:/Users/O Brien/AppData/Local/Temp', false], ['E:/Temp', false],
    ['E:/Temp/{8F0B-11}', true], ['E:/a{b/Temp', true], ['E:/a b/{x}', false], ['E:/a}b/Temp', false]]) {
    assert.equal(harness.gitsShellMisreads(dir, { platform: 'win32' }), misread, dir);
    for (const platform of ['linux', 'darwin']) assert.equal(harness.gitsShellMisreads(dir, { platform }), false, `${dir} on ${platform}`);
  }
});

// The same round, finding 3: where WSL's `bash.exe` is on PATH, as Windows puts it in System32, four tests took it by the
// bare name and handed it Windows paths, which it cannot open, and a fifth its scripts. Git for Windows' own is found first,
// from the folder git runs its programs from, wherever it is installed; the bare name is what is left where it does not
// answer.
test("a test's bash on Windows is Git's own before the one on PATH, which may be WSL's", () => {
  assert.equal(typeof harness.gitsOwnShell, 'function', 'the harness does not look for Git\'s own shell');
  const B = String.fromCharCode(92);
  const host = (execPath, ...works) => {
    const asked = [];
    const run = (program, args) => {
      asked.push(program);
      if (program === 'git' && args[0] === '--exec-path') return execPath ? { status: 0, stdout: `${execPath}\n` } : { status: null, stdout: null };
      return works.includes(program) ? { status: 0, stdout: 'ok\n' } : { status: null, stdout: null };
    };
    return { run, asked };
  };
  const own = `D:${B}Tools${B}Git${B}bin${B}bash.exe`;
  const usual = `C:${B}Program Files${B}Git${B}usr${B}bin${B}bash.exe`;
  const at = 'D:/Tools/Git/mingw64/libexec/git-core';
  for (const [what, { run }, found] of [
    ["Git's own beside WSL's", host(at, own, 'bash'), own],
    ['git not on PATH', host('', usual, 'bash'), usual],
    ["no Git shell that answers", host(at, 'bash'), 'bash'],
    ['no bash at all', host(at), null],
  ]) assert.equal(harness.gitsOwnShell('bash', { run, platform: 'win32' }), found, what);
  const elsewhere = host('/usr/libexec/git-core', 'bash');
  assert.equal(harness.gitsOwnShell('bash', { run: elsewhere.run, platform: 'linux' }), 'bash');
  assert.equal(elsewhere.asked.join(), 'bash', 'off Windows the bare name is asked, and nothing else');
  // A 'bash' with a pattern after it is a label beside what is looked for in a text, as in support-policy.test.mjs: nothing is started.
  const dir = path.join(KIT_ROOT, 'test');
  const picks = fs.readdirSync(dir).filter((name) => name.endsWith('.test.mjs') && /(?:\[|Sync\(|spawn\()\s*'bash'(?!\s*,\s*\/)/.test(fs.readFileSync(path.join(dir, name), 'utf8')));
  assert.deepEqual(picks, [], 'these take the bash on PATH by its bare name: ask gitsOwnShell');
});

// Found 2026-09-28 (Arena break test 7): findPython took the first of `python`, `python3`
// that answered --version, and never read the version. On the most common Linux and older
// macOS layout - `python` an alias for 2.7 or 3.8, `python3` the real one - every
// cross-language test ran the old interpreter and failed with its syntax errors, although
// lib/runtime.mjs checkPython, which the kit itself uses, would have picked python3.
test('findPython picks the interpreter checkPython would, and none too old', () => {
  const hosts = (versions) => (exe) => (versions[exe]
    ? { status: 0, stdout: exe === 'python' && versions[exe].startsWith('2.') ? '' : `Python ${versions[exe]}\n`,
      stderr: versions[exe].startsWith('2.') ? `Python ${versions[exe]}\n` : '' }
    : { error: Object.assign(new Error(`spawn ${exe} ENOENT`), { code: 'ENOENT' }) });
  assert.equal(findPython({ run: hosts({ python: '2.7.18', python3: '3.12.1' }) }), 'python3');
  assert.equal(findPython({ run: hosts({ python: '3.8.10', python3: '3.12.1' }) }), 'python3');
  assert.equal(findPython({ run: hosts({ python: '3.12.1' }) }), 'python', 'a Windows host has only `python`');
  assert.equal(findPython({ run: hosts({ python: '3.8.10' }) }), null, 'an interpreter too old for the runners was chosen');
  assert.equal(findPython({ run: hosts({}) }), null);
});

// Found 2026-10-04 (break-test pass 4, F2): a host whose python3 is 3.8, or a stub that exits
// 1, was reported as "no python or python3 on this host" - the one message, whatever
// checkPython had actually found. The operator on Ubuntu 20.04 reads "no python" with a
// python3 on PATH and looks in the wrong place; the detail checkPython already composes
// names the interpreter and the floor.
test('requirePython names the interpreter it rejected, not only its absence', () => {
  const hosts = (versions) => (exe) => (versions[exe]
    ? { status: 0, stdout: `Python ${versions[exe]}\n`, stderr: '' }
    : { error: Object.assign(new Error(`spawn ${exe} ENOENT`), { code: 'ENOENT' }) });
  assert.equal(requirePython('the probe', { run: hosts({ python3: '3.12.1' }) }), 'python3', 'a usable interpreter is returned as before');
  assert.throws(() => requirePython('the probe', { run: hosts({ python3: '3.8.10' }) }),
    (err) => err.name === 'Unsupported' && err.code === 'PYTHON-NOT-FOUND' && /python3 3\.8\.10; the conformance runners need 3\.11\+/.test(err.reason) && /the probe cannot be checked/.test(err.reason));
  assert.throws(() => requirePython('the probe', { run: hosts({}) }),
    (err) => err.name === 'Unsupported' && /no python on PATH/.test(err.reason));
});

// Found 2026-09-29 (break-test): with TMPDIR on a 1 MiB volume - a full disk, a small
// tmpfs, a CI runner that ran out of space - the suite printed `585 passed, 653 failed`,
// 646 of those failures `ENOSPC: no space left on device`, and NOTHING named the cause.
// stderr was empty and the runner's own temp probe passed, because that probe only
// creates and removes an EMPTY directory, which fits in no room at all. This is the same
// defect the read-only-TMPDIR fix closed on 2026-09-28 (541 x EACCES, one cause, never
// stated), reached by capacity rather than by permission. The runner now tallies the
// error code each failure opens with, so a red suite can say which machine is broken.
test('failures are tallied by the error code they open with, and nothing else is', () => {
  const child = runChild(`
import { test, runPending } from ${JSON.stringify(HARNESS)};
test('the disk is full', () => { throw new Error('ENOSPC: no space left on device, write'); });
test('still full', () => { throw new Error('ENOSPC: no space left on device, write'); });
test('a genuine assertion', () => { throw new Error('expected 1 to equal 2'); });
const { failures, errorCodes } = await runPending({ log: () => {} });
console.log(JSON.stringify({ failures, errorCodes }));
process.exit(1);
`);
  const out = JSON.parse(child.stdout.trim().split(/\r?\n/).pop());
  assert.equal(out.failures, 3, 'all three failures still count, whatever their shape');
  assert.deepEqual(out.errorCodes, [{ code: 'ENOSPC', count: 2 }],
    'a failure with no error code must not be invented one');
});

test('errorCodeOf reads the code a libuv message opens with, and nothing else', () => {
  assert.equal(errorCodeOf(new Error('ENOSPC: no space left on device, write')), 'ENOSPC');
  assert.equal(errorCodeOf(new Error("EACCES: permission denied, mkdir '/tmp/x'")), 'EACCES');
  assert.equal(errorCodeOf(new Error('expected 1 to equal 2')), null, 'an assertion is prose, not a code');
  assert.equal(errorCodeOf(new Error('test timed out after 60000ms')), null, 'the watchdog message is not a code');
  assert.equal(errorCodeOf(new Error('')), null);
  assert.equal(errorCodeOf(null), null, 'a failure with no error at all must not throw here');
});

test('one code behind most of a red suite is named; a minority of one is not', () => {
  // The measured case: a 1 MiB TMPDIR, 646 of 653 failures ENOSPC.
  assert.deepEqual(
    dominantFailureCause({ failures: 653, errorCodes: [{ code: 'ENOSPC', count: 646 }] }),
    { code: 'ENOSPC', count: 646, share: 646 / 653 });
  assert.equal(dominantFailureCause({ failures: 653, errorCodes: [{ code: 'ENOSPC', count: 3 }] }), null,
    'three of 653 is not one cause, and saying so would send the reader to the wrong place');
  assert.equal(dominantFailureCause({ failures: 2, errorCodes: [{ code: 'ENOSPC', count: 2 }] }), null,
    'two failures are not a pattern');
  assert.equal(dominantFailureCause({ failures: 0, errorCodes: [] }), null);
  assert.equal(dominantFailureCause({}), null, 'an absent tally must not throw');
  // Unsorted input is answered by the largest code, not whichever arrived first.
  assert.equal(dominantFailureCause({
    failures: 10,
    errorCodes: [{ code: 'EACCES', count: 2 }, { code: 'ENOSPC', count: 8 }],
  }).code, 'ENOSPC');
});

// Found 2026-09-29 (Arena break test): scratch cleanup ran on 'exit' only, and 'exit' does not
// run when the process is killed by a signal - one Ctrl-C left 110 scratch directories behind.
// On Windows a kill() from outside is TerminateProcess, which no listener sees, so the test returned
// there having asserted nothing and printed ok (independent audit 2026-11-04, FP-040 (C-3)). There
// the child now raises the event on itself, when told: the listener is what this pins, and on
// Windows it is what a Ctrl-C reaches, as SIGINT.
test('a run stopped by SIGTERM or SIGINT still removes its scratch, and exits 128+signal', async () => {
  const { spawn } = await import('node:child_process');
  const { pathToFileURL } = await import('node:url');
  const harnessUrl = pathToFileURL(path.join(KIT_ROOT, 'test', 'harness.mjs')).href;
  const windows = process.platform === 'win32';
  for (const [signal, code] of [['SIGTERM', 143], ['SIGINT', 130]]) {
    // No listener, and the child goes on to exit 0: a failure at once, not at the watchdog.
    const raise = windows ? `process.stdin.once('data', () => { process.emit(${JSON.stringify(signal)}, ${JSON.stringify(signal)}); process.exit(0); }); ` : '';
    const child = spawn(process.execPath, ['--input-type=module', '-e',
      `const h = await import(${JSON.stringify(harnessUrl)}); console.log(h.tempDir('fp-signal-')); ${raise}setInterval(() => {}, 1000);`],
    { stdio: [windows ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    let out = '';
    const dir = await new Promise((resolveDir, reject) => {
      child.stdout.on('data', (d) => { out += d; if (out.includes('\n')) resolveDir(out.trim()); });
      child.on('exit', () => reject(new Error(`child exited before printing its scratch dir: ${out}`)));
    });
    assert.ok(fs.existsSync(dir), `the child did not create ${dir}`);
    const exited = new Promise((r) => child.on('exit', (status, sig) => r({ status, sig })));
    if (windows) child.stdin.write('stop\n');
    else child.kill(signal);
    const { status, sig } = await exited;
    assert.equal(fs.existsSync(dir), false, `${signal} left ${dir} behind`);
    assert.equal(status, code, `${signal}: exit ${status} (signal ${sig}), expected ${code}`);
  }
});

// A host whose global git config names an `init.templateDir` (what `pre-commit
// init-templatedir` writes) hands every `git init` the template's hooks. The kit's hook
// hands on to the repository's own (ADR-0112), so a fixture carrying the host's failing
// pre-commit reported seven allowed commits as refused (found 2026-10-02, break-test).
test('a fixture repository is initialised without the host\'s init.templateDir', () => {
  requireGit('initialising a fixture repository under a hostile global config');
  const template = tempDir('fp-template-');
  fs.mkdirSync(path.join(template, 'hooks'), { recursive: true });
  fs.writeFileSync(path.join(template, 'hooks', 'pre-commit'), '#!/bin/sh\nexit 1\n');
  const home = tempDir('fp-template-home-');
  const cfg = path.join(home, 'gitconfig');
  fs.writeFileSync(cfg, `[init]\n\ttemplateDir = ${template.replace(/\\/g, '/')}\n`);
  const env = { ...process.env, HOME: home, USERPROFILE: home, GIT_CONFIG_GLOBAL: cfg, GIT_CONFIG_NOSYSTEM: '1' };
  stripLeakedGitContext(env);   // mutates in place; returns the names it removed

  // The probe: a plain init on this host copies the template's hook.
  const plain = tempDir('fp-template-plain-');
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: plain, env }).status, 0);
  assert.equal(fs.existsSync(path.join(plain, '.git', 'hooks', 'pre-commit')), true, 'the probe did not reproduce: git init ignored init.templateDir');

  const fixture = tempDir('fp-template-fixture-');
  const r = spawnSync('git', fixtureInitArgs(), { cwd: fixture, env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.existsSync(path.join(fixture, '.git', 'HEAD')), true, 'the fixture was not initialised');
  assert.equal(fs.existsSync(path.join(fixture, '.git', 'hooks', 'pre-commit')), false, 'the fixture repository carries the host\'s template hook');
});

// Found 2026-10-02 (outside review, on a Windows machine without Developer Mode): a file
// symlink needs a privilege there, and six tests made one with `fs.symlinkSync` unguarded,
// so the collect group went red with EPERM on a host where the code under test never ran.
// The privilege is a host prerequisite like Python (ADR-0108): `requireSymlink` reports it
// as UNSUP with the reason, and the runner counts it apart from a failure. The seam
// `FETCHPROOF_TEST_NO_SYMLINK=1` reproduces the refusal on every platform.
test('requireSymlink reports a refused file symlink as UNSUP, not as a failed test', () => {
  const source = `
    import { test, runPending, requireSymlink, tempDir, fs, path } from ${JSON.stringify(HARNESS)};
    const dir = tempDir('fp-symlink-');
    fs.writeFileSync(path.join(dir, 'real.txt'), 'x');
    test('links a file', () => { requireSymlink(path.join(dir, 'real.txt'), path.join(dir, 'link.txt'), 'the link case'); });
    const r = await runPending();
    console.log(JSON.stringify({ failures: r.failures, passed: r.passed, unsupported: r.unsupported }));
  `;
  const refused = runChild(source, { FETCHPROOF_TEST_NO_SYMLINK: '1' });
  assert.equal(refused.status, 0, refused.stderr);
  const seen = JSON.parse(refused.stdout.trim().split('\n').pop());
  assert.equal(seen.failures, 0, 'a refused symlink was counted as a failure');
  assert.equal(seen.passed, 0, 'a refused symlink passed having asserted nothing');
  assert.equal(seen.unsupported.length, 1);
  assert.equal(seen.unsupported[0].code, 'SYMLINK-NOT-PERMITTED');
  assert.match(seen.unsupported[0].reason, /Developer Mode/);
  assert.match(seen.unsupported[0].reason, /the link case cannot be checked/);
  assert.match(refused.stdout, /^UNSUP .*links a file/m);

  // Without the seam the link is made where the host allows it, and the host that refuses
  // reports the same UNSUP from the real EPERM.
  const allowed = runChild(source, { FETCHPROOF_TEST_NO_SYMLINK: '' });
  assert.equal(allowed.status, 0, allowed.stderr);
  const real = JSON.parse(allowed.stdout.trim().split('\n').pop());
  assert.equal(real.failures, 0, 'a real file symlink was a failure');
  assert.ok((real.passed === 1 && real.unsupported.length === 0) || (real.passed === 0 && real.unsupported[0]?.code === 'SYMLINK-NOT-PERMITTED'),
    `expected one pass or one SYMLINK-NOT-PERMITTED: ${JSON.stringify(real)}`);
});

// Independent audit 2026-11-04, FP-013 (C-1): `node fetchproof/test/provenance.test.mjs` printed
// nothing and exited 0, and `node --test` on the file printed `pass 1`, because test() only queues
// and bin/selftest.mjs is the one caller of runPending. The harness now refuses such an entry before
// the file's own code runs. A script that is not a test file still imports the harness and runs
// what it queues - every child of this file is one - and under -e an argument is not an entry.
test('a test file run on its own, or under node --test, exits 2 naming its command, and none of its code runs', () => {
  const dir = tempDir('fp-entry-');
  const loaded = path.join(dir, 'loaded.txt');
  const ran = path.join(dir, 'ran.txt');
  const source = `import fs from 'node:fs';
import { test, runPending } from ${JSON.stringify(HARNESS)};
fs.writeFileSync(${JSON.stringify(loaded)}, 'x');
test('writes a marker', () => fs.writeFileSync(${JSON.stringify(ran)}, 'x'));
if (process.env.FP_ENTRY_RUN === '1') await runPending({ log: () => {} });
`;
  const spawnIn = (args, env = {}) => spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8', timeout: 30_000, windowsHide: true, env: { ...process.env, ...env } });
  const nothingRan = (what) => {
    assert.equal(fs.existsSync(loaded), false, `${what}: the test file's own code ran`);
    assert.equal(fs.existsSync(ran), false, `${what}: a test ran`);
  };
  fs.writeFileSync(path.join(dir, 'sample.test.mjs'), source);

  const alone = spawnIn([path.join(dir, 'sample.test.mjs')]);
  assert.equal(alone.status, 2, `a test file run on its own exited ${alone.status}:\n${alone.stdout}${alone.stderr}`);
  assert.match(alone.stderr, /sample\.test\.mjs was run on its own/);
  assert.match(alone.stderr, /selftest\.mjs"? sample\s*$/m, 'the refusal does not name the command that runs the file');
  nothingRan('node sample.test.mjs');

  const underNodeTest = spawnIn(['--test', path.join(dir, 'sample.test.mjs')]);
  assert.notEqual(underNodeTest.status, 0, `node --test read the file as a pass:\n${underNodeTest.stdout}`);
  nothingRan('node --test sample.test.mjs');

  // The harness is not refused to scripts: one that is not a test file loads and runs its test.
  fs.writeFileSync(path.join(dir, 'sample-child.mjs'), source);
  const child = spawnIn([path.join(dir, 'sample-child.mjs')], { FP_ENTRY_RUN: '1' });
  assert.equal(child.status, 0, child.stderr);
  assert.ok(fs.existsSync(loaded) && fs.existsSync(ran), 'a script importing the harness was refused');
  fs.rmSync(loaded);
  fs.rmSync(ran);
  const evaluated = spawnIn(['--input-type=module', '-e', source, 'named-like.test.mjs'], { FP_ENTRY_RUN: '1' });
  assert.equal(evaluated.status, 0, `under -e an argument named like a test file was read as the entry:\n${evaluated.stderr}`);
  assert.ok(fs.existsSync(ran), 'the evaluated script did not run its test');
});

test('directRunRefusal reads the entry module and node\'s test runner, and nothing else', async () => {
  const { directRunRefusal } = await import('./harness.mjs');
  const node = process.execPath;
  const entry = path.join(KIT_ROOT, 'test', 'provenance.test.mjs');
  const refused = (argv, execArgv = [], env = {}) => directRunRefusal({ argv, execArgv, env });
  assert.deepEqual(refused([node, entry]).group, 'provenance');
  assert.match(refused([node, entry]).reason, /provenance\.test\.mjs was run on its own/);
  assert.equal(refused([node, 'tmp/ctx.test.mjs'], ['--test', '--test-isolation=none']).group, 'ctx', 'every file in one process under node --test');
  assert.match(refused([node, entry], [], { NODE_TEST_CONTEXT: 'child-v8' }).reason, /NODE_TEST_CONTEXT is "child-v8"/);
  assert.match(refused([node, path.join(KIT_ROOT, 'test', 'harness.mjs')], [], { NODE_TEST_CONTEXT: 'child' }).reason, /node's test runner/,
    'the folder under node --test runs harness.mjs itself as a file');
  for (const flags of [['-e', 'x'], ['--input-type=module', '-e', 'x'], ['-p', 'x'], ['-pe', 'x'], ['--eval=x'], ['--print', 'x']]) {
    assert.equal(refused([node, 'named-like.test.mjs'], flags), null, `${flags.join(' ')}: an argument is not the entry`);
  }
  for (const argv of [[node, path.join(KIT_ROOT, 'bin', 'selftest.mjs')], [node, path.join(tempDir('fp-entry-'), 'child.mjs')], [node]]) {
    assert.equal(refused(argv), null, `${argv.slice(1).join(' ') || 'no entry'} was refused`);
  }
});

// The #325 delivery test runs three collection cycles, and the one watchdog every test shared timed
// it out at 60 s under load (independent audit 2026-11-04, FP-042 (C-6)). A test may now ask for
// more than one period; the order of the timers decides here, not how long anything took.
test('a test given two watchdog periods runs past one, the rest still get one, and a bad count is refused by name', () => {
  const child = runChild(`
process.env.FETCHPROOF_TEST_TIMEOUT = '200';
const { test, runPending } = await import(${JSON.stringify(HARNESS)});
test('settles after one period and a half, given one', () => new Promise((r) => setTimeout(r, 300)));
test('settles after one period and a half, given two', () => new Promise((r) => setTimeout(r, 300)), { periods: 2 });
const refusals = [];
for (const periods of [0, 1.5, '2', 11]) { try { test('bad', () => {}, { periods }); } catch (err) { refusals.push(err.message); } }
const r = await runPending({ log: (l) => console.log(l) });
console.log(JSON.stringify({ failed: r.failed, passed: r.passed, refusals }));
`);
  const seen = JSON.parse(child.stdout.trim().split(/\r?\n/).pop());
  assert.deepEqual(seen.failed, ['settles after one period and a half, given one']);
  assert.equal(seen.passed, 1, 'the test given two periods was stopped at one');
  assert.match(child.stdout, /test timed out after 200ms/);
  assert.equal(seen.refusals.length, 4, `a malformed count was taken: ${JSON.stringify(seen.refusals)}`);
  for (const message of seen.refusals) assert.match(message, /periods must be a whole number from 1 to 10/);
});

// The sampling equalWork and withinCost replace the corpus reader's, the quote search's, the
// extractor's and the workbook reader's absolute bounds with, checked on a clock each run moves by
// its cost: `cost(n)` ms for a run over size n, times how slow the host is when the run starts.
function costedHost(cost, slowness = () => 1) {
  let clock = 0;
  const runs = [];
  return {
    runs,
    now: () => clock,
    sleep: (ms) => { clock += ms; },
    run: (n) => { const start = clock; clock += cost(n) * slowness(start, n); runs.push({ n, start, end: clock }); return n; },
  };
}

test('equalWork, and withinCost under it, read linear work as linear on a busy host, and quadratic work as quadratic only when measured so twice', async () => {
  const { equalWork, withinCost } = await import('./harness.mjs');
  const linear = (n) => n / 1000;
  const quadratic = (n) => (n / 1000) ** 2;
  const measured = (host, size = 80_000) => equalWork((k) => k, host.run, { size, now: host.now, sleep: host.sleep });

  // Linear work on a host five times slower throughout - the load that crossed the absolute bounds.
  // Within the bound is read on the fastest of three rounds, after the light side once untimed.
  const busy = costedHost(linear, () => 5);
  assert.deepEqual(measured(busy), { superlinear: null, result: 80_000 });
  assert.equal(busy.runs.filter((r) => r.n === 80_000).length, 3, 'linear work was not read on three rounds');
  assert.equal(busy.runs.filter((r) => r.n === 10_000).length, 32, 'the eight small runs were not run once untimed and then in three rounds');
  assert.equal(busy.runs[8].n, 10_000, 'the first large run was timed before the light side had run once untimed');

  // Quadratic work reads eight times as long, both times, and is named with both readings.
  const square = costedHost(quadratic);
  const read = measured(square);
  assert.match(read.superlinear, /^one input 8 times the size took 8\.0x as long as 8 of the smaller \(800 ms -> 6400 ms\); measured 5 s earlier: one input 8 times/);
  const large = square.runs.filter((r) => r.n === 80_000);
  assert.equal(large.length, 4, 'two rounds in each of two measurements');
  assert.ok(large[2].start - large[1].end >= 5_000, 'the second measurement was not taken apart from the first');

  // One slow large run (a cold start, a run preempted) is outweighed by the two rounds after it.
  const cold = costedHost(linear, (start, n) => (n === 80_000 && start < 500 ? 6 : 1));
  assert.equal(measured(cold).superlinear, null);
  assert.equal(cold.runs.filter((r) => r.n === 80_000).length, 3, 'one slow round was read as the work, or measured again apart');

  // A slow stretch of the host over both rounds of the first measurement's large runs, on linear
  // work: over the bound once, measured again from scratch, and read as linear.
  const stretch = costedHost(linear, (start, n) => (n === 80_000 && start < 2_000 ? 6 : 1));
  assert.equal(measured(stretch).superlinear, null, 'one slow stretch of the host was reported as superlinear work');
  assert.equal(stretch.runs.filter((r) => r.n === 80_000).length, 5, 'two rounds over the bound, then three under it, apart');

  // Below the clock's resolution there is no ratio to read: a millisecond floor on the small side.
  assert.equal(measured(costedHost(() => 0)).superlinear, null);
  assert.throws(() => equalWork((k) => k, () => {}, { size: 4 }), /cannot be cut into 8 parts/);

  // withinCost on two jobs of its caller's choosing: one sheet read once on both sides is within the
  // bound; read 32 times against once, it is over it at both readings, in the caller's words.
  const jobs = costedHost(linear);
  const reads = (copies) => () => { for (let i = 0; i < copies; i += 1) jobs.run(8_000); return copies; };
  assert.deepEqual(withinCost(reads(1), reads(1), { now: jobs.now, sleep: jobs.sleep }), { over: null, result: 1 });
  assert.deepEqual(withinCost(reads(32), reads(1), { now: jobs.now, sleep: jobs.sleep, say: (ratio, light, heavy) => `${ratio}x, ${light} -> ${heavy}` }),
    { over: '32.0x, 8 -> 256; measured 5 s earlier: 32.0x, 8 -> 256', result: 32 });
});

// The fresh-eyes review of the test-runner fixes (2026-11-09), finding 3: a measurement read "within
// the bound" on its first round, and the light side runs first and cold. Noise there only lowers the
// ratio, and nothing measured it again, so one slow light run read work 6x as costly - a regression
// these tests exist to catch - as within 4x. The light side now runs once untimed, and "within" is
// read on the fastest of three rounds, as http-linear.test.mjs reads the extractor.
test('a slow light side in the first round does not read superlinear work as within the bound', async () => {
  const { equalWork } = await import('./harness.mjs');
  // Eight runs over an eighth of the input take 80 ms, one over the whole 480 ms: 6x.
  const sixfold = (n) => (n === 80_000 ? 480 : n / 1000);
  const measured = (host) => equalWork((k) => k, host.run, { size: 80_000, now: host.now, sleep: host.sleep });
  const read = /^one input 8 times the size took 6\.0x as long as 8 of the smaller \(80 ms -> 480 ms\); measured 5 s earlier: /;

  // A cold start: the very first run six times as slow - 130 ms for the eight, 3.7x on one round.
  const cold = costedHost(sixfold, (start, n) => (n === 10_000 && start === 0 ? 6 : 1));
  assert.match(String(measured(cold).superlinear), read, 'a cold first run read superlinear work as within the bound');

  // A slow stretch over every light run before the first large one, the untimed run included.
  let largeRun = false;
  const slowFirst = costedHost(sixfold, (start, n) => {
    if (n === 80_000) largeRun = true;
    return n === 10_000 && !largeRun ? 1.625 : 1;
  });
  assert.match(String(measured(slowFirst).superlinear), read, 'a slow first round read superlinear work as within the bound');
});

// The fresh-eyes review of the test-runner fixes (2026-11-09), finding 2: three tests bounded a child at
// `TEST_TIMEOUT / 2`, which is 30000.5 under a watchdog of 60001 - one the harness accepts - and spawnSync
// throws ERR_OUT_OF_RANGE for it before it spawns, so five tests failed on a number. Their bound is
// CHILD_TIMEOUT now, half the watchdog in whole milliseconds; no test divides the watchdog for one.
test('a child is bounded by half the watchdog in whole milliseconds, under an odd watchdog too, and no test divides it for a bound of its own', () => {
  for (const [watchdog, half] of [['60001', 30000], ['75', 37]]) {
    const child = runChild(`
process.env.FETCHPROOF_TEST_TIMEOUT = ${JSON.stringify(watchdog)};
const { CHILD_TIMEOUT } = await import(${JSON.stringify(HARNESS)});
const { spawnSync } = await import('node:child_process');
let spawned = 'spawned';
try { spawnSync(process.execPath, ['-e', ''], { timeout: CHILD_TIMEOUT, windowsHide: true }); } catch (err) { spawned = err.code ?? err.message; }
console.log(JSON.stringify({ CHILD_TIMEOUT, spawned }));
`);
    assert.deepEqual(JSON.parse(child.stdout.trim().split(/\r?\n/).pop() || '{}'), { CHILD_TIMEOUT: half, spawned: 'spawned' },
      `FETCHPROOF_TEST_TIMEOUT=${watchdog}: ${child.stdout}${child.stderr}`);
  }
  const dir = path.join(KIT_ROOT, 'test');
  const divided = [];
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.test.mjs')).sort()) {
    fs.readFileSync(path.join(dir, name), 'utf8').split('\n').forEach((line, i) => {
      const code = line.replace(/(^|\s)\/\/.*$/, '');
      if (/\btimeout\s*:[^,}]*\bTEST_TIMEOUT\s*\/(?![/*])/.test(code)) divided.push(`${name}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(divided, [], `these bound a child by a share of the watchdog that need not be a whole number - use CHILD_TIMEOUT:\n  ${divided.join('\n  ')}`);
});
