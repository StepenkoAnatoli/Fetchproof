// The chain is tamper-EVIDENCE. These tests are the acceptance criteria of the
// hardening design, §8: a hand-typed capture, a post-hoc edit, and a removed line each
// fail the gate, by name.

import { test, describe, assert, makePassingProject, makeProject, corrupt, tempDir, fs, path, appendLine, requireSymlink } from './harness.mjs';
import { PATHS, resolve, sha256, writeText, readText } from '../lib/core.mjs';
import { verifyHandoff } from '../lib/handoff.mjs';
import { appendFetch, verifyLedger, repairLedgerTail, rebuildLedger, withLock, entryHash, isLineEndingRewrite, hashText, recordOverride } from '../lib/provenance.mjs';
import { runPreflight } from '../lib/preflight.mjs';
import { readCorpus } from '../lib/corpus.mjs';
import { traceOf } from '../lib/corpus.mjs';
import { exportWarc } from '../lib/warc.mjs';
import { measureCorpus } from '../lib/measure.mjs';

describe('provenance');

test('happy path: the chain verifies and preflight passes', () => {
  const dir = makePassingProject();
  const chain = verifyLedger(dir);
  assert.equal(chain.ok, true, chain.problems.map((p) => p.detail).join('; '));
  assert.equal(runPreflight(dir).pass, true);
});

test('tail repair leaves an intact BOM ledger alone and preserves its prefix when dropping a torn append', () => {
  const dir = makePassingProject();
  const file = resolve(dir, PATHS.ledger);
  const saved = `\uFEFF${fs.readFileSync(file, 'utf8')}`;
  fs.writeFileSync(file, saved);
  assert.deepEqual(repairLedgerTail(dir), { repaired: false, reason: 'tail-parses' });
  assert.equal(fs.readFileSync(file, 'utf8'), saved);
  assert.equal(verifyLedger(dir).ok, true);
  fs.appendFileSync(file, '{"seq":2,"url":"unfinished');
  assert.equal(repairLedgerTail(dir).repaired, true);
  assert.equal(fs.readFileSync(file, 'utf8'), saved, 'repair must remove only the torn append');
  assert.equal(verifyLedger(dir).ok, true);
});

test('a tampered capture fails body-unmodified', () => {
  const dir = makePassingProject();
  const capture = readCorpus(dir).captures.entries[0];
  corrupt(dir, capture.file, (text) => `${text}\nan annotation added after the fetch\n`);

  const chain = verifyLedger(dir);
  const problem = chain.problems.find((p) => p.rule === 'body-unmodified');
  assert.ok(problem, 'expected a body-unmodified problem');
  assert.equal(problem.kind, 'modified');

  const verdict = runPreflight(dir);
  assert.equal(verdict.pass, false);
  assert.ok(verdict.failures.some((finding) => finding.rule === 'body-unmodified'));
});

test('a CRLF rewrite is classified as line-endings, not tampering', () => {
  const dir = makePassingProject();
  const capture = readCorpus(dir).captures.entries[0];
  corrupt(dir, capture.file, (text) => text.replace(/\n/g, '\r\n'));

  const chain = verifyLedger(dir);
  const problem = chain.problems.find((p) => p.rule === 'body-unmodified');
  assert.ok(problem);
  assert.equal(problem.kind, 'line-endings', 'folding CRLF back must reproduce the recorded hash');
  assert.equal(chain.lineEndings.length, 1);
});

test('isLineEndingRewrite proves the rewrite rather than guessing it', () => {
  const lf = 'one\ntwo\nthree\n';
  const recorded = hashText(lf);
  assert.equal(isLineEndingRewrite(Buffer.from(lf.replace(/\n/g, '\r\n'), 'utf8'), recorded), true);
  assert.equal(isLineEndingRewrite(Buffer.from('one\r\ntwo\r\nfour\r\n', 'utf8'), recorded), false,
    'a genuinely different body must NOT be excused as a line-ending rewrite');
});

test('a removed ledger line fails chain-intact, naming the line', () => {
  const dir = makePassingProject();
  appendFetch(dir, { op: 'scrape', url: 'https://example.invalid/two', raw: '', bodySha256: '', transport: 'firecrawl-cli' });
  appendFetch(dir, { op: 'scrape', url: 'https://example.invalid/three', raw: '', bodySha256: '', transport: 'firecrawl-cli' });

  corrupt(dir, PATHS.ledger, (text) => {
    const lines = text.split('\n').filter(Boolean);
    lines.splice(1, 1);
    return `${lines.join('\n')}\n`;
  });

  const chain = verifyLedger(dir);
  const problem = chain.problems.find((p) => p.rule === 'seq' || p.rule === 'prev');
  assert.ok(problem, 'expected a chain problem');
  assert.ok(Number.isInteger(problem.line), 'the problem must name the line');
});

test('a hand-typed raw file with no ledger entry fails fetch-entry-exists', () => {
  const dir = makePassingProject();
  const file = `${PATHS.raw}/2026-01-01-typed-example-deadbeef.md`;
  writeText(resolve(dir, file), `---\nurl: https://example.invalid/typed\nretrieved: 2026-01-01\ncommand: \nstatusCode: 200\n---\n\n${'x'.repeat(400)}\n`);
  corrupt(dir, PATHS.evidence, (text) => `${text}| E-02 | 2026-01-01 | P | https://example.invalid/typed | A claim nobody fetched. | ${file} |\n`);

  const verdict = runPreflight(dir);
  assert.equal(verdict.pass, false);
  assert.ok(verdict.failures.some((finding) => finding.rule === 'fetch-entry-exists'),
    verdict.failures.map((finding) => `${finding.check}/${finding.rule}`).join(', '));
});

// The ledger rewritten entry by entry and chained again with the kit's own hash, as a hand or
// another tool would leave it: the chain verifies, and only the edit differs.
function rechained(dir, edit) {
  corrupt(dir, PATHS.ledger, (text) => {
    let prev = '0'.repeat(64);
    return `${text.split('\n').filter(Boolean).map((line) => {
      const entry = { ...JSON.parse(line), ...edit(JSON.parse(line)), prev };
      delete entry.entrySha256;
      entry.entrySha256 = entryHash(entry);
      prev = entry.entrySha256;
      return JSON.stringify(entry);
    }).join('\n')}\n`;
  });
}

// Independent audit 2026-11-04, FP-035 (B-5): the Raw cell was read with every backslash a
// separator and the ledger's `raw` as written, so an entry naming its capture with backslashes - a
// hand, or another tool; the collector writes `/` - failed fetch-entry-exists, "a hand-written
// capture is not evidence", beside an intact chain, handoff called that ledger lost, and on Linux
// the chain missed the capture itself. One identity now (`rawPath`, ADR-0248): the entry is its
// capture to every reader, and a name whose backslashes climb out of the project is outside on
// every machine.
test('every reader takes a ledger entry written with backslashes for the capture it names', () => {
  const dir = makePassingProject();
  const file = readCorpus(dir).captures.entries[0].file;
  const BACKSLASH = String.fromCharCode(92);
  rechained(dir, (entry) => (entry.raw ? { raw: entry.raw.split('/').join(BACKSLASH) } : {}));
  const corpus = readCorpus(dir);
  assert.equal(corpus.ledger.entries[0].raw, file.split('/').join(BACKSLASH), 'the fixture wrote no backslash');

  assert.deepEqual(verifyLedger(dir).problems, []);
  const verdict = runPreflight(dir);
  assert.equal(verdict.pass, true, verdict.failures.map((f) => `${f.check}/${f.rule}: ${f.detail}`).join('; '));
  assert.equal(traceOf(corpus, corpus.evidence[0]).fetch?.seq, 1, 'the row traces to the entry');
  const handoff = verifyHandoff(dir);
  assert.equal(handoff.ok, true, JSON.stringify(handoff.findings));
  assert.equal(handoff.ledgerLost, false);
  assert.deepEqual(exportWarc(dir).skipped, [], 'the export reads the capture the entry names');
  assert.equal(measureCorpus(dir).linkWorks.count, 1, 'and so does the measure');

  appendFetch(dir, { op: 'scrape', url: 'https://example.invalid/out', raw: ['research', '..', '..', 'outside.md'].join(BACKSLASH), bodySha256: 'f'.repeat(64), transport: 'stub' });
  assert.deepEqual(verifyLedger(dir).problems.map((p) => [p.rule, p.line]), [['raw-outside', 2]]);
});

// Independent audit 2026-11-04, FP-049 (E-6), the ledger's side: a lookup by name finds a file in
// any spelling where letter case folds (Windows, macOS) and as written alone where it does not
// (Linux), so a capture renamed to another case than its ledger entry - or an entry naming it so -
// verified on the collector and was raw-missing on a Linux builder. Asked of the folder's listing
// now: raw-spelling on every machine, with the name the ledger records and the one on disk; and an
// entry is there, so the capture is no hand-written one (ADR-0248).
test('a capture on disk only in another letter case than its ledger entry is raw-spelling on every machine', () => {
  const named = (problems) => problems.map((p) => [p.rule, p.file, p.onDisk]);
  const upper = (file) => `${PATHS.raw}/${path.posix.basename(file, '.md').toUpperCase()}.md`;

  const renamed = makePassingProject();
  const file = readCorpus(renamed).captures.entries[0].file;
  // Two steps, as a rename that only changes case is done where the filesystem folds it.
  fs.renameSync(resolve(renamed, file), resolve(renamed, `${file}.tmp`));
  fs.renameSync(resolve(renamed, `${file}.tmp`), resolve(renamed, upper(file)));
  assert.deepEqual(named(verifyLedger(renamed).problems), [['raw-spelling', file, upper(file)]]);
  const failed = runPreflight(renamed).failures.find((f) => f.check === 'provenance' && f.rule === 'raw-spelling');
  assert.ok(failed?.detail.includes(`rename ${upper(file)} to ${file}, the name the ledger records`), failed?.detail);

  const respelled = makePassingProject();
  const capture = readCorpus(respelled).captures.entries[0].file;
  rechained(respelled, (entry) => (entry.raw ? { raw: upper(capture) } : {}));
  assert.deepEqual(named(verifyLedger(respelled).problems), [['raw-spelling', upper(capture), capture]]);
  assert.deepEqual(runPreflight(respelled).failures.map((f) => `${f.check}/${f.rule}`), ['provenance/raw-spelling']);
});

// The phase-2 review of the remote route, round 2, 2026-11-13, R2-F1 and its open question 1: the key the kit names a
// second spelling by drops every default-ignorable code point now (ADR-0215, amended 2026-11-13), so a capture on disk
// one zero-width space from its ledger entry is raw-spelling, where it was raw-missing - both fail, so off a
// filesystem that drops the code point no verdict moves. And the remedy said "with git mv, so that git records a
// change of case alone", beside the point for such a pair: it names what git mv is for, whatever the two differ by.
test('a capture on disk one default-ignorable code point from its ledger entry is raw-spelling, and the rename is not called a change of case (the phase-2 review of the remote route, round 2, 2026-11-13, R2-F1)', async () => {
  const { misspellingFix } = await import('../lib/corpus.mjs');
  const dir = makePassingProject();
  const file = readCorpus(dir).captures.entries[0].file;
  const spelled = file.replace(/\.md$/, `${String.fromCodePoint(0x200b)}.md`);
  fs.renameSync(resolve(dir, file), resolve(dir, spelled));
  assert.deepEqual(verifyLedger(dir).problems.map((p) => [p.rule, p.file, p.onDisk]), [['raw-spelling', file, spelled]]);
  const failed = runPreflight(dir).failures.find((f) => f.check === 'provenance' && f.rule === 'raw-spelling');
  assert.ok(failed?.detail.includes(`rename ${spelled} to ${file}, the name the ledger records, with git mv`), failed?.detail);
  for (const text of [failed.detail, misspellingFix({ cited: file, file: spelled, named: file })]) {
    assert.doesNotMatch(text, /change of case/, text);
  }
  assert.ok(misspellingFix({ cited: spelled, file: spelled, named: file }).startsWith(`write the Raw cell as ${file}, and rename ${spelled} to ${file}, the name the ledger records, with git mv`));
});

// The phase-2 review of the remote route, round 3, 2026-11-13, R3-F3: the rename said "with git mv, so that git records
// the new name where the filesystem reads the two as one file" - and there `git mv X Y` refuses: it finds Y taken, by the
// file X itself ("fatal: destination exists"). Seen 2026-11-13 with git 2.55.0.windows.5 on NTFS, which reads an accented
// letter and its capital as one name where git's core.ignorecase (an ASCII comparison) does not, and on the review's
// stand-in, a hard link: the direct git mv exited 128, two steps through a name of its own recorded the rename, and a
// rename outside git left git the old name beside the new. The remedy names the two steps, in every finding about two
// spellings (`misspellingFix`, which the chain's raw-spelling now words its rename by). The suite runs on no such
// filesystem, so the words are pinned. Round 4 of that review (2026-11-13, R4-F2, R4-F11 and R4-F12) changed them: each
// name is quoted, a command is printed only for names every shell reads as written and that print as themselves - a name
// a zero-width space apart prints escaped, so its two steps are given in words - the reason names the pairs git refuses
// to move directly, and a file git already records under the ledger's name is renamed on disk alone.
test('the rename for two spellings of one capture is done with git mv in two steps through a name of its own (the phase-2 review of the remote route, round 3, 2026-11-13, R3-F3)', async () => {
  const { misspellingFix } = await import('../lib/corpus.mjs');
  const cp = (...points) => String.fromCodePoint(...points);
  const why = 'a direct git mv refuses where git takes the two names for two and the filesystem for one (a letter outside ASCII, '
    + 'a Unicode form, a compatibility form, a default-ignorable code point)';
  const already = (name) => `if git records ${name} already (git ls-files lists it) - renamed outside git - rename it on disk alone, `
    + 'and outside a repository rename it on disk in the same two steps';
  // An accented capital, the pair round 3 saw git refuse to move directly: the two commands, each name quoted.
  const accented = `research/raw/${cp(0xc9)}t${cp(0xe9)}.md`;
  const lower = `research/raw/${cp(0xe9)}t${cp(0xe9)}.md`;
  assert.equal(misspellingFix({ cited: lower, file: accented, named: lower }),
    `rename ${accented} to ${lower}, the name the ledger records, with git mv in two steps through a name of its own - `
    + `git mv "${accented}" "${accented}.renaming", then git mv "${accented}.renaming" "${lower}" - since ${why}; ${already(lower)}`);
  // A zero-width space apart, on disk: the name prints escaped, so the two steps are words.
  const dir = makePassingProject();
  const file = readCorpus(dir).captures.entries[0].file;
  const spelled = `${file.slice(0, -'.md'.length)}${cp(0x200b)}.md`;
  fs.renameSync(resolve(dir, file), resolve(dir, spelled));
  const steps = `rename ${spelled} to ${file}, the name the ledger records, with git mv in two steps through a name of its own - `
    + `${spelled} to a name of its own, then that name to ${file} - typing each name for your shell: no command is printed for `
    + `a name a shell would read in part, or one that prints escaped; ${why}; ${already(file)}`;
  assert.equal(misspellingFix({ cited: file, file: spelled, named: file }), steps);
  assert.equal(misspellingFix({ cited: spelled, file: spelled, named: file }), `write the Raw cell as ${file}, and ${steps}`);
  const failed = runPreflight(dir).failures.find((f) => f.check === 'provenance' && f.rule === 'raw-spelling');
  assert.ok(failed?.detail.includes(`; ${steps}: the ledger is evidence and is not rewritten`), failed?.detail);
});

// The phase-2 review of the remote route, round 4, 2026-11-13, R4-F2: the two steps were printed as `git mv` commands
// with the names bare and unfiltered, so a corpus whose capture is `A$(echo INJECTED)-...` on disk and
// `a$(echo INJECTED)-...` in its ledger and Raw cell printed a line that ran `echo INJECTED` in bash and in PowerShell
// when it was pasted - in preflight's finding and in handoff's, which the edit gate and collect-remote pass on. A command
// is printed only for names every shell the kit names reads as written in double quotes (`printsInCommand`, the printers'
// rule), and these are named in words (ADR-0215, amended).
test('the rename for two spellings prints no command for a name a shell would read in part (the phase-2 review of the remote route, round 4, 2026-11-13, R4-F2)', () => {
  const NL = String.fromCharCode(10);
  const dir = makePassingProject();
  const file = readCorpus(dir).captures.entries[0].file;
  const base = path.posix.basename(file, '.md');
  const named = `${PATHS.raw}/a$(echo INJECTED)-${base}.md`;
  const spelled = `${PATHS.raw}/A$(echo INJECTED)-${base}.md`;
  fs.renameSync(resolve(dir, file), resolve(dir, spelled));
  rechained(dir, (entry) => (entry.raw ? { raw: named } : {}));
  corrupt(dir, PATHS.evidence, (text) => text.split(file).join(named));
  assert.deepEqual(verifyLedger(dir).problems.map((p) => [p.rule, p.file, p.onDisk]), [['raw-spelling', named, spelled]]);
  const failed = runPreflight(dir).failures.find((f) => f.check === 'provenance' && f.rule === 'raw-spelling');
  const handoff = verifyHandoff(dir);
  const texts = {
    preflight: failed?.detail ?? '',
    'handoff findings': handoff.findings.map((f) => f.detail ?? '').join(NL),
    'handoff remedy': handoff.remedy ?? '',
  };
  // A command is "git mv" and a name: no name holding $( follows it, quoted or not.
  const command = /git mv\s+["']?[^\s"']*[$][(]/;
  for (const [label, words] of Object.entries(texts)) {
    assert.ok(words.includes(`rename ${spelled} to ${named}, the name the ledger records`), `${label}: ${words}`);
    assert.doesNotMatch(words, command, `${label} printed a command naming $(:${NL}${words}`);
  }
  assert.ok(texts.preflight.includes('typing each name for your shell: no command is printed'), texts.preflight);
});

// Arena, 2026-09-28 (the F-02 follow-up): the two sanctioned ledger rewrites opened the
// ledger with writeFileSync, which empties it first. A repair or a migration cut short by a
// full disk left a truncated ledger - the one file that proves every capture was fetched.
test('a ledger rewrite cut short leaves the ledger as it was', () => {
  const cutShort = (dir, rewrite) => {
    const file = resolve(dir, PATHS.ledger);
    const before = fs.readFileSync(file, 'utf8');
    const real = fs.writeFileSync;
    fs.writeFileSync = (target, data, ...rest) => {
      if (!/fetches\.jsonl(\.tmp-|$)/.test(String(target))) return real(target, data, ...rest);
      real(target, String(data).slice(0, 40), ...rest);
      const err = new Error('ENOSPC: no space left on device, write'); err.code = 'ENOSPC'; throw err;
    };
    let error = null;
    try { rewrite(dir); } catch (err) { error = err; } finally { fs.writeFileSync = real; }
    assert.equal(error?.code, 'ENOSPC', 'the failure must still reach the caller');
    assert.equal(fs.readFileSync(file, 'utf8'), before, 'the ledger was damaged by a failed rewrite');
  };
  const torn = makePassingProject();
  fs.appendFileSync(resolve(torn, PATHS.ledger), '{"seq": 9, "url": "https://ex');
  cutShort(torn, repairLedgerTail);
  cutShort(makePassingProject(), (dir) => rebuildLedger(dir, () => ({})));
});

test('a torn tail is repairable; a chain broken in the middle is not', () => {
  const dir = makePassingProject();
  appendFetch(dir, { op: 'scrape', url: 'https://example.invalid/two', raw: '', bodySha256: '', transport: 'firecrawl-cli' });
  corrupt(dir, PATHS.ledger, (text) => `${text}{"seq":3,"at":"2026-01-0`);

  const repair = repairLedgerTail(dir);
  assert.equal(repair.repaired, true, repair.reason);
  assert.equal(verifyLedger(dir).ok, true);

  // Break the middle, then tear the tail. The repair must refuse.
  corrupt(dir, PATHS.ledger, (text) => {
    const lines = text.split('\n').filter(Boolean);
    const entry = JSON.parse(lines[0]);
    entry.url = 'https://example.invalid/rewritten';
    lines[0] = JSON.stringify(entry);
    return `${lines.join('\n')}\n{"seq":9,"at":"2026-0`;
  });
  const refused = repairLedgerTail(dir);
  assert.equal(refused.repaired, false);
  assert.equal(refused.reason, 'chain-broken-before-tail');
});

// Independent audit 2026-11-04, FP-017 (E-3): the repair kept the drop only when the whole verify
// was ok, so one edited or deleted capture, or captures checked out with CRLF line endings, refused a
// genuine torn tail as "chain-broken-before-tail" while preflight and handoff sent the operator back
// to `doctor --fix-arity`. The chain decides; what the drop did not touch is handed back, not repaired.
test('a torn tail beside an edited, deleted or CRLF capture is dropped, and the capture is all verify still reports', () => {
  for (const [state, damage, rule, kind] of [
    ['an edited capture', (dir, file) => corrupt(dir, file, (text) => `${text} edited\n`), 'body-unmodified', 'modified'],
    ['a deleted capture', (dir, file) => fs.rmSync(resolve(dir, file)), 'raw-missing', undefined],
    ['a CRLF checkout', (dir, file) => corrupt(dir, file, (text) => text.replace(/\n/g, '\r\n')), 'body-unmodified', 'line-endings'],
  ]) {
    const dir = makePassingProject();
    const capture = readCorpus(dir).captures.entries[0].file;
    const file = resolve(dir, PATHS.ledger);
    const whole = fs.readFileSync(file, 'utf8');
    damage(dir, capture);
    fs.appendFileSync(file, '{"seq":2,"at":"2026-11-0');

    const repair = repairLedgerTail(dir);
    assert.equal(repair.repaired, true, `${state}: the torn tail was not dropped (${repair.reason})`);
    assert.equal(repair.line, 2);
    assert.equal(fs.readFileSync(file, 'utf8'), whole, `${state}: the repair must remove the torn append and nothing else`);
    const named = (problems) => problems.map((p) => [p.rule, p.kind, p.file]);
    assert.deepEqual(named(verifyLedger(dir).problems), [[rule, kind, capture]], `${state}: verify reports more than the capture`);
    assert.deepEqual(named(repair.remaining ?? []), [[rule, kind, capture]], `${state}: what the repair left is not named`);
  }
});

// The same finding's other half: the refusal stays for a chain that does not link once the tail is
// gone - here a prev broken at line 20 - and it names that break, not the edited capture beside it.
test('a torn tail after a prev broken at line 20 is not dropped, and the refusal names line 20 alone', () => {
  const dir = makePassingProject();
  for (let seq = 2; seq <= 20; seq += 1) {
    appendFetch(dir, { op: 'scrape', url: `https://example.invalid/page-${seq}`, raw: '', bodySha256: '', transport: 'http-keyless' });
  }
  corrupt(dir, PATHS.ledger, (text) => {
    const lines = text.split('\n').filter(Boolean);
    // Rehashed, so line 20 is a whole entry whose link alone is wrong.
    const entry = JSON.parse(lines[19]);
    entry.prev = 'f'.repeat(64);
    entry.entrySha256 = entryHash(entry);
    lines[19] = JSON.stringify(entry);
    return `${lines.join('\n')}\n{"seq":21,"at":"2026-11-0`;
  });
  corrupt(dir, readCorpus(dir).captures.entries[0].file, (text) => `${text} edited\n`);
  const file = resolve(dir, PATHS.ledger);
  const before = fs.readFileSync(file, 'utf8');

  const refused = repairLedgerTail(dir);
  assert.equal(refused.repaired, false);
  assert.equal(refused.reason, 'chain-broken-before-tail');
  assert.deepEqual((refused.problems ?? []).map((p) => [p.rule, p.line]), [['prev', 20]],
    'the refusal names where the chain breaks, and only that');
  assert.equal(fs.readFileSync(file, 'utf8'), before, 'a refused repair leaves the ledger as it was, torn tail included');
});

// Found 2026-11-09, beside the independent audit 2026-11-04's FP-017 (E-3): a ledger whose last line
// is a whole entry with no newline after it - a write cut at its last byte, an editor that strips the
// final newline - was refused by every append (LEDGER_TORN_TAIL, "Repair it first: doctor
// --fix-arity"), and the repair answered "tail-parses" and changed nothing: a loop. The newline is
// added and nothing else, so no entry, hash or link changes, and the collector records again; a chain
// that does not link is refused as a torn tail's is (ADR-0227).
test('a whole last entry that lacks only its newline is ended with it, and the collector can append again', () => {
  const two = { op: 'scrape', url: 'https://example.invalid/two', raw: '', bodySha256: '', transport: 'http-keyless' };
  const dir = makePassingProject();
  appendFetch(dir, two);
  const file = resolve(dir, PATHS.ledger);
  const whole = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, whole.slice(0, -1));
  assert.throws(() => appendFetch(dir, { ...two, url: 'https://example.invalid/three' }), (err) => err.code === 'LEDGER_TORN_TAIL');

  const repair = repairLedgerTail(dir);
  assert.deepEqual([repair.repaired, repair.reason, repair.line], [true, 'newline-added', 2], JSON.stringify(repair));
  assert.equal(fs.readFileSync(file, 'utf8'), whole, 'the newline was written, and not one byte of any entry');
  assert.deepEqual(repair.remaining, []);
  assert.equal(appendFetch(dir, { ...two, url: 'https://example.invalid/three' }).seq, 3);
  assert.equal(verifyLedger(dir).ok, true);

  // One rule for both repairs: a chain that does not link is not ended either, and the break is named.
  const broken = makePassingProject();
  appendFetch(broken, two);
  corrupt(broken, PATHS.ledger, (text) => text
    .replace('"url":"https://example.invalid/docs/limits"', '"url":"https://example.invalid/rewritten"').slice(0, -1));
  const before = fs.readFileSync(resolve(broken, PATHS.ledger), 'utf8');
  assert.match(before, /rewritten/, 'the fixture did not edit the first entry');
  const refused = repairLedgerTail(broken);
  assert.deepEqual([refused.repaired, refused.reason], [false, 'chain-broken-before-tail'], JSON.stringify(refused));
  assert.deepEqual((refused.problems ?? []).map((p) => [p.rule, p.line]), [['entry-hash', 1]]);
  assert.equal(fs.readFileSync(resolve(broken, PATHS.ledger), 'utf8'), before, 'a refused repair leaves the ledger as it was');
});

test('the entry hash omits entrySha256 and is order-independent', () => {
  const a = { seq: 1, at: 'x', op: 'scrape', url: 'u', prev: '0'.repeat(64) };
  const b = { prev: '0'.repeat(64), url: 'u', op: 'scrape', at: 'x', seq: 1 };
  assert.equal(entryHash(a), entryHash(b));
  assert.equal(entryHash({ ...a, entrySha256: 'ignored' }), entryHash(a));
});

test('rebuildLedger records per-entry migrations and a chained boundary', () => {
  const dir = makePassingProject();
  appendFetch(dir, { op: 'scrape', url: 'https://example.invalid/two', raw: '', bodySha256: '', transport: '' });

  const result = rebuildLedger(dir, (entry) => (entry.transport ? {} : { transport: 'agent page fetch' }), { note: 'stamp the transport' });
  assert.equal(result.rebuilt, true);
  assert.equal(result.changed, 1);

  const after = verifyLedger(dir);
  assert.equal(after.ok, true, after.problems.map((p) => p.detail).join('; '));
  const entries = readCorpus(dir).ledger.entries;
  const boundary = entries[entries.length - 1];
  assert.equal(boundary.op, 'migration');
  assert.ok(entries.some((entry) => Array.isArray(entry.migrations) && entry.migrations[0].fields.includes('transport')));
});

test('rebuildLedger refuses a chain broken for any other reason', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.ledger, (text) => `${text}not json at all\n`);
  const result = rebuildLedger(dir, () => ({}));
  assert.equal(result.rebuilt, false);
  assert.equal(result.reason, 'chain-broken');
});

// Found 2026-09-28 (Arena break test 7): both took the ledger lock before looking for the
// ledger, and taking it creates research/raw/ - one of the four gate markers. So
// `doctor.mjs --fix-arity` run in a folder that is not a project turned it into a gated
// project missing its whole scaffold, which the next doctor run reported as 7 blockers.
test('repair and rebuild with no ledger write nothing, not even the lock folder', () => {
  const dir = tempDir('fp-no-ledger-');
  assert.equal(repairLedgerTail(dir).reason, 'ledger-missing');
  const rebuilt = rebuildLedger(dir, () => ({}));
  assert.equal(rebuilt.rebuilt, false);
  assert.equal(rebuilt.reason, 'ledger-missing');
  assert.deepEqual(fs.readdirSync(dir), [], 'a folder with no ledger was given one of the gate markers');
});

test('the exclusive section is reentrant in-process and releases only its own acquisition', () => {
  const dir = makeProject();
  const lock = resolve(dir, PATHS.lock);
  withLock(dir, () => {
    assert.equal(fs.existsSync(lock), true, 'the lock file must exist while it is held');
    withLock(dir, () => {
      assert.equal(fs.existsSync(lock), true, 'a reentrant acquisition must not release the outer one');
    });
    assert.equal(fs.existsSync(lock), true, 'the inner release must not drop the outer lock');
  });
  assert.equal(fs.existsSync(lock), false, 'the outer release removes the lock');
});

test('appendFetch derives seq and prev under the lock', () => {
  const dir = makeProject();
  const first = appendFetch(dir, { op: 'scrape', url: 'https://example.invalid/a' });
  const second = appendFetch(dir, { op: 'scrape', url: 'https://example.invalid/b' });
  assert.equal(first.seq, 1);
  assert.equal(second.seq, 2);
  assert.equal(second.prev, first.entrySha256);
  assert.equal(first.prev, '0'.repeat(64));
});

test('a failure is recorded as op:fail with the error text', () => {
  const dir = makeProject();
  const entry = appendFetch(dir, { op: 'fail', url: 'https://example.invalid/x', error: 'HTTP 429' });
  assert.equal(entry.op, 'fail');
  assert.equal(entry.error, 'HTTP 429');
  assert.equal(verifyLedger(dir).ok, true, 'a fail entry has no capture and must not break the chain');
});

test('the ledger is the collector\'s alone: the gate writes overrides, not chain entries', async () => {
  const dir = makePassingProject();
  const before = readCorpus(dir).ledger.entries.length;
  writeText(resolve(dir, PATHS.gateOff), 'off for this fixture\n');
  const { evaluate } = await import('../lib/gate.mjs');
  evaluate(dir, { gate: 'commit', stagedPaths: ['src/index.js'] });
  assert.equal(readCorpus(dir).ledger.entries.length, before, 'the gate must never append to the chain');
  assert.ok(readText(resolve(dir, PATHS.overrides)).includes('GATE_OFF'));
});

// Found 2026-09-28, break-test. The ledger crosses machines through git and a person may
// hand-edit it, so its shape is not this kit's to assume. One line nested a few thousand
// levels deep - valid JSON, so nothing upstream can refuse it - used to overflow the
// JavaScript stack inside `entryHash`. `handoff.mjs`, the FIRST command a builder runs,
// then printed a bare V8 stack trace and exited 1: the code that means "the corpus did not
// arrive". The line was the thing that was wrong, and nothing said so.
test('a ledger line nested too deeply to walk is a named chain problem, not a crash', () => {
  const dir = makePassingProject();
  const depth = 20_000;
  // Spelled as bytes, not built as a value: `JSON.stringify` is itself recursive and
  // overflows on this document, which is exactly why the shape can only arrive here from
  // a file rather than from anything this kit constructs.
  const line = `{"seq":2,"prev":"${'0'.repeat(64)}","op":"scrape","url":"https://example.invalid/deep","raw":"",`
    + `"deep":${'{"a":'.repeat(depth)}1${'}'.repeat(depth)}}`;
  appendLine(resolve(dir, PATHS.ledger), line);

  let chain;
  assert.doesNotThrow(() => { chain = verifyLedger(dir); }, 'hashing the line ended the process instead of judging it');
  assert.equal(chain.ok, false);
  const problem = chain.problems.find((p) => p.rule === 'entry-hash' && p.line === 2);
  assert.ok(problem, `expected an entry-hash problem on line 2, got: ${chain.problems.map((p) => `${p.rule}@${p.line}`).join(', ')}`);
  assert.match(problem.detail, /does not recompute for seq 2/);

  // And the builder's first command reports the ledger, rather than the stack.
  const report = verifyHandoff(dir);
  assert.equal(report.ok, false);
  assert.ok(report.findings.some((f) => f.name === 'handoff-chain-broken'),
    `handoff named: ${report.findings.map((f) => f.name).join(', ')}`);
});

// Found 2026-09-30 (outside break-test): verifyLedger resolved each entry's raw path and read
// it without asking whether it was inside the project, so a ledger naming ../elsewhere - or a
// link under research/raw that leads out - verified a file the corpus does not hold.
function ledgerLeadingOutside({ link }) {
  const dir = makePassingProject();
  const outside = path.join(tempDir('fp-outside-'), 'secret.md');
  writeText(outside, '---\ntitle: s\n---\nOUTSIDE\n');
  const hash = sha256(fs.readFileSync(outside));
  const raws = [path.relative(dir, outside).split(path.sep).join('/')];
  if (link) {
    requireSymlink(outside, path.join(dir, 'research', 'raw', 'link.md'), 'a ledger entry naming a link that leads out of the project');
    raws.push('research/raw/link.md');
  }
  for (const raw of raws) appendFetch(dir, { op: 'scrape', url: `https://x.invalid/${raws.indexOf(raw)}`, raw, bodySha256: hash, transport: 'http-keyless' });
  const chain = verifyLedger(dir);
  assert.equal(chain.ok, false, 'a chain naming files outside the project verified');
  assert.deepEqual(chain.problems.filter((p) => p.rule === 'raw-outside').map((p) => p.file), raws);
}

test('a ledger entry that leads outside the project is a raw-outside failure, not read', () => ledgerLeadingOutside({ link: false }));

// The link was made in a try whose catch took a refusal in silence, so a host without symlink
// rights printed ok for the link case without asking it (independent audit 2026-11-04, FP-040 (C-3)).
// It is a test of its own, which requireSymlink reports as UNSUP on such a host.
test('a ledger entry naming a link under research/raw that leads out is a raw-outside failure too', () => ledgerLeadingOutside({ link: true }));

// Independent audit 2026-11-04, FP-016 (E-2), and the consequence its skeptic review drew, FP-082
// (H-1): verifyLedger resolved, read and hashed the file behind every ENTRY - about 7 ms each on
// NTFS - and, given no snapshot, read the whole corpus and sketched every capture, so 25,000
// entries over a few dozen captures took the commit gate past the hook's 120 s watchdog and a
// default machine allowed every commit. Counted, never timed (a time bound is FP-042's flake
// class): each file is read once and the root resolved once. The memo must not stand in for the
// comparison: an entry naming a file already verified is judged against its own hash, by its name.
// The phase-2 review of the locks, round 9, 2026-11-15, F2: the captures are resolved by the kit's one rule's pair, the
// system's first (`realInside`, ADR-0270, amended), so both engines are counted: each file is resolved once by one of
// them, the root walked by Node once, and the root's system resolution - one call, no walk - made once for the ledger
// and once a file, never once an entry (21 here, measured).
test('a 5,000-entry chain over 20 files reads each file once, resolves each once and the root once a file, not once an entry, and still judges every entry', () => {
  const dir = makeProject();
  const files = [];
  for (let i = 0; i < 20; i += 1) {
    const raw = `${PATHS.raw}/2026-11-08-page-${String(i).padStart(2, '0')}.md`;
    writeText(resolve(dir, raw), `---\nurl: https://example.invalid/page-${i}\nretrieved: 2026-11-08\n---\n\n${`Page ${i} says what it says. `.repeat(40)}\n`);
    files.push({ raw, url: `https://example.invalid/page-${i}`, hash: sha256(fs.readFileSync(resolve(dir, raw))) });
  }
  let prev = '0'.repeat(64);
  const lines = [];
  for (let seq = 1; seq <= 5000; seq += 1) {
    const { raw, url, hash } = files[(seq - 1) % files.length];
    const entry = { seq, at: '2026-11-08T00:00:00.000Z', op: 'scrape', url, type: 'P', raw, bodySha256: hash,
      transport: 'http-keyless', completeness: 'full', cmd: '', prev };
    entry.entrySha256 = entryHash(entry);
    prev = entry.entrySha256;
    lines.push(JSON.stringify(entry));
  }
  writeText(resolve(dir, PATHS.ledger), `${lines.join('\n')}\n`);

  const reads = new Map();
  const byNode = new Map();
  const bySystem = new Map();
  const count = (seen, p) => seen.set(String(p), (seen.get(String(p)) ?? 0) + 1);
  const { readFileSync, realpathSync } = fs;
  fs.readFileSync = (p, ...rest) => { count(reads, p); return readFileSync(p, ...rest); };
  fs.realpathSync = Object.assign((p, ...rest) => { count(byNode, p); return realpathSync(p, ...rest); },
    { native: (p, ...rest) => { count(bySystem, p); return realpathSync.native(p, ...rest); } });
  let chain;
  try { chain = verifyLedger(dir); } finally { fs.readFileSync = readFileSync; fs.realpathSync = realpathSync; }

  assert.equal(chain.ok, true, chain.problems.slice(0, 3).map((p) => p.detail).join('; '));
  assert.equal(chain.entries.length, 5000);
  for (const { raw } of files) {
    const abs = resolve(dir, raw);
    assert.equal(reads.get(abs) ?? 0, 1, `${raw}, named by 250 entries, was read ${reads.get(abs) ?? 0} times`);
    const resolved = (byNode.get(abs) ?? 0) + (bySystem.get(abs) ?? 0);
    assert.equal(resolved, 1, `${raw}'s real path was resolved ${resolved} times (Node ${byNode.get(abs) ?? 0}, the system ${bySystem.get(abs) ?? 0})`);
  }
  assert.equal(byNode.get(dir) ?? 0, 1, `the project's real path was walked by Node ${byNode.get(dir) ?? 0} times`);
  assert.ok((bySystem.get(dir) ?? 0) <= files.length + 1, `the system resolved the project's real path ${bySystem.get(dir)} times, for the ledger and ${files.length} files`);

  // A capture verified by 250 entries, named again with a hash of its own; another named a
  // second way: each entry is judged against the hash it recorded, under the name it spells.
  const wrong = 'f'.repeat(64);
  appendFetch(dir, { op: 'scrape', url: files[4].url, raw: files[4].raw, bodySha256: wrong, transport: 'http-keyless' });
  const second = files[3].raw.replace(`${PATHS.raw}/`, `${PATHS.raw}/./`);
  appendFetch(dir, { op: 'scrape', url: files[3].url, raw: second, bodySha256: wrong, transport: 'http-keyless' });
  const after = verifyLedger(dir);
  assert.deepEqual(after.problems.map((p) => [p.rule, p.kind, p.file, p.line]),
    [['body-unmodified', 'modified', files[4].raw, 5001], ['body-unmodified', 'modified', second, 5002]]);
});

// Round 4 of the phase-2 review of the locks (2026-11-10), F1's class: appendFetch judged the ledger it chains onto
// through a reader that answered "no ledger" for a reading another program refused for a moment. The entry appended
// was then seq 1 with the genesis prev, after the entries already there - a chain broken by the kit itself, which
// handoff and preflight refuse with everything after it - whenever the program let the append through, as one holding
// the file with write sharing does. The ledger is now read once, and one that cannot be read is refused,
// FILE_UNREADABLE, with nothing appended (ADR-0252).
test('an entry is never chained onto a ledger another program will not let the writer read: the chain is not started again at seq 1', () => {
  const dir = makePassingProject();
  appendFetch(dir, { op: 'fail', url: 'https://example.invalid/docs/second', error: 'offline fixture entry' });
  const ledger = resolve(dir, PATHS.ledger);
  const before = fs.readFileSync(ledger, 'utf8');
  const real = fs.readFileSync;
  let refused = 0;
  fs.readFileSync = function (p, ...rest) {
    if (path.resolve(String(p)) === ledger) {
      refused += 1;
      throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${p}'`), { code: 'EBUSY' });
    }
    return real.call(this, p, ...rest);
  };
  let refusal = null;
  try {
    appendFetch(dir, { op: 'fail', url: 'https://example.invalid/docs/third', error: 'offline fixture entry' });
  } catch (err) { refusal = err; } finally { fs.readFileSync = real; }
  assert.ok(refused >= 1, 'the premise: no reading of the ledger was refused');
  assert.deepEqual(verifyLedger(dir).problems.map((p) => [p.rule, p.line]), [], 'the entry broke the chain');
  assert.equal(fs.readFileSync(ledger, 'utf8'), before, 'an entry was appended to a ledger the writer could not read');
  assert.equal(refusal?.code, 'FILE_UNREADABLE', refusal?.message ?? 'appended');
  // The other program lets go: the entry is chained as the third.
  assert.equal(appendFetch(dir, { op: 'fail', url: 'https://example.invalid/docs/third', error: 'offline fixture entry' }).seq, 3);
  assert.deepEqual(verifyLedger(dir).problems, []);
});

// Round 4 of the phase-2 review of the locks (2026-11-10), F1's class, found writing its fixes: the ledger's two
// rewrites judged it from one reading and wrote from another. rebuildLedger verified the chain, then read the ledger
// again to rebuild it, and a second reading another program refused for a moment held no entries: the ledger was
// written over with the migration boundary alone, every entry gone. repairLedgerTail read back the ledger it had just
// written to ask whether the chain still links, and a refused reading was a chain with nothing to break: a repair that
// a chain broken before the tail refuses was kept. Each now judges the one text it read or wrote (ADR-0252).
test('a ledger rewrite judges the text it read or wrote, never a later reading: a rebuild keeps every entry, and a repair a broken chain refuses is not kept', () => {
  const laterReadingsRefused = (file, rewrite) => {
    const real = fs.readFileSync;
    let readings = 0;
    fs.readFileSync = function (p, ...rest) {
      if (path.resolve(String(p)) === file && (readings += 1) > 1) {
        throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${p}'`), { code: 'EBUSY' });
      }
      return real.call(this, p, ...rest);
    };
    try { return rewrite(); } finally { fs.readFileSync = real; }
  };
  const dir = makePassingProject();
  appendFetch(dir, { op: 'scrape', url: 'https://example.invalid/two', raw: '', bodySha256: '', transport: '' });
  const before = readCorpus(dir).ledger.entries.map((e) => [e.seq, e.url]);
  const rebuilt = laterReadingsRefused(resolve(dir, PATHS.ledger), () => rebuildLedger(dir, () => ({})));
  assert.equal(rebuilt.rebuilt, true, JSON.stringify(rebuilt));
  const after = readCorpus(dir).ledger.entries;
  assert.deepEqual(after.slice(0, -1).map((e) => [e.seq, e.url]), before, 'the rebuilt ledger lost its entries');
  assert.equal(after.at(-1).op, 'migration');
  assert.equal(verifyLedger(dir).ok, true);

  // Break the middle, then tear the tail: the repair is refused, and the ledger left as it was.
  const broken = makePassingProject();
  corrupt(broken, PATHS.ledger, (text) => text.replace('"url":"https://example.invalid/docs/limits"', '"url":"https://example.invalid/rewritten"'));
  const file = resolve(broken, PATHS.ledger);
  fs.appendFileSync(file, '{"seq":9,"at":"2026-0');
  const torn = fs.readFileSync(file, 'utf8');
  assert.match(torn, /rewritten/, 'the fixture did not edit the first entry');
  const repair = laterReadingsRefused(file, () => repairLedgerTail(broken));
  assert.deepEqual([repair.repaired, repair.reason], [false, 'chain-broken-before-tail'], JSON.stringify(repair));
  assert.equal(fs.readFileSync(file, 'utf8'), torn, 'a repair that a chain broken before the tail refuses was kept');
});

// Named not covered by ADR-0252 (the sweep of its class, 2026-11-10): repairLedgerTail's first reading answered
// "ledger-missing" for a ledger another program refused for a moment, and doctor --fix-arity printed "no repair made:
// ledger-missing" of a ledger on disk. A ledger that is there and cannot be read is now refused, FILE_UNREADABLE, with
// nothing written (ADR-0252, amended). On the code before, the answer was "ledger-missing".
test('a ledger another program will not let the tail repair read is not "ledger-missing": the repair refuses it, and the torn tail waits for it', () => {
  const dir = makePassingProject();
  const file = resolve(dir, PATHS.ledger);
  fs.appendFileSync(file, '{"seq":9,"at":"2026-0');
  const torn = fs.readFileSync(file, 'utf8');
  const real = fs.readFileSync;
  let refused = 0;
  fs.readFileSync = function (p, ...rest) {
    if (typeof p === 'string' && path.resolve(p) === file) {
      refused += 1;
      throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${p}'`), { code: 'EBUSY' });
    }
    return real.call(this, p, ...rest);
  };
  let repair = null;
  let refusal = null;
  try { repair = repairLedgerTail(dir); } catch (err) { refusal = err; } finally { fs.readFileSync = real; }
  assert.ok(refused >= 1, 'the premise: no reading of the ledger was refused');
  assert.equal(refusal?.code, 'FILE_UNREADABLE', `answered ${JSON.stringify(repair)}`);
  assert.match(refusal.message, /\.fetches\.jsonl cannot be read \(EBUSY\) - another program may be holding it/);
  assert.equal(fs.readFileSync(file, 'utf8'), torn, 'the ledger was written');
  // The other program lets go: the torn tail is dropped.
  const repaired = repairLedgerTail(dir);
  assert.deepEqual([repaired.repaired, repaired.reason], [true, 'tail-dropped'], JSON.stringify(repaired));
});

// Round 7 of the phase-2 review of the locks (2026-11-13), F1 and F3: a clone can carry a link at the ledger to a file
// outside the project. `doctor --fix-arity` repaired the file the link named - emptied it, or wrote it over and back
// lossily though the repair was refused - and every reader read it: the chain's checks quoted JSON.parse's reading of its
// first characters. A ledger that is not the project's own file is refused by the writers, `LINK_OUT`, nothing looked at
// or written, and read by the readers as no ledger, named for the link it is - none of its text (ADR-0270). The override
// log a GATE_OFF records is refused the same way. A ledger linked to a file of the project is the project's own.
test('a ledger that is a link out of the project is never repaired, rebuilt or quoted, and an override log so linked is never written', () => {
  const SECRET = 'not-a-ledger-fake-secret';
  const outside = path.join(tempDir('fp-ledger-outside-'), 'notes.txt');
  const text = `${SECRET} line one\n{"seq":1,"op":"scrape","note":"${SECRET}"`;
  writeText(outside, text);
  const dir = makePassingProject();
  const ledger = resolve(dir, PATHS.ledger);
  fs.rmSync(ledger);
  requireSymlink(outside, ledger, 'a link at the ledger to a file outside the project');
  const refusedSo = (err) => err?.code === 'LINK_OUT' && err.message.startsWith(`${PATHS.ledger} is a link that leads out of the project.`) && !err.message.includes(SECRET);
  assert.throws(() => repairLedgerTail(dir), refusedSo, 'the tail repair');
  assert.throws(() => rebuildLedger(dir, (entry) => entry), refusedSo, 'the rebuild');
  assert.equal(fs.readFileSync(outside, 'utf8'), text, 'the file the link names was written');
  const chain = verifyLedger(dir);
  assert.equal(chain.present, false, JSON.stringify(chain).slice(0, 300));
  assert.deepEqual(chain.problems.map((p) => p.rule), ['ledger-missing']);
  assert.ok(chain.problems[0].detail.startsWith(`${PATHS.ledger} is a link that leads out of the project - not read; `), chain.problems[0].detail);
  const verdict = runPreflight(dir);
  assert.ok(!JSON.stringify(verdict).includes(SECRET), 'a reader quoted the file the link names');
  // The override log, linked out: GATE_OFF's record is refused, and the file it names is left as it was.
  const log = path.join(path.dirname(outside), 'overrides.txt');
  writeText(log, 'kept\n');
  requireSymlink(log, resolve(dir, PATHS.overrides), 'a link at research/overrides.log to a file outside the project');
  assert.throws(() => recordOverride(dir, 'GATE_OFF', 'edit gate'), (err) => err?.code === 'LINK_OUT', 'the override record');
  assert.equal(fs.readFileSync(log, 'utf8'), 'kept\n', 'the override was written through the link');
});
