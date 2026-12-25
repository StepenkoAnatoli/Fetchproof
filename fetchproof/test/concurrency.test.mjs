// F14, F13 and F12's residual — the collection critical section, and the lease that
// decides who holds it (ADR-0025).

import { spawn, spawnSync } from 'node:child_process';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { test, describe, assert, makeProject, makePassingProject, tempDir, cleanup, fs, path, KIT_ROOT, CHILD_TIMEOUT } from './harness.mjs';
import { PATHS, resolve, readText, writeText } from '../lib/core.mjs';
import { readCorpus, readLedger } from '../lib/corpus.mjs';
import { repairLedgerTail } from '../lib/provenance.mjs';
import { withLock, holdsLock, appendFetch, verifyLedger, lockRecoverable } from '../lib/provenance.mjs';
import { collectOne } from '../lib/collect.mjs';

describe('concurrency');

const PAGE = 'A documented limit of 10 requests per minute applies to the free plan. '.repeat(20);
const adapter = (url) => ({ ok: true, url, title: 'T', markdown: PAGE, statusCode: 200, transport: 'stub', completeness: 'full', cmd: 'stub' });

// --- F14: the whole durable operation is inside one boundary -----------------------

test('F14: collectOne holds the exclusive section across the ENTIRE operation', () => {
  const dir = makeProject();
  const corpus = readCorpus(dir);
  let heldDuringFetch = false;

  collectOne(dir, 'https://x.invalid/a', {
    corpus,
    runScrape: (url) => {
      // The adapter call is the slow part. If the section is not held here, another
      // collector can pick the same filename and the same E-## while we are away.
      heldDuringFetch = holdsLock(dir);
      return adapter(url);
    },
  });

  assert.equal(heldDuringFetch, true, 'a ledger-only lock leaves the capture write and the row updates racing');
  assert.equal(holdsLock(dir), false, 'and it is released afterwards');
});

test('F14: the cache is re-read INSIDE the section, so a queued URL is not paid for twice', () => {
  const dir = makeProject();
  // One collector finishes while another holds a corpus snapshot from before it did.
  const first = readCorpus(dir);
  const second = readCorpus(dir);
  collectOne(dir, 'https://x.invalid/a', { corpus: first, runScrape: adapter });

  let fetched = 0;
  const outcome = collectOne(dir, 'https://x.invalid/a', {
    corpus: second, // stale: it was read before the first collection existed
    runScrape: (url) => { fetched += 1; return adapter(url); },
  });

  assert.equal(outcome.status, 'cached', 'the decision must be made from disk, under the lock');
  assert.equal(fetched, 0, 'every re-fetch here is a credit spent on a page already collected');
});

test('F14: ids are allocated from the table on disk, so two collectors cannot collide', () => {
  const dir = makeProject();
  const stale = readCorpus(dir);
  collectOne(dir, 'https://x.invalid/a', { corpus: readCorpus(dir), runScrape: adapter });
  collectOne(dir, 'https://x.invalid/b', { corpus: stale, runScrape: adapter });

  const ids = readCorpus(dir).evidence.map((row) => row.id);
  assert.deepEqual(ids, ['E-01', 'E-02'], 'a duplicated E-## silently changes what every citation to it means');
  assert.equal(new Set(ids).size, ids.length);
});

test('F14: a dry run takes no lock at all - it decides and writes nothing', () => {
  const dir = makeProject();
  const corpus = readCorpus(dir);
  collectOne(dir, 'https://x.invalid/a', { corpus, runScrape: adapter, dryRun: true });
  assert.equal(fs.existsSync(resolve(dir, PATHS.lock)), false);
});

// Rewritten 2026-09-28 (Arena break test 8): this ran its two children with spawnSync, one
// AFTER the other, so they never competed for the lock and the test passed with the lock
// removed. Now both start together behind a barrier file, each reports when it asked for
// the section and when it held it, and the test asserts they really overlapped in time
// while never overlapping inside the section.
test('F14: two collectors in separate PROCESSES serialise, and neither loses its row', async () => {
  const dir = makeProject();
  const scratch = tempDir('fetchproof-conc-');
  const go = path.join(scratch, 'go');
  const child = (name) => `
import fs from 'node:fs';
import { readCorpus } from ${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', 'corpus.mjs')).href)};
import { collectOne } from ${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', 'collect.mjs')).href)};
const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
fs.writeFileSync(${JSON.stringify(path.join(scratch, name + '.ready'))}, '');
while (!fs.existsSync(${JSON.stringify(go)})) nap(5);
const times = { asked: Date.now() };
collectOne(${JSON.stringify(dir)}, ${JSON.stringify('https://x.invalid/' + name)}, {
  corpus: readCorpus(${JSON.stringify(dir)}),
  runScrape: (u) => {
    times.entered = Date.now();
    nap(400); // hold the section long enough that the other process must wait for it
    times.left = Date.now();
    return { ok: true, url: u, title: 'T', markdown: ${JSON.stringify(PAGE)}, statusCode: 200, transport: 'stub', completeness: 'full', cmd: 'stub' };
  },
});
process.stdout.write(JSON.stringify(times));
`;
  const names = ['a', 'b'];
  const exits = names.map((name) => {
    const file = path.join(scratch, `${name}.mjs`);
    writeText(file, child(name));
    const proc = spawn(process.execPath, [file], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    proc.stdout.on('data', (d) => { out += d; });
    proc.stderr.on('data', (d) => { err += d; });
    return new Promise((done) => proc.on('close', (status) => done({ status, out, err })));
  });
  const deadline = Date.now() + 30_000;
  while (!names.every((name) => fs.existsSync(path.join(scratch, `${name}.ready`)))) {
    assert.ok(Date.now() < deadline, 'the children never reached the start barrier');
    await new Promise((r) => setTimeout(r, 10));
  }
  fs.writeFileSync(go, '');
  const results = await Promise.all(exits);
  for (const result of results) assert.equal(result.status, 0, result.err);
  const [first, second] = results.map((r) => JSON.parse(r.out)).sort((x, y) => x.entered - y.entered);

  assert.ok(second.asked < first.left,
    'the second collector asked only after the first had finished - they never competed, and this test proves nothing');
  assert.ok(second.entered >= first.left, 'both were inside the section at once');
  const after = readCorpus(dir);
  assert.equal(after.evidence.length, 2, 'both rows survived - neither read-modify-write clobbered the other');
  assert.deepEqual(after.evidence.map((r) => r.id).sort(), ['E-01', 'E-02']);
  assert.equal(after.captures.entries.length, 2);
  assert.equal(verifyLedger(dir).ok, true, 'and the chain still verifies');
});

// --- F13: a lease, not an age -----------------------------------------------------

test('F13: a LIVE holder is never recoverable, however old its lock is', () => {
  const dir = makeProject();
  const lock = resolve(dir, PATHS.lock);
  const holder = { pid: process.pid, host: os.hostname(), nonce: 'mine', at: new Date().toISOString() };
  writeText(lock, JSON.stringify(holder));

  // Backdate it far past any bound a lease would have used. A run that takes an hour is
  // a long run, not a crash, and evicting it is how two collectors end up interleaved.
  const ancient = new Date(Date.now() - 6 * 60 * 60_000);
  fs.utimesSync(lock, ancient, ancient);

  const verdict = lockRecoverable(lock, holder);
  assert.equal(verdict.recoverable, false, 'the holder still exists - age says nothing about that');
  assert.match(verdict.why, /is alive/);
  fs.rmSync(lock);
});

test('F13: the section is held for the WHOLE of a slow call, with no heartbeat to miss', () => {
  const dir = makeProject();
  const lock = resolve(dir, PATHS.lock);
  withLock(dir, () => {
    // The collector is synchronous, so the event loop is blocked here. A renewal timer
    // could not fire during exactly this stretch - which is why liveness, not renewal,
    // is what decides.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
    assert.equal(fs.existsSync(lock), true);
    assert.equal(lockRecoverable(lock, JSON.parse(readText(lock))).recoverable, false);
  });
  assert.equal(fs.existsSync(lock), false);
});

test('F13: a holder on another host is waited for, not broken - we cannot ask about it', () => {
  const dir = makeProject();
  const lock = resolve(dir, PATHS.lock);
  const foreign = { pid: 1234, host: 'some-other-box', nonce: 'theirs', at: new Date().toISOString() };
  writeText(lock, JSON.stringify(foreign));

  assert.equal(lockRecoverable(lock, foreign).recoverable, false, 'a pid on another machine means nothing here');

  const old = new Date(Date.now() - 30 * 60_000);
  fs.utimesSync(lock, old, old);
  assert.equal(lockRecoverable(lock, foreign).recoverable, true, 'but it cannot hold the section forever either');
  fs.rmSync(lock);
});

// Fable's review, 2026-12-24, F-95: WSL takes the name of the Windows computer it runs on, and a container can be given its
// host's, so a live collector's pid was no process to a second run there: it took the lock and entered beside the first.
test("F13: a holder in another system or container of this host's name is waited for, and one that names neither is judged as before", () => {
  const dir = makeProject();
  const lock = resolve(dir, PATHS.lock);
  const at = new Date().toISOString();
  const gone = { pid: 999_999, host: os.hostname(), nonce: 'theirs', at };
  const enter = (holder, claim = null) => {
    writeText(lock, JSON.stringify(holder));
    if (claim) writeText(`${lock}.recover-00000000feedbeef`, JSON.stringify(claim));
    try { return withLock(dir, () => 'entered', { waitMs: 60 }); } catch (err) { return err; }
  };
  const mine = withLock(dir, () => JSON.parse(readText(lock)).space);
  assert.match(mine, process.platform === 'linux' ? /^pid:\[\d+\]$/ : new RegExp(`^${process.platform}$`));
  const other = mine === 'win32' ? 'pid:[4026532221]' : 'win32';
  const held = enter({ ...gone, space: other });
  assert.equal(held.code, 'LOCK_HELD', held.message ?? held);
  assert.ok(held.message.includes(`held by another system or container on ${os.hostname()}, which this process cannot ask about`), held.message);
  assert.match(held.message, /If pid 999999 is not a fetchproof run there, its number has been REUSED/);
  assert.doesNotMatch(held.message, /tasklist|ps -p/, 'the refusal looks the pid up here');
  // As the lock, so the claim of a recovery: this process's own number there is no leftover of its own.
  const recovering = enter(gone, { pid: process.pid, host: os.hostname(), space: other, thread: 0, nonce: '00000000feedbeef', at });
  assert.equal(recovering.code, 'LOCK_HELD', recovering.message ?? recovering);
  assert.match(recovering.message, /recovering it: held by another system or container/);
  for (const name of [lock, `${lock}.recover-00000000feedbeef`]) fs.utimesSync(name, new Date(Date.now() - 30 * 60_000), new Date(Date.now() - 30 * 60_000));
  assert.equal(withLock(dir, () => 'entered', { waitMs: 60 }), 'entered', 'the other-host bound');
  // A lock an older kit wrote, and one of this very system: a pid that is gone, recovered at once.
  assert.equal(enter(gone), 'entered');
  assert.equal(enter({ ...gone, space: mine }), 'entered');
});

test('F13: a lock whose process is gone is recovered, not waited on', () => {
  const dir = makeProject();
  const lock = resolve(dir, PATHS.lock);
  // A holder that crashed: a plausible file naming a pid that does not exist.
  writeText(lock, JSON.stringify({ pid: 999_999, host: os.hostname(), nonce: 'dead', at: new Date().toISOString() }));

  let entered = false;
  withLock(dir, () => { entered = true; });
  assert.equal(entered, true, 'age alone would have made this wait out the full timeout');
});

test('F13: an UNIDENTIFIABLE holder reaches the staleness test instead of blocking forever', () => {
  const dir = makeProject();
  const lock = resolve(dir, PATHS.lock);
  writeText(lock, ''); // the window between create and write, or a crash that left a stub
  const old = new Date(Date.now() - 60_000);
  fs.utimesSync(lock, old, old);

  let entered = false;
  withLock(dir, () => { entered = true; });
  assert.equal(entered, true, 'the branch that could not read a pid used to skip the age check entirely');
});

test('F13: release removes only this acquisition', () => {
  const dir = makeProject();
  const lock = resolve(dir, PATHS.lock);
  withLock(dir, () => {
    // Somebody else's lock replaced ours mid-section (the pathological case).
    writeText(lock, JSON.stringify({ pid: process.pid, host: 'elsewhere', nonce: 'theirs', at: new Date().toISOString() }));
  });
  assert.equal(fs.existsSync(lock), true, "a release must not delete a lock it does not hold");
  fs.rmSync(lock);
});

// The phase-2 review of the locks, round 8, 2026-11-15: the class of the two writers it found outside its task. The lock
// is a file the kit makes in the project: with research/raw a link out of it, the collector made its lock in the folder
// the link named, and removed it after. It is judged by the kit's one rule before it is made (`ownPath`, ADR-0270) and
// refused, LINK_OUT: no lock is made, and the section is not entered. A junction on Windows, which needs no privilege; a
// symbolic link elsewhere.
test('a lock whose folder leads out of the project is refused before it is made, and the section is not entered', () => {
  const dir = makeProject();
  const away = tempDir('fp-lock-away-');
  fs.rmSync(resolve(dir, PATHS.raw), { recursive: true, force: true });
  fs.symlinkSync(away, resolve(dir, PATHS.raw), process.platform === 'win32' ? 'junction' : 'dir');
  const opened = [];
  const open = fs.openSync;
  fs.openSync = function (p, ...rest) { opened.push(String(p)); return open.call(this, p, ...rest); };
  let entered = false;
  try {
    assert.throws(() => withLock(dir, () => { entered = true; }), (err) => err.code === 'LINK_OUT'
      && err.message === `${PATHS.lock} leads out of the project through the link ${PATHS.raw}. The kit reads and writes only `
        + `the project's own files, so nothing was read from it or written to it: make ${PATHS.raw} a folder of the project, then run again.`,
    'a lock whose folder leads out of the project was not refused');
  } finally {
    fs.openSync = open;
  }
  assert.equal(entered, false, 'the section was entered with its lock outside the project');
  assert.deepEqual(opened, [], 'a lock was made');
  assert.deepEqual(fs.readdirSync(away), [], 'something was left in the folder the link names');
});
// The phase-2 review of the locks, round 9, 2026-11-15, F5: withLock judged its lock's name by resolving it, and another
// collector's lock released the moment it was resolved was read as a link that names nothing - or, the system naming
// where NTFS parks a deleted file a handle still holds, as a file outside the project - and the run was refused LINK_OUT,
// with nothing to remove. A lock file at the name is another collector's, a plain file of the project: the lock's folder
// is judged, and the name only where something else stands at it. Here the system's resolution of the lock removes it
// first, then answers as each of those moments did.
test('a lock another collector releases while it is judged is a lock gone, not a link: the section is entered', () => {
  for (const answer of ['nothing there', 'a parked file']) {
    const dir = makeProject();
    const lock = deadHolder(dir);
    const native = fs.realpathSync.native;
    fs.realpathSync.native = function released(p, ...rest) {
      if (path.resolve(String(p)) !== path.resolve(lock)) return native.call(this, p, ...rest);
      fs.rmSync(lock, { force: true });
      if (answer === 'a parked file') return path.join(path.parse(native(dir)).root, '$Extend', '$Deleted', '0001000000000001');
      return native.call(this, p, ...rest);
    };
    let entered = false;
    let error = null;
    try { withLock(dir, () => { entered = true; }); } catch (err) { error = err; } finally { fs.realpathSync.native = native; }
    assert.equal(error, null, `${answer}: ${error?.code}: ${error?.message}`);
    assert.equal(entered, true, `${answer}: the section was not entered`);
    assert.deepEqual(lockLeftovers(dir), [], `${answer}: a lock was left`);
  }
});

// The same review, F6: Windows refuses a create at a name whose file is being deleted that moment - another collector's
// release, between its delete and its handle's close - with EPERM, and the collector threw it as a folder "read-only or
// locked". On Windows the create is tried again, waits of 20 ms doubling, and a refusal that lasts is still thrown, after
// about 0.6 s; elsewhere EPERM is a real refusal, thrown at once.
test('a lock create Windows refuses for a moment is tried again and the section entered; a refusal that lasts is still thrown', () => {
  const windows = process.platform === 'win32';
  for (const lasting of [false, true]) {
    const dir = makeProject();
    const lock = resolve(dir, PATHS.lock);
    let tries = 0;
    const open = fs.openSync;
    fs.openSync = function deleting(p, flags, ...rest) {
      if (path.resolve(String(p)) === path.resolve(lock) && flags === 'wx' && ((tries += 1) === 1 || lasting)) {
        throw Object.assign(new Error(`EPERM: operation not permitted, open '${p}'`), { code: 'EPERM' });
      }
      return open.call(this, p, flags, ...rest);
    };
    let entered = false;
    let error = null;
    try { withLock(dir, () => { entered = true; }); } catch (err) { error = err; } finally { fs.openSync = open; }
    const label = lasting ? 'a refusal that lasts' : 'a refusal for a moment';
    if (windows && !lasting) {
      assert.equal(error, null, `${label}: ${error?.message}`);
      assert.equal(entered, true, `${label}: the section was not entered`);
      assert.equal(tries, 2, `${label}: tried ${tries} times`);
    } else {
      assert.equal(error?.code, 'EPERM', `${label}: ${error?.message ?? 'not refused'}`);
      assert.equal(entered, false, `${label}: the section was entered`);
      assert.equal(tries, windows ? 6 : 1, `${label}: tried ${tries} times`);
    }
    assert.deepEqual(lockLeftovers(dir), [], `${label}: a lock was left`);
  }
});


// --- F12 residual: never append onto a damaged chain -------------------------------

test('F12: appendFetch REFUSES a torn tail instead of welding a valid entry to it', () => {
  const dir = makePassingProject();
  const file = resolve(dir, PATHS.ledger);
  writeText(file, `${readText(file)}{"seq":2,"at":"2026-01-0`);

  assert.throws(
    () => appendFetch(dir, { op: 'scrape', url: 'https://x.invalid/paid-for' }),
    (err) => err.code === 'LEDGER_TORN_TAIL' || err.code === 'LEDGER_DAMAGED',
    'appending here makes the torn line unrecoverable and loses the fetch it recorded',
  );
  assert.doesNotMatch(readText(file), /paid-for/, 'nothing was written');
});

// ADR-0122 (2026-10-02, arena break-test #198, F-1-2): the two refusals above cover a ledger
// that does not PARSE. A ledger that parses and whose hashes no longer link - an entry edited
// after the fact, a line dropped, a prev that points nowhere - was appended to without a
// word, so the collector spent credits on fetches that handoff and preflight then refused as
// chain-broken. The chain is tamper-evidence; appending onto a broken one records a paid-for
// fetch nobody can vouch for.
test('appendFetch refuses a chain whose hashes no longer link, and names the break', () => {
  const dir = makePassingProject();
  const file = resolve(dir, PATHS.ledger);
  // Edit the first entry's url without recomputing its hash: it parses, and it is a lie.
  const lines = readText(file).split('\n');
  const first = JSON.parse(lines[0]);
  lines[0] = JSON.stringify({ ...first, url: 'https://x.invalid/edited-after-the-fact' });
  writeText(file, lines.join('\n'));
  const before = readText(file);

  assert.throws(
    () => appendFetch(dir, { op: 'scrape', url: 'https://x.invalid/paid-for' }),
    (err) => {
      assert.equal(err.code, 'LEDGER_CHAIN_BROKEN', err.message);
      assert.match(err.message, /seq 1/, 'the break is named by its entry');
      assert.match(err.message, /entrySha256 does not recompute|prev does not link/, 'and by what is wrong with it');
      assert.match(err.message, /git checkout -- research\/raw\/\.fetches\.jsonl/, 'the remedy is restoring the ledger that verified');
      return true;
    },
  );
  assert.equal(readText(file), before, 'nothing was written onto the broken chain');
});

// Changed 2026-11-27 (the phase-2 review of the locks, round 10, F3; ADR-0122, amended): the refusal was at the record, so
// the adapter ran once and the page was paid for; the chain is asked under the lock before each fetch now, as the record
// asks it, so the adapter never runs. A ledger damaged during the fetch is still refused at the record (FP-019's test
// below).
test('F12: a collection refuses before it spends, when the chain cannot record it', () => {
  const dir = makePassingProject();
  const file = resolve(dir, PATHS.ledger);
  writeText(file, `${readText(file)}not json at all\n`);

  let fetched = 0;
  assert.throws(() => collectOne(dir, 'https://x.invalid/new', {
    corpus: readCorpus(dir),
    runScrape: (url) => { fetched += 1; return adapter(url); },
  }), /damaged chain|never finished/);
  assert.equal(fetched, 0, 'the adapter ran: the chain was not asked before the fetch');
});

test('F12: after the documented repair, collection resumes', () => {
  const dir = makePassingProject();
  const file = resolve(dir, PATHS.ledger);
  writeText(file, `${readText(file)}{"seq":2,"at":"2026-01-0`);

  assert.equal(repairLedgerTail(dir).repaired, true);

  const outcome = collectOne(dir, 'https://x.invalid/after', { corpus: readCorpus(dir), runScrape: adapter });
  assert.equal(outcome.status, 'collected');
  assert.equal(verifyLedger(dir).ok, true);
  assert.equal(readLedger(dir).entries.length, 2);
});

// Independent audit 2026-11-04, FP-019 (E-5): a refusal at the record - after the fetch and after
// the capture was written - leaves a capture no entry records. Once the ledger was repaired, that
// capture was a cache hit for `refreshDays`: the page paid for was never recorded and could never
// be cited. It is fetched again, and the same bytes land on the capture's own name, which the new
// entry records (ADR-0240). The day is fixed, so the two writes share a name. The ledger is torn
// during the first fetch, as another program's write would tear it: torn before it, the chain is
// refused before the fetch since 2026-11-27 (the phase-2 review of the locks, round 10, F3), and
// nothing is left to take for the page.
test('F12: after the repair, the page whose record the damaged ledger refused is fetched again and recorded', () => {
  const day = { date: '2026-10-01', now: new Date('2026-10-02T12:00:00Z') };
  const dir = makePassingProject(undefined, { date: day.date });
  const file = resolve(dir, PATHS.ledger);
  const url = 'https://x.invalid/refused';
  let fetched = 0;
  const scrape = (u) => {
    fetched += 1;
    if (fetched === 1) writeText(file, `${readText(file)}{"seq":2,"at":"2026-01-0`);
    return adapter(u);
  };
  assert.throws(() => collectOne(dir, url, { corpus: readCorpus(dir), runScrape: scrape, ...day }),
    (err) => err.code === 'LEDGER_TORN_TAIL' || err.code === 'LEDGER_DAMAGED');
  const left = readCorpus(dir).captures.byUrl.get(url)?.file;
  assert.ok(left, 'the refused append left no capture behind, so this proves nothing');
  assert.equal(repairLedgerTail(dir).repaired, true);

  const outcome = collectOne(dir, url, { corpus: readCorpus(dir), runScrape: scrape, ...day });
  assert.equal(fetched, 2, `the capture the refused append left was taken for the page: ${outcome.status} (${outcome.reason})`);
  assert.equal(outcome.status, 'collected');
  const entries = readLedger(dir).entries;
  assert.deepEqual([entries.length, entries[entries.length - 1].raw], [2, left], 'the new entry records the capture on disk');
  assert.equal(verifyLedger(dir).ok, true);
});

// ---------------------------------------------------------------- lock ownership
//
// Added 2026-09-21. `release()` read the lock, and if it could not PARSE it, unlinked it
// anyway:
//
//     try { holder = JSON.parse(readText(file, '')); } catch { holder = null; }
//     if (holder && holder.nonce !== token.nonce) return;   // <- skipped when null
//     fs.unlinkSync(file);
//
// The dangerous case is not a missing lock, it is a REPLACED one. While a collector
// works, its lock can be truncated, recovered as stale by a second collector, and
// replaced by that collector's own lock. Releasing then deleted the second collector's
// lock and opened the section to a third - duplicate sequence numbers, conflicting
// ledger appends, a torn chain.

test('release does not remove a lock it cannot prove it owns', async () => {
  const dir = makeProject();
  const lock = path.join(dir, 'research', 'raw', '.fetches.lock');
  try {
    let observed = null;
    withLock(dir, () => {
      // Someone else's lock is now at the path this holder is about to release.
      fs.writeFileSync(lock, JSON.stringify({ nonce: 'a-different-collector', pid: process.pid, host: 'elsewhere' }), 'utf8');
      observed = fs.readFileSync(lock, 'utf8');
    });
    assert.equal(fs.existsSync(lock), true, 'release deleted a lock belonging to another holder');
    assert.equal(fs.readFileSync(lock, 'utf8'), observed, 'the other holder\'s lock was modified');
  } finally { cleanup(dir); }
});

test('release does not remove an UNREADABLE lock', () => {
  // The exact shape of the defect: an unparseable lock used to fall through the ownership
  // check. Leaving it behind is the safe direction - the staleness path recovers a lock
  // nobody holds, and no path recovers a lock that was wrongly deleted.
  const dir = makeProject();
  const lock = path.join(dir, 'research', 'raw', '.fetches.lock');
  try {
    withLock(dir, () => {
      fs.writeFileSync(lock, '{ truncated', 'utf8');   // a torn write, or another holder mid-write
    });
    assert.equal(fs.existsSync(lock), true,
      'an unreadable lock was deleted on release; if it belonged to another collector, two are now inside the section');
  } finally { cleanup(dir); }
});

test('release DOES remove the lock it actually owns', () => {
  // The other half. A fix that never releases is not a fix - it would wedge every
  // subsequent collection behind a lock that only times out.
  const dir = makeProject();
  const lock = path.join(dir, 'research', 'raw', '.fetches.lock');
  try {
    withLock(dir, () => {
      assert.equal(fs.existsSync(lock), true, 'the lock was not created inside the section');
    });
    assert.equal(fs.existsSync(lock), false, 'the holder did not release its own lock');
  } finally { cleanup(dir); }
});

// Found 2026-09-28 (checking an outside break-test, F-04): a lock write that failed - a full
// disk - leaked the descriptor and left the EMPTY lock file just created, which the next run
// then found as a lock it could not read. The failure still reaches the caller, and leaves
// neither behind.
test('a lock whose write fails closes its descriptor, removes its own file, and reports the failure', () => {
  const root = makeProject();
  const realWrite = fs.writeSync;
  const realClose = fs.closeSync;
  const closed = [];
  let failed = false;
  fs.writeSync = (fd, ...rest) => {
    if (!failed) { failed = true; const err = new Error('ENOSPC: no space left on device, write'); err.code = 'ENOSPC'; throw err; }
    return realWrite(fd, ...rest);
  };
  fs.closeSync = (fd) => { closed.push(fd); return realClose(fd); };
  let error = null;
  try { withLock(root, () => {}); } catch (err) { error = err; } finally { fs.writeSync = realWrite; fs.closeSync = realClose; }
  assert.ok(error && error.code === 'ENOSPC', `the write failure did not reach the caller: ${error?.message}`);
  assert.ok(closed.length >= 1, 'the lock descriptor was never closed');
  const lockDir = resolve(root, PATHS.raw);
  const leftovers = fs.existsSync(lockDir) ? fs.readdirSync(lockDir).filter((n) => /lock/i.test(n)) : [];
  assert.deepEqual(leftovers, [], `an empty lock file was left behind: ${leftovers.join(', ')}`);
});

// Found 2026-10-01 (break-test). `acquire()` judged a lock stale, tried to remove it, and on
// any failure that was not "already gone" fell through to `continue` - which skipped BOTH the
// deadline check and the 50 ms sleep below it. The run then spun forever: a whole core, nothing
// printed, no exit code, and not even answerable with `--report-on-signal`, because a
// synchronous loop never returns to the event loop. Two ways in, both measured: a `research/raw`
// this process cannot write, holding a lock whose pid is dead (EACCES on the removal - 8 s of
// wall time costing 6.1 s user and 1.8 s sys), and a `.fetches.lock` that is a DIRECTORY (EISDIR
// - killed from outside at 250 s). The commit gate has a 120 s watchdog; `research.mjs` and
// `prior.mjs` have none, so a spin ends only when a person kills it.

/**
 * One `withLock` attempt, in a CHILD process with its own deadline.
 *
 * The failure these pin is a synchronous spin, which is the one thing the harness's watchdog
 * cannot catch: the callback that would time the test out is queued on an event loop the spin
 * never returns to. In-process, a regression here hangs the whole suite printing nothing - the
 * exact trap the runner's own header names. So the attempt is contained, killed at its deadline,
 * and its answer read back as data.
 *
 * A spin is COUNTED, not timed: each removal of the lock is counted, and past a thousand the child
 * says it spun and stops. The refusal is one removal; a bound of 10 s on the attempt stood for it,
 * one a loaded host could cross (independent audit 2026-11-04, FP-042 (C-6)). The deadline is half
 * the test's watchdog (CHILD_TIMEOUT), so the setting that bounds a hang bounds this one too.
 */
function lockAttempt(dir, body) {
  const script = `
    const dir = process.argv[1];
    const { withLock } = await import(${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', 'provenance.mjs')).href)});
    ${body}
    const fsm = (await import('node:fs')).default;
    const unlink = fsm.unlinkSync;
    let removals = 0;
    let lockRemovals = 0;   // of the lock itself, not of a recovery claim beside it (ADR-0226)
    fsm.unlinkSync = function counted(target, ...rest) {
      removals += 1;
      if (String(target).replaceAll(String.fromCharCode(92), '/').split('/').pop() === '.fetches.lock') lockRemovals += 1;
      if (removals > 1000) { process.stdout.write(JSON.stringify({ entered: false, error: null, removals, spun: true })); process.exit(0); }
      return unlink.call(this, target, ...rest);
    };
    let entered = false;
    let error = null;
    try { withLock(dir, () => { entered = true; }); }
    catch (err) { error = { code: err.code ?? null, message: String(err.message ?? err) }; }
    process.stdout.write(JSON.stringify({ entered, error, removals, lockRemovals }));
  `;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script, dir], {
    encoding: 'utf8', timeout: CHILD_TIMEOUT, windowsHide: true,
    env: { ...process.env, HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE },
  });
  assert.equal(child.signal, null, `the attempt was still running when it was killed at ${CHILD_TIMEOUT / 1000} s: ${child.stderr?.slice(0, 200)}`);
  assert.equal(child.status, 0, `the attempt died instead of answering: ${String(child.stderr).slice(0, 300)}`);
  const answer = JSON.parse(String(child.stdout));
  assert.ok(!answer.spun, `the attempt spun: ${answer.removals} removals of the lock, and no refusal`);
  return answer;
}

test('a stale lock this process cannot remove is named, not spun on forever', () => {
  const dir = makeProject();
  const lock = resolve(dir, PATHS.lock);
  writeText(lock, JSON.stringify({ pid: 999_999, host: os.hostname(), nonce: 'dead', at: new Date().toISOString() }));
  assert.equal(lockRecoverable(lock, JSON.parse(readText(lock))).recoverable, true,
    'the premise: a holder whose pid is gone is recoverable at once');

  // A read-only research/raw, a mount that went away, or Windows holding the file open: each
  // reaches the removal as something other than ENOENT. Stubbed rather than chmod-ed, because
  // a directory's permission bits do not mean the same thing on every supported platform.
  const attempt = lockAttempt(dir, `
    const fs = (await import('node:fs')).default;
    fs.unlinkSync = (target) => { const err = new Error('EACCES: permission denied, unlink ' + target); err.code = 'EACCES'; throw err; };
  `);

  assert.equal(attempt.entered, false, 'the section was entered through a lock that was never removed');
  assert.equal(attempt.error?.code, 'LOCK_STUCK', `the refusal was not named: ${JSON.stringify(attempt.error)}`);
  assert.match(attempt.error.message, /EACCES/, 'why the removal failed is the operator\'s clue');
  assert.match(attempt.error.message, /\brm\b|\bdel\b/, 'and so is the command that clears it');
  // One removal of the lock; the recovery claim the attempt took is removed beside it (ADR-0226).
  assert.ok(!attempt.spun && attempt.lockRemovals === 1, `${attempt.lockRemovals} removals of the lock (${attempt.removals} unlinks in all): the loop spun instead of refusing`);
});

test('a .fetches.lock that is a DIRECTORY is named, not a hang', () => {
  const dir = makeProject();
  const lock = resolve(dir, PATHS.lock);
  fs.mkdirSync(lock, { recursive: true });
  // Past the stub bound, so a holder-less lock is judged recoverable and the removal is tried.
  // A sync tool, or a `mkdir -p` one level too deep, leaves exactly this.
  const old = new Date(Date.now() - 60_000);
  fs.utimesSync(lock, old, old);

  let attempt = null;
  try {
    attempt = lockAttempt(dir, '');
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }

  assert.equal(attempt.entered, false, 'a directory is not a lock, and it is not the section either');
  assert.equal(attempt.error?.code, 'LOCK_STUCK', `a directory where the lock goes was not named: ${JSON.stringify(attempt.error)}`);
  // Independent audit 2026-11-04, FP-051 (E-8): it was refused as a stale lock whose removal
  // failed (EPERM), with a `del` that cannot remove a directory.
  assert.match(attempt.error.message, /is a directory, not a lock file/, attempt.error.message);
  assert.match(attempt.error.message, process.platform === 'win32' ? /rmdir "/ : /rm -r "/, 'the remedy removes a directory');
  assert.doesNotMatch(attempt.error.message, /del "/, 'del cannot remove a directory');
});

// Independent audit 2026-11-04, FP-051 (E-8). A directory where the lock goes read as a holder
// naming no pid - `readText` reads only a regular file - so the stub rule took it for a lock in
// its create/write window: the run waited out the whole 120 s and ended LOCK_HELD, "possibly
// mid-write" (the audit measured that shape with a 3 s wait). Proven by the refusal and its
// words, not by a timer: the attempt has the full wait, and any pause at all throws, so a
// refusal reached by waiting cannot pass.
test('a .fetches.lock that is a DIRECTORY is refused at once however fresh, with the command that removes a directory', () => {
  const dir = makeProject();
  const lock = resolve(dir, PATHS.lock);
  fs.mkdirSync(lock, { recursive: true });

  let attempt = null;
  try {
    attempt = lockAttempt(dir, `
      Atomics.wait = () => { const err = new Error('the run paused on the directory as on a holder mid-write'); err.code = 'WAITED'; throw err; };
    `);
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }

  assert.equal(attempt.entered, false, 'a directory is not a lock, and it is not the section either');
  assert.equal(attempt.error?.code, 'LOCK_STUCK', `waited on, or not named: ${JSON.stringify(attempt.error)}`);
  assert.match(attempt.error.message, /is a directory, not a lock file/, attempt.error.message);
  assert.match(attempt.error.message, process.platform === 'win32' ? /rmdir "/ : /rm -r "/, 'the remedy removes a directory');
});

test('a lock held by a live process names itself when the wait runs out', () => {
  const dir = makeProject();
  const lock = resolve(dir, PATHS.lock);
  // This process as the holder: same host, pid alive, so never recoverable - the case ADR-0025
  // refuses to evict however old the lock looks. No spin here: the wait sleeps, so this one is
  // safe to run in-process.
  writeText(lock, JSON.stringify({ pid: process.pid, host: os.hostname(), nonce: 'unreleased', at: new Date().toISOString() }));

  let error = null;
  // `waitMs` is the seam: the production wait is 120 s, and a refusal reachable only by waiting
  // it out is a refusal no test can afford to pin. Whether the seam shortened the wait is counted,
  // not timed - the wait tries the lock every 50 ms, about three times in 100 ms and 2,400 in 120 s;
  // past a hundred tries this stops it, where a 10 s bound on the call stood (independent audit
  // 2026-11-04, FP-042 (C-6)), and a wait the seam missed fails in seconds instead of in two minutes.
  let tries = 0;
  const open = fs.openSync;
  fs.openSync = function counted(p, ...rest) {
    if (path.resolve(String(p)) === path.resolve(lock) && (tries += 1) > 100) {
      throw Object.assign(new Error(`the lock was tried ${tries} times: the seam did not shorten the wait`), { code: 'SPUN' });
    }
    return open.call(this, p, ...rest);
  };
  try { withLock(dir, () => {}, { waitMs: 100 }); } catch (err) { error = err; } finally { fs.openSync = open; fs.rmSync(lock, { force: true }); }

  assert.equal(error?.code, 'LOCK_HELD', `the wait ran out without naming itself: ${error?.message ?? 'no error at all'}`);
  assert.match(error.message, /still held/, 'the message is the diagnosis');
  assert.match(error.message, /delete the lock file/, 'and it says the way out');
});
// The phase-2 review of the locks, round 9, 2026-11-15, F9: a run that gave up waiting on another collector's lock once it
// had collected pages said "Nothing was collected." beside the pages it had printed as collected. The collector's words
// are true at any page - what this run collected before is kept - and a caller of its lock that is no collection run says
// what did not happen in its own words: the render, the ledger's repair, the prior's registration.
test('a held lock met after a page was collected says nothing more was collected, and the page is kept', () => {
  const dir = makeProject();
  assert.equal(collectOne(dir, 'https://x.invalid/a', { corpus: readCorpus(dir), runScrape: adapter }).status, 'collected');
  const lock = resolve(dir, PATHS.lock);
  writeText(lock, JSON.stringify({ pid: process.pid, host: os.hostname(), nonce: 'another collector', at: new Date().toISOString() }));
  let error = null;
  try { withLock(dir, () => {}, { waitMs: 100 }); } catch (err) { error = err; } finally { fs.rmSync(lock, { force: true }); }
  assert.equal(error?.code, 'LOCK_HELD', error?.message ?? 'not refused');
  const first = error.message.split('\n')[0];
  assert.ok(first.endsWith('Nothing more was collected; what this run collected before is kept.'), first);
  assert.doesNotMatch(error.message, /Nothing was collected/);
  assert.deepEqual(readCorpus(dir).evidence.map((row) => row.id), ['E-01'], 'the page collected before was not kept');
});

test('the collector\'s lock refuses the render, the ledger\'s repair and a prior in their own words, and a collection in the collector\'s', async () => {
  const { writeAudit } = await import('../lib/audit.mjs');
  const { registerPrior, PRIOR_PATH } = await import('../lib/prior.mjs');
  const dir = makePassingProject();
  const lock = resolve(dir, PATHS.lock);
  fs.mkdirSync(lock);
  // A prior is registered only before the first page, so it meets the lock in a project that has collected none.
  const fresh = makeProject(tempDir(), { content: true });
  const freshLock = resolve(fresh, PATHS.lock);
  fs.mkdirSync(freshLock, { recursive: true });
  const refusal = (fn) => { try { fn(); } catch (err) { return err; } return null; };
  const said = {
    render: refusal(() => writeAudit(dir, { date: '2026-11-15', env: {} })),
    repair: refusal(() => repairLedgerTail(dir)),
    prior: refusal(() => registerPrior(fresh, 'I expect the free tier to cap at 10 requests a minute, as its pricing page says; '
      + 'I do not know whether the cap is per key or per account.')),
    collection: refusal(() => collectOne(dir, 'https://x.invalid/b', { corpus: readCorpus(dir), runScrape: adapter })),
  };
  const outcome = {
    render: 'No audit was written.', repair: 'The ledger was not changed.', prior: 'No prior was registered.',
    collection: 'Nothing more was collected; what this run collected before is kept.',
  };
  for (const [who, err] of Object.entries(said)) {
    assert.equal(err?.code, 'LOCK_STUCK', `${who}: ${err?.message ?? 'not refused'}`);
    const first = err.message.split('\n')[0];
    assert.ok(first.endsWith(`is a directory, not a lock file: ${who === 'prior' ? freshLock : lock}. ${outcome[who]}`), `${who}: ${first}`);
  }
  assert.equal(fs.existsSync(resolve(dir, PATHS.audits)) && fs.readdirSync(resolve(dir, PATHS.audits)).some((n) => n.endsWith('.md')), false, 'an audit was written');
  assert.equal(fs.existsSync(resolve(fresh, PRIOR_PATH)), false, 'a prior was written');
  fs.rmdirSync(lock);
  fs.rmdirSync(freshLock);
});


// --- two contenders recovering one stale lock ----------------------------------------
//
// Independent audit 2026-11-04, U01 (and its R08 and E3, which asked for exactly these
// barriers: a stress loop proves nothing). `acquire` read the holder, judged it and unlinked
// the PATH, with nothing between the judgement and the act. Two contenders that judged one
// dead holder: the first unlinked it and took a fresh lock, then the second's unlink - decided
// before that lock existed - deleted it, and both were inside the section: two writers paying
// for one cache miss, one E-## allocated twice, two tails for one ledger. Each schedule below
// is set by flag files; the barrier is a stub in the paused contender's own process, and no
// time decides an outcome.

const DEAD_PID = 999_999;

/**
 * A collector in a process of its own, `x` or `y`, contending for the lock of `dir`. It records
 * whether it entered the section and whether the other was inside when it did (`beside`), then
 * stays inside until its `leave` flag exists. `stub` runs first in its process: the barrier,
 * which marks `paused` and waits for `go`.
 */
function contender(dir, scratch, name, { stub = '', waitMs } = {}) {
  const other = name === 'x' ? 'y' : 'x';
  const script = `
import fs from 'node:fs';
import path from 'node:path';
const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const flag = (who, what) => path.join(${JSON.stringify(scratch)}, who + '.' + what);
const mark = (what) => fs.writeFileSync(flag(${JSON.stringify(name)}, what), '');
const seen = (who, what) => fs.existsSync(flag(who, what));
const until = (who, what) => { while (!seen(who, what)) nap(5); };
${stub}
const { withLock } = await import(${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', 'provenance.mjs')).href)});
const result = { entered: false, beside: false, error: null };
try {
  withLock(${JSON.stringify(dir)}, () => {
    result.entered = true;
    result.beside = seen(${JSON.stringify(other)}, 'in') && !seen(${JSON.stringify(other)}, 'out');
    mark('in');
    until(${JSON.stringify(name)}, 'leave');
    mark('out');
  }${waitMs === undefined ? '' : `, { waitMs: ${waitMs} }`});
} catch (err) {
  result.error = { code: err.code ?? null, message: String(err.message ?? err) };
}
process.stdout.write(JSON.stringify(result));
`;
  const file = path.join(scratch, `${name}.mjs`);
  writeText(file, script);
  const proc = spawn(process.execPath, [file], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let out = '';
  let err = '';
  let ended = false;
  proc.stdout.on('data', (d) => { out += d; });
  proc.stderr.on('data', (d) => { err += d; });
  // Containment, not a verdict: a contender that never answers is killed before the harness's
  // watchdog fires, so it fails this test instead of outliving it, polling for a flag.
  const guard = setTimeout(() => proc.kill(), 45_000);
  const done = new Promise((settle) => proc.on('close', (status) => { ended = true; clearTimeout(guard); settle({ status }); }));
  return {
    done,
    ended: () => ended,
    stderr: () => err,
    async result() {
      const { status } = await done;
      assert.equal(status, 0, `${name} died instead of answering: ${err.slice(0, 300)}`);
      return JSON.parse(out);
    },
  };
}

/** Until `ready()` holds; a contender that ended first, or a schedule that never came, fails the test. */
async function reached(ready, what, child = null) {
  const bound = Date.now() + 30_000;
  while (!ready()) {
    if (child?.ended() && !ready()) assert.fail(`${what}: it ended first - ${child.stderr().slice(0, 300)}`);
    assert.ok(Date.now() < bound, `${what} within 30 s: the schedule never came, and this test proves nothing`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** A lock whose holder crashed on this machine: a plausible file naming a pid that is gone. */
function deadHolder(dir) {
  const lock = resolve(dir, PATHS.lock);
  writeText(lock, JSON.stringify({ pid: DEAD_PID, host: os.hostname(), nonce: 'dead', at: new Date().toISOString() }));
  return lock;
}

/** The lock and every recovery claim beside it, by name. */
function lockLeftovers(dir) {
  return fs.readdirSync(resolve(dir, PATHS.raw)).filter((name) => name.startsWith('.fetches.lock'));
}

test('two contenders that judged one dead holder: the one paused after judging it neither removes the new owner\'s lock nor enters beside it', async () => {
  const dir = makeProject();
  const scratch = tempDir('fp-u01-judged-');
  const lock = deadHolder(dir);
  const flag = (name) => path.join(scratch, name);
  writeText(flag('x.leave'), ''); // x leaves at once if it ever enters
  // x stops at the last step of its judgement - asking the kernel whether the dead pid lives -
  // with the verdict "gone" decided and not yet acted on.
  const x = contender(dir, scratch, 'x', {
    waitMs: 100,
    stub: `
const kill = process.kill.bind(process);
let paused = false;
process.kill = (pid, signal) => {
  if (!paused && pid === ${DEAD_PID} && signal === 0) { paused = true; mark('paused'); until('x', 'go'); }
  return kill(pid, signal);
};`,
  });
  let y = null;
  try {
    await reached(() => fs.existsSync(flag('x.paused')), 'x judging the dead holder', x);
    y = contender(dir, scratch, 'y');
    await reached(() => fs.existsSync(flag('y.in')), 'y taking the lock the dead holder left', y);
    const owner = readText(lock);
    writeText(flag('x.go'), '');
    const second = await x.result();
    const after = readText(lock);
    writeText(flag('y.leave'), '');
    const first = await y.result();

    assert.equal(second.beside, false, 'the paused contender entered the section beside the new owner: two writers');
    assert.equal(after, owner, "the paused contender's unlink, decided before the new owner existed, deleted the new owner's live lock");
    assert.equal(second.entered, false, 'the paused contender entered while the new owner held the lock');
    assert.equal(second.error?.code, 'LOCK_HELD', `the wait did not end as a held lock: ${JSON.stringify(second.error)}`);
    assert.equal(first.entered, true);
    assert.deepEqual(lockLeftovers(dir), [], 'a lock or a recovery claim was left behind');
  } finally {
    for (const name of ['x.go', 'y.leave']) writeText(flag(name), '');
    await Promise.all([x.done, y?.done]);
  }
});

test('two contenders that judged one dead holder: while one is removing it, the other waits instead of taking a lock it would lose', async () => {
  const dir = makeProject();
  const scratch = tempDir('fp-u01-removing-');
  deadHolder(dir);
  const flag = (name) => path.join(scratch, name);
  writeText(flag('x.leave'), '');
  // x stops just before it removes the dead holder - the removal it has decided on.
  const x = contender(dir, scratch, 'x', {
    stub: `
const unlink = fs.unlinkSync;
let paused = false;
fs.unlinkSync = (target, ...rest) => {
  if (!paused && String(target).endsWith('.fetches.lock')) { paused = true; mark('paused'); until('x', 'go'); }
  return unlink(target, ...rest);
};`,
  });
  let y = null;
  try {
    await reached(() => fs.existsSync(flag('x.paused')), 'x coming to remove the dead holder', x);
    y = contender(dir, scratch, 'y', { waitMs: 100 });
    // y either takes the lock or gives up waiting; either way it has acted before x goes on.
    await reached(() => fs.existsSync(flag('y.in')) || y.ended(), 'y taking the lock or giving up');
    writeText(flag('x.go'), '');
    const first = await x.result();
    writeText(flag('y.leave'), '');
    const second = await y.result();

    assert.equal(first.beside, false, "x's removal, decided before y took the lock, deleted y's live lock, and x entered beside it");
    assert.equal(second.entered, false, 'y took the lock while x was removing the dead holder - the removal x had decided then deletes it');
    assert.equal(second.error?.code, 'LOCK_HELD', `y's wait did not end as a held lock: ${JSON.stringify(second.error)}`);
    assert.match(second.error.message, /recovering it/, 'the refusal names the recovery it waited on');
    assert.equal(first.entered, true, 'x, alone in the recovery, did not enter');
    assert.deepEqual(lockLeftovers(dir), [], 'a lock or a recovery claim was left behind');
  } finally {
    for (const name of ['x.go', 'y.leave']) writeText(flag(name), '');
    await Promise.all([x.done, y?.done]);
  }
});

// The fix's pre-mortem (independent audit 2026-11-04, U01): a recovery claim is a file, so a
// process killed while it holds one leaves it behind. It is judged as a holder is, and the next
// recovery removes it: a claim that held every recovery shut after a crash would trade the race
// for a wedge.
test('a recovery claim left by a process that died is not waited on, and the next recovery removes it', () => {
  const dir = makeProject();
  const lock = deadHolder(dir);
  const claim = `${lock}.recover-00000000deadbeef`;
  writeText(claim, JSON.stringify({ pid: DEAD_PID - 1, host: os.hostname(), thread: 0, nonce: '00000000deadbeef', at: new Date().toISOString() }));

  let entered = false;
  withLock(dir, () => { entered = true; }, { waitMs: 100 });
  assert.equal(entered, true, "a dead recoverer's claim held the section shut");
  assert.equal(fs.existsSync(claim), false, "the dead recoverer's claim was left in research/raw/");
  assert.deepEqual(lockLeftovers(dir), []);
});

test('a recovery claim that names no pid is waited on while it may be mid-write, and removed once past the stub bound', () => {
  const dir = makeProject();
  const lock = deadHolder(dir);
  const claim = `${lock}.recover-00000000feedface`;
  writeText(claim, ''); // a recoverer between creating its claim and writing it

  let entered = false;
  let error = null;
  try { withLock(dir, () => { entered = true; }, { waitMs: 100 }); } catch (err) { error = err; }
  assert.equal(entered, false, 'a claim in its create/write window was taken for a dead one');
  assert.ok(fs.existsSync(lock), 'the stale lock was removed while another recovery may hold it');
  assert.equal(error?.code, 'LOCK_HELD', `the wait did not end as a held lock: ${error?.message ?? 'no error at all'}`);
  assert.match(error.message, /recovering it/, 'the refusal names the recovery it waited on');
  assert.ok(error.message.includes(claim), 'and the claim to remove if that recovery is gone');

  // Past the stub bound it is what a crash left.
  const old = new Date(Date.now() - 60_000);
  fs.utimesSync(claim, old, old);
  withLock(dir, () => { entered = true; });
  assert.equal(entered, true, 'an abandoned claim held the section shut');
  assert.deepEqual(lockLeftovers(dir), []);
});

// The daily page meter's lock is to reuse this recovery (independent audit 2026-11-04, FP-052
// (E-9)): it is a function of the lock file alone, not of the collector's.
test('the stale-lock recovery serves any lock file, not only the collector\'s', async () => {
  const { recoverStaleLock } = await import('../lib/provenance.mjs');
  assert.equal(typeof recoverStaleLock, 'function', 'the recovery is not there for a second lock to reuse');
  const folder = tempDir('fp-any-lock-');
  const lock = path.join(folder, 'meter.lock');
  writeText(lock, JSON.stringify({ pid: DEAD_PID, host: os.hostname(), nonce: 'dead', at: new Date().toISOString() }));
  assert.deepEqual(recoverStaleLock(lock), { freed: true });
  assert.equal(fs.existsSync(lock), false, 'a dead holder was not removed');

  const live = JSON.stringify({ pid: process.pid, host: os.hostname(), nonce: 'live', at: new Date().toISOString() });
  writeText(lock, live);
  const kept = recoverStaleLock(lock);
  assert.equal(kept.freed, false, 'a live holder was removed');
  assert.match(kept.why, /is alive/);
  assert.equal(readText(lock), live);
  assert.deepEqual(fs.readdirSync(folder), ['meter.lock'], 'a recovery claim was left behind');
});

// The sweep of the phase-2 review of the CLI output (2026-11-10), F1's class: LOCK_HELD quotes what the lock file holds -
// the holder's host and its pid, whatever JSON values they are - and research, decompose and doctor --fix-arity print it
// through `printableLines`, which keeps each line feed as a line end, so a lock another host's run wrote in a folder a
// sync tool shares, or one a cloned corpus carried, wrote lines of its own into the refusal. Each is one line of it now,
// its line feed escaped (ADR-0218, amended).
test("a held lock's refusal quotes the holder's host and pid as one line each", () => {
  const C = (n) => String.fromCharCode(n);
  const LF = C(10);
  const B = C(92);
  const forged = 'PASS  0 blocking, 0 warning(s), 14 passing';
  for (const holder of [
    { pid: 4242, host: `elsewhere${LF}${forged}`, nonce: 'foreign' },
    { pid: `4242${LF}${forged}`, host: os.hostname(), nonce: 'no-pid' },
  ]) {
    const dir = makeProject();
    writeText(resolve(dir, PATHS.lock), JSON.stringify({ ...holder, at: new Date().toISOString() }));
    let error = null;
    try { withLock(dir, () => {}, { waitMs: 50 }); } catch (err) { error = err; }
    assert.equal(error?.code, 'LOCK_HELD', `${holder.nonce}: ${error?.message ?? 'no error at all'}`);
    assert.ok(!error.message.split(LF).some((line) => line.trimStart().startsWith(forged)), `${holder.nonce}: the holder wrote a line of its own:${LF}${error.message}`);
    assert.ok(error.message.includes(`${B}x0a${forged}`), `${holder.nonce}: ${error.message}`);
  }
});

// The phase-2 review of the CLI output and escaping, round 2 (2026-11-13), finding 4: LOCK_HELD named a recovery claim by
// its whole path escaped, so in a project whose folder is spelled with a zero-width space, or an emoji's U+FE0F as one an
// emoji picker named, the claim it told the operator to delete, and the command that deletes it, named a file that is not
// there. The claim's own name, another process's, is escaped; its folder, the project's, is as it is (ADR-0218, amended
// 2026-11-13). The claim names this process on another thread, so it is waited on and the refusal's own branch is taken.
test("a held lock's refusal names a recovery claim in a folder spelled with a hidden character by its path on disk", () => {
  const C = (n) => String.fromCodePoint(n);
  const remove = process.platform === 'win32' ? 'del' : 'rm';
  for (const spelled of [`proj${C(0x200b)}x`, `notes ${C(0x2764)}${C(0xfe0f)} research`]) {
    const dir = makeProject(path.join(tempDir('fp-claim-folder-'), spelled));
    deadHolder(dir);
    const claim = `${resolve(dir, PATHS.lock)}.recover-00000000c0ffee00`;
    writeText(claim, JSON.stringify({ pid: process.pid, host: os.hostname(), thread: -1, nonce: '00000000c0ffee00', at: new Date().toISOString() }));
    let error = null;
    try { withLock(dir, () => {}, { waitMs: 50 }); } catch (err) { error = err; }
    assert.equal(error?.code, 'LOCK_HELD', `${spelled}: ${error?.message ?? 'no error at all'}`);
    assert.ok(error.message.includes(`recovery of it is under way: ${claim}\n`), error.message);
    const [, named] = error.message.match(new RegExp(`delete the claim, not the lock: ${remove} "([^"]+)"`)) ?? [];
    assert.equal(named, claim, error.message);
    assert.ok(fs.existsSync(named), `the claim the printed command names is not there: ${error.message}`);
  }
});

// The same review, finding 6: off Windows, LOCK_STUCK printed `rm <path>` unquoted, so a project path holding a space
// split the command it tells the operator to run into two operands - the first word's file removed where it is one, and
// the lock left. It is quoted, as its siblings' commands are. The platform is set for the attempt, so every host runs it.
test('a stale lock this process cannot remove is named with an rm that quotes its path', () => {
  const dir = makeProject(path.join(tempDir('fp-stuck-space-'), 'My Project'));
  const lock = resolve(dir, PATHS.lock);
  writeText(lock, JSON.stringify({ pid: 999_999, host: os.hostname(), nonce: 'dead', at: new Date().toISOString() }));
  const attempt = lockAttempt(dir, `
    Object.defineProperty(process, 'platform', { value: 'linux' });
    const fs = (await import('node:fs')).default;
    fs.unlinkSync = (target) => { const err = new Error('EACCES: permission denied, unlink ' + target); err.code = 'EACCES'; throw err; };
  `);
  assert.equal(attempt.error?.code, 'LOCK_STUCK', `the refusal was not named: ${JSON.stringify(attempt.error)}`);
  assert.ok(attempt.error.message.includes(`so remove it by hand: rm "${lock}"`), attempt.error.message);
});

// The phase-2 review of the CLI output and escaping, round 3 (2026-11-14), finding 8: LOCK_HELD's look-up asked ps for
// `lastcomm`, a keyword neither procps-ng's ps nor the BSDs' has, and on Windows printed `tasklist /FI`, which Git Bash
// turns into a path; LOCK_STUCK's `del` is no command there. The look-up is one command for every shell, and on Windows a
// delete names the shells it is for and gives sh its own (ADR-0273). The platform is set in a child, so every host runs
// both; the lock's holder is this process, alive, which the child is not.
test("a lock refusal's look-up runs in every shell, and on Windows its delete names the shells it is for", () => {
  const dir = makeProject(path.join(tempDir('fp-lock-shells-'), 'proj'));
  const lock = resolve(dir, PATHS.lock);
  writeText(lock, JSON.stringify({ pid: process.pid, host: os.hostname(), nonce: 'held', at: new Date().toISOString() }));
  const held = (platform) => {
    const script = `
      Object.defineProperty(process, 'platform', { value: ${JSON.stringify(platform)} });
      const { withLock } = await import(${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', 'provenance.mjs')).href)});
      try { withLock(process.argv[1], () => {}, { waitMs: 50 }); process.stdout.write(JSON.stringify({ entered: true })); }
      catch (err) { process.stdout.write(JSON.stringify({ code: err.code ?? null, message: String(err.message ?? err) })); }
    `;
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', script, dir], { encoding: 'utf8', timeout: CHILD_TIMEOUT, windowsHide: true });
    let said = {};
    try { said = JSON.parse(child.stdout); } catch { /* the child answered nothing: its status and stderr say why */ }
    return { ...said, status: child.status, signal: child.signal, stderr: child.stderr };
  };
  const posix = held('linux');
  assert.equal(posix.code, 'LOCK_HELD', JSON.stringify(posix));
  assert.ok(posix.message.includes(`ps -p ${process.pid} -o pid,comm,args`), posix.message);
  assert.doesNotMatch(posix.message, /lastcomm/, posix.message);
  const windows = held('win32');
  assert.equal(windows.code, 'LOCK_HELD', JSON.stringify(windows));
  assert.ok(windows.message.includes(`tasklist -FI "PID eq ${process.pid}"`), windows.message);

  writeText(lock, JSON.stringify({ pid: 999_999, host: os.hostname(), nonce: 'dead', at: new Date().toISOString() }));
  const stuck = lockAttempt(dir, `
    Object.defineProperty(process, 'platform', { value: 'win32' });
    const fs = (await import('node:fs')).default;
    fs.unlinkSync = (target) => { const err = new Error('EACCES: permission denied, unlink ' + target); err.code = 'EACCES'; throw err; };
  `);
  assert.equal(stuck.error?.code, 'LOCK_STUCK', `the refusal was not named: ${JSON.stringify(stuck.error)}`);
  const slashed = lock.split(path.sep).join('/');
  assert.ok(stuck.error.message.includes(`so remove it by hand: del "${lock}" in cmd.exe or PowerShell, or rm "${slashed}" in sh (Git Bash)`), stuck.error.message);
});

// The phase-2 review of the CLI output and escaping, round 4, 2026-11-15, finding 5: a folder at the lock path - one a
// clone ships holds a file, as git tracks no empty folder - got `rmdir "<lock>" in cmd.exe or PowerShell`, where cmd.exe's
// rmdir refuses a folder holding anything ("The directory is not empty.") and Windows PowerShell 5.1's asks first, which
// an agent's PowerShell cannot. The line says what each does with such a folder (ADR-0218, amended 2026-11-15). The
// platform is set in the child, so every host runs it.
test('on Windows the delete of a folder at the lock path says what cmd.exe and PowerShell do with one that holds a file', () => {
  const dir = makeProject();
  const lock = resolve(dir, PATHS.lock);
  fs.mkdirSync(lock, { recursive: true });
  writeText(path.join(lock, 'kept.txt'), 'a file a clone shipped\n');
  let attempt = null;
  try {
    attempt = lockAttempt(dir, "Object.defineProperty(process, 'platform', { value: 'win32' });");
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
  assert.equal(attempt.error?.code, 'LOCK_STUCK', `the folder was not named: ${JSON.stringify(attempt.error)}`);
  const slashed = lock.split(path.sep).join('/');
  assert.ok(attempt.error.message.includes(`rmdir "${lock}" in cmd.exe or PowerShell, or rm -r "${slashed}" in sh (Git Bash) - `
    + "cmd.exe's rmdir removes the folder only once it is empty, and PowerShell's asks first where it holds anything, and removes nothing where it cannot ask"), attempt.error.message);
});
