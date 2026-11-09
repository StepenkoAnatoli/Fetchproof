import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { test, describe, assert, assertEqual, tempDir, fs, path, os, KIT_ROOT, makeProject } from './harness.mjs';
import { readAutoCollect, saveAutoCollect, reserveCollection, settleCollection, autoCollectPath, recordSpend, setPaused } from '../lib/requests.mjs';
import { createAutoCollect, execFile } from '../lib/auto-collect.mjs';
import { today, writeJson } from '../lib/core.mjs';

describe('auto-reservation');

function fixture() {
  const base = tempDir('fp-reservation-');
  const home = path.join(base, 'home');
  fs.mkdirSync(home);
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
    HOME: home, USERPROFILE: home, APPDATA: home, FETCHPROOF_CONFIG: path.join(home, 'config.json') };
  saveAutoCollect({ mode: 'auto', perRequestPages: 1, dailyPages: 1 }, env);
  const projects = ['first', 'other'].map((name) => {
    const dir = makeProject(path.join(base, name), { content: true, topic: 'offline reservation' });
    fs.mkdirSync(path.join(dir, 'research/requests'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'research/requests/attempt.json'), JSON.stringify({
      fact: 'Offline attempt accounting', blocks: 'daily admission', queries: ['offline synthetic query'], maxPages: 1,
    }));
    return dir;
  });
  return { base, env, projects };
}

function parentProgram(file) {
  const source = `
    import fs from 'node:fs';
    import path from 'node:path';
    import { createAutoCollect, execFile } from ${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib/auto-collect.mjs')).href)};
    const [dir, marker, held] = process.argv.slice(2);
    const env = process.env;
    const exec = (command, args, options) => {
      if (command === 'git') {
        if (args[0] === 'rev-parse' && args[1] === '--show-toplevel') return Promise.resolve({ code: 0, output: dir });
        if (args[0] === 'rev-parse') return Promise.resolve({ code: 1, output: 'offline fixture has no upstream' });
        return Promise.resolve({ code: 0, output: '' });
      }
      if (path.basename(args[0]) === 'research.mjs') {
        const body = "require('node:fs').writeFileSync(" + JSON.stringify(marker)
          + ", JSON.stringify({ pid: process.pid, pages: 1 })); "
          + (held === 'true' ? 'setInterval(() => {}, 1000);'
            : "process.send({ type: 'fetchproof-accounting', spent: 1, stoppedOn: '' }, () => process.disconnect());");
        return execFile(process.execPath, ['-e', body], { ...options, timeout: 30000 });
      }
      return Promise.resolve({ code: 0, output: 'PASS (offline preflight stand-in)' });
    };
    const collector = createAutoCollect({ project: () => dir, env, kitRoot: ${JSON.stringify(KIT_ROOT)}, exec });
    const status = await collector.cycle();
    fs.writeFileSync(marker + '.status.json', JSON.stringify(status));
  `;
  fs.writeFileSync(file, source);
}

function launch(file, dir, marker, held, env) {
  const child = spawn(process.execPath, [file, dir, marker, String(held)], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (data) => { output += data; });
  child.stderr.on('data', (data) => { output += data; });
  const closed = new Promise((resolve) => child.once('close', (code, signal) => resolve({ code, signal, output })));
  return { child, closed };
}

test('Git failure notes quote the first fatal or error cause instead of the advice tail', async () => {
  const { env, projects } = fixture();
  const dir = projects[0];
  const cases = [
    ["fatal: '/nonexistent/remote.git' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.\n",
      "fatal: '/nonexistent/remote.git' does not appear to be a git repository"],
    ['progress\r\nerror: cannot lock ref\r\nPlease try again.\r\n', 'error: cannot lock ref'],
    ['notice\nfinal diagnostic\n\n', 'final diagnostic'],
    ['', ''],
  ];
  for (const [output, reason] of cases) {
    const calls = [];
    const exec = async (command, args) => {
      assertEqual(command, 'git', 'a failed pull must not start collection');
      calls.push(args);
      if (args[0] === 'rev-parse') return { code: 0, output: dir };
      assertEqual(args[0], 'pull');
      return { code: 1, output };
    };
    const collector = createAutoCollect({ project: () => dir, env, kitRoot: KIT_ROOT, exec });
    const status = await collector.cycle();
    assert(status.notes.some((note) => note.includes(`git pull did not run cleanly (${reason}); collection blocked`)), JSON.stringify(status.notes));
    assertEqual(calls.length, 2, 'synchronization failure must block all further commands');
  }
});

async function waitFile(file) {
  const started = Date.now();
  while (!fs.existsSync(file)) {
    assert(Date.now() - started < 20000, `offline fixture never wrote ${file}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

test('collector termination preserves admitted pages and blocks another project until operator resume', async () => {
  const { base, env, projects } = fixture();
  const program = path.join(base, 'parent.mjs');
  parentProgram(program);
  const firstMarker = path.join(base, 'first-attempt.json');
  const first = launch(program, projects[0], firstMarker, true, env);
  let attempt;
  let second;
  try {
    attempt = await waitFile(firstMarker);
    first.child.kill();
    await first.closed;
    try { process.kill(attempt.pid); } catch { /* this owned fixture child may already have exited */ }
    const afterKill = readAutoCollect(env);
    const secondMarker = path.join(base, 'other-attempt.json');
    second = launch(program, projects[1], secondMarker, false, env);
    const completion = await second.closed;
    assertEqual(completion.code, 0, completion.output);
    const status = await waitFile(`${secondMarker}.status.json`);
    assertEqual(afterKill.spent.pages, 1, 'the killed collector forgot its already admitted allowance');
    assert(afterKill.paused, 'the killed collector lost its in-flight pause');
    assert(!fs.existsSync(secondMarker), 'a restarted collector admitted another page before operator review');
    assertEqual(status.spent.pages, 1, 'restart changed the saved reservation');
    assert(status.paused, 'restart silently cleared the in-flight pause');
  } finally {
    first.child.kill();
    second?.child.kill();
    if (attempt) { try { process.kill(attempt.pid); } catch { /* owned fixture child is gone */ } }
  }
});

test('valid settlement refunds unused allowance once and preserves earlier spend', () => {
  const { env } = fixture();
  saveAutoCollect({ perRequestPages: 4, dailyPages: 10 }, env);
  recordSpend(2, env);
  const reservation = reserveCollection(4, 'owned in-flight pause', env);
  assertEqual(readAutoCollect(env).spent.pages, 6, 'admission did not charge before collection');
  const first = settleCollection(reservation, 1, '', env);
  assertEqual(first.spent.pages, 3, 'settlement lost earlier spend or retained unused allowance');
  assertEqual(first.paused, '');
  settleCollection(reservation, 1, '', env);
  assertEqual(readAutoCollect(env).spent.pages, 3, 'the same receipt refunded unused pages twice');
});

test('unknown settlement retains the charge and pause, and Resume does not refund it', () => {
  const { env } = fixture();
  const reservation = reserveCollection(1, 'in-flight actual spend unknown', env);
  settleCollection(reservation, null, '', env);
  assertEqual(readAutoCollect(env).spent.pages, 1, 'unknown spend removed its admitted charge');
  assert(readAutoCollect(env).paused, 'unknown settlement silently resumed the queue');
  setPaused('', env);
  assertEqual(readAutoCollect(env).spent.pages, 1, 'operator Resume discarded the charge');
});

test('day-aware settlement never subtracts a previous-day reservation from today', () => {
  for (const [measured, expected, finalPause] of [[2, 5, ''], [null, 7, 'actual spend unknown']]) {
    const { env } = fixture();
    saveAutoCollect({ perRequestPages: 4, dailyPages: 10 }, env);
    const reservation = reserveCollection(4, 'owned in-flight pause', env);
    reservation.day = '2000-01-01';
    const meter = JSON.parse(fs.readFileSync(autoCollectPath(env), 'utf8'));
    meter.spent = { day: today(), pages: 3 };
    writeJson(autoCollectPath(env), meter);
    settleCollection(reservation, measured, finalPause, env);
    assertEqual(readAutoCollect(env).spent.pages, expected, 'settlement refunded yesterday against today\'s other spend');
    assertEqual(readAutoCollect(env).paused, finalPause);
  }
  const { env } = fixture();
  const reservation = reserveCollection(1, 'in-flight pause survives daily reset', env);
  const meter = JSON.parse(fs.readFileSync(autoCollectPath(env), 'utf8'));
  meter.spent.day = '2000-01-01';
  writeJson(autoCollectPath(env), meter);
  assertEqual(readAutoCollect(env).spent.pages, 0, 'the existing daily reset did not occur');
  assertEqual(readAutoCollect(env).paused, reservation.pauseReason, 'daily reset silently resumed an unmeasured run');
});

test('settlement preserves a distinct pause and pauses an over-cap cross-day completion', () => {
  const { env } = fixture();
  const reservation = reserveCollection(1, 'owned in-flight pause', env);
  setPaused('operator requested inspection', env);
  settleCollection(reservation, 0, '', env);
  assertEqual(readAutoCollect(env).spent.pages, 0);
  assertEqual(readAutoCollect(env).paused, 'operator requested inspection', 'settlement erased another pause');
  setPaused('', env);
  const crossing = reserveCollection(1, 'crossing in-flight pause', env);
  crossing.day = '2000-01-01';
  const meter = JSON.parse(fs.readFileSync(autoCollectPath(env), 'utf8'));
  meter.spent = { day: today(), pages: 1 };
  writeJson(autoCollectPath(env), meter);
  settleCollection(crossing, 1, '', env);
  assertEqual(readAutoCollect(env).spent.pages, 2, 'cross-day completion erased today\'s charge');
  assert(readAutoCollect(env).paused, 'an over-cap completion resumed unattended');
});

function offlineQueue(env, project, research) {
  return createAutoCollect({ project: () => project, kitRoot: KIT_ROOT, env, exec(command, args, options) {
    if (command === 'git') {
      if (args[0] === 'rev-parse' && args[1] === '--show-toplevel') return Promise.resolve({ code: 0, output: project });
      if (args[0] === 'rev-parse') return Promise.resolve({ code: 1, output: 'offline fixture has no upstream' });
      return Promise.resolve({ code: 0, output: '' });
    }
    if (path.basename(args[0]) === 'research.mjs') return research(command, args, options);
    return Promise.resolve({ code: 0, output: 'PASS (offline preflight stand-in)' });
  } });
}

test('a failed durable admission write prevents the research child from starting', async () => {
  const { env, projects } = fixture();
  const file = autoCollectPath(env);
  fs.renameSync(file, `${file}.saved`);
  fs.mkdirSync(file);
  let launched = false;
  const collector = offlineQueue(env, projects[0], () => { launched = true; throw new Error('must not launch'); });
  let refusal;
  try { await collector.cycle({ force: true }); } catch (error) { refusal = error; }
  assert(refusal, 'a failed meter write did not refuse collection');
  assert(['EISDIR', 'EPERM', 'EEXIST'].includes(refusal.code), `unexpected failure before admission: ${refusal?.stack}`);
  assert(!launched, 'research started before its durable admission write succeeded');
});

test('a real spawn failure retains the admitted charge and explicit unknown-spend pause', async () => {
  const { base, env, projects } = fixture();
  const collector = offlineQueue(env, projects[0], (_command, args, options) => execFile(path.join(base, 'no-such-node'), args, options));
  const status = await collector.cycle();
  assertEqual(status.spent.pages, 1, 'spawn failure refunded an unmeasured admission');
  assert(status.paused, 'spawn failure resumed the queue without measurement');
  assertEqual(status.requests[0].status, 'failed');
  assert(/actual spend unknown/.test(status.requests[0].detail), status.requests[0].detail);
});

test('a failed exit with measured spend settles its in-flight reservation', async () => {
  const { env, projects } = fixture();
  saveAutoCollect({ perRequestPages: 4, dailyPages: 10 }, env);
  recordSpend(2, env);
  fs.writeFileSync(path.join(projects[0], 'research/requests/attempt.json'), JSON.stringify({
    fact: 'Offline attempt accounting', blocks: 'daily admission', queries: ['offline synthetic query'], maxPages: 4,
  }));
  const collector = offlineQueue(env, projects[0], () => {
    const during = readAutoCollect(env);
    assertEqual(during.spent.pages, 6, 'the child started before its allowance was saved');
    assert(during.paused, 'the child started before its in-flight pause was saved');
    return Promise.resolve({ code: 1, output: 'offline failed exit', accounting: { type: 'fetchproof-accounting', spent: 1, stoppedOn: '' } });
  });
  const status = await collector.cycle();
  assertEqual(status.spent.pages, 3, 'failed measured exit double-charged its allowance or lost earlier spend');
  assertEqual(status.paused, '');
  assertEqual(status.requests[0].status, 'failed');
  assertEqual(status.requests[0].pages, 1);
});

// ---------------------------------------------------------------- the meter across processes
//
// Independent audit 2026-11-04, FP-052 (E-9): `reserveCollection` and `settleCollection` read the
// meter, changed it and wrote it back with nothing held between, serialised only by the panel's
// `running`, inside one process. Two processes that both read the meter before either wrote were
// both admitted - each saw room for its pages and no pause - and the later write put back a meter
// that counted one of them; a settlement that read before another's wrote the other's away. Each
// schedule below is set by flag files: the first writer is paused at its write by a stub in its own
// process, and no time decides an outcome.

/** The meter's lock and every recovery claim beside it, by name. */
function meterLeftovers(env) {
  return fs.readdirSync(path.dirname(autoCollectPath(env))).filter((name) => name.startsWith('fetchproof.autocollect.lock'));
}

/**
 * A meter writer in a process of its own, `name`: `body` runs against requests.mjs, imported as
 * `meter`, and whether it was done or refused is printed. `stub` runs first in its process.
 */
function meterWriter(scratch, name, body, stub = '') {
  const script = `
import fs from 'node:fs';
import path from 'node:path';
const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const flag = (what) => path.join(${JSON.stringify(scratch)}, ${JSON.stringify(name)} + '.' + what);
const mark = (what) => fs.writeFileSync(flag(what), '');
const until = (what) => { while (!fs.existsSync(flag(what))) nap(5); };
${stub}
const meter = await import(${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', 'requests.mjs')).href)});
const out = { done: false, error: null };
try { ${body}; out.done = true; } catch (err) { out.error = { code: err.code ?? null, message: String(err.message ?? err) }; }
process.stdout.write(JSON.stringify(out));
`;
  const file = path.join(scratch, `${name}.mjs`);
  fs.writeFileSync(file, script);
  const child = spawn(process.execPath, [file], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let out = '';
  let err = '';
  let ended = false;
  child.stdout.on('data', (data) => { out += data; });
  child.stderr.on('data', (data) => { err += data; });
  // Containment, not a verdict: a writer that never answers is killed before the harness's
  // watchdog fires, so it fails this test instead of outliving it, polling for a flag.
  const guard = setTimeout(() => child.kill(), 45_000);
  const done = new Promise((resolve) => child.on('close', (status) => { ended = true; clearTimeout(guard); resolve(status); }));
  return {
    done,
    ended: () => ended,
    flagged: (what) => fs.existsSync(path.join(scratch, `${name}.${what}`)),
    stderr: () => err,
    async result() {
      const status = await done;
      assertEqual(status, 0, `${name} died instead of answering: ${err.slice(0, 300)}`);
      return JSON.parse(out);
    },
  };
}

/** The barrier: the writer stops at its rename onto the meter, its reading and judging done, until `go`. */
const PAUSED_AT_WRITE = `
const rename = fs.renameSync;
let paused = false;
fs.renameSync = (from, to, ...rest) => {
  if (!paused && path.basename(String(to)) === 'fetchproof.autocollect.json') { paused = true; mark('paused'); until('go'); }
  return rename(from, to, ...rest);
};`;

/** The signal: the writer asks whether a lock's holder is alive - it found the lock held, and waits. */
const WAITING_ON_A_HOLDER = `
const kill = process.kill.bind(process);
process.kill = (pid, signal) => { if (signal === 0) mark('waiting'); return kill(pid, signal); };`;

/** Until `ready()` holds; a writer that ended first fails the test with what it said. */
async function reached(ready, what, writer) {
  while (!ready()) {
    if (writer.ended() && !ready()) assert(false, `${what}: it ended first - ${writer.stderr().slice(0, 300)}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** Until the second writer has finished, or has found the first's lock held and waits on it. */
async function finishedOrWaiting(writer) {
  while (!writer.ended() && !writer.flagged('waiting')) await new Promise((resolve) => setTimeout(resolve, 10));
}

test('two processes reserving against a meter with room for one page: exactly one is admitted', async () => {
  const { base, env } = fixture();
  const scratch = path.join(base, 'schedule');
  fs.mkdirSync(scratch);
  const reserve = (name) => `meter.reserveCollection(1, ${JSON.stringify(`${name} run in flight`)}, ${JSON.stringify(env)})`;
  const first = meterWriter(scratch, 'first', reserve('first'), PAUSED_AT_WRITE);
  let second = null;
  try {
    await reached(() => first.flagged('paused'), 'the first reservation coming to its write', first);
    second = meterWriter(scratch, 'second', reserve('second'), WAITING_ON_A_HOLDER);
    await finishedOrWaiting(second);
    fs.writeFileSync(path.join(scratch, 'first.go'), '');
    const [a, b] = [await first.result(), await second.result()];

    assertEqual([a, b].filter((r) => r.done).length, 1, `both were admitted against room for one page: ${JSON.stringify([a, b])}`);
    assertEqual(a.done, true, `the first, paused inside its write, was not admitted: ${JSON.stringify(a.error)}`);
    assert(/auto-collect is paused/.test(b.error?.message ?? ''), `the second was not held back by the first's in-flight pause: ${JSON.stringify(b.error)}`);
    const meter = readAutoCollect(env);
    assertEqual(meter.spent.pages, 1, 'the meter does not count the one admission once');
    assertEqual(meter.paused, 'first run in flight', 'the in-flight pause is not the admitted run\'s');
    assertEqual(meterLeftovers(env).join(), '', 'a meter lock or recovery claim was left behind');
  } finally {
    fs.writeFileSync(path.join(scratch, 'first.go'), '');
    await Promise.all([first.done, second?.done]);
  }
});

test('two settlements in two processes keep the meter exact: each refund once, and the pause the later one clears', async () => {
  const { base, env } = fixture();
  saveAutoCollect({ perRequestPages: 4, dailyPages: 10 }, env);
  const early = reserveCollection(3, 'early run in flight', env);
  setPaused('', env); // the operator pressed Resume while it ran, and a second run was admitted beside it
  const late = reserveCollection(3, 'late run in flight', env);
  assertEqual(readAutoCollect(env).spent.pages, 6);
  const scratch = path.join(base, 'schedule');
  fs.mkdirSync(scratch);
  const settle = (reservation, measured) => `meter.settleCollection(${JSON.stringify(reservation)}, ${measured}, '', ${JSON.stringify(env)})`;
  // The early run measured 1 of its 3 pages and the late one 2 of its 3: 3 used in all.
  const first = meterWriter(scratch, 'first', settle(early, 1), PAUSED_AT_WRITE);
  let second = null;
  try {
    await reached(() => first.flagged('paused'), 'the first settlement coming to its write', first);
    second = meterWriter(scratch, 'second', settle(late, 2), WAITING_ON_A_HOLDER);
    await finishedOrWaiting(second);
    fs.writeFileSync(path.join(scratch, 'first.go'), '');
    const [a, b] = [await first.result(), await second.result()];

    assertEqual(a.done && b.done, true, `a settlement was refused: ${JSON.stringify([a.error, b.error])}`);
    const meter = readAutoCollect(env);
    assertEqual(meter.spent.pages, 3, 'a settlement put back a meter read before the other\'s refund');
    assertEqual(meter.paused, '', 'the late run\'s settlement was written away, so its in-flight pause holds the queue');
    assertEqual(meterLeftovers(env).join(), '', 'a meter lock or recovery claim was left behind');
  } finally {
    fs.writeFileSync(path.join(scratch, 'first.go'), '');
    await Promise.all([first.done, second?.done]);
  }
});

// The fix's pre-mortem (independent audit 2026-11-04, FP-052 (E-9)): a writer killed inside its step
// leaves the meter's lock behind, and a lock that held the meter shut until a person deleted it would
// trade the race for a stopped queue. It is judged by the collector's rules (ADR-0025, ADR-0226): a
// holder whose pid is gone is removed at once, inside a recovery claim.
test('a meter lock left by a process that died is recovered at once, and neither it nor a claim is left', () => {
  const { env } = fixture();
  const lock = path.join(path.dirname(autoCollectPath(env)), 'fetchproof.autocollect.lock');
  fs.writeFileSync(lock, JSON.stringify({ pid: 999_999, host: os.hostname(), nonce: 'dead', at: new Date().toISOString() }));
  const reservation = reserveCollection(1, 'admitted after a crash', env);
  assertEqual(reservation.pages, 1);
  assertEqual(readAutoCollect(env).spent.pages, 1);
  assertEqual(meterLeftovers(env).join(), '', 'the dead holder\'s lock, or a recovery claim, was left beside the meter');
});

// A live holder is never broken (ADR-0025) and is waited on; when the wait runs out the refusal names
// the meter's lock and its holder, and the meter is as it was. The waiting process's clock moves a
// minute at every reading, so its wait ends at the first look and no test sits out the real one.
test('a meter lock held by a live process is waited on, then named, and the meter is not changed', () => {
  const { env } = fixture();
  const meter = autoCollectPath(env);
  const lock = path.join(path.dirname(meter), 'fetchproof.autocollect.lock');
  const holder = JSON.stringify({ pid: process.pid, host: os.hostname(), nonce: 'live', at: new Date().toISOString() });
  fs.writeFileSync(lock, holder);
  const before = fs.readFileSync(meter, 'utf8');
  const script = `
    const { reserveCollection } = await import(${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', 'requests.mjs')).href)});
    let now = Date.now();
    Date.now = () => (now += 60_000);
    let out;
    try { reserveCollection(1, 'beside a live holder', ${JSON.stringify(env)}); out = { admitted: true }; }
    catch (err) { out = { admitted: false, code: err.code ?? null, message: String(err.message ?? err) }; }
    process.stdout.write(JSON.stringify(out));
  `;
  try {
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 45_000, windowsHide: true });
    assertEqual(child.status, 0, `the writer died instead of answering: ${String(child.stderr).slice(0, 300)}`);
    const out = JSON.parse(child.stdout);
    assertEqual(out.admitted, false, 'a reservation was admitted while another process held the meter');
    assertEqual(out.code, 'LOCK_HELD', out.message);
    const opening = `the daily page meter's lock is still held (pid ${process.pid} is alive): ${lock}. The meter was not changed.`;
    assert(out.message.startsWith(opening), out.message);
    assert(/delete the lock file/.test(out.message), out.message);
    assertEqual(fs.readFileSync(meter, 'utf8'), before, 'the meter changed under another process\'s lock');
    assertEqual(fs.readFileSync(lock, 'utf8'), holder, 'a live holder\'s lock was broken');
  } finally {
    fs.rmSync(lock, { force: true });
  }
});

// The fix's pre-mortem: the panel takes the meter's lock again and again and runs for days, so a lock
// its release left - Windows refusing a removal for a moment while another program holds the file -
// would name a pid that is alive and hold every later write back. The release is tried again on EBUSY
// and EPERM, as a recovery claim's removal is (ADR-0226).
test('a meter lock whose removal is refused for a moment is still released, and the next write goes ahead', () => {
  const { env } = fixture();
  const script = `
    import fs from 'node:fs';
    const unlink = fs.unlinkSync;
    let refused = 0;
    fs.unlinkSync = (target, ...rest) => {
      if (String(target).endsWith('fetchproof.autocollect.lock') && refused < 2) {
        refused += 1;
        throw Object.assign(new Error('EBUSY: resource busy or locked, unlink'), { code: 'EBUSY' });
      }
      return unlink(target, ...rest);
    };
    const { setPaused } = await import(${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', 'requests.mjs')).href)});
    const out = { writes: 0, refused: 0, error: null };
    try {
      setPaused('first pause', ${JSON.stringify(env)});
      out.writes += 1;
      setPaused('second pause', ${JSON.stringify(env)});
      out.writes += 1;
    } catch (err) { out.error = { code: err.code ?? null, message: String(err.message ?? err) }; }
    out.refused = refused;
    process.stdout.write(JSON.stringify(out));
  `;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 45_000, windowsHide: true });
  assertEqual(child.status, 0, `the writer died instead of answering: ${String(child.stderr).slice(0, 300)}`);
  const out = JSON.parse(child.stdout);
  assertEqual(out.error, null, `the next write was held back by the lock its own process left: ${out.error?.message}`);
  assertEqual(out.writes, 2);
  assert(out.refused >= 1, 'the premise: no removal of the meter\'s lock was refused');
  assertEqual(readAutoCollect(env).paused, 'second pause');
  assertEqual(meterLeftovers(env).join(), '', 'the lock was left beside the meter');
});

test('a lock another process took between two tries of a refused removal is left to that process', () => {
  const lock = path.join(tempDir('fp-release-'), 'fetchproof.autocollect.lock');
  const script = `
    import fs from 'node:fs';
    const lock = ${JSON.stringify(lock)};
    const unlink = fs.unlinkSync;
    let refused = 0;
    fs.unlinkSync = (target, ...rest) => {
      if (String(target) === lock && refused < 1) {
        refused += 1;
        // While the removal is refused, a contender on another host recovers the lock as stale and takes its own.
        fs.writeFileSync(lock, JSON.stringify({ pid: 4242, host: 'another-host', nonce: 'another-holder' }));
        throw Object.assign(new Error('EBUSY: resource busy or locked, unlink'), { code: 'EBUSY' });
      }
      return unlink(target, ...rest);
    };
    const { withLockFile } = await import(${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', 'provenance.mjs')).href)});
    let ran = false;
    withLockFile(lock, () => { ran = true; });
    process.stdout.write(JSON.stringify({ ran, refused }));
  `;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 45_000, windowsHide: true });
  assertEqual(child.status, 0, `the child died instead of answering: ${String(child.stderr).slice(0, 300)}`);
  const out = JSON.parse(child.stdout);
  assert(out.ran, 'the premise: the section did not run');
  assertEqual(out.refused, 1, 'the premise: the first removal was not refused');
  assert(fs.existsSync(lock), "the release's next try deleted the lock another process had taken");
  assertEqual(JSON.parse(fs.readFileSync(lock, 'utf8')).nonce, 'another-holder');
});
