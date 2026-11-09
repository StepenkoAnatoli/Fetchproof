// ADR-0089: a judge-free report of how a corpus's citations hold up.
// Research: docs/decisions/2026-09-28-kit-measurement.

import { test, describe, assert, makePassingProject, tempDir, corrupt, fs, path, KIT_ROOT } from './harness.mjs';
import { PATHS, readText, resolve } from '../lib/core.mjs';
import { measureCorpus, renderMeasure } from '../lib/measure.mjs';
import { readCorpus, parseCapture } from '../lib/corpus.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

describe('measure');

test('a passing corpus: every link works, and support is named as needing a judge', () => {
  const m = measureCorpus(makePassingProject());
  assert.equal(m.rows, 1);
  assert.deepEqual(m.linkWorks, { count: 1, percent: 100 });
  assert.equal(m.closed, 1);
  assert.equal(m.closedWithPrimary.percent, 100);
  assert.equal(m.closedOnTwoHosts.percent, 0, 'one row, one host');
  assert.equal(m.ledgerVerifies, true);
  assert.equal(m.factCheck.computed, false);
  assert.match(renderMeasure(m).join('\n'), /fact check\s+not computed - .*needs a judge/);
});

test('quotes are counted found or not, and an edited capture stops the link from working', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.evidence, (t) => t.replace('includes 1,000 credits. |',
    'includes 1,000 credits. [quote: The free plan allows 10 requests per minute] [quote: The paid plan allows 99 requests] |'));
  let m = measureCorpus(dir);
  assert.deepEqual(m.anchoredRows, { count: 1, percent: 100 });
  assert.deepEqual(m.quotesFound, { count: 1, of: 2, percent: 50 });

  // Listed with fs, not `ls`: the shell-out returned ENOENT on Windows and `.stdout.split`
  // threw on undefined (outside audit, 2026-10-03) - a portability defect of the test alone.
  const capture = `research/raw/${fs.readdirSync(`${dir}/research/raw`).find((f) => f.endsWith('.md'))}`;
  corrupt(dir, capture, (t) => `${t}\nedited after fetch\n`);
  m = measureCorpus(dir);
  assert.equal(m.linkWorks.count, 0, 'an edited capture is not a working citation');
  assert.equal(m.ledgerVerifies, false);
});

// #319: a marker the parser could not read was counted as a row with no quote at all.
test('a quote marker the gate cannot read counts as a quote not found, not as an unanchored row', () => {
  const passage = 'The free plan allows 10 requests per minute';
  for (const marker of [`[quote: ${passage}`, `[Quote : ${passage}]`, `[quote ${passage}]`]) {
    const dir = makePassingProject();
    corrupt(dir, PATHS.evidence, (t) => t.replace('includes 1,000 credits. |', `includes 1,000 credits. ${marker} |`));
    const m = measureCorpus(dir);
    assert.deepEqual(m.anchoredRows, { count: 1, percent: 100 }, marker);
    assert.deepEqual([m.quotesFound.count, m.quotesFound.of], [0, 1], marker);
  }
});

test('the CLI prints the report, --json prints it for machines, and a non-project is refused', () => {
  const bin = fileURLToPath(new URL('../bin/measure.mjs', import.meta.url));
  const dir = makePassingProject();
  const text = spawnSync(process.execPath, [bin], { cwd: dir, encoding: 'utf8' });
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /link works\s+100%/);
  const json = spawnSync(process.execPath, [bin, '--json'], { cwd: dir, encoding: 'utf8' });
  assert.equal(JSON.parse(json.stdout).linkWorks.percent, 100);
  const outside = spawnSync(process.execPath, [bin], { cwd: tempDir(), encoding: 'utf8' });
  assert.equal(outside.status, 2);
  assert.match(outside.stderr, /not a research project/);
});

test('formatting-only anchors are counted but never reported as found', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.evidence, (t) => t.replace('includes 1,000 credits. |',
    `includes 1,000 credits. [quote: ${'*'.repeat(40)}] [quote: The free plan allows 10 requests per minute] |`));
  const measured = measureCorpus(dir);
  assert.deepEqual(measured.anchoredRows, { count: 1, percent: 100 });
  assert.deepEqual(measured.quotesFound, { count: 1, of: 2, percent: 50 },
    'the raw anchor counts, but only the actual passage was found');
});

// Review of #442, finding 2 (ADR-0217): measure compares every quote, too short or not, at the cost
// the citations check paid, so a crafted quote of a thousand fragments cost it about 2 s. A quote of
// more than 32 fragments is refused by the gate and never compared, so measure counts it as a quote
// not found, as a marker the gate cannot read, and it covers no unknown - though every fragment of
// it is in the capture.
test('a quote of more than 32 fragments counts as a quote not found and covers nothing; one of 32 is compared', () => {
  const fragmented = (n) => ['The free plan allows 10 requests per minute',
    ...Array.from({ length: n - 1 }, (_, i) => (i % 2 ? 'The free plan' : '1,000 credits'))].join(' ... ');
  const measured = (n) => {
    const dir = makePassingProject();
    corrupt(dir, PATHS.evidence, (t) => t.replace('includes 1,000 credits. |', `includes 1,000 credits. [quote: ${fragmented(n)}] |`));
    const m = measureCorpus(dir);
    return [m.anchoredRows.count, m.quotesFound.count, m.quotesFound.of, m.quoteCoverage.count, m.quoteCoverage.of];
  };
  assert.deepEqual(measured(32), [1, 1, 1, 1, 1], 'thirty-two fragments: compared, found, and U-1 covered');
  assert.deepEqual(measured(33), [1, 0, 1, 0, 1], 'thirty-three: a quoted row, its quote not found, and U-1 not covered');
});

// ADR-0195: quote coverage - how many CLOSED unknowns cite at least one row whose quote is
// usable (not too short, ADR-0191's measure) and found in its capture, as the `citations`
// check judges both. A report line, never a gate.

const QUOTE = 'The free plan allows 10 requests per minute';

/**
 * The passing fixture with its two tables rewritten: `rows` maps an evidence ID to the Finding
 * text after the fixture's claim (a quote marker, or nothing), every row on the fixture's own
 * capture; `unknowns` is [id, status, evidence cell].
 */
function coverageProject({ rows, unknowns, raw = true }) {
  const dir = makePassingProject();
  const [, fixtureRow] = fs.readFileSync(`${dir}/${PATHS.evidence}`, 'utf8').match(/^(\| E-01 .*)$/m);
  const cells = fixtureRow.split('|').map((c) => c.trim());
  const [date, type, url, file] = [cells[2], cells[3], cells[4], cells[6]];
  corrupt(dir, PATHS.evidence, (t) => t.replace(fixtureRow, Object.entries(rows)
    .map(([id, quote]) => `| ${id} | ${date} | ${type} | ${url} | The free plan allows 10 requests per minute and includes 1,000 credits. ${quote} | ${raw ? file : ''} |`)
    .join('\n')));
  corrupt(dir, PATHS.discovery, (t) => t.replace(/^\| U-1 .*$/m, unknowns
    .map(([id, status, evidence]) => `| ${id} | What does the free tier allow? | Sets the budget | ${status} | ${evidence} |`)
    .join('\n')));
  return dir;
}

const coverage = (dir) => {
  const m = measureCorpus(dir);
  return [m.quoteCoverage?.count, m.quoteCoverage?.of];
};

test('quote coverage: 1 of 2 CLOSED unknowns cites a row with a usable quote found in its capture', () => {
  const dir = coverageProject({
    rows: { 'E-01': `[quote: ${QUOTE}]`, 'E-02': '' },
    unknowns: [['U-1', 'CLOSED', 'E-01'], ['U-2', 'CLOSED', 'E-02']],
  });
  const m = measureCorpus(dir);
  assert.deepEqual(m.quoteCoverage, { count: 1, of: 2, percent: 50 });
  assert.match(renderMeasure(m).join('\n'),
    /quote coverage\s+1 \/ 2 CLOSED unknowns cite at least one row with a usable quote/);
});

test('quote coverage: a too-short quote does not count, measured on the compared text (ADR-0191)', () => {
  // Both quotes occur in the capture. The second is 65 raw characters and compares as
  // "free plan": a floor taken on the raw text would count it.
  for (const quote of ['[quote: free plan]', '[quote: [Free plan](https://vendor.example.com/pricing#free-plan-details)]']) {
    const dir = coverageProject({ rows: { 'E-01': quote }, unknowns: [['U-1', 'CLOSED', 'E-01']] });
    assert.deepEqual(coverage(dir), [0, 1], quote);
    assert.deepEqual(measureCorpus(dir).quotesFound.count, 1, `${quote}: found, so only the floor keeps it out`);
  }
});

test('quote coverage: a quote not found in its capture, or a row with no capture, does not count', () => {
  let dir = coverageProject({
    rows: { 'E-01': '[quote: The paid plan allows 99 requests per minute]' },
    unknowns: [['U-1', 'CLOSED', 'E-01']],
  });
  assert.deepEqual(coverage(dir), [0, 1]);
  // A Raw cell naming a capture that is not on disk, and a citation of a row that does not
  // exist: neither throws, neither counts.
  dir = coverageProject({ rows: { 'E-01': `[quote: ${QUOTE}]` }, unknowns: [['U-1', 'CLOSED', 'E-01, E-09']] });
  corrupt(dir, PATHS.evidence, (t) => t.replace(/\| (research\/raw\/[^|]+?) \|$/m, '| research/raw/gone.md |'));
  assert.deepEqual(coverage(dir), [0, 1]);
});

test('quote coverage: an unknown citing two usable rows, or one row twice, counts once', () => {
  const dir = coverageProject({
    rows: { 'E-01': `[quote: ${QUOTE}]`, 'E-02': `[quote: ${QUOTE} and includes 1,000 credits]` },
    unknowns: [['U-1', 'CLOSED', 'E-01 and E-02; E-01 again']],
  });
  assert.deepEqual(coverage(dir), [1, 1]);
});

test('quote coverage: an unknown counts when one row it cites has a usable found quote, not only when all do', () => {
  // Found 2026-10-26 (Phase 4b mutation M2): asked of every row an unknown cites, an unknown
  // citing a quoted row and an unquoted one stopped counting, and every other test stayed green.
  const dir = coverageProject({
    rows: { 'E-01': `[quote: ${QUOTE}]`, 'E-02': '' },
    unknowns: [['U-1', 'CLOSED', 'E-01, E-02']],
  });
  assert.deepEqual(readCorpus(dir).unknowns[0].cites, ['E-01', 'E-02'], 'U-1 must cite both rows, or this proves nothing');
  assert.deepEqual(coverage(dir), [1, 1]);
});

test('quote coverage: a row with one usable found quote counts, whatever else it carries', () => {
  // The plan's wording, kept on purpose: "at least one row with a usable quote found". The
  // invented quote beside the real one fails the gate on this row (quote-not-found), and the
  // closure still counts: coverage asks whether a reader has one quote to check, not what the
  // gate makes of the row (U10 review F1, 2026-10-25). Counting only rows the gate passes would
  // be a rule change and needs its own record (ADR-0195, decision 4).
  const dir = coverageProject({
    rows: { 'E-01': `[quote: ${QUOTE}] [quote: The paid plan allows 99 requests per minute]` },
    unknowns: [['U-1', 'CLOSED', 'E-01']],
  });
  assert.deepEqual(measureCorpus(dir).quotesFound, { count: 1, of: 2, percent: 50 }, 'one real quote, one invented');
  assert.deepEqual(coverage(dir), [1, 1]);
});

test('quote coverage: an OPEN or KNOWN-UNKNOWN unknown is not in M, even citing a usable row', () => {
  const dir = coverageProject({
    rows: { 'E-01': `[quote: ${QUOTE}]` },
    unknowns: [['U-1', 'CLOSED', 'E-01'], ['U-2', 'KNOWN-UNKNOWN', 'E-01; verify on day one'], ['U-3', 'OPEN', 'E-01']],
  });
  assert.deepEqual(coverage(dir), [1, 1]);
});

test('quote coverage: a blank Raw cell resolves its capture by URL, as the citations check does', () => {
  const dir = coverageProject({ rows: { 'E-01': `[quote: ${QUOTE}]` }, unknowns: [['U-1', 'CLOSED', 'E-01']], raw: false });
  assert.deepEqual(coverage(dir), [1, 1]);
});

test('quote coverage: no quotes is 0 / M, no DISCOVERY.md is 0 / 0, and the CLI exits 0 with --json carrying both', () => {
  const bin = fileURLToPath(new URL('../bin/measure.mjs', import.meta.url));
  const unquoted = makePassingProject();
  assert.deepEqual(measureCorpus(unquoted).quoteCoverage, { count: 0, of: 1, percent: 0 });

  const contractless = makePassingProject();
  fs.rmSync(`${contractless}/${PATHS.discovery}`);
  const text = spawnSync(process.execPath, [bin], { cwd: contractless, encoding: 'utf8' });
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /quote coverage\s+0 \/ 0 CLOSED unknowns/);
  const json = spawnSync(process.execPath, [bin, '--json'], { cwd: contractless, encoding: 'utf8' });
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout).quoteCoverage, { count: 0, of: 0, percent: null });
});

/** How many times `run` normalizes each of `texts` with NFKC, as the quote comparison does: counted, not timed. */
function normalizationsOf(texts, run) {
  const seen = texts.map(() => 0);
  const normalize = String.prototype.normalize;
  String.prototype.normalize = function counted(form) {
    if (form === 'NFKC') {
      const at = texts.indexOf(String(this));
      if (at >= 0) seen[at] += 1;
    }
    return normalize.call(this, form);
  };
  try { run(); } finally { String.prototype.normalize = normalize; }
  return seen;
}

// Found 2026-11-08 while capping a quote's fragments (ADR-0217): measure read a row's capture once
// and normalized it again for every quote it compared, at the cost the citations check paid - 0.1
// to 0.5 s a quote for a 2 MB capture. It reads and normalizes each capture once per report now,
// however many quotes and rows compare with it. Counted, not timed: the capture's normalizations,
// as String.prototype.normalize sees them.
test('measure normalizes each capture once, however many quotes and rows compare with it', () => {
  const quotes = [QUOTE, 'allows 10 requests per minute', 'includes 1,000 credits'].map((q) => `[quote: ${q}]`).join(' ');
  const dir = coverageProject({ rows: { 'E-01': quotes, 'E-02': quotes }, unknowns: [['U-1', 'CLOSED', 'E-01']] });
  const corpus = readCorpus(dir);
  assert.deepEqual(corpus.evidence.map((r) => r.raw), [corpus.evidence[0].raw, corpus.evidence[0].raw], 'two rows naming one capture');
  const body = parseCapture(readText(resolve(dir, corpus.evidence[0].raw))).body;
  let m;
  const [count] = normalizationsOf([body], () => { m = measureCorpus(dir, { corpus }); });
  assert.deepEqual([m.anchoredRows.count, m.quotesFound.count, m.quotesFound.of], [2, 6, 6], 'two quoted rows, six quotes, all found');
  assert.equal(count, 1, 'six quotes in two rows over one capture: it is normalized once, not once a quote');
});

// The refresh baseline's movement script (docs/measurements/2026-10-refresh-baseline, plan v0.4
// §4.2), the measurement the ADRs cite for "none of the 41 baseline corpora moves". Found
// 2026-10-25 (Phase 4b breaker, F1): its main guard compared `path.resolve(argv[1])` with the
// module's own path, which Node resolves through realpath. Reached through a junction, a
// symlinked checkout or macOS's /tmp, the two differed, main() never ran, and the process printed
// nothing and exited 0 - the script's "no movement" answer, even for an unknown flag. `--help` and
// a bad flag answer before any measuring, so this costs no corpus run.
test('movement.mjs answers when it is reached through a link: --help prints its usage, an unknown flag exits 2', () => {
  const repo = path.resolve(KIT_ROOT, '..');
  const script = ['docs', 'measurements', '2026-10-refresh-baseline', 'movement.mjs'];
  assert.ok(fs.existsSync(path.join(repo, ...script)), 'movement.mjs is not in this tree, so this proves nothing');
  const link = path.join(tempDir('fp-movement-link-'), 'checkout');
  fs.symlinkSync(repo, link, 'junction');   // a junction on Windows (no rights needed), a directory symlink elsewhere
  try {
    const via = path.join(link, ...script);
    assert.notEqual(path.resolve(via), fs.realpathSync(via), 'the link resolves to itself, so this proves nothing');
    const help = spawnSync(process.execPath, [via, '--help'], { cwd: link, encoding: 'utf8' });
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, /^movement - the refresh baseline/, `nothing ran through the link: ${JSON.stringify(help)}`);
    const bad = spawnSync(process.execPath, [via, '--no-such-flag'], { cwd: link, encoding: 'utf8' });
    assert.equal(bad.status, 2, `an unknown flag through the link was not refused: ${JSON.stringify(bad)}`);
    assert.match(bad.stderr, /movement: unknown argument --no-such-flag/);
  } finally {
    fs.unlinkSync(link);   // the link only - never a recursive delete through it
  }
  assert.ok(fs.existsSync(path.join(repo, ...script)), 'removing the link touched the checkout');
});

// Found 2026-10-26 (Stage 6 break-test, finding 1): the realpath guard above threw ENOENT at
// import when argv[1] named no file, as with `node -e "await import(...)" an-argument`, so the
// module's exports could not be reached that way. An unresolvable argv[1] is not this script.
test('movement.mjs can be imported from a process whose argv[1] names no file', () => {
  const repo = path.resolve(KIT_ROOT, '..');
  const url = pathToFileURL(path.join(repo, 'docs', 'measurements', '2026-10-refresh-baseline', 'movement.mjs')).href;
  const code = `const m = await import(${JSON.stringify(url)}); process.stdout.write(Object.keys(m).sort().join(','));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code, 'no-such-file-here'], { cwd: tempDir('fp-movement-import-'), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'measureAll,movement,recordFinding');
  assert.equal(r.stderr, '');
});

// The movement script's diff (R-06, plan v0.4 §4.3), on a two-corpus fixture: what the ADRs cite
// as "no movement" is this function's empty answer, and until 2026-10-26 (Stage 7 gap audit,
// R-06) only its committed outputs said it reports a moved anchor at all - in either direction.
test('movement.mjs prints an anchor that went not-found to found and one that went found to not-found, and nothing for one that stayed', async () => {
  const script = path.join(path.resolve(KIT_ROOT, '..'), 'docs', 'measurements', '2026-10-refresh-baseline', 'movement.mjs');
  assert.ok(fs.existsSync(script), 'movement.mjs is not in this tree, so this proves nothing');
  const { movement } = await import(pathToFileURL(script).href);
  const verdict = (corpus) => ({ corpus, rows: 1, quotedRows: 1, anchors: 1, unreadableMarkers: 0, comparablePass: true, findings: [] });
  const anchor = (corpus, quote, found) => ({ corpus, row: 'E-01', anchor: 0, quote, capture: `${corpus}/research/raw/page.md`,
    tooShort: false, found, status: found ? 'found' : 'not-found' });
  const base = {
    verdicts: [verdict('docs/decisions/a'), verdict('docs/decisions/b'), verdict('docs/decisions/c')],
    anchors: [anchor('docs/decisions/a', 'The free plan allows 10 requests per minute', false),
      anchor('docs/decisions/b', 'Paid plans start at 20 dollars a month', true),
      anchor('docs/decisions/c', 'The limit resets every hour on the hour', true)],
    superseded: [],
  };
  const now = {
    ...base,
    anchors: [anchor('docs/decisions/a', 'The free plan allows 10 requests per minute', true),
      anchor('docs/decisions/b', 'Paid plans start at 20 dollars a month', false),
      anchor('docs/decisions/c', 'The limit resets every hour on the hour', true)],
  };
  assert.deepEqual(movement(base, base), [], 'a baseline compared with itself must not move');
  assert.deepEqual(movement(base, now), [
    'anchor docs/decisions/a E-01 [0]: status not-found -> found; found false -> true  "The free plan allows 10 requests per minute"',
    'anchor docs/decisions/b E-01 [0]: status found -> not-found; found true -> false  "Paid plans start at 20 dollars a month"',
  ]);
});

// The other two halves of R-06's diff (r1 review, GA-3): the verdict comparison and the refresh
// pairs had no test, so `if (false)` in place of the verdict diff, or no field compared in a
// pair's anchors, left this group green. The verdicts' findings are left empty, so only the
// verdict line can print.
const movementOf = async () => (await import(pathToFileURL(path.join(path.resolve(KIT_ROOT, '..'),
  'docs', 'measurements', '2026-10-refresh-baseline', 'movement.mjs')).href)).movement;

test('movement.mjs prints a corpus whose verdict went PASS to FAIL and one that went FAIL to PASS, and nothing for one that stayed', async () => {
  const movement = await movementOf();
  const verdict = (corpus, comparablePass) => ({ corpus, rows: 1, quotedRows: 1, anchors: 1, unreadableMarkers: 0, comparablePass, findings: [] });
  const base = { verdicts: [verdict('docs/decisions/a', true), verdict('docs/decisions/b', false), verdict('docs/decisions/c', true)], anchors: [], superseded: [] };
  const now = { ...base, verdicts: [verdict('docs/decisions/a', false), verdict('docs/decisions/b', true), verdict('docs/decisions/c', true)] };
  assert.deepEqual(movement(base, base), [], 'a baseline compared with itself must not move');
  assert.deepEqual(movement(base, now), [
    'corpus docs/decisions/a: verdict PASS -> FAIL',
    'corpus docs/decisions/b: verdict FAIL -> PASS',
  ]);
});

test('movement.mjs prints a refresh whose old quote went not-found to found in the new capture and one that went found to not-found, and nothing for one that stayed', async () => {
  const movement = await movementOf();
  const pair = (corpus, quote, foundInNew) => ({ corpus, old: 'E-01', new: 'E-02', oldCapture: 'research/raw/old.md', newCapture: 'research/raw/new.md',
    citedBy: ['U-1'], anchors: [{ anchor: 0, quote, tooShort: false, foundInNew }] });
  const base = {
    verdicts: [], anchors: [],
    superseded: [pair('docs/decisions/a', 'The free plan allows 10 requests per minute', false),
      pair('docs/decisions/b', 'Paid plans start at 20 dollars a month', true),
      pair('docs/decisions/c', 'The limit resets every hour on the hour', true)],
  };
  const now = {
    ...base,
    superseded: [pair('docs/decisions/a', 'The free plan allows 10 requests per minute', true),
      pair('docs/decisions/b', 'Paid plans start at 20 dollars a month', false),
      pair('docs/decisions/c', 'The limit resets every hour on the hour', true)],
  };
  assert.deepEqual(movement(base, base), [], 'a baseline compared with itself must not move');
  assert.deepEqual(movement(base, now), [
    'refresh docs/decisions/a E-01 [0]: foundInNew false -> true  "The free plan allows 10 requests per minute"',
    'refresh docs/decisions/b E-01 [0]: foundInNew true -> false  "Paid plans start at 20 dollars a month"',
  ]);
});

// The comparison and print branches of movement() that the PR #440 review's mutant inventories
// listed (r1 fix review, MX1-MX7; r3 review, GA3-1, MY1-MY8 and the rest of its inventory; its fix
// review, FRV-1 to FRV-5; r4 review, GA4-1, V1-V4): each case makes the smallest change its branch
// needs - one field, one entry (or two identical ones) added or removed, or, where the order or an
// identity key is pinned, one entry added beside one changed - and expects exactly the lines it
// prints, so each mutant those inventories listed turns a case red on its own. A branch no
// inventory listed is not claimed. The anchor's and the refresh anchor's `tooShort` (R-06) are
// pinned here in both directions; the anchor's `found` and `status` in the first anchor test
// above, and the verdict and the refresh's `foundInNew` in the two tests after it.
test('movement.mjs prints each other field it compares: a corpus added or removed, a count, a finding, an anchor added, removed or changed, a refresh added, removed or changed', async () => {
  const movement = await movementOf();
  const A = 'docs/decisions/a';
  const Q = 'The free plan allows 10 requests per minute';
  const verdict = (over = {}) => ({ corpus: A, rows: 1, quotedRows: 1, anchors: 1, unreadableMarkers: 0, comparablePass: true, findings: [], ...over });
  const pair = (over = {}) => ({ corpus: A, old: 'E-01', new: 'E-02', oldCapture: 'research/raw/old.md', newCapture: 'research/raw/new.md',
    citedBy: ['U-1'], anchors: [{ anchor: 0, quote: Q, tooShort: false, foundInNew: true }], ...over });
  const pairAnchor = (over = {}) => pair({ anchors: [{ anchor: 0, quote: Q, tooShort: false, foundInNew: true, ...over }] });
  const anchor = (over = {}) => ({ corpus: A, row: 'E-01', anchor: 0, quote: Q, capture: `${A}/research/raw/page.md`,
    tooShort: false, found: true, status: 'found', ...over });
  const finding = { check: 'evidence-supersession', rule: 'cites-gone-page', severity: 'fail', row: 'U-1' };
  // A finding as recordFinding marks a date-dependent rule: recorded, never compared.
  const dated = { check: 'hygiene', rule: 'future-date', severity: 'fail', row: 'E-01', excluded: 'date' };
  const corpus = (base, now) => [{ verdicts: base, anchors: [], superseded: [] }, { verdicts: now, anchors: [], superseded: [] }];
  const anchors = (base, now) => [{ verdicts: [], anchors: base, superseded: [] }, { verdicts: [], anchors: now, superseded: [] }];
  const refresh = (base, now) => [{ verdicts: [], anchors: [], superseded: base }, { verdicts: [], anchors: [], superseded: now }];
  // clip(): a quote of 70 characters prints whole, one of 71 as its first 67 and "...".
  const Q70 = 'Q'.repeat(70);
  const Q71 = `${'R'.repeat(67)}TUVW`;
  const B = 'docs/decisions/b';
  const S71 = `${'S'.repeat(67)}TUVW`;
  const R67 = `${'R'.repeat(67)}...`;
  const S67 = `${'S'.repeat(67)}...`;
  const cases = [
    ['MX6 a corpus added', corpus([], [verdict()]), [`corpus ${A}: added (not in the baseline)`]],
    ['MY5 a corpus removed', corpus([verdict()], []), [`corpus ${A}: removed (in the baseline, not in the index)`]],
    ['MX2 the count fields', corpus([verdict()], [verdict({ rows: 2, unreadableMarkers: 3 })]),
      [`corpus ${A}: rows 1 -> 2`, `corpus ${A}: unreadableMarkers 0 -> 3`]],
    ['MY1 the quoted-row and anchor counts', corpus([verdict()], [verdict({ quotedRows: 0, anchors: 2 })]),
      [`corpus ${A}: quotedRows 1 -> 0`, `corpus ${A}: anchors 1 -> 2`]],
    ['MX3 a finding added', corpus([verdict()], [verdict({ findings: [finding] })]),
      [`corpus ${A}: finding + fail evidence-supersession/cites-gone-page U-1`]],
    ['a finding added twice', corpus([verdict()], [verdict({ findings: [finding, finding] })]),
      [`corpus ${A}: finding + fail evidence-supersession/cites-gone-page U-1 (0 -> 2)`]],
    ['a finding once more', corpus([verdict({ findings: [finding] })], [verdict({ findings: [finding, finding] })]),
      [`corpus ${A}: finding + fail evidence-supersession/cites-gone-page U-1 (1 -> 2)`]],
    // GA4-1 V3 and V4: a count going down prints its suffix too, so one left over does not read as gone.
    ['a finding twice, then gone', corpus([verdict({ findings: [finding, finding] })], [verdict()]),
      [`corpus ${A}: finding - fail evidence-supersession/cites-gone-page U-1 (2 -> 0)`]],
    ['a finding once less', corpus([verdict({ findings: [finding, finding] })], [verdict({ findings: [finding] })]),
      [`corpus ${A}: finding - fail evidence-supersession/cites-gone-page U-1 (2 -> 1)`]],
    // Once in the baseline and twice now, so comparing it on either side alone prints a line too.
    ['an excluded finding, once and then twice', corpus([verdict({ findings: [dated] })], [verdict({ findings: [dated, dated] })]), []],
    ['MY3 an anchor added', anchors([], [anchor()]), [`anchor ${A} E-01 [0]: added, found "${Q}"`]],
    ['MY4 an anchor removed', anchors([anchor()], []), [`anchor ${A} E-01 [0]: removed, was found "${Q}"`]],
    ['MY2a an anchor that became too short', anchors([anchor()], [anchor({ tooShort: true })]),
      [`anchor ${A} E-01 [0]: tooShort false -> true  "${Q}"`]],
    ['MY2a an anchor that stopped being too short', anchors([anchor({ tooShort: true })], [anchor()]),
      [`anchor ${A} E-01 [0]: tooShort true -> false  "${Q}"`]],
    ['MY2b an anchor\'s quote', anchors([anchor()], [anchor({ quote: 'The free plan allows 20 requests per minute' })]),
      [`anchor ${A} E-01 [0]: quote "${Q}" -> "The free plan allows 20 requests per minute"  "The free plan allows 20 requests per minute"`]],
    ['MY2c an anchor\'s capture', anchors([anchor()], [anchor({ capture: `${A}/research/raw/page-2.md` })]),
      [`anchor ${A} E-01 [0]: capture ${A}/research/raw/page.md -> ${A}/research/raw/page-2.md  "${Q}"`]],
    ['an anchor whose capture left the disk (null prints as none)', anchors([anchor()], [anchor({ found: null })]),
      [`anchor ${A} E-01 [0]: found true -> none  "${Q}"`]],
    ['an anchor field the baseline did not record (undefined prints as none)', anchors([anchor({ found: undefined })], [anchor()]),
      [`anchor ${A} E-01 [0]: found none -> true  "${Q}"`]],
    ['a quote of 70 characters whole and one of 71 clipped', anchors([], [anchor({ quote: Q70 }), anchor({ anchor: 1, quote: Q71 })]),
      [`anchor ${A} E-01 [0]: added, found "${Q70}"`, `anchor ${A} E-01 [1]: added, found "${'R'.repeat(67)}..."`]],
    ['MY6 a refresh added', refresh([], [pair()]), [`refresh ${A} E-01: added, superseded by E-02`]],
    ['MY7 a refresh removed', refresh([pair()], []), [`refresh ${A} E-01: removed, was superseded by E-02`]],
    ['MX4 the replacing row', refresh([pair()], [pair({ new: 'E-03' })]), [`refresh ${A} E-01: superseded by E-02 -> E-03`]],
    ['MX5 the citers', refresh([pair()], [pair({ citedBy: [] })]), [`refresh ${A} E-01: cited by U-1 -> none`]],
    ['the citers, from none', refresh([pair({ citedBy: [] })], [pair()]), [`refresh ${A} E-01: cited by none -> U-1`]],
    ['MX7 an anchor added to a refresh', refresh([pair({ anchors: [] })], [pair()]), [`refresh ${A} E-01 [0]: anchor added, foundInNew true "${Q}"`]],
    ['MY8 an anchor removed from a refresh', refresh([pair()], [pair({ anchors: [] })]), [`refresh ${A} E-01 [0]: anchor removed "${Q}"`]],
    ['MX1 tooShort', refresh([pair()], [pairAnchor({ tooShort: true })]), [`refresh ${A} E-01 [0]: tooShort false -> true  "${Q}"`]],
    ['a refresh whose new capture left the disk (null prints as none)', refresh([pair()], [pairAnchor({ foundInNew: null })]),
      [`refresh ${A} E-01 [0]: foundInNew true -> none  "${Q}"`]],
    // GA4-1 V1 and V2: the refresh table's other two places a null prints.
    ['an anchor added to a refresh whose new capture is not on disk (null prints as none)',
      refresh([pair({ anchors: [] })], [pairAnchor({ foundInNew: null })]),
      [`refresh ${A} E-01 [0]: anchor added, foundInNew none "${Q}"`]],
    ['a refresh whose new capture came back to the disk (null prints as none)', refresh([pairAnchor({ foundInNew: null })], [pair()]),
      [`refresh ${A} E-01 [0]: foundInNew none -> true  "${Q}"`]],
    ['a refresh anchor that stopped being too short', refresh([pairAnchor({ tooShort: true })], [pair()]),
      [`refresh ${A} E-01 [0]: tooShort true -> false  "${Q}"`]],
    ['a refresh anchor that moved in two fields', refresh([pair()], [pairAnchor({ tooShort: true, foundInNew: false })]),
      [`refresh ${A} E-01 [0]: tooShort false -> true; foundInNew true -> false  "${Q}"`]],
    ['the citers, one for another', refresh([pair()], [pair({ citedBy: ['U-2'] })]), [`refresh ${A} E-01: cited by U-1 -> U-2`]],
    ['the citers, one more', refresh([pair()], [pair({ citedBy: ['U-1', 'U-2'] })]), [`refresh ${A} E-01: cited by U-1 -> U-1,U-2`]],
    ['the replacing row, back to an earlier one', refresh([pair({ new: 'E-03' })], [pair()]), [`refresh ${A} E-01: superseded by E-03 -> E-02`]],
    ['an anchor added not found', anchors([], [anchor({ found: false, status: 'not-found' })]), [`anchor ${A} E-01 [0]: added, not-found "${Q}"`]],
    ['an anchor removed that was not found', anchors([anchor({ found: false, status: 'not-found' })], []),
      [`anchor ${A} E-01 [0]: removed, was not-found "${Q}"`]],
    ['an anchor added to a refresh, not found in the new capture', refresh([pair({ anchors: [] })], [pairAnchor({ foundInNew: false })]),
      [`refresh ${A} E-01 [0]: anchor added, foundInNew false "${Q}"`]],
    ['a corpus added that sorts first', corpus([verdict({ corpus: B })], [verdict(), verdict({ corpus: B, rows: 2 })]),
      [`corpus ${A}: added (not in the baseline)`, `corpus ${B}: rows 1 -> 2`]],
    ['two rows\' anchor 0 in one corpus, the one added sorting first', anchors([anchor({ row: 'E-02' })], [anchor(), anchor({ row: 'E-02', tooShort: true })]),
      [`anchor ${A} E-01 [0]: added, found "${Q}"`, `anchor ${A} E-02 [0]: tooShort false -> true  "${Q}"`]],
    ['two refreshes in one corpus, the one added sorting first',
      refresh([pair({ old: 'E-03', new: 'E-04' })], [pair(), pair({ old: 'E-03', new: 'E-04', anchors: [{ anchor: 0, quote: Q, tooShort: true, foundInNew: true }] })]),
      [`refresh ${A} E-01: added, superseded by E-02`, `refresh ${A} E-03 [0]: tooShort false -> true  "${Q}"`]],
    ['a long quote: an anchor removed', anchors([anchor({ quote: Q71 })], []), [`anchor ${A} E-01 [0]: removed, was found "${R67}"`]],
    ['a long quote: an anchor\'s quote changed', anchors([anchor({ quote: Q71 })], [anchor({ quote: S71 })]),
      [`anchor ${A} E-01 [0]: quote "${R67}" -> "${S67}"  "${S67}"`]],
    ['a long quote: an anchor that moved', anchors([anchor({ quote: Q71 })], [anchor({ quote: Q71, tooShort: true })]),
      [`anchor ${A} E-01 [0]: tooShort false -> true  "${R67}"`]],
    ['a long quote: an anchor added to a refresh', refresh([pair({ anchors: [] })], [pairAnchor({ quote: Q71 })]),
      [`refresh ${A} E-01 [0]: anchor added, foundInNew true "${R67}"`]],
    ['a long quote: an anchor removed from a refresh', refresh([pairAnchor({ quote: Q71 })], [pair({ anchors: [] })]),
      [`refresh ${A} E-01 [0]: anchor removed "${R67}"`]],
    ['a long quote: a refresh anchor that moved', refresh([pairAnchor({ quote: Q71 })], [pairAnchor({ quote: Q71, tooShort: true })]),
      [`refresh ${A} E-01 [0]: tooShort false -> true  "${R67}"`]],
    ['a refresh anchor that moved prints its quote now', refresh([pair()], [pairAnchor({ quote: S71, tooShort: true })]),
      [`refresh ${A} E-01 [0]: tooShort false -> true  "${S67}"`]],
  ];
  for (const [what, [base, now], lines] of cases) {
    assert.deepEqual(movement(base, base), [], `${what}: a baseline compared with itself must not move`);
    assert.deepEqual(movement(base, now), lines, `${what}: not printed as it moved, or printed though it is not compared`);
  }
});

// What a finding is about can live outside check, rule, severity and row (r2 review, BR-1, and
// its fix review, P1): `cites-gone-page` names the gone page in `cited` and its HTTP `status`, a
// moved citation the move in `asked` and `landed`, `quote-survived-refresh` the capture it rests
// on in `capture`, `transport-not-metered` the transport in `transport` (its only difference
// between "no credential" and "not the metered CLI"), `body-unmodified` what happened to the
// capture in `kind`. Until 2026-10-27 the script recorded and compared none of them, so U-1's gone
// page changing from E-01 to E-02 printed nothing. Each case passes a finding as a check emits it,
// prose and line included, through the record step and the compare, and changes one field.
test('movement.mjs prints a finding whose gone page, HTTP status, asked or landed address, surviving capture, transport or provenance kind changed', async () => {
  const { movement, recordFinding } = await import(pathToFileURL(path.join(path.resolve(KIT_ROOT, '..'),
    'docs', 'measurements', '2026-10-refresh-baseline', 'movement.mjs')).href);
  const A = 'docs/decisions/a';
  const emitted = (f) => recordFinding({ detail: 'retrieved 3 days ago', line: 7, ...f });
  const verdict = (f) => ({ corpus: A, rows: 2, quotedRows: 0, anchors: 0, unreadableMarkers: 0, comparablePass: false, findings: [emitted(f)] });
  const gone = { check: 'evidence-supersession', rule: 'cites-gone-page', severity: 'fail', row: 'U-1', cited: 'E-01', status: 404 };
  const moved = { check: 'evidence-supersession', rule: 'cites-superseded-row', severity: 'fail', row: 'U-1', superseded: 'E-01', by: 'E-02',
    asked: 'https://example.invalid/docs/limits', landed: 'https://example.invalid/docs/rate-limits' };
  const survived = { check: 'evidence-supersession', rule: 'quote-survived-refresh', severity: 'pass', row: 'U-1', superseded: 'E-01', by: 'E-02',
    capture: 'research/raw/limits-2.md' };
  // A moved reopen with no row naming the landed capture carries no `by` (checks.mjs movedCitation).
  const movedUnrecorded = { ...moved };
  delete movedUnrecorded.by;
  const notMetered = { check: 'transport-provenance', rule: 'transport-not-metered', severity: 'warn', row: 'E-02', transport: 'firecrawl-cli-anonymous' };
  const bodyEdited = { check: 'provenance', rule: 'body-unmodified', severity: 'fail', file: 'research/raw/limits.md', kind: 'modified' };
  const cases = [
    ['cited', gone, { cited: 'E-02' }, [
      `corpus ${A}: finding - fail evidence-supersession/cites-gone-page U-1 cited E-01 (HTTP 404)`,
      `corpus ${A}: finding + fail evidence-supersession/cites-gone-page U-1 cited E-02 (HTTP 404)`]],
    ['status', gone, { status: 410 }, [
      `corpus ${A}: finding - fail evidence-supersession/cites-gone-page U-1 cited E-01 (HTTP 404)`,
      `corpus ${A}: finding + fail evidence-supersession/cites-gone-page U-1 cited E-01 (HTTP 410)`]],
    ['asked', moved, { asked: 'https://example.invalid/docs/quotas' }, [
      `corpus ${A}: finding - fail evidence-supersession/cites-superseded-row U-1 (superseded E-01 by E-02) asked https://example.invalid/docs/limits landed https://example.invalid/docs/rate-limits`,
      `corpus ${A}: finding + fail evidence-supersession/cites-superseded-row U-1 (superseded E-01 by E-02) asked https://example.invalid/docs/quotas landed https://example.invalid/docs/rate-limits`]],
    ['landed', moved, { landed: 'https://example.invalid/docs/quotas' }, [
      `corpus ${A}: finding + fail evidence-supersession/cites-superseded-row U-1 (superseded E-01 by E-02) asked https://example.invalid/docs/limits landed https://example.invalid/docs/quotas`,
      `corpus ${A}: finding - fail evidence-supersession/cites-superseded-row U-1 (superseded E-01 by E-02) asked https://example.invalid/docs/limits landed https://example.invalid/docs/rate-limits`]],
    ['capture', survived, { capture: 'research/raw/limits-3.md' }, [
      `corpus ${A}: finding - pass evidence-supersession/quote-survived-refresh U-1 (superseded E-01 by E-02) capture research/raw/limits-2.md`,
      `corpus ${A}: finding + pass evidence-supersession/quote-survived-refresh U-1 (superseded E-01 by E-02) capture research/raw/limits-3.md`]],
    ['asked, with no landed row (no "by undefined")', movedUnrecorded, { asked: 'https://example.invalid/docs/quotas' }, [
      `corpus ${A}: finding - fail evidence-supersession/cites-superseded-row U-1 (superseded E-01) asked https://example.invalid/docs/limits landed https://example.invalid/docs/rate-limits`,
      `corpus ${A}: finding + fail evidence-supersession/cites-superseded-row U-1 (superseded E-01) asked https://example.invalid/docs/quotas landed https://example.invalid/docs/rate-limits`]],
    ['transport', notMetered, { transport: 'http-keyless' }, [
      `corpus ${A}: finding - warn transport-provenance/transport-not-metered E-02 transport firecrawl-cli-anonymous`,
      `corpus ${A}: finding + warn transport-provenance/transport-not-metered E-02 transport http-keyless`]],
    ['kind', bodyEdited, { kind: 'line-endings' }, [
      `corpus ${A}: finding + fail provenance/body-unmodified research/raw/limits.md kind line-endings`,
      `corpus ${A}: finding - fail provenance/body-unmodified research/raw/limits.md kind modified`]],
  ];
  for (const [what, f, change, lines] of cases) {
    const base = { verdicts: [verdict(f)], anchors: [], superseded: [] };
    const now = { verdicts: [verdict({ ...f, ...change })], anchors: [], superseded: [] };
    assert.deepEqual(movement(base, base), [], `${what}: a baseline compared with itself must not move`);
    assert.deepEqual(movement(base, now), lines, `${what}: a finding whose ${what} changed is not printed as it moved`);
  }
});

// The class behind BR-1 (r2 fix review, P1): the script kept a list of the fields to record, so
// each field a check added after the list was written was dropped without a word - seven of them
// by 40205f1. Now a field is recorded unless the script names it as not what a finding is about:
// its prose (`detail`) and its `line`. The finding below carries every field a check in
// checks.mjs puts on a finding at 40205f1, `promoted` (preflight.mjs, absent from a measurement
// because the policy is pinned) and one field no check emits yet. Going back to a list of fields
// to keep in `recordFinding`, or naming one more field as not identifying, turns this red. No test
// runs `measureOne`, so a list put back there instead stays green here.
test('movement.mjs records and compares every field a finding carries except its prose and line, including one no check emits yet', async () => {
  const { movement, recordFinding } = await import(pathToFileURL(path.join(path.resolve(KIT_ROOT, '..'),
    'docs', 'measurements', '2026-10-refresh-baseline', 'movement.mjs')).href);
  const identifying = {
    check: 'transport-provenance', rule: 'transport-not-metered', severity: 'warn', row: 'E-02', file: 'research/raw/limits.md',
    superseded: 'E-01', by: 'E-03', cited: 'E-04', status: 410, asked: 'https://example.invalid/docs/limits',
    landed: 'https://example.invalid/docs/rate-limits', capture: 'research/raw/limits-2.md', transport: 'http-keyless',
    kind: 'line-endings', notYetEmitted: 'first', promoted: 'strict',
  };
  const emitted = { detail: 'E-02 was retrieved 3 days ago', line: 6, ...identifying };
  const recorded = recordFinding(emitted);
  assert.deepEqual(recorded, identifying, 'the record keeps every field but detail and line');
  // The written order: the fields the script knows first, in the order they were added, then any
  // other by name - so a baseline written before a field existed keeps its bytes.
  assert.deepEqual(Object.keys(recorded), ['check', 'rule', 'severity', 'row', 'file', 'superseded', 'by', 'cited', 'status',
    'asked', 'landed', 'capture', 'transport', 'kind', 'notYetEmitted', 'promoted']);

  const A = 'docs/decisions/a';
  const at = (f) => ({ verdicts: [{ corpus: A, rows: 2, quotedRows: 0, anchors: 0, unreadableMarkers: 0, comparablePass: false, findings: [recordFinding(f)] }],
    anchors: [], superseded: [] });
  const base = at(emitted);
  assert.deepEqual(movement(base, base), [], 'a baseline compared with itself must not move');
  assert.deepEqual(movement(base, at({ ...emitted, detail: 'E-02 was retrieved 4 days ago', line: 9 })), [],
    'a finding whose prose and line moved, and nothing else, did not move');
  for (const field of Object.keys(identifying)) {
    const changed = typeof identifying[field] === 'number' ? identifying[field] + 1 : `${identifying[field]}-changed`;
    const lines = movement(base, at({ ...emitted, [field]: changed }));
    assert.equal(lines.length, 2, `${field}: a finding whose ${field} changed is not printed as it moved: ${JSON.stringify(lines)}`);
    assert.notEqual(lines[0].replace(/finding [-+]/, ''), lines[1].replace(/finding [-+]/, ''),
      `${field}: the - and + lines read as the same finding: ${JSON.stringify(lines)}`);
  }
});
