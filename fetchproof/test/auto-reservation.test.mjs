import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { test, describe, assert, assertEqual, tempDir, fs, path, os, KIT_ROOT, makeProject, requireSymlink, requireCapability, levelWithUpstream, emptyAccountCli } from './harness.mjs';
import { readAutoCollect, saveAutoCollect, reserveCollection, settleCollection, autoCollectPath, recordSpend, setPaused, isTrustedResult, contractUnknownStatus } from '../lib/requests.mjs';
import { createAutoCollect, execFile } from '../lib/auto-collect.mjs';
import { appendFetch } from '../lib/provenance.mjs';
import { collectOne } from '../lib/collect.mjs';
import { readCorpus } from '../lib/corpus.mjs';
import { today, writeJson } from '../lib/core.mjs';

describe('auto-reservation');

function fixture() {
  const base = tempDir('fp-reservation-');
  const home = path.join(base, 'home');
  fs.mkdirSync(home);
  // A free search route is named: chosen by the machine, a Firecrawl CLI on its PATH had the same request reserve a paid search.
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, FETCHPROOF_TRANSPORT: 'http-keyless',
    HOME: home, USERPROFILE: home, APPDATA: home, FETCHPROOF_CONFIG: path.join(home, 'config.json') };
  saveAutoCollect({ mode: 'auto', perRequestPages: 1, dailyPages: 1 }, env);
  const projects = ['first', 'other'].map((name) => {
    // By the system's own name, as the collector names a project: Windows CI hands out its temp folder by a short name
    // (`RUNNER~1`), and two tests of its words were red there (found beside round 6 of the review of the tests and harness,
    // 2026-12-23).
    const dir = fs.realpathSync.native(makeProject(path.join(base, name), { content: true, topic: 'offline reservation' }));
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
    ${levelWithUpstream}
    const exec = (command, args, options) => {
      if (command === 'git') {
        if (args[0] === 'rev-parse' && args[1] === '--show-toplevel') return Promise.resolve({ code: 0, output: dir });
        if (args[0].startsWith('rev-')) return Promise.resolve(levelWithUpstream(args));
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
      if (args[0] === 'config') return { code: 1, output: '' };
      if (args[0] === 'rev-list') return levelWithUpstream(args);
      assertEqual(args[0], 'pull');
      return { code: 1, output };
    };
    const collector = createAutoCollect({ project: () => dir, env, kitRoot: KIT_ROOT, exec });
    const status = await collector.cycle();
    assert(status.notes.some((note) => note.includes(`git pull did not run cleanly (${reason}); collection blocked`)), JSON.stringify(status.notes));
    assertEqual(calls.map(([name]) => name).join(' '), 'rev-parse config pull rev-list', 'after a failed pull a check asks whether the upstream has moved on, and no more');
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

// Fable's review, 2026-12-24, F-12 (ADR-0300): eight requests that found nothing asked 40 paid searches in one check, and the meter,
// which counted pages alone, stood at 0.
test('the searches of a run are reserved, charged as asked, and held to the day\'s own limit, beside its pages', () => {
  const { env } = fixture();
  saveAutoCollect({ perRequestPages: 4, dailyPages: 20, dailySearches: 12 }, env);
  const spent = () => { const { pages, searches } = readAutoCollect(env).spent; return [pages, searches]; };
  const settled = (pages, searches, measured, asked) => { const r = reserveCollection(pages, 'a run in flight', env, searches); settleCollection(r, measured, '', env, asked); return r; };
  const first = reserveCollection(4, 'a run in flight', env, 10);
  assert.deepEqual(spent(), [4, 10], 'the searches were not charged before the run');
  settleCollection(first, 1, '', env, 3);
  settleCollection(first, 1, '', env, 3);
  assert.deepEqual(spent(), [1, 3], 'the unused searches were not given back, once');
  let refusal;
  try { reserveCollection(1, 'a run in flight', env, 10); } catch (err) { refusal = err; }
  assertEqual(refusal?.status, 409, refusal?.message);
  assert(/the daily search allowance/.test(refusal.message), refusal.message);
  assert.deepEqual([spent(), readAutoCollect(env).paused], [[1, 3], ''], 'a refused reservation charged or paused');
  settled(1, 9, 1, null);
  assert.deepEqual(spent(), [2, 12], 'searches nobody reported were given back');
  settled(1, 0, 1, 0);
  assert.deepEqual(spent(), [3, 12], 'a run that asks none was held back, or charged');
  saveAutoCollect({ dailySearches: 13 }, env);
  settled(1, 1, 1, 4);
  settled(1, 0, 1, 0);
  assert.deepEqual([spent(), readAutoCollect(env).paused], [[5, 16], ''], 'searches over the reservation were lost, or paused the queue, or held back a run that asks none');
  // Over midnight the day it ends pays what was asked, yesterday's reservation is not taken from it, and searches over the limit pause nothing.
  saveAutoCollect({ dailySearches: 30 }, env);
  const crossing = reserveCollection(2, 'a run in flight', env, 5);
  crossing.day = '2000-01-01';
  const meter = JSON.parse(fs.readFileSync(autoCollectPath(env), 'utf8'));
  writeJson(autoCollectPath(env), { ...meter, dailySearches: 6, spent: { day: today(), pages: 1, searches: 6 } });
  settleCollection(crossing, 2, '', env, 5);
  assert.deepEqual([spent(), readAutoCollect(env).paused], [[3, 11], '']);
  // A meter a kit before ADR-0300 wrote counts none, and has the default limit.
  writeJson(autoCollectPath(env), { mode: 'auto', perRequestPages: 1, dailyPages: 1, intervalMinutes: 5, topicsFolder: '', spent: { day: today(), pages: 1 }, paused: '', trustedResults: {} });
  const old = readAutoCollect(env);
  assert.deepEqual([old.problem, old.spent.searches, old.settings.dailySearches], ['', 0, 30]);
  // A reservation that names none charges none, and the meter it writes can be read.
  settleCollection({ day: today(), pages: 0, pauseReason: 'a caller from before', settled: false }, 0, '', env);
  assert.deepEqual([spent(), readAutoCollect(env).problem], [[1, 0], '']);
});

/** A project whose requests ask five searches each, on the provider `route` names. */
function searching(route, ids, settings = {}) {
  const { env, projects: [dir] } = fixture();
  env.FETCHPROOF_TRANSPORT = route;
  saveAutoCollect({ perRequestPages: 4, dailyPages: 100, ...settings }, env);
  const folder = path.join(dir, 'research/requests');
  fs.rmSync(path.join(folder, 'attempt.json'));
  const write = (id, fields) => fs.writeFileSync(path.join(folder, `${id}.json`), JSON.stringify({ fact: `Offline fact ${id}`, blocks: 'the daily limit', ...fields }));
  for (const id of ids) write(id, { queries: [1, 2, 3, 4, 5].map((n) => `offline query ${id} ${n}`) });
  return { env, dir, folder, write };
}
const accounted = (fields) => ({ type: 'fetchproof-accounting', spent: 0, stoppedOn: '', ...fields });

test('requests over the day\'s paid searches wait for the next day and say so; those that need none go on, and a free provider\'s all run', async () => {
  const ids = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `q-${n}`);
  // The sixth run asks two more than it could: the day ends over its limit, which holds back no request that asks none.
  for (const [route, runs, searches] of [['firecrawl-cli', 6, 32], ['http-keyless', 8, 0]]) {
    const { env, dir, write } = searching(route, ids);
    write('z-page', { urls: ['https://93.184.216.34/limits'] });
    const ran = [];
    const queue = offlineQueue(env, dir, (command, args, options) => {
      assertEqual(options.env.FETCHPROOF_ACCOUNTS_SEARCHES, '1', 'the child was not told that its searches are counted');
      ran.push(path.basename(args[2], '.plan.json'));
      return Promise.resolve({ code: 0, output: 'offline research stand-in', accounting: accounted({ searches: route !== 'firecrawl-cli' || ran.at(-1) === 'z-page' ? 0 : ran.length === 6 ? 7 : 5 }) });
    });
    let status = await queue.cycle();
    assert.deepEqual(ran, [...ids.slice(0, runs), 'z-page'], route);
    assert.deepEqual([status.spent.searches, status.paused], [searches, ''], route);
    assert.deepEqual(status.requests.filter((r) => r.status === 'waiting').map((r) => [r.id, r.detail]),
      ids.slice(runs).map((id) => [id, 'today\'s cap: 32 of 30 paid search(es) used or reserved, this needs up to 5']), route);
    const meter = JSON.parse(fs.readFileSync(autoCollectPath(env), 'utf8'));
    writeJson(autoCollectPath(env), { ...meter, spent: { ...meter.spent, day: '2000-01-01' } });
    status = await queue.cycle();
    assert.deepEqual(ran.slice(runs + 1), ids.slice(runs), `${route}: the requests that waited did not run the next day`);
  }
});

test('each way a run ends charges the searches it says it asked, or all it could have asked where it does not say', async () => {
  for (const [name, run, charged, paused] of [
    ['it asked three of its five', { code: 0, accounting: accounted({ searches: 3 }) }, 3, /^$/],
    ['a report with no count of them', { code: 0, accounting: accounted({}) }, 5, /^$/],
    ['more than it could ask', { code: 0, accounting: accounted({ searches: 9 }) }, 9, /^$/],
    ['no report', { code: 1, accounting: null, accountingError: 'missing collection accounting message' }, 5, /4 page\(s\) and 5 paid search\(es\) reserved for the daily cap, actual spend unknown/],
    ['the credits ran out', { code: 2, accounting: accounted({ spent: 1, stoppedOn: 'firecrawl-cli', searches: 2 }) }, 2, /^credits ran out on firecrawl-cli/],
    ['refused after its searches', { code: 2, accounting: accounted({ searches: 5 }) }, 5, /^research\.mjs refused before it paid for a page .*; 5 paid search\(es\) were charged, and/],
    ['refused before anything', { code: 2, accounting: accounted({ searches: 0 }) }, 0, /^research\.mjs refused before it paid for a page .*; nothing was charged, and/],
    ['refused after a page', { code: 2, accounting: accounted({ spent: 1, searches: 4 }) }, 4, /; 1 page\(s\) and 4 paid search\(es\) were charged, and/],
    ['interrupted', { code: null, timedOut: true, accounting: accounted({ spent: 1, searches: 4 }) }, 4, /; 1 page\(s\) and 4 paid search\(es\) measured this attempt/],
  ]) {
    const { env, dir } = searching('firecrawl-cli', ['q-1']);
    let during;
    const status = await offlineQueue(env, dir, () => { during = readAutoCollect(env); return Promise.resolve({ output: 'offline research stand-in', ...run }); }).cycle();
    assertEqual(during?.spent.searches, 5, `${name}: its searches were not reserved before it started`);
    assert(during.paused.includes('; 4 page(s) and 5 paid search(es) reserved for the daily cap.'), during.paused);
    assertEqual(status.spent.searches, charged, name);
    assert(paused.test(status.paused), `${name}: ${status.paused}`);
  }
});

function offlineQueue(env, project, research, { preflight = () => {} } = {}) {
  return createAutoCollect({ project: () => project, kitRoot: KIT_ROOT, env, exec(command, args, options) {
    if (command === 'git') {
      if (args[0] === 'rev-parse' && args[1] === '--show-toplevel') return Promise.resolve({ code: 0, output: project });
      if (args[0].startsWith('rev-')) return Promise.resolve(levelWithUpstream(args));
      return Promise.resolve({ code: 0, output: '' });
    }
    if (path.basename(args[0]) === 'research.mjs') return research(command, args, options);
    preflight();
    return Promise.resolve({ code: 0, output: 'PASS (offline preflight stand-in)' });
  } });
}

// A directory at the meter's path is now a meter the kit cannot read, refused before anything is written
// (the phase-2 review of the locks, 2026-11-09, F2, below), so the write that fails here is the rename
// onto the meter, refused as Windows refuses it while another program holds the file.
test('a failed durable admission write prevents the research child from starting', async () => {
  const { env, projects } = fixture();
  const file = path.resolve(autoCollectPath(env));
  let launched = false;
  const collector = offlineQueue(env, projects[0], () => { launched = true; throw new Error('must not launch'); });
  const rename = fs.renameSync;
  fs.renameSync = (from, to, ...rest) => {
    if (path.resolve(String(to)) === file) throw Object.assign(new Error(`EPERM: operation not permitted, rename '${from}' -> '${to}'`), { code: 'EPERM' });
    return rename(from, to, ...rest);
  };
  let refusal;
  try { await collector.cycle({ force: true }); } catch (error) { refusal = error; } finally { fs.renameSync = rename; }
  assert(refusal, 'a failed meter write did not refuse collection');
  assertEqual(refusal.code, 'EPERM', `unexpected failure before admission: ${refusal?.stack}`);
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

// Round 7 of the phase-2 review of the locks (2026-11-13), F2: research.mjs exits 0 for a run whose pages failed, and
// a failed exit only for its refusals and a credit stop, so a failed exit that reports, nothing stopped or interrupted,
// is a refusal - the collector's, which the next request meets too. It still settles at what it measured, and now
// pauses the queue in research.mjs's words, where the test asserted that nothing paused.
test('a failed exit with measured spend settles its in-flight reservation, and pauses the queue in research.mjs\'s words', async () => {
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
  assert(status.paused.startsWith(`research.mjs refused after it paid for 1 page(s) during request attempt in ${projects[0]}; 1 page(s) were charged, and the requests after it wait. `),
    `the queue did not pause on a refusal after a paid page: ${JSON.stringify(status.paused)}`);
  assert(status.paused.endsWith('Fix the cause, then press Resume. research.mjs said: offline failed exit'), status.paused);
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
    // The pause is the run's words and its reservation's own nonce (the phase-2 review of the locks, F6).
    assert(meter.paused.startsWith('first run in flight (reservation '), `the in-flight pause is not the admitted run's: ${meter.paused}`);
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

// ---------------------------------------------------------------- the phase-2 review of the locks
//
// The phase-2 review of the locks and the daily page meter (2026-11-09, fresh eyes on the meter's lock),
// findings F1 to F6, each probed against the code before this change.

/** While `fn` runs, this process's clock moves a minute at every reading: a meter lock's wait ends at its first look. */
async function minuteClock(fn) {
  const real = Date.now;
  let now = real();
  Date.now = () => (now += 60_000);
  try { return await fn(); } finally { Date.now = real; }
}

/** The records of results waiting beside the meter, by name. */
function waitingRecords(env) {
  return fs.readdirSync(path.dirname(autoCollectPath(env))).filter((name) => name.startsWith('fetchproof.autocollect.trust-'));
}

/** A request of four pages against a cap of ten; the stand-in research measures one. */
function measuredFixture() {
  const { env, projects } = fixture();
  saveAutoCollect({ perRequestPages: 4, dailyPages: 10 }, env);
  fs.writeFileSync(path.join(projects[0], 'research/requests/attempt.json'), JSON.stringify({
    fact: 'Offline attempt accounting', blocks: 'daily admission', queries: ['offline synthetic query'], maxPages: 4,
  }));
  return { env, dir: projects[0], lock: path.join(path.dirname(autoCollectPath(env)), 'fetchproof.autocollect.lock') };
}

const ONE_PAGE = Object.freeze({ code: 0, output: 'offline research stand-in', accounting: { type: 'fetchproof-accounting', spent: 1, stoppedOn: '' } });

/** A holder of the meter's lock that no wait outlasts and that this step never took: it names this live process. */
const holdMeter = (lock) => fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, host: os.hostname(), nonce: 'not this step', at: new Date().toISOString() }));

// F1: a meter write refused after the research child had run - its settlement, or the record that its
// result is the collector's - threw out of the cycle. With the settlement refused no result was written,
// recorded or committed; with the record refused the result stood untrusted. After a restart (with
// Resume, and a commit of research/) the next check trusted no result and collected the request again,
// its searches paid again. Now the result is written and committed, its record waits beside the meter
// until a meter write takes it in, and a refused settlement leaves the whole charge and the in-flight
// pause standing (ADR-0152's answer for a run it cannot settle) until it is written.
test('a meter write refused after the research child ran loses nothing: after a restart the request is not collected again', async () => {
  for (const refused of ['settlement', 'record']) {
    const { env, dir, lock } = measuredFixture();
    let runs = 0;
    const research = () => {
      runs += 1;
      if (refused === 'settlement') holdMeter(lock);
      return Promise.resolve(ONE_PAGE);
    };
    // The record is refused: the lock is taken after the settlement, while preflight runs.
    const preflight = () => { if (refused === 'record' && runs === 1 && !fs.existsSync(lock)) holdMeter(lock); };
    try {
      let status = null;
      try {
        status = await minuteClock(() => offlineQueue(env, dir, research, { preflight }).cycle());
      } catch (err) {
        assert(false, `${refused}: the refused meter write threw out of the cycle: ${err.message}`);
      }
      assertEqual(runs, 1, refused);
      const result = JSON.parse(fs.readFileSync(path.join(dir, 'research/requests/attempt.result.json'), 'utf8'));
      assertEqual(result.status, 'collected', `${refused}: ${JSON.stringify(result)}`);
      assert(isTrustedResult(dir, 'attempt', env), `${refused}: the result is not recorded as the collector's`);
      assertEqual(waitingRecords(env).length, 1, `${refused}: no record waits beside the meter`);
      const said = refused === 'settlement' ? /did not take its settlement/ : /did not take the record of its result/;
      assert(status.notes.some((line) => said.test(line)), `${refused}: ${status.notes.join(' | ')}`);
      const meter = readAutoCollect(env);
      if (refused === 'settlement') {
        assertEqual(meter.spent.pages, 4, 'the unsettled run is not charged its whole reservation');
        assert(/^collection is in flight for request attempt in /.test(meter.paused), `the unsettled run's pause is gone: ${meter.paused}`);
      } else {
        assertEqual(meter.spent.pages, 1, 'the run was not settled at its one measured page');
        assertEqual(meter.paused, '');
      }
    } finally {
      fs.rmSync(lock, { force: true });
    }
    // The panel restarts, so nothing it held in memory survives; the operator presses Resume and checks.
    const restarted = offlineQueue(env, dir, research);
    restarted.resume();
    const after = await restarted.cycle();
    assertEqual(runs, 1, `${refused}: the request was collected again after a restart`);
    assertEqual(after.requests[0].status, 'collected', JSON.stringify(after.requests[0]));
    assert(isTrustedResult(dir, 'attempt', env), refused);
    assertEqual(waitingRecords(env).join(), '', `${refused}: the next meter write did not take the waiting record in`);
    assertEqual(meterLeftovers(env).join(), '', `${refused}: a meter lock or claim was left`);
  }
});

// F1, in the same panel: the settlement the meter refused is kept, and the next check writes it, once.
test('a settlement the meter refused is written by the same panel\'s next check, exactly once', async () => {
  const { env, dir, lock } = measuredFixture();
  let runs = 0;
  const queue = offlineQueue(env, dir, () => { runs += 1; holdMeter(lock); return Promise.resolve(ONE_PAGE); });
  try {
    await minuteClock(() => queue.cycle());
  } finally {
    fs.rmSync(lock, { force: true });
  }
  assertEqual(readAutoCollect(env).spent.pages, 4, 'the premise: the settlement was refused');
  let status = await queue.cycle();
  assertEqual(status.spent.pages, 1, 'the next check did not settle the run at its one measured page');
  assertEqual(status.paused, '', 'the settled run\'s pause still holds the queue');
  assert(status.notes.some((line) => line.includes('attempt: settled once the daily page meter took the write (1 page(s) measured)')), status.notes.join(' | '));
  status = await queue.cycle();
  assertEqual(status.spent.pages, 1, 'the settlement was written twice');
  assertEqual(runs, 1, 'the request was collected again');
});

// F2: a meter that does not parse - a hand edit's trailing comma - was read as an empty one: every result
// the collector had written turned untrusted, the next check collected each such request again, and
// the next write saved the empty meter, its cap and today's spend back to the defaults. The check now
// starts nothing and names the file and the remedy, and the file stays as it is.
test('a meter that does not parse stops the check with its file and remedy, and no answered request is collected again', async () => {
  const { env, projects } = fixture();
  const dir = projects[0];
  let runs = 0;
  const research = () => { runs += 1; return Promise.resolve(ONE_PAGE); };
  await offlineQueue(env, dir, research).cycle();
  assertEqual(runs, 1, 'the premise: the request was collected');
  const meter = autoCollectPath(env);
  const broken = fs.readFileSync(meter, 'utf8').replace(/\n}\n$/, ',\n}\n');
  assert(broken !== fs.readFileSync(meter, 'utf8'), 'the premise: the trailing comma was not written');
  fs.writeFileSync(meter, broken);
  const status = await offlineQueue(env, dir, research).cycle({ force: true });
  assertEqual(runs, 1, 'a request this collector had answered was collected again');
  const named = `the daily page meter cannot be read: ${meter} does not parse as JSON`;
  assert(status.notes.some((line) => line.includes(named)), status.notes.join(' | '));
  assert(status.blocked.includes(named) && /Repair it/.test(status.blocked), status.blocked);
  assertEqual(fs.readFileSync(meter, 'utf8'), broken, 'the meter was written over');
});

// F3: the release read the lock before each try, and a reading refused by another program's handle -
// one sharing no reads - ended it on its first pass with no removal tried. The lock it left named this
// live process, so every later meter write of its own waited out the wait and was refused, until the
// panel restarted. A refused reading is a refused removal, and is tried again.
test('a meter lock whose reading is refused for a moment at its release is still released, and the next write goes ahead', () => {
  const { env } = fixture();
  const script = `
    import fs from 'node:fs';
    const read = fs.readFileSync;
    let refused = 0;
    fs.readFileSync = (target, ...rest) => {
      if (String(target).endsWith('fetchproof.autocollect.lock') && refused < 1) {
        refused += 1;
        throw Object.assign(new Error('EBUSY: resource busy or locked, open'), { code: 'EBUSY' });
      }
      return read(target, ...rest);
    };
    let now = Date.now();
    Date.now = () => (now += 60_000);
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
  assertEqual(out.refused, 1, 'the premise: no reading of the lock was refused');
  assertEqual(out.error, null, `the next write was held back by the lock its own release left: ${out.error?.message}`);
  assertEqual(out.writes, 2);
  assertEqual(readAutoCollect(env).paused, 'second pause');
  assertEqual(meterLeftovers(env).join(), '', 'the lock was left beside the meter');
});

// F3, the rule it sets: a lock this process provably left - the acquisition whose release could not
// remove it - is this process's to remove at its next acquisition. A lock naming its pid that it never
// left - another thread's, another copy of the kit loaded in it - is not, and its refusal says the pid
// is this process and names the restart or the deletion, where it sent the operator to look the panel's
// own pid up as a reused one.
test('a meter lock this process left when its release was refused is recovered by its next write; one naming its pid that it never left is refused, naming the restart', () => {
  const { env } = fixture();
  const lock = path.join(path.dirname(autoCollectPath(env)), 'fetchproof.autocollect.lock');
  const script = `
    import fs from 'node:fs';
    import os from 'node:os';
    const lock = ${JSON.stringify(lock)};
    const env = ${JSON.stringify(env)};
    const unlink = fs.unlinkSync;
    let refusing = true;
    let refused = 0;
    fs.unlinkSync = (target, ...rest) => {
      if (refusing && String(target).endsWith('fetchproof.autocollect.lock')) {
        refused += 1;
        throw Object.assign(new Error('EBUSY: resource busy or locked, unlink'), { code: 'EBUSY' });
      }
      return unlink(target, ...rest);
    };
    let now = Date.now();
    Date.now = () => (now += 60_000);
    const { setPaused } = await import(${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', 'requests.mjs')).href)});
    const out = { pid: process.pid, refused: 0, left: null, recovered: null, foreign: null };
    setPaused('first pause', env);
    refusing = false;
    out.refused = refused;
    out.left = fs.existsSync(lock) ? JSON.parse(fs.readFileSync(lock, 'utf8')).pid : null;
    try { setPaused('second pause', env); out.recovered = 'written'; } catch (err) { out.recovered = String(err.message ?? err); }
    fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, host: os.hostname(), nonce: 'another copy of the kit', at: new Date().toISOString() }));
    try { setPaused('third pause', env); out.foreign = { written: true }; }
    catch (err) { out.foreign = { code: err.code ?? null, status: err.status ?? null, message: String(err.message ?? err) }; }
    process.stdout.write(JSON.stringify(out));
  `;
  try {
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 45_000, windowsHide: true });
    assertEqual(child.status, 0, `the writer died instead of answering: ${String(child.stderr).slice(0, 300)}`);
    const out = JSON.parse(child.stdout);
    assert(out.refused >= 1, 'the premise: no removal of the meter\'s lock was refused');
    assertEqual(out.left, out.pid, 'the premise: the refused release left no lock naming this process');
    assertEqual(out.recovered, 'written', 'the next write was held back by the lock this process\'s own release left');
    assertEqual(out.foreign?.code, 'LOCK_HELD', `a lock naming this pid that this process never left was broken: ${JSON.stringify(out.foreign)}`);
    assertEqual(out.foreign.status, 409);
    const message = out.foreign.message;
    assert(message.includes(`Pid ${out.pid} is this process itself`), message);
    assert(message.includes('Restart this process'), message);
    assert(message.includes(process.platform === 'win32' ? `del "${lock}"` : `rm "${lock}"`), message);
    assert(!/REUSED/.test(message), `the refusal sends the operator to look this process's own pid up: ${message}`);
    assertEqual(JSON.parse(fs.readFileSync(lock, 'utf8')).nonce, 'another copy of the kit', 'a live holder\'s lock was broken');
    assertEqual(readAutoCollect(env).paused, 'second pause');
  } finally {
    fs.rmSync(lock, { force: true });
  }
});

// F4: collect() wrote before it reserved - a topic request's scaffold, any request's contract row and
// plans - and nothing undid them when the reservation was refused: the pause of another panel's run on
// this machine config (the outcome of every two overlapping reservations since the meter's lock), a
// lowered cap, the meter's lock. The next check refused the topic request for good, as a folder that
// "already exists", and a plain request waited on "uncommitted changes" that were the collector's own.
// And Check now answered the refusal only with "the panel hit an error". The reservation now comes
// before the first write, and carries status 409.
test('a reservation refused by another panel\'s run leaves nothing behind: a new topic is not refused as already there, and research/ is as it was', async () => {
  for (const topic of [true, false]) {
    const { env, projects } = fixture();
    const dir = projects[0];
    saveAutoCollect({ topicsFolder: 'topics', dailyPages: 5 }, env);
    fs.mkdirSync(path.join(dir, 'topics'));
    fs.writeFileSync(path.join(dir, 'research/requests/attempt.json'), JSON.stringify({
      fact: 'Offline attempt accounting', blocks: 'daily admission', queries: ['offline synthetic query'], maxPages: 1,
      ...(topic ? { topic: 'an offline topic' } : {}),
    }));
    const contract = fs.readFileSync(path.join(dir, 'research/DISCOVERY.md'), 'utf8');
    const plan = fs.readFileSync(path.join(dir, 'research/plan.json'), 'utf8');
    let other = null;
    let runs = 0;
    // Another panel on this machine config admits its own run at the last await before this one reserves.
    const otherPanel = () => { if (!other) other = reserveCollection(1, 'another panel: collection in flight', env); };
    const queue = createAutoCollect({ project: () => dir, kitRoot: KIT_ROOT, env, exec(command, args) {
      if (command === 'git') {
        if (args[0] === 'rev-parse' && args[1] === '--show-toplevel') return Promise.resolve({ code: 0, output: dir });
        if (args[0] === 'rev-parse' && args[1] === '--absolute-git-dir') {
          if (topic) otherPanel();
          return Promise.resolve({ code: 0, output: path.join(dir, '.git') });
        }
        if (args[0].startsWith('rev-')) return Promise.resolve(levelWithUpstream(args));
        if (!topic && args[0] === 'status' && args[1] === '--porcelain') otherPanel();
        return Promise.resolve({ code: 0, output: '' });
      }
      const script = path.basename(args[0]);
      if (script === 'new-project.mjs') { makeProject(args[1], { content: true, topic: 'an offline topic' }); return Promise.resolve({ code: 0, output: 'scaffolded' }); }
      if (script === 'research.mjs') { runs += 1; return Promise.resolve(ONE_PAGE); }
      return Promise.resolve({ code: 0, output: 'PASS (offline stand-in)' });
    } });
    const label = topic ? 'a topic request' : 'a plain request';
    let refusal = null;
    try { await queue.cycle(); } catch (err) { refusal = err; }
    assert(/auto-collect is paused; collection was not started/.test(refusal?.message ?? ''), `${label}: ${refusal?.stack ?? 'no refusal'}`);
    assertEqual(runs, 0, label);
    assertEqual(fs.readdirSync(path.join(dir, 'topics')).join(), '', `${label}: the refused check left a topic folder`);
    assertEqual(fs.readFileSync(path.join(dir, 'research/DISCOVERY.md'), 'utf8'), contract, `${label}: the refused check wrote a contract row`);
    assertEqual(fs.readFileSync(path.join(dir, 'research/plan.json'), 'utf8'), plan, `${label}: the refused check rewrote plan.json`);
    assert(!fs.existsSync(path.join(dir, 'research/requests/attempt.plan.json')), `${label}: the refused check wrote the request's plan`);
    assert(!fs.existsSync(path.join(dir, 'research/requests/attempt.result.json')), `${label}: the refused check wrote a result`);
    assertEqual(refusal.status, 409, `${label}: Check now would answer only "the panel hit an error"`);
    settleCollection(other, 1, '', env); // the other panel's run ends
    const status = await queue.cycle();
    assertEqual(runs, 1, label);
    assertEqual(status.requests[0].status, 'collected', `${label}: ${JSON.stringify(status.requests[0])}`);
  }
});

// F5: research.mjs refused before its first provider call - here a ledger whose last line lacks its
// newline, which the gate passes - and exited with no accounting. The queue read that as an unmeasured
// run: the pages charged, the queue paused, the request failed as "collection accounting unavailable".
// The child now reports a measured 0: nothing is charged, and the failure is its own words.
// Round 2 of the phase-2 review of the locks (2026-11-10), F1: settled at 0 with no pause, that refusal -
// a condition of the collector's, which every queued request meets - failed each request in the same
// check, each for good, and Resume after the repair had nothing left to collect. The queue now pauses
// in research.mjs's words: the next request waits, and Resume collects it once the ledger is repaired.
// The real child, offline: both transports are pinned to http-keyless, and it refuses before a request.
// Round 6 of the phase-2 review of the locks (2026-11-13), F4: the pause says "before it paid for a page", which a refusal
// met on a page after the run's searches is too (the test after this one, until round 8 of that review made that refusal
// the page's own outcome).
test('a research child that refuses before its first provider call is settled at 0 and pauses the queue in its words: the next request waits, and Resume collects it', async () => {
  const { env, projects } = fixture();
  const dir = projects[0];
  Object.assign(env, { FETCHPROOF_TRANSPORT: 'http-keyless', FETCHPROOF_SEARCH_TRANSPORT: 'http-keyless' });
  fs.writeFileSync(path.join(dir, 'research/requests/next.json'), JSON.stringify({
    fact: 'Offline next fact', blocks: 'the queue after a refusal', queries: ['offline synthetic query two'], maxPages: 1,
  }));
  appendFetch(dir, { op: 'fail', url: 'https://example.invalid/offline', error: 'offline fixture entry' });
  const ledger = path.join(dir, 'research', 'raw', '.fetches.jsonl');
  const bytes = fs.readFileSync(ledger);
  fs.writeFileSync(ledger, bytes.subarray(0, bytes.length - 1));
  let children = 0;
  let repaired = false;
  // Until the repair, the real child; after it, a stand-in for a run that succeeds.
  const research = (command, args, options) => {
    children += 1;
    return repaired ? Promise.resolve(ONE_PAGE) : execFile(command, args, { ...options, timeout: 60_000 });
  };
  const queue = offlineQueue(env, dir, research);
  let status = await queue.cycle();
  assertEqual(children, 1, 'the next request met the same refusal in the same check');
  const [row, next] = status.requests;
  assertEqual(row.id, 'attempt');
  assertEqual(row.status, 'failed', JSON.stringify(row));
  assert(/does not end with a newline/.test(row.detail), row.detail);
  assert(!/accounting unavailable/.test(row.detail), row.detail);
  assertEqual(status.spent.pages, 0, 'pages were charged for a run that never reached a provider');
  assert(status.paused.startsWith('research.mjs refused before it paid for a page during request attempt in '), `the queue did not pause: ${JSON.stringify(status.paused)}`);
  assert(/does not end with a newline/.test(status.paused), `the pause is not in research.mjs's words: ${status.paused}`);
  assertEqual(next.id, 'next');
  assertEqual(next.status, 'waiting', JSON.stringify(next));
  assert(!fs.existsSync(path.join(dir, 'research/requests/next.result.json')), 'the next request was answered');
  // The operator repairs the ledger and presses Resume.
  fs.writeFileSync(ledger, bytes);
  repaired = true;
  queue.resume();
  status = await queue.cycle();
  assertEqual(children, 2, 'Resume did not collect the next request, or collected the failed one again');
  assertEqual(status.requests.find((r) => r.id === 'next')?.status, 'collected', JSON.stringify(status.requests));
  assertEqual(status.requests.find((r) => r.id === 'attempt')?.status, 'failed', JSON.stringify(status.requests));
  assertEqual(status.paused, '');
});

// The phase-2 review of the collection, 2026-12-26, F3: with the pages on one route and the searches on another account, that account
// empty, one check asked every queued request's searches of it and failed each request for good; nothing paused. The real child.
test('a search account that ran dry pauses the queue under its name: the request is partial, and the next one waits', async () => {
  const { env, projects } = fixture();
  const dir = projects[0];
  Object.assign(env, { FETCHPROOF_SEARCH_TRANSPORT: 'firecrawl-cli', PATH: emptyAccountCli(), ...(process.env.ComSpec ? { ComSpec: process.env.ComSpec } : {}) });
  saveAutoCollect({ dailyPages: 9 }, env);
  fs.writeFileSync(path.join(dir, 'research/requests/next.json'), JSON.stringify({
    fact: 'Offline next fact', blocks: 'the queue after an empty account', queries: ['offline synthetic query two'], maxPages: 1,
  }));
  let children = 0;
  const status = await offlineQueue(env, dir, (command, args, options) => { children += 1; return execFile(command, args, { ...options, timeout: 60_000 }); }).cycle();
  assertEqual(JSON.stringify([children, status.requests.map((r) => `${r.id} ${r.status}`)]), '[1,["attempt partial","next waiting"]]', JSON.stringify(status));
  assert(/^credits ran out on firecrawl-cli during request attempt\. Top up and press Resume/.test(status.paused), status.paused);
  assertEqual(JSON.stringify([status.spent.pages, status.spent.searches]), '[0,0]', 'a refused search was charged');
});

// Round 6 of the phase-2 review of the locks (2026-11-13), F4: a research child stopped by a refusal on a page - a fresh
// capture on record that another program held past the retry - exited 2 with no accounting, since research.mjs reported a
// measured 0 only for its checks before the first fetch. The queue read the run as unmeasured: the request failed as
// "collection accounting unavailable", its reservation charged and the queue paused, for a page never fetched. The child
// reports what the run had paid for when the refusal came - nothing, here - so the request is settled at that and failed in
// research.mjs's words, and the queue pauses in them, as for a refusal before the first fetch. The pause no longer says
// "before its first provider call", which a refusal met after the run's searches is not (ADR-0252, amended 2026-11-13).
// The real child, offline: the request's page is an address (no lookup), it is never fetched, and a preload refuses the
// capture's readings and any connection but a pipe's.
// Round 8 of that review (2026-11-15), F5: that refusal was the run's, and paused the queue for a condition of the page's
// own. It is the page's outcome now - skipped, the capture named, not fetched - so the run ends 0, nothing is charged and
// nothing pauses (ADR-0252, amended 2026-11-15; the test after this one runs a request past it). On the code before, the
// request failed in research.mjs's words and the queue paused.
test('a research child meeting a capture another program holds skips that page: nothing is charged, and the queue does not pause', async () => {
  const { env, dir } = measuredFixture();
  Object.assign(env, { FETCHPROOF_TRANSPORT: 'http-keyless', FETCHPROOF_SEARCH_TRANSPORT: 'http-keyless' });
  const url = 'https://93.184.216.34/limits';
  // The page's capture, fresh and on record: the run takes it from the cache, unless another program holds it.
  const page = collectOne(dir, url, { corpus: readCorpus(dir), transportName: 'stub', type: 'P', usedFor: 'U-1',
    runScrape: (asked) => ({ ok: true, url: asked, title: 'Limits', markdown: '# Limits\n\nThe API allows 60 requests a minute.\n', statusCode: 200, transport: 'stub' }) });
  assertEqual(page.status, 'collected', JSON.stringify(page));
  fs.writeFileSync(path.join(dir, 'research/requests/attempt.json'), JSON.stringify({ fact: 'The limit', blocks: 'the retry design', urls: [url], maxPages: 4 }));
  const preload = path.join(tempDir('fp-held-capture-preload-'), 'held.cjs');
  fs.writeFileSync(preload, [
    "const fs = require('fs');",
    "const net = require('net');",
    "const path = require('path');",
    `const held = ${JSON.stringify(path.resolve(dir, page.entry.file))};`,
    'const read = fs.readFileSync;',
    'fs.readFileSync = function (p, ...rest) {',
    "  if (typeof p === 'string' && path.resolve(p) === held) throw Object.assign(new Error('EBUSY: resource busy or locked, open ' + p), { code: 'EBUSY' });",
    '  return read.call(this, p, ...rest);',
    '};',
    "globalThis.fetch = async () => { throw new Error('offline test: no network'); };",
    'const connect = net.Socket.prototype.connect;',
    'net.Socket.prototype.connect = function (...args) {',
    '  const first = Array.isArray(args[0]) ? args[0][0] : args[0];',
    "  if ((first && typeof first === 'object' && first.path) || (typeof first === 'string' && Number.isNaN(Number(first)))) return connect.apply(this, args);",
    "  throw new Error('offline test: no connection');",
    '};',
  ].join('\n'));
  let children = 0;
  const queue = offlineQueue(env, dir, (command, args, options) => {
    children += 1;
    return execFile(command, ['--require', preload, ...args], { ...options, timeout: 60_000 });
  });
  const status = await queue.cycle();
  assertEqual(children, 1);
  const row = status.requests[0];
  assert(row.status !== 'failed', JSON.stringify(row));
  assert(!String(row.detail ?? '').includes('accounting unavailable'), row.detail);
  assertEqual(status.spent.pages, 0, 'pages were charged for a run that paid for none');
  assertEqual(status.paused, '', `the queue paused for a condition of one page's own: ${status.paused}`);
});

// The phase-2 review of the locks, round 8 (2026-11-15), F5: a refusal of one page's own - its capture on record held by
// another program past the retry - was the run's: met after a page of the request was paid for, research.mjs exited 2
// and the queue paused, on the machine config every panel shares, so the requests the next run would have served waited
// for Resume. It is that page's outcome now: skipped, named, nothing paid for it, and the run goes on (ADR-0252 and
// ADR-0237, amended 2026-11-15). The real child, offline: a preload answers the keyless fetches with a page and counts
// them, refuses the held capture's readings, and any connection but a pipe's.
test('a page whose capture on record another program holds is skipped: its request and the next one are collected in one check, and nothing pauses', async () => {
  const { env, projects } = fixture();
  const dir = projects[0];
  saveAutoCollect({ perRequestPages: 2, dailyPages: 10 }, env);
  Object.assign(env, { FETCHPROOF_TRANSPORT: 'http-keyless', FETCHPROOF_SEARCH_TRANSPORT: 'http-keyless' });
  const held = 'https://93.184.216.34/held';
  const page = collectOne(dir, held, { corpus: readCorpus(dir), transportName: 'stub', type: 'P', usedFor: 'U-1',
    runScrape: (asked) => ({ ok: true, url: asked, title: 'Held', markdown: '# Held\n\nThe held page states the limit.\n', statusCode: 200, transport: 'stub' }) });
  assertEqual(page.status, 'collected', JSON.stringify(page));
  fs.writeFileSync(path.join(dir, 'research/requests/attempt.json'), JSON.stringify({ fact: 'The limit', blocks: 'the retry design', urls: ['https://93.184.216.34/page-a', held], maxPages: 2 }));
  fs.writeFileSync(path.join(dir, 'research/requests/next.json'), JSON.stringify({ fact: 'The other limit', blocks: 'the queue after a skipped page', urls: ['https://93.184.216.34/page-c'], maxPages: 1 }));
  const scratch = tempDir('fp-held-page-');
  const fetched = path.join(scratch, 'fetched.txt');
  const preload = path.join(scratch, 'held.cjs');
  fs.writeFileSync(preload, [
    "const cp = require('child_process');",
    "const fs = require('fs');",
    "const net = require('net');",
    "const path = require('path');",
    `const held = ${JSON.stringify(path.resolve(dir, page.entry.file))};`,
    `const fetched = ${JSON.stringify(fetched)};`,
    'const spawnSync = cp.spawnSync;',
    'cp.spawnSync = function (command, args, options) {',
    "  if (!(Array.isArray(args) && args.length === 1 && /http-transport[.]mjs$/.test(String(args[0])))) return spawnSync.apply(this, arguments);",
    "  const job = JSON.parse(String(options && options.input || '{}'));",
    "  fs.appendFileSync(fetched, job.url + '\\n');",
    "  const words = 'The API allows sixty requests per minute per key, and a key may be rotated at any time by its owner.';",
    "  const body = '<!doctype html><html><head><title>Limits</title></head><body><main><h1>Limits</h1><p>' + words + '</p><p>' + words + '</p></main></body></html>';",
    "  const answer = { ok: true, url: job.url, statusCode: 200, contentType: 'text/html; charset=utf-8', contentEncoding: '', contentRange: '', body, decodeFallback: '', error: '' };",
    "  return { status: 0, signal: null, pid: 0, output: [null, JSON.stringify(answer), ''], stdout: JSON.stringify(answer), stderr: '' };",
    '};',
    "require('module').syncBuiltinESMExports();",
    'const read = fs.readFileSync;',
    'fs.readFileSync = function (p, ...rest) {',
    "  if (typeof p === 'string' && path.resolve(p) === held) throw Object.assign(new Error('EBUSY: resource busy or locked, open ' + p), { code: 'EBUSY' });",
    '  return read.call(this, p, ...rest);',
    '};',
    "globalThis.fetch = async () => { throw new Error('offline test: no network'); };",
    'const connect = net.Socket.prototype.connect;',
    'net.Socket.prototype.connect = function (...args) {',
    '  const first = Array.isArray(args[0]) ? args[0][0] : args[0];',
    "  if ((first && typeof first === 'object' && first.path) || (typeof first === 'string' && Number.isNaN(Number(first)))) return connect.apply(this, args);",
    "  throw new Error('offline test: no connection');",
    '};',
  ].join('\n'));
  let children = 0;
  const queue = offlineQueue(env, dir, (command, args, options) => {
    children += 1;
    return execFile(command, ['--require', preload, ...args], { ...options, timeout: 60_000 });
  });
  const status = await queue.cycle();
  assertEqual(children, 2, 'the next request was not collected in the same check');
  assertEqual(fs.readFileSync(fetched, 'utf8').trim().split('\n').sort().join(' '), 'https://93.184.216.34/page-a https://93.184.216.34/page-c',
    'the pages fetched');
  assertEqual(status.paused, '', `the queue paused for a condition of one page's own: ${status.paused}`);
  for (const id of ['attempt', 'next']) {
    const row = status.requests.find((r) => r.id === id);
    assertEqual(row?.status, 'collected', `${id}: ${JSON.stringify(row)}`);
  }
  assertEqual(status.spent.pages, 2, 'the two pages fetched were not what was charged');
});

// Round 7 of the phase-2 review of the locks (2026-11-13), F2, a regression of the commit that taught research.mjs to report
// what a refusal on a page had measured: a refusal met once a page was paid for - the ledger's append refused, here, as a
// read-only ledger or a full disk refuses it - reported its page and exited 2, and the queue read that as the request's own
// outcome: no pause, and the same check failed every queued request on it, each paying its page, each for good, Resume
// after the repair finding nothing left to collect. Before that commit such a run sent no report and paused as unmeasured.
// The queue now pauses in research.mjs's words, the page charged: the next request waits, and Resume collects it. The real
// child, offline: a preload answers the keyless fetch with a page, counts it, refuses the ledger's append and any
// connection but a pipe's.
/**
 * A preload for the real child, offline: each page the keyless route asks for is there, but one named `gone`, and named in the file
 * `fetched`. `more` is code of the test's own; `answer(command)` there may answer another program the child starts, by its command line,
 * and null leaves it to be started.
 */
function offlinePages(more) {
  const scratch = tempDir('fp-offline-pages-');
  const fetched = path.join(scratch, 'fetched.txt');
  const preload = path.join(scratch, 'pages.cjs');
  fs.writeFileSync(preload, [
    "const cp = require('child_process');",
    "const fs = require('fs');",
    "const net = require('net');",
    "const path = require('path');",
    `const fetched = ${JSON.stringify(fetched)};`,
    'let answer = () => null;',
    'const spawnSync = cp.spawnSync;',
    "const said = (stdout) => ({ status: 0, signal: null, pid: 0, output: [null, stdout, ''], stdout, stderr: '' });",
    'cp.spawnSync = function (command, args, options) {',
    "  if (!(Array.isArray(args) && args.length === 1 && /http-transport[.]mjs$/.test(String(args[0])))) {",
    "    const out = answer([command].concat(args || []).join(' '));",
    '    return out === null ? spawnSync.apply(this, arguments) : said(out);',
    '  }',
    "  const job = JSON.parse(String(options && options.input || '{}'));",
    "  fs.appendFileSync(fetched, job.url + '\\n');",
    "  const words = 'The API allows sixty requests per minute per key, and a key may be rotated at any time by its owner.';",
    "  const body = '<!doctype html><html><head><title>Limits</title></head><body><main><h1>Limits</h1><p>' + words + '</p><p>' + words + '</p></main></body></html>';",
    "  return said(JSON.stringify({ ok: true, url: job.url, statusCode: job.url.endsWith('/gone') ? 404 : 200, contentType: 'text/html; charset=utf-8', contentEncoding: '', contentRange: '', body, decodeFallback: '', error: '' }));",
    '};',
    "require('module').syncBuiltinESMExports();",
    ...more,
    "globalThis.fetch = async () => { throw new Error('offline test: no network'); };",
    'const connect = net.Socket.prototype.connect;',
    'net.Socket.prototype.connect = function (...args) {',
    '  const first = Array.isArray(args[0]) ? args[0][0] : args[0];',
    "  if ((first && typeof first === 'object' && first.path) || (typeof first === 'string' && Number.isNaN(Number(first)))) return connect.apply(this, args);",
    "  throw new Error('offline test: no connection');",
    '};',
  ].join('\n'));
  return { fetched, preload };
}

test('a research child refused once it paid for a page pauses the queue in its words: the page is charged, the next request waits, and Resume after the repair collects it', async () => {
  const { env, projects } = fixture();
  const dir = projects[0];
  saveAutoCollect({ perRequestPages: 1, dailyPages: 10 }, env);
  Object.assign(env, { FETCHPROOF_TRANSPORT: 'http-keyless', FETCHPROOF_SEARCH_TRANSPORT: 'http-keyless' });
  // One page on record first, so the ledger is there, chained, before the requests.
  const earlier = collectOne(dir, 'https://93.184.216.34/earlier', { corpus: readCorpus(dir), transportName: 'stub', type: 'P', usedFor: 'U-1',
    runScrape: (asked) => ({ ok: true, url: asked, title: 'Earlier', markdown: '# Earlier\n\nAn earlier page states the limit.\n', statusCode: 200, transport: 'stub' }) });
  assertEqual(earlier.status, 'collected', JSON.stringify(earlier));
  fs.writeFileSync(path.join(dir, 'research/requests/attempt.json'), JSON.stringify({ fact: 'The limit', blocks: 'the retry design', urls: ['https://93.184.216.34/page-1'], maxPages: 1 }));
  fs.writeFileSync(path.join(dir, 'research/requests/next.json'), JSON.stringify({ fact: 'The other limit', blocks: 'the queue after a refusal', urls: ['https://93.184.216.34/page-2'], maxPages: 1 }));
  const { fetched, preload } = offlinePages([
    `const ledger = ${JSON.stringify(path.resolve(dir, 'research', 'raw', '.fetches.jsonl'))};`,
    'const append = fs.appendFileSync;',
    'fs.appendFileSync = function (p, ...rest) {',
    "  if (typeof p === 'string' && path.resolve(p) === ledger) throw Object.assign(new Error('EPERM: operation not permitted, open ' + p), { code: 'EPERM' });",
    '  return append.call(this, p, ...rest);',
    '};',
  ]);
  let children = 0;
  let repaired = false;
  // Until the repair, the real child; after it, a stand-in for a run that succeeds.
  const queue = offlineQueue(env, dir, (command, args, options) => {
    children += 1;
    return repaired ? Promise.resolve(ONE_PAGE) : execFile(command, ['--require', preload, ...args], { ...options, timeout: 60_000 });
  });
  let status = await queue.cycle();
  assertEqual(children, 1, 'the next request met the same refusal in the same check');
  assertEqual(fs.readFileSync(fetched, 'utf8').trim().split('\n').length, 1, 'more than the one page was paid for');
  const [row, next] = status.requests;
  assertEqual(row.id, 'attempt');
  assertEqual(row.status, 'failed', JSON.stringify(row));
  assert(row.detail.includes('EPERM'), row.detail);
  assert(!row.detail.includes('accounting unavailable'), row.detail);
  assertEqual(row.pages, 1, 'the paid page was not counted against the request');
  assertEqual(status.spent.pages, 1, 'the paid page was not charged, or more than it was');
  assert(status.paused.startsWith(`research.mjs refused after it paid for 1 page(s) during request attempt in ${dir}; 1 page(s) were charged, and the requests after it wait. Fix the cause, then press Resume. research.mjs said: `),
    `the queue did not pause: ${JSON.stringify(status.paused)}`);
  assert(status.paused.includes('EPERM'), `the pause is not in research.mjs's words: ${status.paused}`);
  assertEqual(next.id, 'next');
  assertEqual(next.status, 'waiting', JSON.stringify(next));
  assert(!fs.existsSync(path.join(dir, 'research/requests/next.result.json')), 'the next request was answered');
  // The operator repairs the cause and presses Resume.
  repaired = true;
  queue.resume();
  status = await queue.cycle();
  assertEqual(children, 2, 'Resume did not collect the next request, or collected the failed one again');
  assertEqual(status.requests.find((r) => r.id === 'next')?.status, 'collected', JSON.stringify(status.requests));
  assertEqual(status.requests.find((r) => r.id === 'attempt')?.status, 'failed', JSON.stringify(status.requests));
  assertEqual(status.paused, '');
});

// The phase-2 review of the locks, round 8 (2026-11-15), F9: a link at research/DISCOVERY.md - to a copy beside the
// project, or one that names nothing - refused every queued request for good ("is a symbolic link - the collector does
// not read or write through links", or a project with no contract), though ADR-0270 decision 7 says such a request
// waits: once the link was replaced each stayed refused, and the builder had to ask again. They wait now, named, with
// the step that ends it, and nothing is written or read through the link; once it is replaced, the next check collects
// them. requireSymlink names a host that refuses a file link, UNSUP. Round 9 of that review (2026-11-15), F8: the step
// for a link that names nothing said to replace it "with the file it names", and every such row ended "until a check
// can read it", which no wait brings. The step is worded by what the link is, and the row ends "until then". So does a
// contract that is not UTF-8 text (Fable's review, 2026-12-24, F-20; ADR-0302).
test('a link at the contract, or one saved as UTF-16, leaves every queued request waiting, named, and once it is replaced the next check collects them', async () => {
  for (const how of ['out', 'nothing', 'UTF-16']) {
    const { env, projects } = fixture();
    const dir = projects[0];
    saveAutoCollect({ perRequestPages: 1, dailyPages: 10 }, env);
    fs.writeFileSync(path.join(dir, 'research/requests/next.json'), JSON.stringify({
      fact: 'Offline next fact', blocks: 'the queue behind a linked contract', queries: ['offline synthetic query two'], maxPages: 1,
    }));
    const contract = path.join(dir, 'research', 'DISCOVERY.md');
    const text = fs.readFileSync(contract, 'utf8');
    const away = path.join(tempDir('fp-linked-contract-'), 'DISCOVERY.md');
    if (how === 'out') fs.writeFileSync(away, text);
    fs.rmSync(contract);
    if (how === 'UTF-16') fs.writeFileSync(contract, `\uFEFF${text}`, 'utf16le');
    else requireSymlink(away, contract, 'a link at research/DISCOVERY.md');
    if (how === 'out') {
      let resumed = null;
      try { contractUnknownStatus(dir, 'U-1'); } catch (err) { resumed = err; }
      assertEqual(resumed?.code, 'LINK_OUT', `a resumed request's row was read through the link: ${resumed?.message ?? 'no refusal'}`);
    }
    let children = 0;
    const queue = offlineQueue(env, dir, () => { children += 1; return Promise.resolve(ONE_PAGE); });
    let status = await queue.cycle();
    assertEqual(children, 0, `${how}: a request was collected over the linked contract`);
    for (const id of ['attempt', 'next']) {
      const row = status.requests.find((r) => r.id === id);
      assertEqual(row?.status, 'waiting', `${how}: ${id}: ${JSON.stringify(row)}`);
      const step = how === 'UTF-16' ? 'is saved as UTF-16 - save it as UTF-8' : how === 'out'
        ? 'is a symbolic link - the collector does not read or write through links - replace the link research/DISCOVERY.md with the file it names'
        : 'is a symbolic link that names nothing - the collector does not read or write through links - remove the link research/DISCOVERY.md, '
          + 'or put the file of the project in its place';
      assertEqual(row.detail, `research/DISCOVERY.md ${step}; nothing is collected or written for this request until then`, `${how}: ${id}`);
      assert(!fs.existsSync(path.join(dir, `research/requests/${id}.result.json`)), `${how}: ${id}: a result was written`);
    }
    if (how === 'out') assertEqual(fs.readFileSync(away, 'utf8'), text, 'written through the link');
    else assert(!fs.existsSync(away), 'the file the link names was created');
    // The link replaced with the file it names: the next check collects both.
    fs.rmSync(contract);
    fs.writeFileSync(contract, text);
    status = await queue.cycle();
    assertEqual(children, 2, `${how}: the requests were not collected once the link was replaced`);
    for (const id of ['attempt', 'next']) {
      assertEqual(status.requests.find((r) => r.id === id)?.status, 'collected', `${how}: ${id}: ${JSON.stringify(status.requests)}`);
    }
  }
});
// The phase-2 review of the locks, round 9, 2026-11-15, F3: research/requests a junction the system resolves outside the
// project - its target spelled in the GLOBALROOT form, which Node reads as a plain folder, so the requests are listed. A
// topic request's result was judged only as it was written, once the request's page was paid for: the cycle threw, nothing
// was recorded, and the request was paid for again on each later day. The result's path is judged for every request
// before anything is reserved, spent or written (`refuseResultLink`): the request waits, the folder named, nothing paid,
// and once research/requests is a folder of the project the next check collects it. The device form is Windows's;
// elsewhere the system's resolution is made to answer for research/requests as it answers for such a junction.
test('a topic request whose result would lead out of the project waits before anything is reserved: no new project, no child, nothing paid', async () => {
  const { env, projects } = fixture();
  const dir = projects[0];
  saveAutoCollect({ topicsFolder: 'topics', dailyPages: 5 }, env);
  fs.mkdirSync(path.join(dir, 'topics'));
  const requests = path.join(dir, 'research', 'requests');
  const request = JSON.stringify({
    fact: 'Offline topic fact', blocks: 'a topic behind research/requests', queries: ['offline synthetic query'], maxPages: 1, topic: 'an offline topic',
  });
  const away = tempDir('fp-requests-away-');
  fs.writeFileSync(path.join(away, 'attempt.json'), request);
  fs.rmSync(requests, { recursive: true, force: true });
  const BS = String.fromCharCode(92);
  const native = fs.realpathSync.native;
  let planted = false;
  if (process.platform === 'win32') {
    const device = (p, n) => [`${BS}${BS}?`, 'GLOBALROOT', 'Device', `HarddiskVolume${n}`, path.resolve(p).slice(3)].join(BS);
    let volume = null;
    for (let n = 1; n <= 64 && volume === null; n += 1) {
      try { if (fs.readFileSync(device(path.join(away, 'attempt.json'), n), 'utf8') === request) volume = n; } catch { /* not this one */ }
    }
    requireCapability(volume, 'DEVICE-PATH-NOT-FOUND', `${away} is reached through no HarddiskVolume device, so no path can be spelled in the device form`);
    fs.symlinkSync(device(away, volume), requests, 'junction');
    planted = true;
  } else {
    fs.mkdirSync(requests);
    fs.writeFileSync(path.join(requests, 'attempt.json'), request);
    const realAway = native(away);
    fs.realpathSync.native = (p, ...rest) => {
      const rel = path.relative(requests, path.resolve(String(p)));
      return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)) ? path.join(realAway, rel) : native(p, ...rest);
    };
  }
  let scaffolds = 0;
  let runs = 0;
  const queue = createAutoCollect({ project: () => dir, kitRoot: KIT_ROOT, env, exec(command, args) {
    if (command === 'git') {
      if (args[0] === 'rev-parse' && args[1] === '--show-toplevel') return Promise.resolve({ code: 0, output: dir });
      if (args[0] === 'rev-parse' && args[1] === '--absolute-git-dir') return Promise.resolve({ code: 0, output: path.join(dir, '.git') });
      if (args[0].startsWith('rev-')) return Promise.resolve(levelWithUpstream(args));
      return Promise.resolve({ code: 0, output: '' });
    }
    const script = path.basename(args[0]);
    if (script === 'new-project.mjs') { scaffolds += 1; makeProject(args[1], { content: true, topic: 'an offline topic' }); return Promise.resolve({ code: 0, output: 'scaffolded' }); }
    if (script === 'research.mjs') { runs += 1; return Promise.resolve(ONE_PAGE); }
    return Promise.resolve({ code: 0, output: 'PASS (offline stand-in)' });
  } });
  try {
    for (const check of [1, 2]) {
      const status = await queue.cycle();
      const row = status.requests.find((r) => r.id === 'attempt');
      assertEqual(row?.status, 'waiting', `check ${check}: ${JSON.stringify(status.requests)}`);
      assertEqual(row.detail, 'research/requests/attempt.result.json leads out of the project through the link research/requests - make '
        + 'research/requests a folder of the project; nothing is collected or written for this request until then', `check ${check}`);
      assertEqual(scaffolds, 0, `check ${check}: a new project was made for the topic`);
      assertEqual(runs, 0, `check ${check}: a research child started`);
      assertEqual(readAutoCollect(env).spent.pages, 0, `check ${check}: a page was reserved or paid for`);
      assertEqual(fs.readdirSync(path.join(dir, 'topics')).join(), '', `check ${check}: a topic folder was made`);
      assertEqual(fs.readdirSync(away).join(), 'attempt.json', `check ${check}: a file was written beside the request, outside the project`);
    }
  } finally {
    fs.realpathSync.native = native;
    // Removed here: Node reads a junction to a device-form target as a plain folder, and a recursive removal walks into it.
    if (planted) { try { fs.rmdirSync(requests); } catch { /* gone */ } }
  }
  // research/requests a folder of the project again: the next check collects the request.
  fs.rmSync(requests, { recursive: true, force: true });
  fs.mkdirSync(requests);
  fs.writeFileSync(path.join(requests, 'attempt.json'), request);
  const status = await queue.cycle();
  assertEqual(status.requests.find((r) => r.id === 'attempt')?.status, 'collected', JSON.stringify(status.requests));
  assertEqual(runs, 1, 'the request was not collected once research/requests was a folder of the project');
});


// Round 7 of the phase-2 review of the locks (2026-11-13), F4: research.mjs prints a refusal of the kit's own as
// "research: " and its message, whose lines end in the remedy - the collector's lock a live run holds ends "If that holder
// is genuinely gone, delete the lock file." The pause and the request's result took the output's last line, so they gave
// the remedy without its cause, and told an operator to delete the lock of a run still collecting. Both now take the
// refusal's first line, the last line that begins "research: ".
test('a refusal of several lines is paused on and failed in its cause line, not in the remedy that ends it', async () => {
  const { env, dir } = measuredFixture();
  const cause = 'research: research/raw/.collect.lock is held by a run that is still collecting (pid 4242, on this host).';
  const remedy = 'If that holder is genuinely gone, delete the lock file.';
  const queue = offlineQueue(env, dir, () => Promise.resolve({ code: 2, output: `searching\n${cause}\nWait for it to finish.\n${remedy}\n`,
    accounting: { type: 'fetchproof-accounting', spent: 0, stoppedOn: '' } }));
  const status = await queue.cycle();
  const row = status.requests[0];
  assertEqual(row.status, 'failed', JSON.stringify(row));
  assert(row.detail.endsWith(`research.mjs exited 2: ${cause}`), `the result is not in the refusal's cause: ${row.detail}`);
  assert(status.paused.endsWith(`research.mjs said: ${cause}`), `the pause is not in the refusal's cause: ${status.paused}`);
  assert(!status.paused.includes(remedy), status.paused);
});

// F6: the in-flight pause was the run's words alone - request id and pages - and a settlement clears
// the pause only while it is its reservation's. Two panels' runs of one request id and page count, the
// operator pressing Resume between them, shared one pause, and the first to settle cleared the other's
// while that one still ran; had that panel died, nothing held the queue for the operator. Each
// reservation's pause is now its own.
test('two reservations given the same words each keep a pause of their own: settling one never clears the other\'s', () => {
  const { env } = fixture();
  saveAutoCollect({ perRequestPages: 4, dailyPages: 10 }, env);
  const words = 'collection is in flight for request q1; 1 page(s) reserved for the daily cap. Inspect the run before pressing Resume.';
  const first = reserveCollection(1, words, env);
  setPaused('', env); // the operator presses Resume while it runs, and another panel admits its own run
  const second = reserveCollection(1, words, env);
  assert(first.pauseReason !== second.pauseReason, `the two reservations share one pause: ${first.pauseReason}`);
  assert(second.pauseReason.startsWith(words), second.pauseReason);
  settleCollection(first, 1, '', env);
  assertEqual(readAutoCollect(env).paused, second.pauseReason, 'the first settlement cleared the second run\'s pause while it ran');
  settleCollection(second, 1, '', env);
  assertEqual(readAutoCollect(env).paused, '');
  assertEqual(readAutoCollect(env).spent.pages, 2);
});

// ---------------------------------------------------------------- round 2 of the phase-2 review of the locks
//
// Round 2 of the phase-2 review of the locks and the daily page meter (2026-11-10, fresh eyes on the fix of
// F1 to F6 above), findings F1 to F3, each probed against the code before this change. F1 is the test above
// that pauses the queue on research.mjs's refusal.

// F2: a result whose record could be written nowhere - the meter's lock held past its wait, and a directory
// at the record's path beside the meter - was kept as its request's name alone, and a later check wrote the
// record by hashing the request and the result as they were then, after the pulls since. A request the
// builder had changed was recorded with the old result and never collected again; a result the builder
// wrote was recorded as the collector's, which ADR-0148 says a result arriving over git never is unless
// this collector recorded it; and a result the builder deleted held the request back until a restart. The
// record now binds the hashes taken when the collector wrote the result, and one whose files changed since
// is dropped: the request is taken as one with no result of the collector's, and collected again.
async function unrecordedAfterOneCheck(label) {
  const { env, dir, lock } = measuredFixture();
  const key = JSON.stringify([path.resolve(fs.realpathSync.native(dir)), 'attempt']);
  const record = path.join(path.dirname(autoCollectPath(env)),
    `fetchproof.autocollect.trust-${crypto.createHash('sha256').update(key).digest('hex').slice(0, 16)}.json`);
  const counter = { runs: 0 };
  const research = () => {
    counter.runs += 1;
    if (counter.runs === 1) { holdMeter(lock); fs.mkdirSync(record); }
    return Promise.resolve(ONE_PAGE);
  };
  const queue = offlineQueue(env, dir, research);
  let status;
  try {
    status = await minuteClock(() => queue.cycle());
  } finally {
    fs.rmSync(lock, { force: true });
    fs.rmSync(record, { recursive: true, force: true });
  }
  assert(status.notes.some((line) => line.includes("attempt: its result could not be recorded as this collector's")),
    `${label}: the premise: the record was written somewhere: ${status.notes.join(' | ')}`);
  assert(!isTrustedResult(dir, 'attempt', env), `${label}: the premise: the result is recorded`);
  return { env, dir, queue, counter,
    requestFile: path.join(dir, 'research/requests/attempt.json'), resultFile: path.join(dir, 'research/requests/attempt.result.json') };
}

test('a result record written nowhere binds what the collector wrote: a request changed, a result replaced or deleted since is collected again, never adopted', async () => {
  for (const pulled of ['the request changed', 'the result replaced', 'the result deleted']) {
    const { env, dir, queue, counter, requestFile, resultFile } = await unrecordedAfterOneCheck(pulled);
    let status;
    // What a pull brings in before the next check.
    if (pulled === 'the request changed') {
      fs.writeFileSync(requestFile, JSON.stringify({
        fact: 'Offline attempt accounting, changed by the builder', blocks: 'daily admission', queries: ['another offline query'], maxPages: 4,
      }));
    } else if (pulled === 'the result replaced') {
      fs.writeFileSync(resultFile, `${JSON.stringify({ id: 'attempt', status: 'collected', pages: 9, unknown: 'U-1', next: 'written by the builder' }, null, 2)}\n`);
    } else {
      fs.rmSync(resultFile);
    }
    status = await queue.cycle();
    assertEqual(counter.runs, 2, `${pulled}: the request was not collected again: ${status.notes.join(' | ')}`);
    if (pulled !== 'the result deleted') {
      assert(status.notes.some((line) => line.includes('ignored untrusted result for attempt')), `${pulled}: ${status.notes.join(' | ')}`);
    }
    const result = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
    assert(result.next !== 'written by the builder', `${pulled}: the builder's result stands as the collector's`);
    assertEqual(status.requests[0].status, 'collected', `${pulled}: ${JSON.stringify(status.requests[0])}`);
    assert(isTrustedResult(dir, 'attempt', env), `${pulled}: the collector's new result is not recorded as its own`);
    assertEqual(meterLeftovers(env).join(), '', `${pulled}: a meter lock or claim was left`);
  }
});

// F2, the fix's pre-mortem: the retry now compares the files with the hashes it kept, and a reading another
// program refuses for a moment is no change - dropped for it, the record would let the request be collected
// again, its searches paid again, the outcome the record exists to prevent. The record waits, the request
// held back, and the next check writes it. Green before the fix by design: the old retry waited the same way.
test('a result record written nowhere waits through a reading refused for a moment, and the request is not collected again', async () => {
  const { env, dir, queue, counter, resultFile } = await unrecordedAfterOneCheck('a reading refused');
  const read = fs.readFileSync;
  let refused = 0;
  fs.readFileSync = (target, ...rest) => {
    if (path.resolve(String(target)) === path.resolve(resultFile)) {
      refused += 1;
      throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${target}'`), { code: 'EBUSY' });
    }
    return read(target, ...rest);
  };
  let status;
  try {
    status = await queue.cycle();
  } finally {
    fs.readFileSync = read;
  }
  assert(refused >= 1, 'the premise: no reading of the result was refused');
  assertEqual(counter.runs, 1, `the request was collected again over a refused reading: ${status.notes.join(' | ')}`);
  assertEqual(status.requests[0].status, 'waiting', JSON.stringify(status.requests[0]));
  status = await queue.cycle();
  assertEqual(counter.runs, 1, 'the request was collected again once its result could be read');
  assert(isTrustedResult(dir, 'attempt', env), 'the result is not recorded as the collector\'s once it could be read');
  assertEqual(status.requests[0].status, 'collected', JSON.stringify(status.requests[0]));
});

// F3: ADR-0237's amendment says that after one refusal a check's later meter writes skip the lock's wait,
// so a check holds the panel for one 10 s wait. A reservation still waited: with the lock held by a live
// holder, a request refused by validation (its record a meter write) and a valid one after it held the
// panel for two waits, about 20 s on the real clock, and the second refusal rejected the whole check. A
// request the check would collect after a refusal now waits for the next check. The clock moves a minute
// at every reading, so each wait ends at its first look, and the one `wx` open that met the held lock
// counts it.
test('after one refused meter write a check waits on the meter\'s lock no more: a request it would collect waits for the next check', async () => {
  const { env, projects } = fixture();
  const dir = projects[0];
  fs.writeFileSync(path.join(dir, 'research/requests/a-invalid.json'), JSON.stringify({
    fact: 'An offline fact', blocks: 'nothing', urls: ['ftp://example.invalid/'], maxPages: 1,
  }));
  const lock = path.join(path.dirname(autoCollectPath(env)), 'fetchproof.autocollect.lock');
  let runs = 0;
  const queue = offlineQueue(env, dir, () => { runs += 1; return Promise.resolve(ONE_PAGE); });
  const open = fs.openSync;
  let waits = 0;
  fs.openSync = (target, ...rest) => {
    try {
      return open(target, ...rest);
    } catch (err) {
      if (err.code === 'EEXIST' && path.resolve(String(target)) === path.resolve(lock)) waits += 1;
      throw err;
    }
  };
  holdMeter(lock);
  let status = null;
  let rejected = null;
  try {
    status = await minuteClock(() => queue.cycle());
  } catch (err) {
    rejected = err;
  } finally {
    fs.openSync = open;
    fs.rmSync(lock, { force: true });
  }
  assertEqual(waits, 1, 'the check waited on the meter\'s lock more than once');
  assert(!rejected, `the check was rejected: ${rejected?.message}`);
  assertEqual(runs, 0);
  const [refused, valid] = status.requests;
  assertEqual(refused.id, 'a-invalid');
  assertEqual(refused.status, 'refused', JSON.stringify(refused));
  assertEqual(valid.id, 'attempt');
  assertEqual(valid.status, 'waiting', JSON.stringify(valid));
  assert(/the daily page meter refused a write in this check/.test(valid.detail), valid.detail);
  // The holder lets go; the next check collects the request, and takes the refused request's record in.
  status = await queue.cycle();
  assertEqual(runs, 1, 'the next check did not collect the waiting request');
  assertEqual(status.requests[1].status, 'collected', JSON.stringify(status.requests[1]));
  assertEqual(waitingRecords(env).join(), '', 'the refused request\'s record still waits beside the meter');
  assertEqual(meterLeftovers(env).join(), '', 'a meter lock or claim was left');
});

// ---------------------------------------------------------------- round 3 of the phase-2 review of the locks
//
// Round 3 of the phase-2 review of the locks and the daily page meter (2026-11-10, fresh eyes on the two
// rounds of fixes above), findings F1 and F3, each probed against the code before this change; F2 is in
// requests.test.mjs.

/** Until `stop` is called, every reading of the file named `name` is refused, as a program holding it open without sharing reads refuses it. */
function refuseReadings(name) {
  const read = fs.readFileSync;
  const counted = { refused: 0, stop: () => { fs.readFileSync = read; } };
  fs.readFileSync = (target, ...rest) => {
    if (path.basename(String(target)) === name) {
      counted.refused += 1;
      throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${target}'`), { code: 'EBUSY' });
    }
    return read(target, ...rest);
  };
  return counted;
}

// F1, where the result is written: the collector hashed its own result by reading it back right after
// writing it, and a reading another program refused for a moment - a scanner or a sync client opening the
// file just written - left no record of it at all. The next check took the collector's own result for a
// builder's and collected the request again, its searches paid again; after a meter write refused in the
// same check, round 2's fix dropped the request where the fix before it had held it back. The record now
// binds the request as the check read it and the result as it was written, neither read back.
test('a result another program will not let the collector read as it writes it is still recorded as the collector\'s: the next check does not collect the request again', async () => {
  for (const meter of ['free', 'refused']) {
    const { env, dir, lock } = measuredFixture();
    let runs = 0;
    const research = () => {
      runs += 1;
      if (meter === 'refused' && runs === 1) holdMeter(lock);
      return Promise.resolve(ONE_PAGE);
    };
    const queue = offlineQueue(env, dir, research);
    // From before the result is written to the end of the check, every reading of it is refused.
    const reading = refuseReadings('attempt.result.json');
    try {
      await minuteClock(() => queue.cycle());
    } finally {
      reading.stop();
      fs.rmSync(lock, { force: true });
    }
    assertEqual(runs, 1, meter);
    assert(reading.refused >= 1, `${meter}: the premise: no reading of the result was refused`);
    assertEqual(JSON.parse(fs.readFileSync(path.join(dir, 'research/requests/attempt.result.json'), 'utf8')).status, 'collected', meter);
    // The other program lets go; the same panel checks again.
    const status = await queue.cycle();
    assertEqual(runs, 1, `${meter} meter write: the request was collected again, its result taken for a builder's: ${status.notes.join(' | ')}`);
    assertEqual(status.requests[0].status, 'collected', `${meter}: ${JSON.stringify(status.requests[0])}`);
    assert(isTrustedResult(dir, 'attempt', env), `${meter}: the result is not recorded as the collector's`);
    assertEqual(status.spent.pages, 1, `${meter}: the run was not settled at its one measured page`);
    assertEqual(status.paused, '', meter);
    assertEqual(waitingRecords(env).join(), '', `${meter}: a record still waits beside the meter`);
    assertEqual(meterLeftovers(env).join(), '', `${meter}: a meter lock or claim was left`);
  }
});

// F1, in the cycle: a reading of the result that another program refused for a moment was read as no result,
// or as a result this collector had not written, and the answered request was collected again; a reading of
// the request refused so was a request that "does not parse as JSON", and the collector wrote a refusal over
// its own collected result and pushed it to the builder. A file that is there and cannot be read is no answer
// about it: the request waits for the next check, nothing is collected or written for it, and the check says
// which file it could not read and why.
test('a request or a result another program will not let a check read is neither collected again nor rewritten: the request waits, and the check names what it could not read', async () => {
  for (const which of ['result', 'request']) {
    const { env, dir } = measuredFixture();
    let runs = 0;
    const queue = offlineQueue(env, dir, () => { runs += 1; return Promise.resolve(ONE_PAGE); });
    await queue.cycle();
    const resultFile = path.join(dir, 'research/requests/attempt.result.json');
    assertEqual(runs, 1, `${which}: the premise: the request was collected`);
    assert(isTrustedResult(dir, 'attempt', env), `${which}: the premise: the result is recorded as the collector's`);
    const answered = fs.readFileSync(resultFile, 'utf8');
    const name = which === 'result' ? 'attempt.result.json' : 'attempt.json';
    const reading = refuseReadings(name);
    let status;
    try {
      status = await queue.cycle();
    } finally {
      reading.stop();
    }
    assert(reading.refused >= 1, `${which}: the premise: no reading of the ${which} was refused`);
    assertEqual(runs, 1, `${which}: the answered request was collected again over a reading refused for a moment`);
    assertEqual(fs.readFileSync(resultFile, 'utf8'), answered, `${which}: the collector's own result was rewritten`);
    const row = status.requests[0];
    assertEqual(row.status, 'waiting', `${which}: ${JSON.stringify(row)}`);
    const said = `research/requests/${name} cannot be read (EBUSY)`;
    assert(row.detail.includes(said), `${which}: the row does not say what could not be read: ${row.detail}`);
    assert(status.notes.some((line) => line.includes(`attempt: ${said}`)), `${which}: ${status.notes.join(' | ')}`);
    // The other program lets go; the next check finds the answered request answered.
    status = await queue.cycle();
    assertEqual(runs, 1, `${which}: the request was collected again once it could be read`);
    assertEqual(status.requests[0].status, 'collected', `${which}: ${JSON.stringify(status.requests[0])}`);
    assertEqual(fs.readFileSync(resultFile, 'utf8'), answered, `${which}: the result was rewritten once it could be read`);
  }
});

// F3: a release another program refused left the meter's lock naming a live panel, A, and only A's own next
// meter write recovered it - a live pid on this host is never broken (ADR-0025). A panel with nothing to
// collect makes no meter write, so while A idled every meter write of another panel on the machine config,
// B, waited out its 10 s and was refused, its Resume and settings save answering 409, and the refusal named
// A's pid as possibly reused. Here panel A is a process of its own: another program holds the lock file
// without sharing its deletion while the flag `holding` stands, and A idles after its one write, its event
// loop free.

/** Panel A's stub: the removal of the meter's lock is refused while the flag `holding` stands. */
const REFUSED_WHILE_HOLDING = `
const unlink = fs.unlinkSync;
let refused = 0;
fs.unlinkSync = (target, ...rest) => {
  if (String(target).endsWith('fetchproof.autocollect.lock') && fs.existsSync(flag('holding'))) {
    refused += 1;
    throw Object.assign(new Error('EBUSY: resource busy or locked, unlink'), { code: 'EBUSY' });
  }
  return unlink(target, ...rest);
};`;

/** Panel A: one meter write, then idle - no meter write, its event loop free - until the flag `done`. */
function idlePanel(scratch, env) {
  fs.writeFileSync(path.join(scratch, 'panel-a.holding'), '');
  const body = `meter.setPaused('panel A pause', ${JSON.stringify(env)}); `
    + "fs.writeFileSync(flag('left'), JSON.stringify({ pid: process.pid, refused })); "
    + "while (!fs.existsSync(flag('done'))) await new Promise((resolve) => setTimeout(resolve, 20))";
  const panel = meterWriter(scratch, 'panel-a', body, REFUSED_WHILE_HOLDING);
  return {
    panel,
    async left(lock) {
      await reached(() => panel.flagged('left'), 'panel A making its one meter write', panel);
      const left = JSON.parse(fs.readFileSync(path.join(scratch, 'panel-a.left'), 'utf8'));
      assert(left.refused >= 1, 'the premise: no removal of the meter\'s lock was refused');
      assertEqual(JSON.parse(fs.readFileSync(lock, 'utf8')).pid, left.pid, 'the premise: the refused release left no lock naming panel A');
      return left;
    },
    letGo: () => fs.rmSync(path.join(scratch, 'panel-a.holding'), { force: true }),
    async end() {
      fs.writeFileSync(path.join(scratch, 'panel-a.done'), '');
      await panel.done;
    },
  };
}

// F3, the removal: once the other program lets go of the lock file, panel A removes the lock its refused
// release left by itself, with no meter write of its own, and B's write goes ahead.
test('a meter lock another panel\'s refused release left is removed by that panel itself while it makes no meter write: this process\'s write then goes ahead', async () => {
  const { base, env } = fixture();
  const scratch = path.join(base, 'panels');
  fs.mkdirSync(scratch);
  const lock = path.join(path.dirname(autoCollectPath(env)), 'fetchproof.autocollect.lock');
  const a = idlePanel(scratch, env);
  try {
    const left = await a.left(lock);
    a.letGo(); // the other program lets go of the lock file
    const until = Date.now() + 20_000;
    while (fs.existsSync(lock) && !a.panel.ended() && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 20));
    assert(!a.panel.ended(), `the premise: panel A ended while it was to idle: ${a.panel.stderr().slice(0, 300)}`);
    assert(!fs.existsSync(lock), `the lock panel A's refused release left (pid ${left.pid}) still stands: panel A, alive and idle, did not remove it`);
    setPaused('panel B pause', env);
    assertEqual(readAutoCollect(env).paused, 'panel B pause');
    assertEqual(meterLeftovers(env).join(), '', 'a meter lock or claim was left');
    await a.end();
    const out = await a.panel.result();
    assertEqual(out.error, null, `panel A's write was refused: ${out.error?.message}`);
  } finally {
    await a.end();
    fs.rmSync(lock, { force: true });
  }
});

// F3, the words: while the other program still holds the lock file, B's write is refused naming A's pid
// alive - most likely a panel's lock left behind - with waiting or A's restart as the remedy; the check for
// a reused pid comes after, not first.
test('a meter lock a live panel left while another program still holds it is refused in words that name that panel alive and say to wait or restart it, not a reused pid', async () => {
  const { base, env } = fixture();
  const scratch = path.join(base, 'panels');
  fs.mkdirSync(scratch);
  const meter = autoCollectPath(env);
  const lock = path.join(path.dirname(meter), 'fetchproof.autocollect.lock');
  const a = idlePanel(scratch, env);
  try {
    const left = await a.left(lock);
    const before = fs.readFileSync(meter, 'utf8');
    let refusal = null;
    try { await minuteClock(() => setPaused('panel B pause', env)); } catch (err) { refusal = err; }
    assertEqual(refusal?.code, 'LOCK_HELD', `panel B's write beside another panel's live lock: ${refusal?.message ?? 'written'}`);
    assertEqual(refusal.status, 409);
    const message = refusal.message;
    assert(message.startsWith(`the daily page meter's lock is still held (pid ${left.pid} is alive): ${lock}. The meter was not changed.`), message);
    assert(!/REUSED/.test(message), `the refusal sends the operator to look a live panel's pid up as a reused one: ${message}`);
    assert(message.includes('Wait and try again, or restart that process.'), `the refusal does not say to wait for that panel or restart it: ${message}`);
    assert(message.includes(`Pid ${left.pid} is alive.`), message);
    assert(message.includes(process.platform === 'win32' ? `tasklist -FI "PID eq ${left.pid}"` : `ps -p ${left.pid} `), message);
    assert(/delete the lock file/.test(message), `the refusal no longer says what to do when the pid is not a fetchproof process: ${message}`);
    assertEqual(fs.readFileSync(meter, 'utf8'), before, 'the meter changed under another panel\'s lock');
    assertEqual(JSON.parse(fs.readFileSync(lock, 'utf8')).pid, left.pid, 'a live panel\'s lock was broken');
  } finally {
    a.letGo();
    await a.end();
    fs.rmSync(lock, { force: true });
  }
});

// ---------------------------------------------------------------- round 4 of the phase-2 review of the locks
//
// Round 4 of the phase-2 review of the locks and the daily page meter (2026-11-10, fresh eyes on round 3's fixes),
// findings F1 to F3, and two candidate findings of round 3 found writing its fixes, each probed against the code
// before this change. F1's writers, its class and F4 are in requests.test.mjs, corpus.test.mjs, collect.test.mjs,
// provenance.test.mjs and decompose.test.mjs; F2 in research.mjs in cli.test.mjs. A file that is there and cannot be
// read is no answer about it (ADR-0252).

/** Every rename onto `file` refused, as Windows refuses it while another program holds the file, until `stop`. */
function refuseWrites(file) {
  const rename = fs.renameSync;
  const held = { refused: 0, stop() { fs.renameSync = rename; } };
  fs.renameSync = (from, to, ...rest) => {
    if (path.resolve(String(to)) !== path.resolve(file)) return rename(from, to, ...rest);
    held.refused += 1;
    throw Object.assign(new Error(`EPERM: operation not permitted, rename '${from}' -> '${to}'`), { code: 'EPERM', syscall: 'rename', path: from, dest: to });
  };
  return held;
}

/** offlineQueue's collector with an upstream to deliver to: a partial result is committed and pushed, then resumed. */
function upstreamQueue(env, project, research) {
  return createAutoCollect({ project: () => project, kitRoot: KIT_ROOT, env, exec(command, args, options) {
    if (command === 'git') {
      if (args[0] === 'rev-parse' && args[1] === '--show-toplevel') return Promise.resolve({ code: 0, output: project });
      if (args[0].startsWith('rev-')) return Promise.resolve(levelWithUpstream(args));
      if (args[0] === 'diff' && args.includes('--cached')) return Promise.resolve({ code: 1, output: '' });
      return Promise.resolve({ code: 0, output: '' });
    }
    if (path.basename(args[0]) === 'research.mjs') return research(command, args, options);
    return Promise.resolve({ code: 0, output: 'PASS (offline preflight stand-in)' });
  } });
}

const CREDITS_OUT = Object.freeze({ code: 2, output: 'stopped credits ran out on firecrawl (offline stand-in)', accounting: { type: 'fetchproof-accounting', spent: 1, stoppedOn: 'firecrawl' } });

// F1 and F2, in the cycle: the contract and research/plan.json were read with readers that answered "nothing there"
// for a reading another program refused for a moment. A refused contract was written over with its header and the
// request's one row - its build intent and every other unknown gone - and the collector committed and pushed it; a
// refused plan.json was "research/plan.json is missing", and the request was refused for good. The request now waits,
// named; nothing is written, its reservation is settled at 0, and the next check collects it. A new topic, scaffolded
// before its files are read, cannot wait - the next check would find its folder and refuse it as already there - so
// it is refused in words that name the file.
//
// The phase-2 review of the reader, 2026-12-26, F10: so does one whose write is refused. The contract's row was written before plan.json, and stayed
// when that was refused: the request was refused for good, and the ones after it waited on the change nobody had committed.
test('a request whose contract or plan another program will not let a check read or write waits with nothing written, and the next check collects it', async () => {
  for (const [how, rel] of [['read', 'research/DISCOVERY.md'], ['read', 'research/plan.json'], ['write', 'research/DISCOVERY.md'], ['write', 'research/plan.json'], ['write', 'research/requests/attempt.plan.json']]) {
    const { env, dir } = measuredFixture();
    let runs = 0;
    const queue = offlineQueue(env, dir, () => { runs += 1; return Promise.resolve(ONE_PAGE); });
    const watched = () => ['research/DISCOVERY.md', 'research/plan.json'].map((name) => fs.readFileSync(path.join(dir, name), 'utf8')).join('\n----\n');
    const before = watched();
    const reading = how === 'read' ? refuseReadings(path.basename(rel)) : refuseWrites(path.join(dir, rel));
    let status;
    try {
      status = await queue.cycle();
    } finally {
      reading.stop();
    }
    assert(reading.refused >= 1, `${rel}: the premise: no ${how} was refused`);
    assertEqual(runs, 0, `${rel}: the request was collected over a reading another program refused`);
    assertEqual(watched(), before, `${rel}: the contract or plan.json was written`);
    for (const name of ['attempt.result.json', 'attempt.plan.json']) {
      assert(!fs.existsSync(path.join(dir, 'research/requests', name)), `${rel}: ${name} was written`);
    }
    const row = status.requests[0];
    assertEqual(row.status, 'waiting', `${rel}: ${JSON.stringify(row)}`);
    assert(how === 'read' ? row.detail.includes(`${rel} cannot be read (EBUSY)`)
      : row.detail === `could not write ${rel}: EPERM (not permitted - the folder or the file is read-only or locked); nothing is collected or written for this request until a check can write it`,
    `${rel}: the row does not say what could not be ${how === 'read' ? 'read' : 'written'}: ${row.detail}`);
    assertEqual(status.spent.pages, 0, `${rel}: the reservation was not settled at 0`);
    assertEqual(status.paused, '', `${rel}: the reservation's pause stands`);
    // The other program lets go: the next check collects the request.
    status = await queue.cycle();
    assertEqual(runs, 1, `${rel}: the next check did not collect the request`);
    assertEqual(status.requests[0].status, 'collected', `${rel}: ${JSON.stringify(status.requests[0])}`);
  }
  // A new topic: its folder stands once scaffolded, so it is refused now, naming the file.
  const { env, projects } = fixture();
  const dir = projects[0];
  saveAutoCollect({ topicsFolder: 'topics' }, env);
  fs.mkdirSync(path.join(dir, 'topics'));
  fs.writeFileSync(path.join(dir, 'research/requests/attempt.json'), JSON.stringify({
    fact: 'Offline topic fact', blocks: 'a new design', queries: ['offline synthetic query'], maxPages: 1, topic: 'an offline topic',
  }));
  let runs = 0;
  let reading = null;
  const queue = createAutoCollect({ project: () => dir, kitRoot: KIT_ROOT, env, exec(command, args) {
    if (command === 'git') {
      if (args[0] === 'rev-parse' && args[1] === '--show-toplevel') return Promise.resolve({ code: 0, output: dir });
      if (args[0] === 'rev-parse' && args[1] === '--absolute-git-dir') return Promise.resolve({ code: 0, output: path.join(dir, '.git') });
      if (args[0].startsWith('rev-')) return Promise.resolve(levelWithUpstream(args));
      return Promise.resolve({ code: 0, output: '' });
    }
    const script = path.basename(args[0]);
    if (script === 'new-project.mjs') {
      makeProject(args[1], { content: true, topic: 'an offline topic' });
      reading = refuseReadings('DISCOVERY.md'); // a scanner opens the contract just written
      return Promise.resolve({ code: 0, output: 'scaffolded' });
    }
    if (script === 'research.mjs') { runs += 1; return Promise.resolve(ONE_PAGE); }
    return Promise.resolve({ code: 0, output: 'PASS (offline stand-in)' });
  } });
  let status;
  try { status = await queue.cycle(); } finally { reading?.stop(); }
  assert(reading?.refused >= 1, 'a topic: the premise: no reading of its contract was refused');
  assertEqual(runs, 0, 'a topic: collected over a reading another program refused');
  const [folder] = fs.readdirSync(path.join(dir, 'topics'));
  const contract = fs.readFileSync(path.join(dir, 'topics', folder, 'research/DISCOVERY.md'), 'utf8');
  assert(contract.includes('## Build intent'), 'a topic: its scaffolded contract was written over');
  const result = JSON.parse(fs.readFileSync(path.join(dir, 'research/requests/attempt.result.json'), 'utf8'));
  assertEqual(result.status, 'refused', JSON.stringify(result));
  assert(result.problems.some((problem) => problem.includes(`topics/${folder}/research/DISCOVERY.md cannot be read (EBUSY) just after this request's new topic was scaffolded`)), JSON.stringify(result.problems));
  assertEqual(status.spent.pages, 0, 'a topic: the reservation was not settled at 0');
});

// A candidate finding of round 3: when the credits ran out, the collector read the run's plan back with a reader whose
// fallback was {} and wrote it with what is left of its pages - a reading another program refused for a moment wrote
// the plan over with { maxScrapes } alone, its searches and pages gone, which the request's resume and an operator's run
// in a terminal then collect from. The plan is now written from the plan the collector wrote for the run.
//
// So too where the usage line that says which searches it answered is refused, or another run added one of its own beside it.
test('a run stopped by the credits keeps its plan whole whatever another program does to its readings: only the pages left change', async () => {
  for (const held of ['attempt.plan.json', '.usage.jsonl', '']) {
    const { env, dir } = measuredFixture();
    const planFile = path.join(dir, 'research/requests/attempt.plan.json');
    let written = null;
    let reading = null;
    const queue = offlineQueue(env, dir, () => {
      written = JSON.parse(fs.readFileSync(planFile, 'utf8'));
      const answered = `${JSON.stringify({ searchOutcomes: written.queries.map(({ q }) => ({ query: q, results: 1, held: [], targets: ['https://example.invalid/found'] })) })}\n`;
      fs.writeFileSync(path.join(dir, 'research/raw/.usage.jsonl'), answered + answered);
      reading = refuseReadings(held); // from the run's end to the end of the check
      return Promise.resolve(CREDITS_OUT);
    });
    let status;
    try { status = await queue.cycle(); } finally { reading?.stop(); }
    assert(written?.queries.length, 'the premise: the research child did not run, or was asked nothing');
    assertEqual(status.requests[0].status, 'partial', JSON.stringify(status.requests[0]));
    assert.deepEqual(JSON.parse(fs.readFileSync(planFile, 'utf8')), { ...written, maxScrapes: 3 }, `${held}: the run's plan was not kept whole with the 3 page(s) left`);
  }
});

// The last review before the push, 2026-12-27, finding 3: with the searches on an account of their own that ran dry after two of four questions,
// Resume asked all four again, and paid for six. The plan it runs holds what the run left: the questions with no answer, and the pages the
// answered ones found, a second stop's too, and one that was captured before. The real child, with a free fetch route; the account answers as
// many searches as `left` says, each with the page captured before and one of its own.
test('Resume after a search account ran dry asks the questions with no answer alone, and fetches the pages the answered ones had found', async () => {
  const { env, projects: [dir] } = fixture();
  Object.assign(env, { FETCHPROOF_SEARCH_TRANSPORT: 'firecrawl-cli', PATH: emptyAccountCli(), ...(process.env.ComSpec ? { ComSpec: process.env.ComSpec } : {}) });
  saveAutoCollect({ perRequestPages: 4, dailyPages: 9 }, env);
  const earlier = collectOne(dir, 'https://93.184.216.34/earlier', { corpus: readCorpus(dir), transportName: 'stub', type: 'P', usedFor: 'U-1',
    runScrape: (asked) => ({ ok: true, url: asked, title: 'Earlier', markdown: '# Earlier\n\nThe example api page of an earlier run.\n', statusCode: 200, transport: 'stub' }) });
  assertEqual(earlier.status, 'collected', JSON.stringify(earlier));
  const about = ['burst', 'gone', 'retry', 'price'];
  fs.writeFileSync(path.join(dir, 'research/requests/attempt.json'), JSON.stringify({
    fact: 'The limits', blocks: 'the retry design', queries: about.map((word) => `example api ${word}`), maxPages: 4 }));
  const account = path.join(tempDir('fp-search-account-'), 'left.json');
  const { fetched, preload } = offlinePages([
    `const account = ${JSON.stringify(account)};`,
    'answer = (command) => {',
    `  const word = /search/.test(command) ? ${JSON.stringify(about)}.find((one) => command.includes('example api ' + one)) : undefined;`,
    "  const { left, paid } = JSON.parse(fs.readFileSync(account, 'utf8'));",
    '  if (!word || !left) return null;   // the stand-in on PATH refuses it: the account is empty',
    '  fs.writeFileSync(account, JSON.stringify({ left: left - 1, paid: paid.concat(word) }));',
    "  const page = (name) => ({ url: 'https://93.184.216.34/' + name, title: 'The example api ' + word, description: 'On the example api ' + word });",
    "  return JSON.stringify({ success: true, data: { web: [page('earlier'), page(word)] } });",
    '};',
  ]);
  const queue = upstreamQueue(env, dir, (command, args, options) => execFile(command, ['--require', preload, ...args], { ...options, timeout: 60_000 }));
  const topUp = (left) => writeJson(account, { left, paid: fs.existsSync(account) ? JSON.parse(fs.readFileSync(account, 'utf8')).paid : [] });
  const stands = async (left) => {
    topUp(left);
    queue.resume();
    const { requests: [row], spent } = await queue.cycle();
    const plan = JSON.parse(fs.readFileSync(path.join(dir, 'research/requests/attempt.plan.json'), 'utf8'));
    return [row.status, spent.searches, plan.queries.map((entry) => entry.q.split(' ').pop()).join(' '), plan.urls.map((page) => `${page.url.split('/').pop()} ${page.type} ${page.from}`).join(', ')];
  };
  assert.deepEqual(await stands(2), ['partial', 2, 'retry price', 'burst S search, earlier S search, gone S search']);
  assert.deepEqual(await stands(1), ['partial', 3, 'price', 'burst S search, earlier S search, gone S search, retry S search']);
  assert.deepEqual((await stands(9)).slice(0, 2), ['collected', 4]);
  const { pages, failed } = JSON.parse(fs.readFileSync(path.join(dir, 'research/requests/attempt.result.json'), 'utf8'));
  assert.deepEqual([pages, failed], [3, 1], 'a found page that failed was counted as collected');
  assertEqual(JSON.parse(fs.readFileSync(account, 'utf8')).paid.join(' '), about.join(' '), 'an answered question was paid for again');
  assert.deepEqual(fs.readFileSync(fetched, 'utf8').trim().split('\n').map((url) => url.split('/').pop()).sort(), [...about].sort());
}, { periods: 2 });

// A candidate finding of round 3: a resumed request read its plan with a reader whose fallback was null, and its
// contract row's status through one whose fallback was the empty text. A reading another program refused for a moment
// was "partial request plan is invalid", or "U-1 is not a row of research/DISCOVERY.md", and the request was refused
// for good, its partial result rewritten as refused and pushed. The request now waits, its partial result kept, and the
// next check resumes it.
test('a resumed request whose plan or contract another program will not let a check read waits, its partial result kept, and the next check resumes it', async () => {
  for (const name of ['attempt.plan.json', 'DISCOVERY.md']) {
    const { env, dir } = measuredFixture();
    let runs = 0;
    const queue = upstreamQueue(env, dir, () => {
      runs += 1;
      return Promise.resolve(runs === 1 ? CREDITS_OUT : ONE_PAGE);
    });
    await queue.cycle();
    const resultFile = path.join(dir, 'research/requests/attempt.result.json');
    const partial = fs.readFileSync(resultFile, 'utf8');
    assertEqual(JSON.parse(partial).status, 'partial', `${name}: the premise: the run stopped with a partial result`);
    queue.resume(); // the operator tops up and presses Resume
    const reading = refuseReadings(name);
    let status;
    try {
      status = await queue.cycle();
    } finally {
      reading.stop();
    }
    assert(reading.refused >= 1, `${name}: the premise: no reading was refused`);
    assertEqual(fs.readFileSync(resultFile, 'utf8'), partial, `${name}: the partial result was rewritten over a reading another program refused`);
    assertEqual(runs, 1, name);
    const said = `research/${name === 'DISCOVERY.md' ? '' : 'requests/'}${name} cannot be read (EBUSY); the request waits for the next check`;
    assert(status.notes.some((line) => line.includes(`attempt: ${said}`)), `${name}: ${status.notes.join(' | ')}`);
    // The other program lets go: the next check resumes the request within what is left of its pages.
    status = await queue.cycle();
    assertEqual(runs, 2, `${name}: the next check did not resume the request`);
    const result = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
    assertEqual(result.status, 'collected', `${name}: ${JSON.stringify(result)}`);
    assertEqual(result.pages, 2, `${name}: the result does not count both attempts`);
  }
});

// F3: what a run's fetches came to was read from a ledger reading that answered "no entries" when another program
// refused it as the child ended. With no entry of the run's no fetch had failed, and a run whose one page failed was
// recorded collected, final, its builder told to read captures never written. The run is settled at what it measured,
// no result is written, and the request waits; once the corpus the run wrote is committed, a check collects it again
// and fails it by its evidence.
test('a run whose ledger another program will not let the collector read as the child ends is not recorded collected: the request waits, and a later check fails it by its evidence', async () => {
  const { env, dir } = measuredFixture();
  const url = 'https://93.184.216.34/limits';
  fs.writeFileSync(path.join(dir, 'research/requests/attempt.json'), JSON.stringify({ fact: 'The limit', blocks: 'the retry design', urls: [url], maxPages: 1 }));
  const resultFile = path.join(dir, 'research/requests/attempt.result.json');
  let runs = 0;
  let reading = null;
  // The child's one fetch fails, recorded in the ledger as collectOne records it; as it ends, another program opens the ledger.
  const queue = offlineQueue(env, dir, (command, args, options) => {
    runs += 1;
    appendFetch(options.cwd, { op: 'fail', url, raw: '', bodySha256: '', transport: 'offline-stand-in', error: 'HTTP 404 (offline stand-in)' });
    if (runs === 1) reading = refuseReadings('.fetches.jsonl');
    return Promise.resolve(ONE_PAGE);
  });
  let status;
  try { status = await queue.cycle(); } finally { reading?.stop(); }
  assert(reading?.refused >= 1, 'the premise: no reading of the ledger was refused');
  assert(!fs.existsSync(resultFile), `a run whose every fetch failed was recorded: ${fs.existsSync(resultFile) ? fs.readFileSync(resultFile, 'utf8') : ''}`);
  const row = status.requests[0];
  assertEqual(row.status, 'waiting', JSON.stringify(row));
  assert(row.detail.includes('research/raw/.fetches.jsonl cannot be read (EBUSY) after research.mjs ran'), row.detail);
  assertEqual(status.spent.pages, 1, 'the run was not settled at what it measured');
  assertEqual(status.paused, '');
  // The other program lets go, and the corpus the run wrote is committed (the stand-in git reports research/ clean).
  status = await queue.cycle();
  assertEqual(runs, 2, 'no later check collected the request');
  const result = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
  assertEqual(result.status, 'failed', JSON.stringify(result));
  assert(/^no page was collected: https:\/\/93\.184\.216\.34\/limits - HTTP 404/.test(result.detail), result.detail);
});
