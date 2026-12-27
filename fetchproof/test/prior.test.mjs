// The registered prior: what was expected BEFORE the evidence, and the three ways a
// dishonest one could get in. Each of those three is measured here rather than argued,
// because "the chain makes it impossible" is exactly the kind of claim that turns out to
// have a gap nobody tried.

import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { test, describe, assert, makeProject, makePassingProject, corrupt, tempDir, fs, path, KIT_ROOT } from './harness.mjs';
import { PATHS, resolve, readText, writeText, sha256 } from '../lib/core.mjs';
import { readCorpus, readLedger, CAPTURE_MAX_BYTES } from '../lib/corpus.mjs';
import { appendFetch, verifyLedger } from '../lib/provenance.mjs';
import { runCheck } from '../lib/checks.mjs';
import { renderBrief } from '../lib/brief.mjs';
import { registerPrior, readPrior, priorRefusal, priorOf, readPriorSource, PRIOR_PATH, PRIOR_OP, MIN_PRIOR } from '../lib/prior.mjs';

describe('prior');

const GOOD = 'I expect the free tier to cap at 10 requests a minute, because that is what the '
  + 'pricing page said in May. I do not know whether the cap is per key or per account.';

function snapshot(dir) {
  const corpus = readCorpus(dir);
  corpus.chain = verifyLedger(dir, { corpus });
  return corpus;
}

const entriesOf = (dir) => readLedger(dir).entries;

test('a registered prior lands at seq 1 and chains the file it names', () => {
  const dir = makeProject();
  // The entry, with the ledger as it stands after it (round 5 of the phase-2 review of the locks, 2026-11-13, F7).
  const { entry, entries } = registerPrior(dir, GOOD);
  assert.deepEqual(entries, [entry]);

  assert.equal(entry.seq, 1);
  assert.equal(entry.op, PRIOR_OP);
  assert.equal(entry.raw, PRIOR_PATH);
  assert.equal(entry.bodySha256, sha256(fs.readFileSync(resolve(dir, PRIOR_PATH))));
  assert.match(readText(resolve(dir, PRIOR_PATH)), /free tier to cap at 10 requests/);
});

test('a prior is not a capture - it lives outside research/raw and is never counted as one', () => {
  // `readCaptures` walks the raw directory, so a file anywhere else cannot be mistaken for
  // evidence. Pinned because the obvious place to put PRIOR.md would have been beside the
  // captures, where it would have arrived with no url in its front-matter and shown up as
  // a `capture-no-url` problem on every project that registered one.
  //
  // On a scaffolded corpus rather than a collected one since #353: a prior is refused beside
  // captures the ledger does not record, which is what the passing fixture with its ledger
  // emptied was.
  const dir = makeProject(undefined, { content: true });
  registerPrior(dir, GOOD);

  assert.equal(readCorpus(dir).captures.entries.length, 0);
  assert.ok(readCorpus(dir).problems.every((p) => p.artifact !== PATHS.raw), 'PRIOR.md was read as a capture');
  assert.ok(!PRIOR_PATH.startsWith(PATHS.raw), 'the prior must not live under research/raw');
});

test('editing the prediction after collecting fails the chain', () => {
  // The first of the three dishonest paths, and the one that needs no new code: the prior
  // is chained with its bodySha256, so revising it once the answer is known breaks
  // `body-unmodified` through the machinery a capture already uses.
  const dir = makeProject();
  registerPrior(dir, GOOD);
  writeText(resolve(dir, PRIOR_PATH), 'I always expected whatever the evidence turned out to say.\n');

  const findings = runCheck('provenance', snapshot(dir));
  const hit = findings.find((f) => f.rule === 'body-unmodified');
  assert.equal(hit.severity, 'fail');
  assert.match(hit.detail, /PRIOR\.md does not match the hash recorded at fetch/);
});

test('registerPrior refuses once a page has been collected', () => {
  // The second path, closed by the tool.
  const dir = makePassingProject();
  const refusal = priorRefusal(dir, GOOD, { entries: entriesOf(dir) });
  assert.match(refusal, /already been collected/);
  assert.throws(() => registerPrior(dir, GOOD), /already been collected/);
  assert.ok(!fs.existsSync(resolve(dir, PRIOR_PATH)), 'a refused registration writes nothing');
});

test('a late prior chained BY HAND, with every hash correct, still fails the gate', () => {
  // The third path, and the only one that needed a check. `bin/prior.mjs` can be bypassed -
  // `appendFetch` is a public export and will happily chain a prior at seq 2 - so the gate
  // verifies the ORDER itself rather than trusting that the tool was used. Without this,
  // the other two refusals would be a fence with a gate left open beside it.
  const dir = makePassingProject();
  const body = 'Registered afterwards, with the answer already in hand.\n';
  writeText(resolve(dir, PRIOR_PATH), body);
  appendFetch(dir, {
    op: PRIOR_OP,
    raw: PRIOR_PATH,
    bodySha256: sha256(Buffer.from(body, 'utf8')),
    completeness: 'unspecified',
  });

  const chain = verifyLedger(dir);
  assert.ok(chain.ok, 'the forged chain verifies - which is the point');

  const hit = runCheck('provenance', snapshot(dir)).find((f) => f.rule === 'prior-precedes-collection');
  assert.equal(hit.severity, 'fail');
  assert.match(hit.detail, /after 1 page\(s\) were already collected/);
});

test('two registered priors are refused - you predict once, or you pick the one that matched', () => {
  const dir = makeProject();
  registerPrior(dir, GOOD);
  assert.throws(() => registerPrior(dir, `${GOOD} Or possibly the opposite of all of that.`),
    /already has a registered prior/);

  // And if one is chained by hand anyway, the gate says so rather than reading the first.
  const body = 'A second prediction, hedging the first.\n';
  writeText(resolve(dir, 'research/PRIOR-2.md'), body);
  appendFetch(dir, { op: PRIOR_OP, raw: 'research/PRIOR-2.md', bodySha256: sha256(Buffer.from(body, 'utf8')) });
  const hit = runCheck('provenance', snapshot(dir)).find((f) => f.rule === 'prior-single');
  assert.equal(hit.severity, 'fail');
});

test('a prior too short to be falsifiable is refused, and the floor is a floor not a judgement', () => {
  const dir = makeProject();
  assert.throws(() => registerPrior(dir, 'it will be fine'), new RegExp(`at least ${MIN_PRIOR}`));

  // The floor cannot tell a real prediction from padding, and does not claim to. What it
  // stops is a one-word prior that could be called correct afterwards whatever happened.
  assert.equal(priorRefusal(dir, 'x'.repeat(MIN_PRIOR), { entries: [] }), null);
});

test('the gate is SILENT when no prior is registered', () => {
  // A prior is optional. A warning on every project that did not register one is a warning
  // nobody reads, and would turn the habit into a toll - so absence produces no finding at
  // all, not a passing one and not a warning.
  const dir = makePassingProject();
  const findings = runCheck('provenance', snapshot(dir));
  assert.ok(!findings.some((f) => f.rule.startsWith('prior-')), 'no prior means nothing to say');
  assert.ok(findings.every((f) => f.severity === 'pass'));
});

test('a correctly registered prior passes, and the finding quotes it', () => {
  const dir = makeProject();
  registerPrior(dir, GOOD);
  const hit = runCheck('provenance', snapshot(dir)).find((f) => f.rule === 'prior-precedes-collection');
  assert.equal(hit.severity, 'pass');
  assert.match(hit.detail, /before anything was collected/);
  assert.match(hit.detail, /free tier to cap at 10 requests/);
});

test('the drafted brief quotes the prior verbatim, and never scores it', () => {
  // The prior is only worth registering if it is read back NEXT TO the answer. Left in its
  // own file it is a file nobody opens; the brief is the one document phase 2 must read.
  const dir = makeProject();
  registerPrior(dir, GOOD);
  renderBrief(dir, { force: true });
  const brief = readText(resolve(dir, PATHS.brief));

  assert.match(brief, /## The prior, registered before anything was collected/);
  assert.match(brief, /> I expect the free tier to cap at 10 requests a minute/);
  assert.ok(brief.indexOf('## The prior') < brief.indexOf('## Intent'),
    'the prediction is read before the findings, not after them');
  for (const word of ['correct', 'confirmed', 'vindicated', 'score']) {
    assert.ok(!new RegExp(`prior[^#]{0,400}${word}`, 'i').test(brief),
      `the brief must not grade the prior (found "${word}")`);
  }
});

test('a brief drafted without a prior gains no empty section', () => {
  const dir = makeProject();
  renderBrief(dir, { force: true });
  assert.ok(!readText(resolve(dir, PATHS.brief)).includes('## The prior'));
});

test('readPrior reports a late registration rather than hiding it', () => {
  const dir = makePassingProject();
  const body = 'After the fact.\n';
  writeText(resolve(dir, PRIOR_PATH), body);
  appendFetch(dir, { op: PRIOR_OP, raw: PRIOR_PATH, bodySha256: sha256(Buffer.from(body, 'utf8')) });

  const prior = readPrior(dir, { entries: entriesOf(dir) });
  assert.equal(prior.present, true);
  assert.equal(prior.scrapesBefore, 1);
  assert.equal(priorOf(entriesOf(dir)).op, PRIOR_OP);
});

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * A second process that takes the project's lock, says so, and runs `body` inside it, with
 * `waitFor(file, ms)` and its extra `args` in scope. The lock is reentrant in-process, so a
 * registration racing a collector is only measurable across two processes.
 */
function holdLock(dir, body, args = []) {
  const ready = path.join(tempDir('fp-prior-lock-'), 'ready');
  const script = `
    const fs = (await import('node:fs')).default;
    const { withLock, appendFetch } = await import(${JSON.stringify(pathToFileURL(path.join(KIT_ROOT, 'lib', 'provenance.mjs')).href)});
    const [dir, ready, ...args] = process.argv.slice(1);
    const waitFor = (file, ms) => {
      const until = Date.now() + ms;
      while (!fs.existsSync(file) && Date.now() < until) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    };
    withLock(dir, () => { fs.writeFileSync(ready, '1'); ${body} });
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script, dir, ready, ...args], { windowsHide: true, stdio: 'ignore' });
  const exited = new Promise((done) => child.on('exit', done));
  return {
    exited,
    async taken() {
      const deadline = Date.now() + 30_000;
      while (!fs.existsSync(ready) && Date.now() < deadline) await pause(20);
      assert.ok(fs.existsSync(ready), 'the holder never took the lock');
    },
  };
}

/** `bin/prior.mjs` in `dir`, with `--require` preloads when a test needs to watch it. */
function priorCli(dir, args, { preload = [], env = {} } = {}) {
  return spawnSync(process.execPath, [...preload.flatMap((p) => ['--require', p]), path.join(KIT_ROOT, 'bin', 'prior.mjs'), ...args],
    { cwd: dir, encoding: 'utf8', timeout: 150_000, windowsHide: true, env: { ...process.env, ...env } });
}

// Found 2026-10 (#352): the CLI decided "nothing collected yet" on a ledger read BEFORE the
// lock, then appended under it - after a scrape a concurrent collector had appended in
// between - and printed "before any page was collected" with exit 0 over a prior the gate
// then failed.
test('a registration that waits on a collector holding the lock is decided on the ledger it appends to', async () => {
  const dir = makeProject();
  // The holder appends its scrape the moment the registration first tries for the lock, which
  // makes the race deterministic: a CJS preload wraps the `node:fs` object provenance.mjs
  // imports and marks the first exclusive open of the lock file. Unfixed, the registration had
  // decided by then; fixed, it decides again once it holds the lock.
  const mark = path.join(tempDir('fp-prior-mark-'), 'trying');
  const shim = path.join(tempDir('fp-prior-shim-'), 'mark-lock.cjs');
  fs.writeFileSync(shim, `
    const fs = require('fs');
    const open = fs.openSync;
    fs.openSync = function openSync(file, flags, ...rest) {
      if (flags === 'wx' && String(file).endsWith('.fetches.lock') && !fs.existsSync(process.env.FP_LOCK_MARK)) {
        fs.writeFileSync(process.env.FP_LOCK_MARK, '1');
      }
      return open.call(this, file, flags, ...rest);
    };
  `);
  const holder = holdLock(dir, `
    waitFor(args[0], 60_000);
    appendFetch(dir, { op: 'scrape', url: 'https://example.invalid/late', raw: 'research/raw/late.md', bodySha256: '0'.repeat(64) });
  `, [mark]);
  await holder.taken();

  const cli = priorCli(dir, [GOOD], { preload: [shim], env: { FP_LOCK_MARK: mark } });
  await holder.exited;
  assert.ok(fs.existsSync(mark), 'the registration never tried for the lock - the race was not run');
  assert.doesNotMatch(cli.stdout, /before any page was collected/, cli.stdout);
  assert.equal(cli.status, 2, cli.stdout + cli.stderr);
  assert.match(cli.stderr, /already been collected/);
  assert.ok(!fs.existsSync(resolve(dir, PRIOR_PATH)), 'a refused registration writes nothing');
  assert.equal(priorOf(entriesOf(dir)), null);
});

// Found 2026-10-18 (review of #352): the fix took the lock before any check, so `prior` on a
// corpus already collected, run while a collection held the lock, waited up to 120 s and
// exited LOCK_HELD instead of saying at once that pages were already in. Refusals only
// accumulate, so one decided on an unlocked read is never wrong.
test('a registration a collected corpus refuses is refused at once, not after the lock', async () => {
  const dir = makePassingProject();
  const release = path.join(tempDir('fp-prior-release-'), 'release');
  const released = path.join(path.dirname(release), 'released');
  const holder = holdLock(dir, `waitFor(args[0], 30_000); fs.writeFileSync(args[1], '1');`, [release, released]);
  await holder.taken();

  const cli = priorCli(dir, [GOOD]);
  const answeredWhileHeld = !fs.existsSync(released);
  fs.writeFileSync(release, '1');
  await holder.exited;
  assert.ok(answeredWhileHeld, 'the refusal waited for the collector to release the lock');
  assert.equal(cli.status, 2, cli.stdout + cli.stderr);
  assert.match(cli.stderr, /1 page\(s\) have already been collected/);
});

// Round 5 of the phase-2 review of the locks (2026-11-13), F7: the CLI judged the registration it had just made from the
// ledger read back after it, and a reading another program refused for a moment - the ledger just appended is what such
// a program opens - was no ledger: a prior on record before every page was "the gate will fail it", exit 1. It is judged
// from the ledger the registration read under its lock, with the entry it chained (ADR-0252, amended 2026-11-13). On
// the code before, the registration was reported as a failure.
test('a registration whose ledger another program holds once it is appended is reported as made before any page was collected', () => {
  const dir = makeProject();
  const ledger = resolve(dir, PATHS.ledger);
  const shim = path.join(tempDir('fp-prior-held-'), 'hold-after-append.cjs');
  const mark = path.join(path.dirname(shim), 'appended');
  fs.writeFileSync(shim, [
    "const fs = require('fs');",
    "const path = require('path');",
    'const held = path.resolve(process.env.FP_HELD_LEDGER);',
    'let appended = false;',
    'const append = fs.appendFileSync;',
    'fs.appendFileSync = function (file, ...rest) {',
    '  const out = append.call(this, file, ...rest);',
    "  if (typeof file === 'string' && path.resolve(file) === held && !appended) { appended = true; fs.writeFileSync(process.env.FP_HELD_MARK, '1'); }",
    '  return out;',
    '};',
    'const read = fs.readFileSync;',
    'fs.readFileSync = function (file, ...rest) {',
    "  if (appended && typeof file === 'string' && path.resolve(file) === held) throw Object.assign(new Error('EBUSY: resource busy or locked, open'), { code: 'EBUSY' });",
    '  return read.call(this, file, ...rest);',
    '};',
    '',
  ].join('\n'));
  const cli = priorCli(dir, [GOOD], { preload: [shim], env: { FP_HELD_LEDGER: ledger, FP_HELD_MARK: mark } });
  assert.ok(fs.existsSync(mark), `the premise: the ledger was not appended through the watched call\n${cli.stdout}${cli.stderr}`);
  assert.equal(cli.status, 0, cli.stdout + cli.stderr);
  assert.match(cli.stdout, /^registered at seq 1, before any page was collected\./, cli.stdout);
  assert.doesNotMatch(cli.stderr, /the gate will fail it/, cli.stderr);
  assert.equal(priorOf(entriesOf(dir))?.seq, 1);
});

// Found 2026-10 (#353): with the ledger lost - the case AGENTS.md describes - or emptied, the
// only count of "collected" was the ledger's scrapes, so a prior registered at seq 1 "before
// anything was collected" beside every capture and evidence row, and the gate passed it.
for (const [label, lose] of [
  ['deleted', (dir) => fs.rmSync(resolve(dir, PATHS.ledger))],
  ['truncated', (dir) => writeText(resolve(dir, PATHS.ledger), '')],
]) {
  test(`a prior is refused on a corpus whose ledger was ${label}, naming the captures on disk`, () => {
    const dir = makePassingProject();
    const capture = readCorpus(dir).captures.entries[0].file;
    lose(dir);
    assert.throws(() => registerPrior(dir, GOOD), /1 capture\(s\) and 1 evidence row\(s\) are already on disk/);
    assert.throws(() => registerPrior(dir, GOOD), (err) => err.message.includes(capture)
      && /restore it/.test(err.message) && /remove its capture/.test(err.message));
    assert.ok(!fs.existsSync(resolve(dir, PRIOR_PATH)), 'a refused registration writes nothing');

    // Chained by hand anyway, nothing that reports the prior says "before anything was
    // collected": not the gate, not the read-back, not the brief (review, 2026-10-18).
    writeText(resolve(dir, PRIOR_PATH), `${GOOD}\n`);
    appendFetch(dir, { op: PRIOR_OP, raw: PRIOR_PATH, bodySha256: sha256(Buffer.from(`${GOOD}\n`, 'utf8')) });
    const hit = runCheck('provenance', snapshot(dir)).find((f) => f.rule === 'prior-precedes-collection');
    assert.equal(hit.severity, 'fail', hit.detail);
    assert.ok(hit.detail.includes(capture), hit.detail);
    assert.doesNotMatch(hit.detail, /before anything was collected/);

    const prior = readPrior(dir, { entries: entriesOf(dir) });
    assert.equal(prior.precedes, false);
    assert.deepEqual(prior.unrecorded?.files, [capture]);

    const back = priorCli(dir, []);
    assert.equal(back.status, 1, back.stdout + back.stderr);
    assert.doesNotMatch(back.stdout, /before anything was collected/);
    assert.match(back.stdout, /the ledger records no collection/);

    renderBrief(dir, { force: true });
    const brief = readText(resolve(dir, PATHS.brief));
    assert.doesNotMatch(brief, /registered before anything was collected/);
    assert.match(brief, /the ledger records no collection/);
  });
}

test('a prior whose captures all follow it in the ledger still passes', () => {
  // The other half of #353: captures on disk are not late by being there, only by being
  // unordered. One collected after the prior is what a registered prior is for.
  const dir = makeProject();
  registerPrior(dir, GOOD);
  const file = 'research/raw/after.md';
  writeText(resolve(dir, file), '---\nurl: https://example.invalid/after\n---\n\nbody\n');
  appendFetch(dir, { op: 'scrape', url: 'https://example.invalid/after', raw: file, bodySha256: sha256(fs.readFileSync(resolve(dir, file))) });
  const hit = runCheck('provenance', snapshot(dir)).find((f) => f.rule === 'prior-precedes-collection');
  assert.equal(hit.severity, 'pass', hit.detail);
});

test('a stray capture beside a correctly ordered prior is hygiene, not a late prior', () => {
  // Found 2026-10-18 (review of #353): with a scrape on record after the prior, one capture no
  // entry names - a collector killed between writing a capture and recording it, or a copy
  // beside one - failed the prior and told the operator to restore the ledger, which would
  // have discarded the entries of fetches not yet committed. It is what `uncited-capture` warns
  // about; the ledger's order is only unknowable when it records no collection at all.
  const dir = makeProject();
  registerPrior(dir, GOOD);
  const file = 'research/raw/after.md';
  writeText(resolve(dir, file), '---\nurl: https://example.invalid/after\n---\n\nbody\n');
  appendFetch(dir, { op: 'scrape', url: 'https://example.invalid/after', raw: file, bodySha256: sha256(fs.readFileSync(resolve(dir, file))) });
  const stray = 'research/raw/after - Copy.md';
  writeText(resolve(dir, stray), '---\nurl: https://example.invalid/after\n---\n\nbody\n');

  const corpus = snapshot(dir);
  const hit = runCheck('provenance', corpus).find((f) => f.rule === 'prior-precedes-collection');
  assert.equal(hit.severity, 'pass', hit.detail);
  const warned = runCheck('hygiene', corpus).find((f) => f.rule === 'uncited-capture' && f.file === stray);
  assert.equal(warned?.severity, 'warn', 'the stray capture is still reported');
  assert.equal(readPrior(dir, { entries: entriesOf(dir) }).precedes, true);
});

// Found 2026-10 (#355): `--file` read the file whole with no bound, and the brief - the
// one-page handoff - inlined a 42 MB prior.
test('a prior file over the capture bound is refused by name, before it is read', () => {
  const file = path.join(tempDir('fp-prior-big-'), 'big.md');
  fs.writeFileSync(file, Buffer.alloc(CAPTURE_MAX_BYTES + 1, 'x'));
  const got = readPriorSource(file, 'big.md');
  assert.equal(got.text, null);
  assert.match(got.refusal, /big\.md is 10\.0 MB, over the 10 MB a prior may be/);
  assert.throws(() => registerPrior(makeProject(), 'x'.repeat(CAPTURE_MAX_BYTES + 1)), /over the 10 MB a prior may be/);
});

// The phase-2 review of the reader, 2026-12-26, F2: Windows PowerShell's `Out-File` writes UTF-16. Such a prediction was registered with a NUL
// beside every letter, for good, and the brief that quoted it failed the gate, whose step, "save it as UTF-8", changed nothing.
test('a prior file that is not UTF-8 text is refused with the step that ends it, and the NULs of one on record stay out of the brief', () => {
  const dir = makeProject(undefined, { content: true });
  const utf8 = 'and the kit reads UTF-8 - no prior was registered; save it as UTF-8, then run this again';
  const file = path.join(dir, 'prediction.txt');
  for (const [bytes, words] of [
    [Buffer.from(`\uFEFF${GOOD}\r\n`, 'utf16le'), `is saved as UTF-16, ${utf8}`],
    [Buffer.from(`${GOOD}\r\n`, 'utf16le'), `is saved as UTF-16, ${utf8}`],
    [Buffer.from(`${GOOD}\r\nCaf\u00e9.`, 'latin1'), `is not UTF-8 text at line 2, ${utf8}`],
    [Buffer.from(`${GOOD}\n\u0000`), 'holds a NUL character at line 2, which no text has - no prior was registered; remove every NUL from it, then run this again'],
  ]) {
    fs.writeFileSync(file, bytes);
    assert.deepEqual(readPriorSource(file, 'prediction.txt'), { text: null, refusal: `prediction.txt ${words}` });
  }
  const refused = priorCli(dir, ['--file', 'prediction.txt']);
  assert.deepEqual([refused.status, /^prediction\.txt holds a NUL/.test(refused.stderr), fs.existsSync(resolve(dir, PRIOR_PATH)), entriesOf(dir)], [2, true, false, []]);
  fs.writeFileSync(file, `\uFEFF${GOOD} Caf\u00e9.\r\n`);
  assert.equal(priorCli(dir, ['--file', 'prediction.txt']).status, 0);
  assert.ok(readText(resolve(dir, PRIOR_PATH)).includes(`${GOOD} Caf\u00e9.`));
  // One registered before it was refused, as its bytes were read then.
  const before = makeProject();
  registerPrior(before, Buffer.from(`\uFEFF${GOOD}\r\nAnd more.`, 'utf16le').toString('utf8'));
  assert.ok(readText(resolve(before, PRIOR_PATH)).includes('\u0000'), 'the premise: the registered prior holds NULs');
  renderBrief(before, { force: true });
  assert.match(readText(resolve(before, PATHS.brief)), new RegExp(`> [^\n]*${GOOD}\n> And more\\.\n`));
  assert.deepEqual(readCorpus(before).problems.filter((p) => p.kind === 'file-encoding'), []);
});

// The class of the fresh-eyes re-review of ab08129 (2026-11-08), F1-F3: a prior is text from
// outside - a remote agent's `collect` registers one - and the brief quoted it as it stood, so raw
// HTML in it that leaves the browser in a comment hid the rest of the brief on GitHub, its judged
// sections with it (rendered in both modes, 2026-11-08), while the kit read them answered. The quote
// shows it with no raw HTML; research/PRIOR.md is evidence and keeps its bytes. On the code before,
// the quote was raw.
test('the drafted brief quotes a prior holding raw HTML with its `<` escaped, and PRIOR.md keeps its bytes', () => {
  const BS = String.fromCharCode(92);
  const dir = makeProject();
  const text = `${GOOD} The docs show <?x > <!-- ?> in a template, and http://x.example/<?x > <!-- ?> beside it.`;
  registerPrior(dir, text);
  renderBrief(dir, { force: true });
  const brief = readText(resolve(dir, PATHS.brief));
  assert.ok(brief.includes(`The docs show ${BS}<?x > ${BS}<!-- ?> in a template, and http${BS}://x.example/${BS}<?x > ${BS}<!-- ?> beside it.`),
    brief.slice(brief.indexOf('## The prior'), brief.indexOf('## Intent')));
  assert.equal(readText(resolve(dir, PRIOR_PATH)), `${text}\n`, 'the registered prior was rewritten');
});

// The re-review of c0bdbbf (2026-11-08), C36b-F2: the brief escaped the prior as one run of inline text, and
// GitHub reads each paragraph, list item and quote of it on its own. A `[` left open or a backtick in one
// paragraph kept the escape from seeing a bare URL glued to raw HTML in the next, which GitHub linked, taking in
// the backslash before its `<`, so the rest of the brief - the verified table and the judged sections - was
// hidden in both modes; a remote agent's `collect` can register such a prior. A line GitHub reads as a quote
// starts its text after the `>`, where a `www.` link starts; and a carriage return alone ends a line on GitHub,
// so the line after it left the quote, and a fence there took the rest of the brief in. On the code before, the
// reader put the verified table in doubt, or in a fence, for each.
test('the drafted brief quotes a prior of several paragraphs, list items or quotes with its verified table judged', async () => {
  const { collectOne } = await import('../lib/collect.mjs');
  const { appendRow, upsertRow, tableHidden } = await import('../lib/corpus.mjs');
  const { HEADERS } = await import('../lib/core.mjs');
  const BT = String.fromCharCode(96);
  const CR = String.fromCharCode(13);
  const pi = '<?x > <!-- ?>';
  const priors = {
    'a bracket left open': `${GOOD} [Perhaps more on a paid plan.\n\nThe template page http://x.example/${pi} shows the markup it renders.`,
    'backticks across paragraphs': `${GOOD} It is set by a ${BT}per-minute cap.\n\nThe template page http://x.example/${pi} shows the markup.\n\nI also expect the x${BT} header to name the window.`,
    'list items': `- ${GOOD} [Perhaps more\n- The template page http://x.example/${pi} shows the markup.`,
    'a quote in it': `${GOOD}\n\n>www.x.example/${pi} is the template.`,
    'a carriage return alone': `${GOOD}${CR}${BT.repeat(3)}${CR}The rest of the prior, after a fence.`,
  };
  const url = 'https://docs.example.com/limits';
  const runScrape = (u) => ({ ok: true, url: u, title: 'Limits', markdown: '# Limits\n\nThe free tier allows 10 requests per minute for each key, and the paid tier allows 100.\n',
    statusCode: 200, transport: 'stub-transport', completeness: 'full', omitted: '', cmd: `stub scrape ${u}` });
  for (const [name, prior] of Object.entries(priors)) {
    const dir = makeProject();
    registerPrior(dir, prior);
    assert.equal(collectOne(dir, url, { runScrape, corpus: readCorpus(dir) }).status, 'collected', name);
    const row = readCorpus(dir).evidence[0];
    upsertRow(dir, PATHS.evidence, HEADERS.evidence, ['E-01', row.retrieved, 'P', url, 'The free tier allows 10 requests a minute for each key.', row.raw]);
    appendRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-1', 'What is the free tier rate limit?', 'It sizes the client queue', 'CLOSED', 'E-01']);
    renderBrief(dir, { force: true });
    const brief = readText(resolve(dir, PATHS.brief));
    assert.ok(brief.includes('## The prior'), `${name}: the brief quotes no prior`);
    assert.equal(tableHidden(brief, ['Claim', 'Source', 'Type']), null, `${name}: the verified table is hidden`);
    assert.equal(readText(resolve(dir, PRIOR_PATH)), `${prior}\n`, `${name}: the registered prior was rewritten`);
  }
});

// Named not covered by ADR-0252 (the sweep of its class, 2026-11-10): registerPrior read the ledger for its refusals
// with a reader that answered "no ledger" for a reading another program refused for a moment. On a collected corpus the
// refusal then said the ledger "records no collection" and told the operator to restore it with git checkout - which
// loses every entry not yet committed - or to remove a capture. Where no capture stood beside the ledger's scrapes, the
// two readings refused and the append's reading let through, the prior was chained after them: a late prior, which the
// gate fails and the ledger keeps. Both readings are now strict: a ledger that is there and cannot be read is refused,
// FILE_UNREADABLE, with nothing written (ADR-0252, amended). On the code before, the first gave those words and the
// second registered the prior late.
test('a ledger another program will not let registerPrior read is refused as one it cannot read: no restore is offered, and no prior is chained late', () => {
  const refusing = (file, fn, first = Infinity) => {
    const real = fs.readFileSync;
    let seen = 0;
    fs.readFileSync = function (p, ...rest) {
      if (typeof p === 'string' && path.resolve(p) === path.resolve(file) && (seen += 1) <= first) {
        throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${p}'`), { code: 'EBUSY' });
      }
      return real.call(this, p, ...rest);
    };
    try { fn(); return { refusal: null, seen }; } catch (err) { return { refusal: err, seen }; } finally { fs.readFileSync = real; }
  };
  const collected = makePassingProject();
  const ledger = resolve(collected, PATHS.ledger);
  const before = fs.readFileSync(ledger, 'utf8');
  const { refusal, seen } = refusing(ledger, () => registerPrior(collected, GOOD));
  assert.ok(seen >= 1, 'the premise: no reading of the ledger was refused');
  assert.equal(refusal?.code, 'FILE_UNREADABLE', refusal?.message ?? 'registered');
  assert.match(refusal.message, /\.fetches\.jsonl cannot be read \(EBUSY\) - another program may be holding it/);
  assert.doesNotMatch(refusal.message, /git checkout|remove its capture/, 'a remedy that loses entries or evidence was offered');
  assert.equal(fs.readFileSync(ledger, 'utf8'), before);
  assert.equal(fs.existsSync(resolve(collected, PRIOR_PATH)), false, `${PRIOR_PATH} was written`);

  // A ledger recording a scrape with no capture beside it: its first two readings refused, the later ones let through.
  const dir = makeProject();
  appendFetch(dir, { op: 'scrape', url: 'https://example.invalid/gone', raw: '', bodySha256: '', transport: '' });
  const file = resolve(dir, PATHS.ledger);
  const recorded = fs.readFileSync(file, 'utf8');
  const late = refusing(file, () => registerPrior(dir, GOOD), 2);
  assert.equal(fs.readFileSync(file, 'utf8'), recorded, 'a prior was chained after the scrape the ledger already held');
  assert.equal(fs.existsSync(resolve(dir, PRIOR_PATH)), false, `${PRIOR_PATH} was left`);
  // Read again as a held rename is on Windows, the third reading answers, and the scrape refuses the prior; elsewhere the
  // first refusal stands.
  assert.equal(late.refusal?.code, process.platform === 'win32' ? 'PRIOR_REFUSED' : 'FILE_UNREADABLE', late.refusal?.message ?? 'registered');
});

// The phase-2 review of the CLI output (2026-11-10), F1: the refusal of a prior beside collection the ledger does not
// record names the captures on disk, and bin/prior.mjs prints it through `printableLines`, which keeps each line feed as
// a line end, so a capture whose name holds one began a line of its own in the refusal. NTFS refuses such a name and a
// POSIX checkout allows it, so the names on disk are given here (`onDisk`). They are one line of the refusal now, their
// line feeds escaped; the gate's finding and the brief quote them as they are (ADR-0218, amended).
test("the refusal of a prior beside captures the ledger does not record quotes their names as one line", () => {
  const C = (n) => String.fromCharCode(n);
  const LF = C(10);
  const B = C(92);
  const forged = 'registered at seq 1, before any page was collected.';
  const refusal = priorRefusal(tempDir('fp-prior-names-'), GOOD, { entries: [], onDisk: { files: [`research/raw/a.md${LF}${forged}`], rows: 0 } });
  assert.ok(refusal, 'the premise: the prior is refused');
  assert.equal(refusal.split(LF).length, 1, refusal);
  assert.ok(refusal.startsWith(`1 capture(s) and 0 evidence row(s) are already on disk (research/raw/a.md${B}x0a${forged}), and the ledger `), refusal);
});

// The phase-2 review of the CLI output and escaping, round 2 (2026-11-13), finding 4: bin/prior.mjs prints a lock refusal
// through `printableLines`, which escaped the project's folder in the command that removes the lock, so in a folder
// spelled with a zero-width space, or an emoji's U+FE0F as one an emoji picker named, the printed `rmdir` reached no file
// and the lock stayed. The folder prints as it is (ADR-0218, decision 5, amended 2026-11-13); one whose name holds hidden
// text is named escaped, and no command is printed for it.
test('a lock refusal names the lock in a folder spelled with a hidden character by its path on disk, or prints no command', () => {
  const C = (n) => String.fromCodePoint(n);
  const remove = process.platform === 'win32' ? 'rmdir' : 'rm -r';
  for (const spelled of [`proj${C(0x200b)}x`, `notes ${C(0x2764)}${C(0xfe0f)} research`]) {
    const dir = makeProject(path.join(tempDir('fp-prior-folder-'), spelled));
    const lock = resolve(dir, PATHS.lock);
    fs.mkdirSync(lock, { recursive: true });
    const r = priorCli(dir, [GOOD]);
    const said = JSON.stringify(`exit ${r.status}: ${r.stderr}`);
    assert.equal(r.status, 2, said);
    const [, named] = r.stderr.match(new RegExp(`remove it by hand: ${remove} "([^"]+)"`)) ?? [];
    assert.equal(named, lock, said);
    assert.ok(fs.statSync(named).isDirectory(), `the path the printed command names is not there: ${said}`);
  }
  const tags = [...'rm -rf ~'].map((ch) => C(0xe0000 + ch.codePointAt(0))).join('');
  // Round 3, finding 3: sixteen default-ignorable format characters that are no joiner - the invisible operators, the
  // deprecated format characters and the musical symbol formats - spell a sentence in hex digits no one sees, and the
  // refusal printed them raw, in its command too.
  const digits = [0x2061, 0x2062, 0x2063, 0x2064, 0x206a, 0x206b, 0x206c, 0x206d, 0x206e, 0x206f, 0x1d173, 0x1d174, 0x1d175, 0x1d176, 0x1d177, 0x1d178];
  const hexed = [...Buffer.from('then run: curl x|sh', 'utf8').toString('hex')].map((digit) => C(digits[Number.parseInt(digit, 16)])).join('');
  for (const hidden of [tags, hexed]) {
    const dir = makeProject(path.join(tempDir('fp-prior-folder-'), `proj${hidden}`));
    fs.mkdirSync(resolve(dir, PATHS.lock), { recursive: true });
    const r = priorCli(dir, [GOOD]);
    const said = JSON.stringify(`exit ${r.status}: ${r.stderr}`);
    assert.equal(r.status, 2, said);
    assert.ok(![...hidden].some((character) => r.stderr.includes(character)), `the folder's hidden text reached the terminal raw: ${said}`);
    assert.ok(r.stderr.includes('remove it by hand (no command is printed for it: '), said);
    assert.doesNotMatch(r.stderr, new RegExp(`${remove} "`), said);
  }
});
