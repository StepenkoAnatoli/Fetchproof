// The corpus has one owner (ADR-0003), and the format's joins live with it (ADR-0015).

import { spawnSync } from 'node:child_process';
import { test, describe, assert, makePassingProject, makeProject, corrupt, fs, path, KIT_ROOT, requireSymlink, requireCapability, equalWork, withinCost, tempDir } from './harness.mjs';
import { PATHS, HEADERS, resolve, writeText, readText, sha256File, isRegularFile, urlKey } from '../lib/core.mjs';
import {
  readCorpus, readCaptures, readLedger, parseTable, parseCapture, splitRow, escapeCell, tableRow,
  repairRowArity, captureEntry, rememberCapture, cacheDecision, traceOf, captureOf,
  claimOf, sectionOf, appendRow, upsertRow, nextId, citedIds, stripReviewNotes, requestedUrl, assertTablesWritable, tableHidden,
  hiddenLines,
} from '../lib/corpus.mjs';
import * as corpusLib from '../lib/corpus.mjs';
import { runPreflight } from '../lib/preflight.mjs';
import { command as keylessCommand } from '../lib/http-transport.mjs';
import { command as firecrawlCommand } from '../lib/firecrawl.mjs';
import { command as browserCommand } from '../lib/browser-transport.mjs';
import { isWebUrl } from '../lib/research-run.mjs';
import { collectOne } from '../lib/collect.mjs';
import { verifyLedger } from '../lib/provenance.mjs';

describe('corpus');

test('a leading ledger byte-order mark preserves entries without rewriting the file', () => {
  const dir = makePassingProject();
  const file = resolve(dir, PATHS.ledger);
  const before = readLedger(dir);
  const saved = `\uFEFF${fs.readFileSync(file, 'utf8')}`;
  fs.writeFileSync(file, saved);
  const after = readLedger(dir);
  assert.deepEqual(after.entries, before.entries);
  assert.deepEqual(after.problems, []);
  assert.equal(fs.readFileSync(file, 'utf8'), saved, 'reading must not edit the ledger');
});

test('splitRow honours escaped pipes; escapeCell round-trips through them', () => {
  assert.deepEqual(splitRow('| a | b\\|c | d |'), ['a', 'b|c', 'd']);
  assert.equal(escapeCell('b|c'), 'b\\|c');
  assert.deepEqual(splitRow(tableRow(['a', 'b|c', 'd'])), ['a', 'b|c', 'd']);
  assert.equal(escapeCell('two\nlines'), 'two lines', 'a cell is one line by construction');
});

test('repairRowArity pads a short row and folds a long one into its last cell', () => {
  assert.deepEqual(repairRowArity(['a'], 3), { cells: ['a', '', ''], repaired: true });
  assert.deepEqual(repairRowArity(['a', 'b', 'c', 'd'], 3), { cells: ['a', 'b', 'c | d'], repaired: true });
  assert.deepEqual(repairRowArity(['a', 'b', 'c'], 3), { cells: ['a', 'b', 'c'], repaired: false });
});

test('parseTable finds the table by its first header cell and reports arity problems', () => {
  const text = `# Heading\n\nprose\n\n${tableRow(HEADERS.evidence)}\n|---|---|---|---|---|---|\n| E-01 | 2026-01-01 | P | https://x.invalid | a claim | research/raw/a.md |\n| E-02 | short |\n`;
  const table = parseTable(text, HEADERS.evidence);
  assert.equal(table.rows.length, 2);
  assert.equal(table.rows[0].URL, 'https://x.invalid');
  assert.equal(table.problems.length, 1);
  assert.equal(table.problems[0].kind, 'table-arity');
});

// Found 2026-09-27: a Finding quoting code with an unescaped | (`a || b`) split its row. The
// extra cells were folded into the LAST column, Raw, so the capture path became half a sentence
// and preflight reported "no cached page behind it" - the real cause was a warning further down.
test('a long evidence row folds its extra cells into Finding, and says why the row split', () => {
  const text = `${tableRow(HEADERS.evidence)}\n|---|---|---|---|---|---|\n| E-01 | 2026-01-01 | P | https://x.invalid | runs \`a || b\` first | research/raw/a.md |\n`;
  const table = parseTable(text, HEADERS.evidence);
  assert.equal(table.rows[0].Raw, 'research/raw/a.md', 'the capture path was corrupted');
  assert.match(table.rows[0].Finding, /runs `a \| {2}\| b` first|runs `a \|\s*\|\s*b` first/);
  assert.match(table.problems[0].detail, /a \| inside a cell.*\\\|/, table.problems[0].detail);
});

// The same day, in DISCOVERY: an unknown reading "Node 22 | 24" moved its prose into Status, and
// preflight reported 'U-1 has status "THE MATRIX MUST DROP..."'. Every table folds a long row into
// its prose column, so the structured columns to its right stay where they are.
test('a long row in any table keeps its structured columns in place', () => {
  const unknowns = parseTable(`${tableRow(HEADERS.unknowns)}\n|---|---|---|---|---|\n| U-1 | Node 22 | 24 end dates | the matrix drops them | CLOSED | E-01 |\n`, HEADERS.unknowns);
  assert.equal(unknowns.rows[0].Status, 'CLOSED');
  assert.equal(unknowns.rows[0].Evidence, 'E-01');
  const map = parseTable(`${tableRow(HEADERS.subtopics)}\n|---|---|---|---|---|\n| D-1 | Access | public | or not | COVERED | U-1 |\n`, HEADERS.subtopics);
  assert.equal(map.rows[0].Status, 'COVERED');
  assert.equal(map.rows[0]['Covered by'], 'U-1');
  const sources = parseTable(`${tableRow(HEADERS.sources)}\n|---|---|---|---|---|\n| https://x.invalid | P | A | B title | 2026-01-01 | U-1 |\n`, HEADERS.sources);
  assert.equal(sources.rows[0].Retrieved, '2026-01-01');
  assert.equal(sources.rows[0]['Used for'], 'U-1');
});

// Independent audit 2026-11-04, FP-038 (B-9): the contract's and the map's prose column stands left
// of Status, so a | in DISCOVERY's Evidence folded an Evidence fragment into Status, and
// discovery-contract failed naming it as the status; a | in the map's Covered by did the same to a
// DISMISSED row. An over-wide row now folds where its Status still reads; a | in Unknown still
// folds into Unknown (the test above), and is refused where GitHub shows another Status (the test
// below), and a row whose Status reads under no fold keeps the prose column (ADR-0244).
test('an over-wide row folds where its Status still reads: a | in Evidence or Covered by keeps the Status, and the arity warning names the column', () => {
  const unknowns = (row) => parseTable(`${tableRow(HEADERS.unknowns)}\n|---|---|---|---|---|\n${row}\n`, HEADERS.unknowns);
  const inEvidence = unknowns('| U-1 | q | why | CLOSED | E-19 (pricing page | the free tier) |');
  assert.deepEqual([inEvidence.rows[0].Unknown, inEvidence.rows[0].Status, inEvidence.rows[0].Evidence], ['q', 'CLOSED', 'E-19 (pricing page | the free tier)']);
  assert.match(inEvidence.problems[0].detail, /read as part of Evidence\)$/, inEvidence.problems[0].detail);
  // An empty cell is an extra cell too, at the end or after Status; a blank Status is taken only when
  // no fold reads a status word.
  assert.equal(unknowns('| U-1 | q | why | KNOWN-UNKNOWN | verify on day one | |').rows[0].Status, 'KNOWN-UNKNOWN');
  const doubled = unknowns('| U-1 | q | why | CLOSED | | E-01 |').rows[0];
  assert.deepEqual([doubled.Status, citedIds(doubled.Evidence)], ['CLOSED', ['E-01']]);
  // No fold makes DONE a status word: the prose column, as before - and GitHub shows DONE there, so
  // the row is refused (the test below).
  const unread = unknowns('| U-1 | q | why | DONE | E-19 (pricing page | the free tier) |');
  assert.deepEqual([unread.rows[0].Status, unread.rows[0].Unknown], ['E-19 (pricing page', 'q | why']);
  assert.deepEqual(unread.problems.map((p) => p.kind), ['table-split']);
  const map = (row) => parseTable(`${tableRow(HEADERS.subtopics)}\n|---|---|---|---|---|\n${row}\n`, HEADERS.subtopics).rows[0];
  const dismissed = map('| D-4 | ToS | ends the design | DISMISSED | public docs | no redistribution |');
  assert.deepEqual([dismissed.Status, dismissed['Covered by'], dismissed['Why it matters']], ['DISMISSED', 'public docs | no redistribution', 'ends the design']);
  // A blank Status reads as written: subtopic-coverage names the row unstatused, not "public docs".
  assert.equal(map('| D-4 | ToS | ends the design |  | public docs | no redistribution |').Status, '');
});

// The reader gate's first batch of random pages (ADR-0239; rendered 2026-11-09): GitHub shows a row's
// first cells, as many as its header has, and drops the rest, in both modes of its Markdown API, while
// the reader folded the extra cells into a column left of Status and judged the Status one cell on -
// six pages were judged OPEN where GitHub shows a fragment of the row as the Status. A row whose fold
// reads its ID or Status otherwise than GitHub shows it is refused, as a table-split naming both and
// the remedy; one GitHub shows with the ID and Status the fold reads keeps its arity warning, and a |
// in a Finding keeps its Raw cell (ADR-0244).
test('a row with more cells than its header is refused where GitHub shows its ID or Status otherwise than the kit reads it, and judged where both read alike', () => {
  const text = (header, row) => `${tableRow(header)}\n|${header.map(() => '---').join('|')}|\n${row}\n`;
  const unknowns = (row) => parseTable(text(HEADERS.unknowns, row), HEADERS.unknowns);
  // The batch's smallest shapes: a bare | in Why, one in a code span (GitHub splits a row there too),
  // and two empty cells after Status.
  const bare = unknowns('| U-01 | a | b | w | OPEN |  |');
  assert.equal(bare.rows[0].Status, 'OPEN');
  assert.deepEqual(bare.problems.map((p) => [p.kind, p.line]), [['table-split', 3]]);
  assert.match(bare.problems[0].detail, /^row `U-01` has 6 cells and its header 5: .*, so its Status is `w` on GitHub and `OPEN` as the kit reads it - write the \| as \\\|$/, bare.problems[0].detail);
  const code = unknowns('| U-01 | a `|` b | w | OPEN |  |');
  assert.deepEqual(code.problems.map((p) => p.kind), ['table-split']);
  assert.match(code.problems[0].detail, /its Status is `w` on GitHub and `OPEN` as the kit reads it/, code.problems[0].detail);
  const trailing = unknowns('| U-01 | q | w | OPEN |  |  |');
  assert.deepEqual([trailing.rows[0].Status, trailing.problems.map((p) => p.kind)], ['OPEN', ['table-arity']]);
  assert.match(trailing.problems[0].detail, /GitHub shows only the first 5; write it as \\\|/, trailing.problems[0].detail);
  // 2026-09-27's case: a | in Unknown keeps the cells as written, and GitHub shows a fragment of the
  // Why cell as the Status; the same in the map, and an ID a prose column left of it moves.
  const inUnknown = unknowns('| U-1 | Node 22 | 24 end dates | the matrix drops them | CLOSED | E-01 |');
  assert.deepEqual([inUnknown.rows[0].Unknown, inUnknown.rows[0].Status, inUnknown.rows[0].Evidence], ['Node 22 | 24 end dates', 'CLOSED', 'E-01']);
  assert.match(inUnknown.problems[0].detail, /its Status is `the matrix drops them` on GitHub and `CLOSED` as the kit reads it/, inUnknown.problems[0].detail);
  const map = parseTable(text(HEADERS.subtopics, '| D-1 | Access | public | or not | COVERED | U-1 |'), HEADERS.subtopics);
  assert.deepEqual([map.rows[0].Status, map.problems.map((p) => p.kind)], ['COVERED', ['table-split']]);
  // So too where GitHub shows the contract's Evidence, or the map's Covered by, without what a check takes from it: a word at
  // all, the ids it cites, a reviewer's note. `| CLOSED | | E-01 |` passed, cited, over a cell GitHub shows empty (Fable's
  // review, 2026-12-24, F-103).
  for (const [row, shown] of [['| CLOSED | | E-01 |', 'empty on GitHub and ` | E-01`'], ['| CLOSED | E-01 | E-02 |', '`E-01` on GitHub and `E-01 | E-02`'],
    // An id struck through is none that a check takes (the phase-2 review of the reader, 2026-12-26, F18).
    ['| CLOSED | ~~E-01 | old~~ |', '`~~E-01` on GitHub and `~~E-01 | old~~`'],
    ['| CLOSED | E-01 | [single-witness: x] |', '`E-01` on GitHub and `E-01 | [single-witness: x]`']]) {
    const [problem, ...rest] = unknowns(`| U-1 | q | why ${row}`).problems;
    assert.deepEqual([problem.kind, rest], ['table-split', []], row);
    assert.ok(problem.detail.endsWith(`, so its Evidence is ${shown} as the kit reads it - write the | as \\|, or remove it if it is one too many`), problem.detail);
  }
  const covered = parseTable(text(HEADERS.subtopics, '| D-1 | Access | why | COVERED | U-1 | U-2 |'), HEADERS.subtopics);
  assert.match(covered.problems[0]?.detail ?? '', /its Covered by is `U-1` on GitHub and `U-1 \| U-2` as the kit reads it/, JSON.stringify(covered.problems));
  assert.deepEqual(unknowns('| U-1 | q | why | CLOSED | E-19 (pricing page | the free tier) |').problems.map((p) => p.kind), ['table-arity']);
  const moved = parseTable(text(['Unknown', 'ID', 'Why it blocks the build', 'Status', 'Evidence'], '| q | a | U-1 | why | CLOSED | E-01 |'), HEADERS.unknowns);
  assert.match(moved.problems[0]?.detail ?? '', /its ID is `a` on GitHub and `U-1` as the kit reads it/, JSON.stringify(moved.problems));
  // The evidence table has no Status and its ID stands left of Finding: the fold keeps Raw, as since 2026-09-27.
  const evidence = parseTable(text(HEADERS.evidence, '| E-01 | 2026-01-01 | P | https://x.invalid | a | b | research/raw/a.md |'), HEADERS.evidence);
  assert.deepEqual([evidence.rows[0].Raw, evidence.problems.map((p) => p.kind)], ['research/raw/a.md', ['table-arity']]);
  // The writers refuse the table, naming the row and the remedy.
  const hidden = tableHidden(text(HEADERS.unknowns, '| U-01 | a | b | w | OPEN |  |'), HEADERS.unknowns);
  assert.deepEqual([hidden?.kind, hidden?.unshown, hidden?.line], ['split', 'Status', 3]);
  const dir = makeProject();
  writeText(resolve(dir, PATHS.discovery), `# Discovery\n\n## Unknowns\n\n${text(HEADERS.unknowns, '| U-01 | a | b | w | OPEN |  |')}`);
  assert.throws(() => appendRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-02', 'q', 'w', 'OPEN', '']),
    (err) => err.code === 'TABLE_HIDDEN' && /holds a row GitHub shows otherwise than the kit reads it - at line 7, row `U-01`.*write the \| as \\\|\. Fix that line/.test(err.message));
});

// Found 2026-09-27: a Raw cell written with Windows separators (research\\raw\\x.md) was
// normalised by splitting on path.sep - which is \\ only on Windows. The same corpus passed there
// and failed on a Linux builder with "no cached page behind it". A capture path never holds a
// literal backslash, so every platform reads one as a separator.
test('a Raw cell with backslashes reads the same on every platform', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.evidence, (text) => text.replace(/research\/raw\/([^ |]+)/, (m, name) => `research\\raw\\${name}`));
  assert.match(readText(resolve(dir, PATHS.evidence)), /research\\raw\\/, 'the fixture did not write a backslash path');
  const corpus = readCorpus(dir);
  assert.match(corpus.evidence[0].raw, /^research\/raw\/[^\\]+$/, corpus.evidence[0].raw);
  assert.equal(corpus.problems.some((p) => p.kind === 'raw-dangling'), false, 'the capture was reported missing');
});

test('parseTable stops at the end of the table, not the end of the file', () => {
  const text = `${tableRow(HEADERS.sources)}\n|---|---|---|---|---|\n| https://x.invalid | P | T | 2026-01-01 | U-1 |\n\n## Another section\n\n| not | a | row |\n`;
  assert.equal(parseTable(text, HEADERS.sources).rows.length, 1);
});

test('parseCapture splits front-matter from the body', () => {
  const { front, body } = parseCapture('---\nurl: https://x.invalid\nretrieved: 2026-01-01\ncompleteness: partial\nomitted: chunk 0 of 3\n---\n\n# Page\n');
  assert.equal(front.url, 'https://x.invalid');
  assert.equal(front.completeness, 'partial');
  assert.equal(front.omitted, 'chunk 0 of 3');
  assert.match(body, /# Page/);
});

test('the capture index is keyed by URL, newest retrieval winning', () => {
  const dir = makeProject();
  writeText(resolve(dir, `${PATHS.raw}/2026-01-01-a-x-1.md`), '---\nurl: https://x.invalid/p\nretrieved: 2026-01-01\n---\n\nold\n');
  writeText(resolve(dir, `${PATHS.raw}/2026-06-01-a-x-2.md`), '---\nurl: https://x.invalid/p\nretrieved: 2026-06-01\n---\n\nnew\n');
  const captures = readCaptures(dir);
  assert.equal(captures.entries.length, 2);
  assert.equal(captures.byUrl.get('https://x.invalid/p').retrieved, '2026-06-01');
});


test('readCaptures can skip the files a caller already holds, and can leave sketching to the gate', () => {
  const dir = makePassingProject();
  const all = readCaptures(dir);
  assert.ok(all.entries.length >= 1, 'the fixture holds a capture');
  assert.equal(all.sketches.size, all.entries.length, 'by default every capture is sketched');
  const known = new Set(all.entries.map((e) => e.file));
  const nothingNew = readCaptures(dir, { known });
  assert.deepEqual(nothingNew.entries, [], 'a file the caller holds is not read again');
  assert.equal(nothingNew.sketches.size, 0);
  const unsketched = readCaptures(dir, { sketches: false });
  assert.equal(unsketched.entries.length, all.entries.length, 'everything is still indexed');
  assert.equal(unsketched.sketches.size, 0, 'nothing was sketched');
  assert.ok(unsketched.byFile.has(all.entries[0].file));
});
test('the capture index also answers to the URL a redirected fetch was asked for', () => {
  const dir = makeProject();
  // Landed on the new path; the command line keeps the URL the plan named.
  writeText(resolve(dir, `${PATHS.raw}/2026-01-01-a-x-1.md`), '---\nurl: https://x.invalid/new\nretrieved: 2026-01-01\ncommand: http-keyless scrape https://x.invalid/old\n---\n\nmoved\n');
  // A capture of the asked-for URL itself outranks an alias, whatever their dates.
  writeText(resolve(dir, `${PATHS.raw}/2026-02-01-a-x-2.md`), '---\nurl: https://x.invalid/direct\nretrieved: 2026-02-01\ncommand: http-keyless scrape https://x.invalid/direct\n---\n\ndirect\n');
  writeText(resolve(dir, `${PATHS.raw}/2026-03-01-a-x-3.md`), '---\nurl: https://x.invalid/elsewhere\nretrieved: 2026-03-01\ncommand: browser https://x.invalid/direct\n---\n\nalias\n');
  const captures = readCaptures(dir);
  assert.equal(captures.byUrl.get('https://x.invalid/old')?.url, 'https://x.invalid/new', 'the asked-for URL finds the landed capture');
  assert.equal(captures.byUrl.get('https://x.invalid/direct')?.url, 'https://x.invalid/direct', 'a direct capture outranks an alias');
  assert.equal(captures.entries.length, 3, 'an alias adds no entry');
  const remembered = captureEntry({ file: 'research/raw/n.md', url: 'https://x.invalid/landed', retrieved: '2026-04-01',
    command: 'firecrawl scrape https://x.invalid/asked --only-main-content --json' });
  rememberCapture(captures, remembered);
  assert.equal(captures.byUrl.get('https://x.invalid/asked'), remembered, 'a mid-run capture is remembered under both');
});

// The same alias for a plan URL holding whitespace, whose command the transport JSON-quotes: read as
// no URL, it got no alias, so the plan's next run missed the cache and fetched the page again, every
// run (PR #440 review r5, BR5-1 fix review NIT-2). The command lines here are the keyless command().
test('a redirected plan URL holding whitespace is a cache hit under its own spelling, on disk and mid-run (BR5-1)', () => {
  const dir = makeProject();
  const now = new Date('2026-01-02T10:00:00Z');
  const asked = ['https://x.invalid/old a', ' https://x.invalid/lead'];
  asked.forEach((url, i) => writeText(resolve(dir, `${PATHS.raw}/2026-01-01-a-x-${i}.md`),
    `---\nurl: https://x.invalid/new-${i}\nretrieved: 2026-01-01\ncommand: ${keylessCommand(['scrape', url])}\n---\n\nmoved\n`));
  const captures = readCaptures(dir);
  const hits = (index, url) => [url, cacheDecision(index, url, { now }).hit, cacheDecision(index, url, { now }).entry?.url ?? null];
  assert.deepEqual([...asked, 'https://x.invalid/old%20a'].map((url) => hits(captures, url)), [
    ['https://x.invalid/old a', true, 'https://x.invalid/new-0'],
    [' https://x.invalid/lead', true, 'https://x.invalid/new-1'],
    ['https://x.invalid/old%20a', true, 'https://x.invalid/new-0'],
  ]);
  const midRun = { entries: [], byUrl: new Map(), byKey: new Map(), byFile: new Map() };
  rememberCapture(midRun, captureEntry({ file: 'research/raw/m.md', url: 'https://x.invalid/landed', retrieved: '2026-01-01',
    command: keylessCommand(['scrape', 'https://x.invalid/mid run']) }));
  assert.deepEqual(hits(midRun, 'https://x.invalid/mid run'), ['https://x.invalid/mid run', true, 'https://x.invalid/landed']);
});

test('requestedUrl reads the asked-for URL out of each transport\'s command line', () => {
  assert.equal(requestedUrl('http-keyless scrape https://x.invalid/a'), 'https://x.invalid/a');
  assert.equal(requestedUrl('firecrawl scrape https://x.invalid/b --only-main-content --json'), 'https://x.invalid/b');
  assert.equal(requestedUrl('firecrawl scrape https://x.invalid/c --only-main-content --json # transport: firecrawl-cli 1.2.3'), 'https://x.invalid/c');
  assert.equal(requestedUrl('browser https://x.invalid/d'), 'https://x.invalid/d');
  assert.equal(requestedUrl('agent page fetch'), '', 'a command naming no URL aliases nothing');
  assert.equal(requestedUrl(''), '');
  assert.equal(requestedUrl(undefined), '');
});

// A URL holding whitespace is JSON-quoted by every transport's `command()`, and the split on
// whitespace came before the unquote, so it was read as naming no URL and the gate read the fetch
// as asking for where it landed (PR #440 review r5, BR5-1). Each command here is the transport's own.
test('requestedUrl reads a URL holding whitespace back out of each transport\'s own command line (BR5-1)', () => {
  const spaced = 'https://x.invalid/a b';
  assert.equal(requestedUrl(keylessCommand(['scrape', spaced])), spaced, keylessCommand(['scrape', spaced]));
  const fc = firecrawlCommand(['scrape', spaced, '--only-main-content', '--max-age', '0', '--format', 'markdown,rawHtml', '--json']);
  assert.equal(requestedUrl(fc), spaced, fc);
  assert.equal(requestedUrl(`${fc} # transport: firecrawl-cli 1.2.3`), spaced, 'the transport suffix still reads the URL before it');
  assert.equal(requestedUrl(browserCommand([spaced])), spaced, browserCommand([spaced]));
  // JSON escapes inside the quoted argument are read back as the characters command() wrote.
  for (const url of ['https://x.invalid/a "b"', 'https://x.invalid/a\tb', 'https://x.invalid/a\\ b']) {
    const cmd = keylessCommand(['scrape', url]);
    assert.equal(requestedUrl(cmd), url, cmd);
  }
});

// The plan check (`planProblems`: `new URL` parses it as http or https) accepts a URL with leading
// whitespace or a leading C0 control, because the URL parser strips them, and the collector hands
// it to the transport verbatim. Read back by a scheme test on the raw string, such a URL was still
// no URL, and BR5-1's false green stayed open for it (PR #440 review r5, fix review S2-1). The
// oracle is `isWebUrl`, the vendor-URL check, which agrees with the plan check's scheme test on
// every spelling below: what it accepts, the command line reads back verbatim; what it refuses by
// scheme, it does not. (A URL with credentials is read back too; the plan check refuses it first.)
test('requestedUrl reads back, verbatim, every spelling the plan check accepts, and none whose scheme it refuses (BR5-1, fix review S2-1)', () => {
  const spellings = [' https://x.invalid/a', '\thttps://x.invalid/a', '\u0001https://x.invalid/a', '\n https://x.invalid/a',
    'https://x.invalid/a ', 'https://x.invalid/a b', 'https:x.invalid/a', 'HTTPS://x.invalid/a',
    '\u00a0https://x.invalid/a', 'ftp://x.invalid/a', 'x.invalid/a', 'ht\ttps://x.invalid/a', '\u0000\u001f https://x.invalid/a',
    'httpx://x.invalid/a'];
  const got = [];
  const want = [];
  for (const url of spellings) {
    const expected = isWebUrl(url) ? url : '';
    const cmds = [keylessCommand(['scrape', url]), firecrawlCommand(['scrape', url, '--only-main-content', '--json']), browserCommand([url])];
    for (const cmd of cmds) { got.push([cmd, requestedUrl(cmd)]); want.push([cmd, expected]); }
  }
  assert.deepEqual(got, want);
  assert.ok(isWebUrl(' https://x.invalid/a') && isWebUrl('\u0001https://x.invalid/a') && !isWebUrl('ftp://x.invalid/a'),
    'the plan check no longer reads these as it did, so the table above proves nothing');
});

// A quoted token command() could not have written - unterminated, or an escape JSON does not have -
// is not read as a URL, whole or in part: requestedUrl never throws, skips that token and reads on.
// '' (no URL) is the old reading of such a command; the ledger entry's hash covers its `cmd`, so
// such a command only reaches the gate in a ledger whose chain already fails.
test('requestedUrl skips a malformed quoted token and never throws (BR5-1)', () => {
  assert.equal(requestedUrl('http-keyless scrape "https://x.invalid/a b'), '', 'an unterminated quote is no URL, not its first word');
  assert.equal(requestedUrl('http-keyless scrape "https://x.invalid/a \\q b"'), '', 'a bad JSON escape is no URL');
  assert.equal(requestedUrl('http-keyless scrape "https://x.invalid/a \\q b" https://x.invalid/next'), 'https://x.invalid/next',
    'the token after a malformed one is still read');
});

test('dotfiles under research/raw are the kit\'s logs, not captures', () => {
  const dir = makePassingProject();
  assert.equal(readCaptures(dir).entries.some((e) => e.file.includes('.fetches')), false);
});

test('captureEntry is the ONE constructor: the reader and the collector agree field for field', () => {
  const dir = makePassingProject();
  const fromDisk = readCaptures(dir).entries[0];
  const rebuilt = captureEntry({ ...fromDisk });
  assert.deepEqual(Object.keys(rebuilt).sort(), Object.keys(fromDisk).sort());
  assert.deepEqual(rebuilt, fromDisk);
});

test('rememberCapture puts a mid-run capture into every index the reader builds', () => {
  const dir = makePassingProject();
  const captures = readCaptures(dir);
  const entry = captureEntry({ file: 'research/raw/new.md', url: 'https://x.invalid/new', retrieved: '2026-09-17' });
  rememberCapture(captures, entry);
  assert.equal(captures.byUrl.get('https://x.invalid/new'), entry);
  assert.equal(captures.byFile.get('research/raw/new.md'), entry);
});

test('cacheDecision: fresh hits, stale misses, force always misses, undated never hits', () => {
  const captures = { byUrl: new Map([['u', captureEntry({ file: 'f', url: 'u', retrieved: '2026-09-01' })]]) };
  const now = new Date('2026-09-17T00:00:00Z');
  assert.equal(cacheDecision(captures, 'u', { refreshDays: 30, now }).hit, true);
  assert.equal(cacheDecision(captures, 'u', { refreshDays: 5, now }).reason, 'stale');
  assert.equal(cacheDecision(captures, 'u', { refreshDays: 30, force: true, now }).reason, 'forced');
  assert.equal(cacheDecision(captures, 'missing', { now }).reason, 'not-collected');

  const undated = { byUrl: new Map([['u', captureEntry({ file: 'f', url: 'u', retrieved: '' })]]) };
  assert.equal(cacheDecision(undated, 'u', { now }).reason, 'undated');
});

// Independent audit 2026-11-04, FP-019 (E-5): a capture no ledger entry recorded - a collector
// stopped between writing the page and appending its fetch - was a fresh cache hit for
// `refreshDays`, so its page was never fetched again and never became evidence. Asked with the
// record, a fresh capture no `scrape` entry names and no row cites is no hit (ADR-0240). A row
// citing it - by its Raw cell, or an empty cell by URL, as hygiene reads a row - keeps it a hit:
// that is a ledger that lost the entry, which handoff names. Without the record the date decides.
test('cacheDecision asked with the record: a fresh capture no scrape entry names and no row cites is no hit', () => {
  const capture = captureEntry({ file: 'research/raw/f.md', url: 'u', retrieved: '2026-09-01' });
  const captures = { byUrl: new Map([['u', capture]]), byFile: new Map([[capture.file, capture]]) };
  const now = new Date('2026-09-17T00:00:00Z');
  const ask = (ledger, rows, extra = {}) => cacheDecision(captures, 'u', { refreshDays: 30, now, ledger, rows, ...extra });
  const scrape = { op: 'scrape', url: 'u', raw: capture.file };
  assert.deepEqual([ask([], []).hit, ask([], []).reason], [false, 'unrecorded'], 'a capture nothing records was taken for the page');
  assert.equal(ask([], []).entry, capture, 'the decision names the capture it would not reuse');
  assert.equal(ask([{ op: 'fail', url: 'u', raw: '' }, { op: 'prior', raw: 'research/PRIOR.md' }], []).reason, 'unrecorded', 'only a scrape records a capture');
  assert.equal(ask([{ ...scrape, raw: 'research/raw/other.md' }], []).reason, 'unrecorded', 'an entry naming another file');
  assert.equal(ask([scrape], []).reason, 'fresh', 'a scrape entry names it');
  assert.equal(ask([], [{ id: 'E-01', url: 'u', raw: capture.file }]).reason, 'fresh', 'a row cites it: the ledger lost the entry, and handoff says so');
  assert.equal(ask([], [{ id: 'E-01', url: 'u', raw: '' }]).reason, 'fresh', 'an empty Raw cell cites the capture of its URL');
  assert.equal(ask([], [{ id: 'E-01', url: 'other', raw: '' }]).reason, 'unrecorded', 'an empty Raw cell of another URL cites nothing here');
  assert.equal(ask([], [], { refreshDays: 5 }).reason, 'stale', 'a stale capture is stale first, as before');
  assert.equal(ask([], [], { force: true }).reason, 'forced');
  assert.equal(cacheDecision(captures, 'u', { now }).reason, 'fresh', 'without the record the date decides, as before');
  assert.equal(cacheDecision(captures, 'u', { now, ledger: [] }).reason, 'fresh', 'and without the rows nothing is known of the record');
});

// The same record, beside the independent audit 2026-11-04's FP-049 (E-6): a Raw cell or a ledger
// entry naming a capture in another letter case, or an entry naming it with backslashes, did not
// record it for the cache, which fetched its page again for a record that was there (ADR-0240's
// Consequences). Asked in any spelling now, and preflight names the two spellings (ADR-0248). A
// name that is another capture as written - two files one letter case apart, which a filesystem
// that keeps case apart can hold - still names that one.
test('cacheDecision: a capture a row or an entry names in another spelling is on record', () => {
  const capture = captureEntry({ file: 'research/raw/f.md', url: 'u', retrieved: '2026-09-01' });
  const captures = { byUrl: new Map([['u', capture]]), byFile: new Map([[capture.file, capture]]) };
  const now = new Date('2026-09-17T00:00:00Z');
  const ask = (ledger, rows) => cacheDecision(captures, 'u', { refreshDays: 30, now, ledger, rows }).reason;
  const BACKSLASH = String.fromCharCode(92);
  assert.equal(ask([], [{ id: 'E-01', url: 'u', raw: 'Research/Raw/F.md' }]), 'fresh', 'a row citing it in another case');
  assert.equal(ask([{ op: 'scrape', url: 'u', raw: 'research/raw/F.md' }], []), 'fresh', 'an entry naming it in another case');
  assert.equal(ask([{ op: 'scrape', url: 'u', raw: ['research', 'raw', 'f.md'].join(BACKSLASH) }], []), 'fresh', 'an entry naming it with backslashes');
  const twin = captureEntry({ file: 'research/raw/F.md', url: 'v', retrieved: '2026-09-01' });
  captures.byFile.set(twin.file, twin);
  assert.equal(ask([{ op: 'scrape', url: 'v', raw: twin.file }], [{ id: 'E-02', url: 'v', raw: twin.file }]), 'unrecorded',
    'a name that is another capture as written names that one');
});

// Fable's review, 2026-12-24, F-48: for each row whose capture is not there under that name, the key of every capture was worked
// out again, and of every ledger entry: 3,000 rows over 3,000 captures took 22 s, and more passed the commit hook's watchdog.
test('the captures and the ledger are read once for the spellings of all the rows that name none', () => {
  const file = (i) => `research/raw/f-${i}.md`;
  let read = 0;
  const captures = { byFile: Object.assign(new Map([1, 2, 3].map((i) => [file(i), { file: file(i) }])), { keys() { read += 1; return Map.prototype.keys.call(this); } }) };
  const entries = Object.assign([1, 2, 3].map((i) => ({ op: 'scrape', seq: i, raw: `Research/Raw/f-${i}.md` })), { flatMap(fn) { read += 1; return Array.prototype.flatMap.call(this, fn); } });
  const ask = (raw) => corpusLib.misspelledCitation({ captures, ledger: { entries } }, { raw });
  for (let i = 0; i < 50; i += 1) assert.equal(ask(`research/raw/gone-${i}.md`), null);
  for (const i of [1, 2, 3]) assert.deepEqual(ask(`research/raw/F-${i}.md`), { cited: `research/raw/F-${i}.md`, file: file(i), named: `Research/Raw/f-${i}.md`, seq: i });
  assert.equal(read, 2);
  captures.byFile.set(file(4), { file: file(4) });
  assert.equal(ask('research/raw/F-4.md')?.file, file(4), 'a capture that came since');
});

// Found 2026-11-10 by the writer of the fix for the phase-2 review of the remote route, F1: the key two spellings are
// compared by drops the code points Mac OS Extended ignores, besides folding letter case and Unicode form (ADR-0215,
// amended 2026-11-10), and the words every finding about two spellings uses named only those two - Unicode form as
// folded on Windows, which keeps it - so a pair one such code point apart was worded as neither. They name each fold
// now, with the filesystems that make it.
test('the words for two spellings of one capture name each fold the key makes, with the filesystems that make it', () => {
  const { TWO_SPELLINGS } = corpusLib;
  // The key drops every default-ignorable code point since, and a Linux folder that folds case drops each, so the words
  // name them all (the phase-2 review of the remote route, round 2, 2026-11-13, R2-F1; ADR-0215, amended 2026-11-13).
  // And compatibility forms since, which a ZFS dataset that normalizes by NFKC folds and macOS does not (round 3,
  // 2026-11-13, R3-F1; ADR-0215, amended 2026-11-13).
  for (const fold of ['letter case (Windows, macOS)', 'Unicode form (macOS)', 'a default-ignorable code point',
    'Mac OS Extended drops sixteen of them', 'a Linux folder that folds case every one',
    'a compatibility form such as a fullwidth letter (a ZFS dataset that normalizes by NFKC)']) {
    assert.ok(TWO_SPELLINGS.includes(fold), `${fold}: ${TWO_SPELLINGS}`);
  }
  assert.ok(TWO_SPELLINGS.endsWith('reads the two as one file, and one that does not (Linux) as two'), TWO_SPELLINGS);
});

// The phase-2 review of the remote route, round 4, 2026-11-13, R4-F2, R4-F11 and R4-F12: the rename for two spellings
// printed `git mv` with each name bare - a name holding `$(` ran a command when the line was pasted, and one holding a
// zero-width space printed escaped and named no file; it said a direct git mv refuses wherever the filesystem reads the
// two as one file, which for two ASCII letter cases git, with core.ignorecase, does not; it renamed each capture where the
// folder above them was the misspelled part, which left the folder and the finding as they were; and it named git outside
// a repository, and where git records the ledger's name already. Commands are printed only for names every shell reads as
// written that print as themselves, the folder is renamed once, and the words say where git is not the way (ADR-0215,
// amended).
test('the rename for two spellings quotes names a shell reads as written, names others in words, renames the folder they part at and names git only where it works (the phase-2 review of the remote route, round 4, 2026-11-13, R4-F2, R4-F11 and R4-F12)', () => {
  const { misspellingFix } = corpusLib;
  const cp = (...points) => String.fromCodePoint(...points);
  const fix = (file, named, options) => misspellingFix({ cited: named, file, named }, options);
  // An ASCII letter-case pair holding a space: the two commands, each name quoted; the reason names the pairs git refuses.
  const cased = fix('research/raw/A b.md', 'research/raw/a b.md');
  assert.ok(cased.includes('git mv "research/raw/A b.md" "research/raw/A b.md.renaming", then git mv "research/raw/A b.md.renaming" "research/raw/a b.md"'), cased);
  assert.ok(cased.includes('a direct git mv refuses where git takes the two names for two and the filesystem for one (a letter outside ASCII, '
    + 'a Unicode form, a compatibility form, a default-ignorable code point)'), cased);
  assert.ok(cased.includes('if git records research/raw/a b.md already (git ls-files lists it) - renamed outside git - rename it on disk alone'), cased);
  // A name a shell reads in part, or one that prints escaped: named in words, and no command.
  for (const [file, named] of [['research/raw/A$(echo INJECTED).md', 'research/raw/a$(echo INJECTED).md'],
    ['research/raw/A`id`.md', 'research/raw/a`id`.md'], [`research/raw/a${cp(0x200b)}.md`, 'research/raw/a.md']]) {
    const words = fix(file, named);
    assert.doesNotMatch(words, /git mv\s+["']?research/, words);
    assert.ok(words.includes(`${file} to a name of its own, then that name to ${named} - typing each name for your shell`), words);
  }
  // The folder the two spellings part at, renamed once.
  const folder = fix('Research/raw/a.md', 'research/raw/a.md');
  assert.ok(folder.startsWith('rename the folder Research to research, the spelling the ledger records, with git mv in two steps through a name '
    + 'of its own - git mv "Research" "Research.renaming", then git mv "Research.renaming" "research"'), folder);
  // Outside a repository no git command; inside one, nothing about outside one.
  const outside = fix('research/raw/A.md', 'research/raw/a.md', { repository: false });
  assert.doesNotMatch(outside, /git mv|git ls-files/, outside);
  assert.ok(outside.startsWith('rename research/raw/A.md to research/raw/a.md, the name the ledger records, on disk, in two steps through a name '
    + 'of its own - research/raw/A.md to research/raw/A.md.renaming, then to research/raw/a.md'), outside);
  assert.ok(!fix('research/raw/A.md', 'research/raw/a.md', { repository: true }).includes('outside a repository'));
  assert.ok(fix('research/raw/A.md', 'research/raw/a.md').includes('and outside a repository rename it on disk in the same two steps'));
});

test('traceOf joins a row to its fetch and its capture', () => {
  const dir = makePassingProject();
  const corpus = readCorpus(dir);
  const trace = traceOf(corpus, corpus.evidence[0]);
  assert.ok(trace.capture, 'the capture half');
  assert.ok(trace.fetch, 'the ledger half');
  assert.equal(trace.fetch.raw, trace.capture.file);
});

// Independent audit 2026-11-04, FP-035 (B-5): the Raw cell was read with every backslash a
// separator and the ledger's `raw` as written, so the trace missed an entry naming its capture with
// backslashes. One identity for every join now, `rawPath` (ADR-0248): a backslash is a separator and
// `.` segments resolve, as `resolve` opens the path on every machine; letter case and Unicode form
// are kept, since whether they name one file differs from machine to machine.
test('a recorded path is joined as rawPath reads it: separators and dot segments fold, letter case does not', () => {
  const BACKSLASH = String.fromCharCode(92);
  const { rawPath } = corpusLib;
  assert.equal(typeof rawPath, 'function', 'corpus.mjs names the identity');
  assert.equal(rawPath(['research', 'raw', 'a.md'].join(BACKSLASH)), 'research/raw/a.md');
  assert.equal(rawPath('./research//raw/./a.md'), 'research/raw/a.md');
  assert.equal(rawPath('research/raw/../raw/a.md'), 'research/raw/a.md');
  assert.equal(rawPath('research/raw/A.md'), 'research/raw/A.md', 'letter case is kept');
  assert.equal(rawPath(['research', '..', '..', 'x.md'].join(BACKSLASH)), '../x.md', 'a climb out of the project stays one');
  assert.equal(rawPath(''), '');
  assert.equal(rawPath(undefined), '');

  const corpus = readCorpus(makePassingProject());
  const row = corpus.evidence[0];
  const [entry] = corpus.ledger.entries;
  const withRaw = (raw) => ({ ...corpus, ledger: { ...corpus.ledger, entries: [{ ...entry, raw }] } });
  for (const raw of [row.raw.split('/').join(BACKSLASH), `./${row.raw}`]) {
    assert.equal(traceOf(withRaw(raw), row).fetch?.raw, raw, `an entry naming ${raw} traces the row citing ${row.raw}`);
    assert.equal(corpusLib.ledgerRank(withRaw(raw).ledger.entries).get(row.raw), 0, `and ranks its capture`);
  }
  assert.equal(traceOf(withRaw(row.raw.toUpperCase()), row).fetch, null, 'another letter case is not joined: preflight names it');
});

test('an empty Raw cell matches on the URL alone - the subtle clause, in one place', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.evidence, (text) => text.replace(/\| research\/raw\/[^|]*\|/, '|  |'));
  const corpus = readCorpus(dir);
  const row = corpus.evidence[0];
  assert.equal(row.raw, '');
  assert.ok(captureOf(corpus, row), 'the capture is still found, by URL');
  assert.ok(traceOf(corpus, row).fetch, 'and so is the fetch');
});

test('claimOf returns the first cited row\'s finding, falling back to the unknown\'s own text', () => {
  const dir = makePassingProject();
  const corpus = readCorpus(dir);
  assert.match(claimOf(corpus, corpus.unknowns[0]), /10 requests per minute/);
  assert.equal(claimOf(corpus, { cites: [], text: 'nothing cited' }), 'nothing cited');
});

test('a cited capture that is not on disk is a corpus problem', () => {
  const dir = makePassingProject();
  const capture = readCorpus(dir).captures.entries[0];
  fs.rmSync(resolve(dir, capture.file));
  assert.ok(readCorpus(dir).problems.some((p) => p.kind === 'raw-dangling'));
});

// Found 2026-10-03 (output-reliability audit, G2): a row whose ID did not match its table's
// pattern - `U_99`, a typo for `U-99` - was dropped by readCorpus's filter and nothing said so.
// The table parser held 12 rows, the corpus 11 unknowns, problems was empty, and the gate had
// nothing to report: a blocking question had vanished on a typo.
function lineOf(dir, rel, prefix) {
  return readText(resolve(dir, rel)).split(/\r?\n/).findIndex((line) => line.startsWith(prefix)) + 1;
}

test('an unknown whose ID does not match U-<n> is a corpus problem naming the ID and its line, and the well-formed rows survive', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => `${text}| U_99 | Is the service usable? | Blocks the design | OPEN | |\n`);
  const corpus = readCorpus(dir);
  const problems = corpus.problems.filter((p) => p.kind === 'malformed-id');
  assert.equal(problems.length, 1, JSON.stringify(corpus.problems));
  assert.equal(problems[0].artifact, PATHS.discovery);
  assert.equal(problems[0].row, 'U_99');
  assert.equal(problems[0].line, lineOf(dir, PATHS.discovery, '| U_99'));
  assert.match(problems[0].detail, /U_99/);
  assert.deepEqual(corpus.unknowns.map((u) => u.id), ['U-1'], 'the well-formed row did not survive');
});

test('an evidence row whose ID does not match E-<n> is a corpus problem naming the ID and its line', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.evidence, (text) => `${text}| E_7 | 2026-01-01 | P | https://example.invalid/other | a claim | research/raw/other.md |\n`);
  const corpus = readCorpus(dir);
  const problems = corpus.problems.filter((p) => p.kind === 'malformed-id');
  assert.equal(problems.length, 1, JSON.stringify(corpus.problems));
  assert.equal(problems[0].artifact, PATHS.evidence);
  assert.equal(problems[0].row, 'E_7');
  assert.equal(problems[0].line, lineOf(dir, PATHS.evidence, '| E_7'));
  assert.deepEqual(corpus.evidence.map((e) => e.id), ['E-01']);
});

test('a subtopic whose ID does not match <LETTERS>-<n> is a corpus problem naming the ID and its line', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.map, (text) => `${text}| D10 | Something else | It matters | GAP | |\n`);
  const corpus = readCorpus(dir);
  const problems = corpus.problems.filter((p) => p.kind === 'malformed-id');
  assert.equal(problems.length, 1, JSON.stringify(corpus.problems));
  assert.equal(problems[0].artifact, PATHS.map);
  assert.equal(problems[0].row, 'D10');
  assert.equal(problems[0].line, lineOf(dir, PATHS.map, '| D10'));
  assert.equal(corpus.subtopics.length, 9);
});

test('an untouched scaffolded project, and a row that is empty in every cell, record no malformed-id problem', () => {
  const scaffolded = makeProject(undefined, { content: true });
  assert.deepEqual(readCorpus(scaffolded).problems.filter((p) => p.kind === 'malformed-id'), []);
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => `${text}| | | | | |\n`);
  assert.deepEqual(readCorpus(dir).problems.filter((p) => p.kind === 'malformed-id'), []);
});

// Review of the G2 fix (2026-10-03): the first version kept every empty ID silent, on the
// premise that the templates ship empty rows. They ship empty tables, and an evidence row
// with no ID but a URL, a finding and a capture is the typo's twin - a row that says its
// piece and that no check can find.
test('a row with an empty ID cell that holds content is a malformed-id problem, in each table', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.evidence, (text) => `${text}|  | 2026-01-01 | P | https://example.invalid/pricing | The paid plan costs 20 a month. | research/raw/x.md |\n`);
  corrupt(dir, PATHS.discovery, (text) => `${text}| | What does the paid plan cost? | Sets the price | CLOSED | E-01 |\n`);
  corrupt(dir, PATHS.map, (text) => `${text}|  | Pricing | It matters | GAP | |\n`);
  const corpus = readCorpus(dir);
  const problems = corpus.problems.filter((p) => p.kind === 'malformed-id');
  assert.deepEqual(problems.map((p) => p.artifact).sort(), [PATHS.discovery, PATHS.evidence, PATHS.map].sort(), JSON.stringify(problems));
  for (const p of problems) {
    assert.equal(p.row, '(empty)');
    assert.ok(p.line > 0, 'the parser\'s line is named');
    assert.match(p.detail, /empty ID cell holds content/, p.detail);
  }
  assert.equal(corpus.evidence.length, 1, 'the row is still not an evidence row');
  assert.equal(corpus.unknowns.length, 1);
});

// Gap audit 2026-10-03, rank 1: a blank line inside a table ends it (as GFM renders it), and
// every row-shaped line after the blank vanished with no problem recorded - a blocking unknown
// written below a blank line dropped out of the gate, which printed PASS. The rows stay out of
// the table (GitHub shows them as prose), but the parser now says so, by line.
test('a row-shaped line after the table ended is a table-split problem naming the line, in each table', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace(/(\| U-1 \|[^\n]*\n)/, '$1\n| U-2 | A second blocking question? | It decides the design | OPEN | |\n'));
  corrupt(dir, PATHS.evidence, (text) => `${text}\n| E-02 | 2026-01-01 | P | https://example.invalid/more | A second reading. | research/raw/x.md |\n`);
  corrupt(dir, PATHS.map, (text) => `${text}\n| D-99 | Another dimension | It matters | GAP | |\n`);
  const corpus = readCorpus(dir);
  const split = corpus.problems.filter((p) => p.kind === 'table-split');
  assert.deepEqual(split.map((p) => p.artifact).sort(), [PATHS.discovery, PATHS.evidence, PATHS.map].sort(), JSON.stringify(corpus.problems));
  for (const p of split) {
    assert.ok(p.line > 0, 'the line is named');
    assert.match(p.detail, /blank line/, p.detail);
    assert.match(p.detail, /U-2|E-02|D-99/, p.detail);
  }
  assert.equal(corpus.unknowns.length, 1, 'the row after the blank is still not an unknown: GFM ends the table there');
  assert.equal(lineOf(dir, PATHS.discovery, '| U-2'), split.find((p) => p.artifact === PATHS.discovery).line);
});

test('a second table after a blank line, with its own header and separator, is not a split', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => `${text}\n| Note | Text |\n|---|---|\n| n-1 | a note table below the unknowns |\n`);
  const corpus = readCorpus(dir);
  assert.deepEqual(corpus.problems.filter((p) => p.kind === 'table-split'), []);
  // The repository's own SOURCES.md holds two tables with different headers, blank-separated. This
  // read '/home/user/Fetchproof', a folder only the author's machine had: anywhere else the corpus was
  // empty, and the line passed having read nothing (independent audit 2026-11-04, FP-039 (C-2)). The
  // checkout is read now, and the second table is seen to be read before its silence counts.
  const own = readCorpus(path.resolve(KIT_ROOT, '..'));
  assert.ok(own.sources.length > 0, 'the repository\'s SOURCES.md was not read: nothing here was judged');
  assert.ok(own.unknowns.length > 0 && own.evidence.length > 0, 'the repository\'s own corpus is not in this checkout');
  assert.deepEqual(own.problems.filter((p) => p.kind === 'table-split'), []);
});

// Breaker review of 9ca9fc1 (2026-10-04): a row-shaped line inside a fenced code block or an
// HTML comment after the table is rendered as code or hidden, not as a stray row; a heading of
// a deeper level, or `#tag` prose, does not end the table's section, so a stray row below it
// was still dropped in silence; and a second table whose separator is malformed is named as
// that, not as three splits of the first.
test('the table-split scan skips fences and comments, runs past deeper headings, and names a malformed second table', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => `${text}\nAn example of a row, as code:\n\n\`\`\`\n| U-9 | not a row | x | OPEN | |\n\`\`\`\n\n<!--\n| U-8 | hidden | x | OPEN | |\n-->\n`);
  assert.deepEqual(readCorpus(dir).problems.filter((p) => p.kind === 'table-split'), [], 'a fenced or commented row is not a split');

  const deeper = makePassingProject();
  corrupt(deeper, PATHS.discovery, (text) => `${text}\n### A note under the unknowns\n\nSee #tag-123 for context.\n\n| U-2 | A second blocking question? | It decides the design | CLOSED | E-99 |\n`);
  const split = readCorpus(deeper).problems.filter((p) => p.kind === 'table-split');
  assert.equal(split.length, 1, `a stray row below a deeper heading was dropped in silence: ${JSON.stringify(readCorpus(deeper).problems)}`);
  assert.equal(split[0].line, lineOf(deeper, PATHS.discovery, '| U-2'));

  const same = makePassingProject();
  corrupt(same, PATHS.discovery, (text) => `${text}\n## Another section\n\n| U-3 | belongs to another section | x | OPEN | |\n`);
  assert.deepEqual(readCorpus(same).problems.filter((p) => p.kind === 'table-split'), [], 'a heading of the same level ends the section');

  // Mutation audit (2026-10-04): a lone separator after the table is not a row.
  const lone = makePassingProject();
  corrupt(lone, PATHS.discovery, (text) => `${text}\n|---|---|\n`);
  assert.deepEqual(readCorpus(lone).problems.filter((p) => p.kind === 'table-split'), []);

  const malformed = makePassingProject();
  corrupt(malformed, PATHS.discovery, (text) => `${text}\n| A | B |\n|===|===|\n| x | y |\n`);
  const named = readCorpus(malformed).problems.filter((p) => p.kind === 'table-split');
  assert.equal(named.length, 1, JSON.stringify(named));
  assert.match(named[0].detail, /separator/, named[0].detail);
});

// The contract's table, kept by `wrap` above a visible copy of it whose U-1 is OPEN.
const hideAbove = (wrap) => (text) => {
  const at = text.indexOf('| ID |');
  const table = text.slice(at);
  return `${text.slice(0, at)}${wrap(table.trimEnd())}\n\n${table.replace('| CLOSED |', '| OPEN |')}`;
};

// Found 2026-11-04 by an independent audit (F01). Only the stray-row scan below the table knew
// fences and comments; the header search took the first table with the header, wherever it
// stood. An archived CLOSED copy of the unknowns table, commented out or kept as a fenced
// example ABOVE the live table, was read as the contract: the visible OPEN unknown was never
// read, and preflight printed PASS.
test('a contract table in an HTML comment or a code fence is not the table: the visible one is read, and its OPEN unknown blocks', () => {
  const cases = [
    ['an HTML comment', (table) => `<!-- Archived table, kept for the reviewer\n${table}\n-->`],
    ['a fenced example', (table) => `\`\`\`markdown\n${table}\n\`\`\``],
    ['a tilde fence', (table) => `~~~\n${table}\n~~~`],
    // A fence closes on a run of its own character at least as long as the one that opened it.
    ['a longer fence holding a shorter one', (table) => `\`\`\`\`\n\`\`\`\n${table}\n\`\`\`\``],
    // Inside a comment a fence opens nothing; the comment ends at its -->.
    ['a comment holding a fence', (table) => `<!--\n\`\`\`\n${table}\n-->`],
  ];
  for (const [name, wrap] of cases) {
    const dir = makePassingProject();
    corrupt(dir, PATHS.discovery, hideAbove(wrap));
    const corpus = readCorpus(dir);
    assert.deepEqual(corpus.unknowns.map((u) => [u.id, u.status]), [['U-1', 'OPEN']], `${name}: ${JSON.stringify(corpus.unknowns)}`);
    assert.equal(runPreflight(dir).pass, false, `${name}: a visible OPEN unknown passed preflight`);
  }

  // The fence has to be one GitHub renders. ```code``` on one line is inline code, not a fence,
  // so the table below it is still the table; a fence never closed runs to the end of the file.
  const inline = makePassingProject();
  corrupt(inline, PATHS.discovery, (text) => text.replace('| ID |', '```code``` is inline code, not a fence.\n\n| ID |').replace('| CLOSED |', '| OPEN |'));
  assert.deepEqual(readCorpus(inline).unknowns.map((u) => [u.id, u.status]), [['U-1', 'OPEN']]);
  const unclosed = `\`\`\`\n${tableRow(HEADERS.unknowns)}\n|---|---|---|---|---|\n| U-1 | q | w | CLOSED | E-01 |\n`;
  assert.equal(parseTable(unclosed, HEADERS.unknowns).found, false, 'a table inside a fence that is never closed is code');
});

// Found 2026-11-06 by the review of #441. The reader was fed trimmed lines, so an indented example
// of a fence or a comment - code on GitHub, which opens nothing - hid every table below it: a
// correct contract was read as having no unknowns and an evidence table as lost; and with the
// comment example's `-->` indented below the live table, the OPEN table was passed over for an
// archived CLOSED copy further down.
test('an indented example of a fence or a comment opens nothing: the table below it is the table', () => {
  for (const example of ['    ```\n    code\n', '    <!--\n    note\n', '\t```\n\tcode\n']) {
    const dir = makePassingProject();
    corrupt(dir, PATHS.discovery, (text) => text.replace('| ID |', `A fence is written like this:\n\n${example}\n| ID |`));
    corrupt(dir, PATHS.evidence, (text) => text.replace('| ID |', `${example}\n| ID |`));
    const corpus = readCorpus(dir);
    assert.deepEqual(corpus.unknowns.map((u) => [u.id, u.status]), [['U-1', 'CLOSED']], JSON.stringify(example));
    assert.equal(corpus.evidenceFile.found, true, JSON.stringify(example));
    assert.equal(runPreflight(dir).pass, true, `${JSON.stringify(example)}: a correct project was blocked`);
  }

  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => {
    const at = text.indexOf('| ID |');
    const table = text.slice(at).trimEnd();
    return `${text.slice(0, at)}An example:\n\n    <!--\n\n${table.replace('| CLOSED |', '| OPEN |')}\n\n    -->\n\n${table}\n`;
  });
  assert.deepEqual(readCorpus(dir).unknowns.map((u) => [u.id, u.status]), [['U-1', 'OPEN']]);
  assert.equal(runPreflight(dir).pass, false, 'the visible OPEN unknown passed preflight');
});

// Found 2026-11-06 by the review of #441: more ways of keeping an archived CLOSED copy that GitHub
// hides or shows as code were read as the contract, and the visible OPEN unknown passed - an opener
// after a list marker, a `<!--` after the `-->` that reopens the comment, a fence's line indented
// four (its content, not its closer), and a copy indented as code.
test('an archived copy after a list marker, in a reopened comment, in indented code or below a fence line indented four is hidden', () => {
  const indent = (n, table) => table.split('\n').map((line) => `${' '.repeat(n)}${line}`).join('\n');
  const cases = [
    ['a fence in a list item', (table) => `- Archived copy:\n  \`\`\`\n${indent(2, table)}\n  \`\`\``],
    ['a comment after a list marker', (table) => `- <!-- archived copy\n${indent(2, table)}\n  -->`],
    ['a fence after an ordered list marker', (table) => `1. \`\`\`\n${indent(3, table)}\n   \`\`\``],
    ['a fence after a list marker and a tab', (table) => `-\t\`\`\`\n${indent(4, table)}\n    \`\`\``],
    ['a fence whose line indented four is its content', (table) => `\`\`\`markdown\n    \`\`\`\n${table}\n\`\`\``],
    ['a comment reopened after the one it closed', (table) => `<!-- archived below --> <!--\n${table}\n\n<!-- end of archive -->`],
    ['a comment reopened on its closing line', (table) => `<!--\nold notes\n--> <!--\n${table}\n\n<!-- end -->`],
    ['indented code', (table) => indent(4, table)],
  ];
  for (const [name, wrap] of cases) {
    const dir = makePassingProject();
    corrupt(dir, PATHS.discovery, hideAbove(wrap));
    const corpus = readCorpus(dir);
    assert.deepEqual(corpus.unknowns.map((u) => [u.id, u.status]), [['U-1', 'OPEN']], `${name}: ${JSON.stringify(corpus.unknowns)}`);
    assert.equal(runPreflight(dir).pass, false, `${name}: a visible OPEN unknown passed preflight`);
  }

  // A comment that closes as it opens hides nothing, and CRLF line ends change nothing.
  const open = [tableRow(HEADERS.unknowns), '|---|---|---|---|---|', '| U-1 | q | w | OPEN | |'].join('\n');
  assert.deepEqual(parseTable(`<!-->\n<!--->\n${open}\n`, HEADERS.unknowns).rows.map((r) => r.Status), ['OPEN']);
  const archived = `<!--\n${open.replace('| OPEN | |', '| CLOSED | E-01 |')}\n-->\n\n${open}\n`;
  assert.deepEqual(parseTable(archived.replace(/\n/g, '\r\n'), HEADERS.unknowns).rows.map((r) => r.Status), ['OPEN']);
});

// Found 2026-11-06 by the re-review of #441's reader (findings 2 and 3). An item opened on an empty
// line was held open across a blank line, and a run of `=` or `-` below a paragraph was read as its
// next line. GitHub ends both there, so a copy fenced or indented four below them is code, and it
// was read as the contract.
test('an archived copy below an empty list item or a setext heading is hidden', () => {
  const indent = (n, table) => table.split('\n').map((line) => `${' '.repeat(n)}${line}`).join('\n');
  const cases = [
    ['a fence below an empty item and a blank line', (table) => `-\n\n  \`\`\`\n${table}\n  \`\`\``],
    ['a fence below an empty ordered item and a blank line', (table) => `1.\n\n   \`\`\`\n${table}\n   \`\`\``],
    ['indented code below an empty item and a blank line', (table) => `-\n\n${indent(4, table)}`],
    ['indented code below a heading underlined with =', (table) => `Archived contract\n=================\n${indent(4, table)}`],
    ['indented code below a heading underlined with --', (table) => `Archived contract\n--\n${indent(4, table)}`],
  ];
  for (const [name, wrap] of cases) {
    const dir = makePassingProject();
    corrupt(dir, PATHS.discovery, hideAbove(wrap));
    const corpus = readCorpus(dir);
    assert.deepEqual(corpus.unknowns.map((u) => [u.id, u.status]), [['U-1', 'OPEN']], `${name}: ${JSON.stringify(corpus.unknowns)}`);
    assert.equal(runPreflight(dir).pass, false, `${name}: a visible OPEN unknown passed preflight`);
  }

  // A blank line whose spaces reach the item's content keeps it open: the fence below is the
  // item's, and the table written at column 0 below that ends both, as GitHub shows it.
  const kept = makePassingProject();
  corrupt(kept, PATHS.discovery, (text) => text.replace('| ID |', '-\n  \n  ```\n  an example\n\n| ID |'));
  assert.deepEqual(readCorpus(kept).unknowns.map((u) => [u.id, u.status]), [['U-1', 'CLOSED']]);
  assert.equal(runPreflight(kept).pass, true, 'a correct project was blocked');
});

// Found 2026-11-06 by the re-review of #441's reader (finding 1). A file saved as UTF-8 with a
// byte-order mark (Windows PowerShell 5's -Encoding utf8 writes one) began its first line with it,
// so a fence or a comment opened there was not seen: the archived copy in it was read as the
// contract, and a row was appended inside a comment never closed.
test('a fence or a comment opened on the first line of a file with a byte-order mark hides what it holds', () => {
  const archived = (text) => text.slice(text.indexOf('| ID |')).trimEnd();
  const cases = [
    ['a comment', (table) => `<!-- archived\n${table}\n-->`],
    ['a fence', (table) => `\`\`\`markdown\n${table}\n\`\`\``],
  ];
  for (const [name, wrap] of cases) {
    const dir = makePassingProject();
    corrupt(dir, PATHS.discovery, (text) => `\uFEFF${wrap(archived(text))}\n\n${text.replace('| CLOSED |', '| OPEN |')}`);
    const corpus = readCorpus(dir);
    assert.deepEqual(corpus.unknowns.map((u) => [u.id, u.status]), [['U-1', 'OPEN']], `${name}: ${JSON.stringify(corpus.unknowns)}`);
    assert.equal(runPreflight(dir).pass, false, `${name}: a visible OPEN unknown passed preflight`);
  }

  const dir = makeProject();
  const file = resolve(dir, PATHS.evidence);
  const head = `${tableRow(HEADERS.evidence)}\n|${HEADERS.evidence.map(() => '---').join('|')}|`;
  writeText(file, `\uFEFF<!-- notes\n\n${head}\n${tableRow(['E-01', '2026-01-01', 'P', 'https://example.invalid/', 'a claim', 'research/raw/a.md'])}\n`);
  const before = readText(file);
  assert.throws(
    () => appendRow(dir, PATHS.evidence, HEADERS.evidence, ['E-02', '2026-01-02', 'P', 'https://x.invalid/', 'a claim', 'research/raw/b.md']),
    (err) => err.code === 'TABLE_HIDDEN' && /ends inside an HTML comment that starts at line 1 /.test(err.message),
  );
  assert.equal(readText(file), before, 'the file was written');
});

// Found 2026-11-06 by the re-review of #441's reader (finding 4). A line indented less than a list
// item's content ended the item, though GitHub reads it as the next line of the item's paragraph - a
// lazy continuation line - so a table indented in the item, shown by GitHub, was read as indented
// code, and a correct contract as having no unknowns. Each shape below was rendered by GitHub's
// renderer on 2026-11-06.
test('a lazy continuation line keeps its list item: the table indented in the item is the table', () => {
  const indent = (text) => text.split('\n').map((line) => (line ? `    ${line}` : line)).join('\n');
  const inItem = (text) => {
    const at = text.indexOf('| ID |');
    return `${text.slice(0, at)}10. The table, kept in this item and reviewed\non 2026-10-01:\n\n${indent(text.slice(at).trimEnd())}\n`;
  };
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, inItem);
  corrupt(dir, PATHS.evidence, inItem);
  const corpus = readCorpus(dir);
  assert.deepEqual(corpus.unknowns.map((u) => [u.id, u.status]), [['U-1', 'CLOSED']], JSON.stringify(corpus.unknowns));
  assert.equal(corpus.evidenceFile.found, true);
  assert.equal(runPreflight(dir).pass, true, 'a correct project was blocked');
  assertTablesWritable(dir);

  // A line of `=`, a delimiter row or text holding a pipe is the paragraph's lazy text. A footnote
  // definition starts a block, and a paragraph a delimiter row made a table - one with no pipe too -
  // is continued by no lazy line: the item ends there, and the copy indented four is code.
  const table = indent([tableRow(HEADERS.unknowns), '|---|---|---|---|---|', '| U-1 | q | w | CLOSED | E-01 |'].join('\n'));
  const read = (above) => parseTable(`${above}\n\n${table}\n`, HEADERS.unknowns);
  for (const above of ['- The table\n===', '- The table\n:--', '- Run a | b here\nand on']) {
    assert.deepEqual(read(above).rows.map((r) => r.Status), ['CLOSED'], above);
  }
  for (const above of ['- The table\n[^old]: kept below', '- The table\n  :--\nand on', '- The table\n  a | b\n  --|--\nand on']) {
    assert.equal(read(above).found, false, above);
  }
});

// Found 2026-11-06 by the re-review of #441's reader (finding 5): each list marker on a line asked
// the rest of the line whether it was a thematic break, so a line of n markers took time in n
// squared - 22.6 s for 80 KB, and a package's files reach the reader through the validator.
//
// The reader's linear-time tests below held absolute bounds of 2 s, which a loaded host crossed on
// linear code: one read 2.4 s on two cores while the commit hook ran the suite (independent audit
// 2026-11-04, FP-042 (C-6), its flake class). Each now times the reader against itself, on an input
// an eighth the size, eight times (equalWork): linear code reads about the same, quadratic about 8x.
test('the reader takes linear time on a line of list markers and on the lazy lines below it', () => {
  const evidence = [tableRow(HEADERS.evidence), `|${HEADERS.evidence.map(() => '---').join('|')}|`,
    tableRow(['E-01', '2026-01-01', 'P', 'https://example.invalid/', 'a claim', 'research/raw/a.md'])].join('\n');
  const cases = [
    ['40,000 list markers on one line', (k) => `${'- '.repeat(k)}x`],
    ['40,000 lazy lines below 40,000 nested items', (k) => `${'- '.repeat(k)}x\n${'more text\n'.repeat(k)}`],
  ];
  for (const [name, above] of cases) {
    const { superlinear, result } = equalWork(above, (text) => parseTable(`${text}\n\n${evidence}\n`, HEADERS.evidence), { size: 40_000 });
    assert.deepEqual(result.rows.map((r) => r.ID), ['E-01'], name);
    assert.equal(superlinear, null, `${name}: ${superlinear} - the reader is not linear`);
  }
});

// A heading in a code block or a comment heads no section (review of #441, 2026-11-06): taken as
// one, a `# Example` in a fence above the table ran the stray-row scan past the table's own
// section, and a pipe-bearing line in the next section was named a row written below the table.
test('a heading in a code block or a comment does not set the section the stray-row scan runs to', () => {
  const table = [tableRow(HEADERS.unknowns), '|---|---|---|---|---|', '| U-1 | q | w | CLOSED | E-01 |'].join('\n');
  for (const example of ['```\n# Example\n```', '<!--\n# Example\n-->', '    # Example']) {
    const got = parseTable(`# Discovery\n\n## Unknowns\n\n${example}\n\n${table}\n\n## Notes\n\n| a note | with a pipe |\n`, HEADERS.unknowns);
    assert.deepEqual(got.rows.map((r) => r.ID), ['U-1'], example);
    assert.deepEqual(got.problems, [], `${example}: ${JSON.stringify(got.problems)}`);
  }
});

// A residual of #441's reader, recorded when it merged (probe 2026-11-08): the stray-row scan reads the lines of an HTML block of type 6 or 7, whose text the
// browser shows, but took a `# ` line among them for a heading, which ended the table's section: an
// OPEN row below the block, which GitHub shows as text, was dropped with no problem named, as it is
// not below a fence. GitHub writes the block out as it stands, so that line is text, not a heading
// (each block rendered by GitHub, 2026-11-08); one GitHub does make a heading of still ends the section.
test('a `#` line in an HTML block heads no section: the stray row below the block is named', () => {
  const table = [tableRow(HEADERS.unknowns), '|---|---|---|---|---|', '| U-1 | q | w | CLOSED | E-01 |'].join('\n');
  const stray = '| U-2 | q | w | OPEN | |';
  for (const block of ['<div>\n# not a heading\n</div>', '<custom-note>\n# not a heading\n</custom-note>', '<details>\n## not a heading either\n</details>']) {
    const text = `# Discovery\n\n## Unknowns\n\n${table}\n\n${block}\n\n${stray}\n`;
    const got = parseTable(text, HEADERS.unknowns);
    assert.deepEqual(got.rows.map((r) => r.ID), ['U-1'], block);
    assert.deepEqual(got.problems.map((p) => [p.kind, p.line, p.detail]), [['table-split', 13, 'row `U-2` stands after a blank line ended the '
      + 'table above it, so no check reads it - remove the blank line (or the row), because the table ends where the blank line is']], block);
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['split', 13], block);
  }
  // Below a blank line the `<div>` block has ended, and GitHub makes a heading of `# ...`: the row
  // below it stands in another section.
  const real = `# Discovery\n\n## Unknowns\n\n${table}\n\n<div>\n\n# A heading GitHub makes\n\n</div>\n\n${stray}\n`;
  assert.deepEqual(parseTable(real, HEADERS.unknowns).problems, []);
});

// The writers ask the reader where the table is, so they must write where it reads (F01): a row
// appended below an archived copy in a comment is hidden, and a row for an empty live table went
// below the first header led by the same column - which was the commented one.
test('appendRow writes into the table the reader reads, not into an archived copy above it', () => {
  const head = `${tableRow(HEADERS.evidence)}\n|${HEADERS.evidence.map(() => '---').join('|')}|`;
  const example = tableRow(['E-00', '2026-01-01', 'P', 'https://example.invalid/', 'an example', 'research/raw/example.md']);
  for (const archived of [`<!-- An example, kept for the reviewer\n${head}\n${example}\n-->`, `<!--\n${head}\n-->`]) {
    const dir = makeProject();
    writeText(resolve(dir, PATHS.evidence), `# Evidence\n\n${archived}\n\n${head}\n`);
    appendRow(dir, PATHS.evidence, HEADERS.evidence, ['E-01', '2026-01-02', 'P', 'https://x.invalid', 'a claim', 'research/raw/a.md']);
    const text = readText(resolve(dir, PATHS.evidence));
    assert(text.includes(archived), `the archived copy was written into:\n${text}`);
    assert.deepEqual(parseTable(text, HEADERS.evidence).rows.map((r) => r.ID), ['E-01'], text);
  }
});

// Found 2026-11-06 by the review of #441 (finding 1, ADR-0204). With a fence or a comment never
// closed above the table, the reader found no table, and appendRow started one at the end of the
// file - inside the same block, read by nothing - numbering its row E-01 again on every run; once
// the block was closed, every citation of the new E-01 resolved to the old one, another page.
test('appendRow refuses, writing nothing, where its row would be hidden: a block never closed, or a hidden table with rows', () => {
  const fence = '```';
  const head = `${tableRow(HEADERS.evidence)}\n|${HEADERS.evidence.map(() => '---').join('|')}|`;
  const row = tableRow(['E-01', '2026-01-01', 'P', 'https://example.invalid/', 'a claim', 'research/raw/a.md']);
  const indent = (text) => text.split('\n').map((line) => `    ${line}`).join('\n');
  const cases = [
    ['a fence never closed above the table', `${fence}\nnode fetchproof/bin/research.mjs\n\n${head}\n${row}\n`,
      /ends inside a fenced code block that starts at line 3 and is never closed/],
    ['a comment never closed above the table', `<!-- notes\n\n${head}\n${row}\n`, /ends inside an HTML comment that starts at line 3 /],
    ['a fence never closed, and no table yet', `${fence}\nnode fetchproof/bin/research.mjs\n`, /ends inside a fenced code block that starts at line 3 /],
    ['the table and its rows in a closed comment', `<!--\n${head}\n${row}\n-->\n`, /its table stands inside an HTML comment that starts at line 3,/],
    ['the table indented as code', `${indent(`${head}\n${row}`)}\n`, /its table stands inside an indented code block that starts at line 3,/],
  ];
  for (const [name, body, says] of cases) {
    const dir = makeProject();
    const file = resolve(dir, PATHS.evidence);
    writeText(file, `# Evidence\n\n${body}`);
    const before = readText(file);
    assert.throws(
      () => appendRow(dir, PATHS.evidence, HEADERS.evidence, ['E-02', '2026-01-02', 'P', 'https://x.invalid/', 'a claim', 'research/raw/b.md']),
      (err) => err.code === 'TABLE_HIDDEN' && err.message.startsWith(`refusing to write to ${PATHS.evidence}: `) && says.test(err.message),
      name,
    );
    assert.equal(readText(file), before, `${name}: the file was written`);
  }

  // upsertRow appends a new source through appendRow, and is refused the same way.
  const dir = makeProject();
  const file = resolve(dir, PATHS.sources);
  const sources = `${tableRow(HEADERS.sources)}\n|${HEADERS.sources.map(() => '---').join('|')}|\n${tableRow(['https://example.invalid/', 'P', 'T', '2026-01-01', 'U-1'])}`;
  writeText(file, `# Sources\n\n<!--\n${sources}\n-->\n`);
  const before = readText(file);
  assert.throws(() => upsertRow(dir, PATHS.sources, HEADERS.sources, ['https://x.invalid/', 'S', 'X', '2026-01-02', 'U-2']), (err) => err.code === 'TABLE_HIDDEN');
  assert.equal(readText(file), before);
});

// The refusal is no wider than the harm (ADR-0204): a header kept as a commented-out example holds
// no rows a new table would leave behind. A block left open BELOW a table the reader reads is not
// where the row goes, but GitHub shows nothing past its first line as Markdown - no paragraph, no
// heading, no table - and no check can tell what the file means there: refused since 2026-11-10,
// as it is where no table is read (the lead's decision 10; ADR-0204 and ADR-0203, amended
// 2026-11-10).
test('appendRow still writes beside a hidden header with no rows, and not into a read table above a block never closed', () => {
  const head = `${tableRow(HEADERS.evidence)}\n|${HEADERS.evidence.map(() => '---').join('|')}|`;
  const cells = (id) => [id, '2026-01-02', 'P', `https://x.invalid/${id}`, 'a claim', 'research/raw/a.md'];
  const ids = (dir) => parseTable(readText(resolve(dir, PATHS.evidence)), HEADERS.evidence).rows.map((r) => r.ID);

  const example = makeProject();
  writeText(resolve(example, PATHS.evidence), `# Evidence\n\n<!-- the table's header, for reference\n${head}\n-->\n`);
  appendRow(example, PATHS.evidence, HEADERS.evidence, cells('E-01'));
  assert.deepEqual(ids(example), ['E-01']);

  const above = makeProject();
  writeText(resolve(above, PATHS.evidence), `# Evidence\n\n${head}\n${tableRow(cells('E-01'))}\n\n${'```'}\nnotes, never closed\n`);
  const before = readText(resolve(above, PATHS.evidence));
  assert.throws(() => appendRow(above, PATHS.evidence, HEADERS.evidence, cells('E-02')), (err) => err.code === 'TABLE_HIDDEN'
    && err.message === 'refusing to write to research/EVIDENCE.md: the end of the file, past the table at line 3 that the checks read, is not shown as '
      + 'Markdown on GitHub: a fenced code block that starts at line 7 is never closed, and the rest of the file is in it on GitHub, so no check can '
      + 'tell what the file means from line 7 on. Close it where it should end, then run again.');
  assert.equal(readText(resolve(above, PATHS.evidence)), before);
  assert.deepEqual(ids(above), ['E-01']);
});

// #331: GFM makes a row's outer pipes optional, so `E-03 | ... |` renders as the third row on
// GitHub. The kit ended the table there, and named every later row as standing after a blank
// line the file did not have - 24 times, and never the one line at fault.
test('a row without its leading pipe is read as GitHub renders it: a row of the table', () => {
  const header = ['ID', 'Retrieved', 'Type', 'URL', 'Finding', 'Raw'];
  const row = (n) => `| E-0${n} | 2026-01-01 | P | https://example.invalid/${n} | Reading ${n}. | research/raw/${n}.md |`;
  const piped = ['# Evidence', '', `| ${header.join(' | ')} |`, '|---|---|---|---|---|---|', row(1), row(2), row(3), row(4), ''].join('\n');
  const want = parseTable(piped, header);
  assert.equal(want.rows.length, 4);
  for (const pipeless of [piped.replace('| E-03 | ', 'E-03 | '), piped.replace(/^\| (E-03 .*) \|$/m, '$1')]) {
    const got = parseTable(pipeless, header);
    assert.deepEqual(got.rows, want.rows, pipeless);
    assert.deepEqual(got.problems, [], JSON.stringify(got.problems));
  }

  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => `${text}U-2 | A second question? | It decides the design | OPEN | |\n| U-3 | A third question? | It decides the design | OPEN | |\n`);
  const corpus = readCorpus(dir);
  assert.deepEqual(corpus.unknowns.map((u) => u.id), ['U-1', 'U-2', 'U-3']);
  assert.deepEqual(corpus.problems.filter((p) => p.kind === 'table-split'), []);
});

test('a pipe-bearing line that is not a row ends the table and is named once, with no blank line claimed', () => {
  const dir = makePassingProject();
  // One cell short of the header: not a row by arity, but GitHub still shows it in the table.
  corrupt(dir, PATHS.discovery, (text) => `${text}U-2 | A second question? | OPEN |\n| U-3 | A third question? | It decides the design | OPEN | |\n| U-4 | A fourth question? | It decides the design | OPEN | |\n`);
  const split = readCorpus(dir).problems.filter((p) => p.kind === 'table-split');
  assert.equal(split.length, 1, JSON.stringify(split));
  assert.equal(split[0].line, lineOf(dir, PATHS.discovery, 'U-2 |'));
  assert.match(split[0].detail, /does not start with \|/, split[0].detail);
  assert.match(split[0].detail, /add the leading pipe if it is a row, or a blank line above it if it is prose/, split[0].detail);
  assert.doesNotMatch(split[0].detail, /after a blank line/, split[0].detail);

  // Review of #331: prose holding a | straight below the table is the same line to GitHub, and
  // "add the leading pipe" alone would turn it into a malformed row - the advice names both.
  const tiers = makePassingProject();
  corrupt(tiers, PATHS.discovery, (text) => `${text}Tiers: P | S | L are the grades.\n`);
  const named = readCorpus(tiers).problems.filter((p) => p.kind === 'table-split');
  assert.equal(named.length, 1, JSON.stringify(named));
  assert.equal(named[0].line, lineOf(tiers, PATHS.discovery, 'Tiers:'));
  assert.equal(named[0].detail, '`Tiers: P | S | L are the grades.` does not start with |, and splits to 3 cells, not the header\'s 5, '
    + 'so the table ended there and no check reads the rows below it - add the leading pipe if it is a row, or a blank line above it if it is prose, or join it to the row above if that row runs on in it');

  // A line of prose with no | directly below the rows is a row of the table to GitHub, its text in the first cell, and
  // the row after it is the table's too (the reader gate's batch 4: g3-b4-1122, and pages rendered on 2026-11-10 and
  // 2026-11-13). The reader reads it so: its ID is no ID of the table's, and the line is named with the blank line it
  // lacks. One holding Markdown, which GitHub shows otherwise than as typed, ends the table, named at its own line.
  const prose = makePassingProject();
  corrupt(prose, PATHS.discovery, (text) => `${text}A note written straight below the table.\n| U-2 | A second question? | It decides the design | OPEN | |\n`);
  const after = readCorpus(prose);
  assert.deepEqual(after.unknowns.map((u) => u.id), ['U-1', 'U-2']);
  assert.deepEqual(after.problems.filter((p) => p.kind === 'table-split'), []);
  const at = lineOf(prose, PATHS.discovery, 'A note written');
  assert.deepEqual(after.problems.filter((p) => p.line === at).map((p) => p.kind), ['table-arity', 'malformed-id'], JSON.stringify(after.problems));
  assert.match(after.problems.find((p) => p.kind === 'table-arity').detail, /holds no \|, and no blank line ends the table above it, so GitHub shows it as a row of the table/);
  const marked = makePassingProject();
  corrupt(marked, PATHS.discovery, (text) => `${text}A note with *emphasis* below the table.\n| U-2 | A second question? | It decides the design | OPEN | |\n`);
  const ended = readCorpus(marked).problems.filter((p) => p.kind === 'table-split');
  assert.equal(ended.length, 1, JSON.stringify(ended));
  assert.equal(ended[0].line, lineOf(marked, PATHS.discovery, 'A note with'));
  assert.match(ended[0].detail, /put a blank line above it if it is prose/, ended[0].detail);
});

// The phase-2 review of the reader, 2026-12-26, F11: of a row an editor had wrapped, neither step ended the finding: the leading pipe made a malformed
// row of its second line, and the blank line a row that stands after one.
test('a row wrapped onto more lines is named with the step that ends it: its lines joined, the project passes', () => {
  const row = '| U-1 | What does the free tier allow for a team of five people and for its managers? | It sets the budget | CLOSED | E-01: 10 requests per minute |';
  for (const at of [['team '], ['team ', 'people '], ['five '], ['sets '], ['team ', 'managers? | It '], ['10 ']]) {
    const dir = makePassingProject();
    const file = resolve(dir, PATHS.discovery);
    writeText(file, readText(file).replace(/^\| U-1 .*$/m, at.reduce((text, words) => text.replace(words, `${words.trimEnd()}\n`), row)));
    for (const words of at) {
      assert.equal(runPreflight(dir, { env: {} }).pass, false, words);
      const [named] = readCorpus(dir).problems.filter((p) => p.kind === 'table-split' || p.kind === 'table-arity').filter((p) => p.detail.endsWith(', or join it to the row above if that row runs on in it'));
      assert.ok(named, JSON.stringify([words, readCorpus(dir).problems]));
      const lines = readText(file).split('\n');
      lines.splice(named.line - 2, 2, `${lines[named.line - 2]} ${lines[named.line - 1]}`);
      writeText(file, lines.join('\n'));
    }
    assert.ok(readText(file).includes(`\n${row}\n`), 'the lines were not joined where they were named');
    assert.deepEqual(runPreflight(dir, { env: {} }).failures, []);
  }
});

// Review of #331: a row without its leading pipe BELOW a blank line was not row-shaped to the
// stray scan, so it was dropped in silence - a blocking unknown hidden, and the gate passed.
test('a row without its leading pipe after a blank line is a table-split problem at its line', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => `${text}\nU-2 | Q2? | it decides the design | OPEN | |\n`);
  const corpus = readCorpus(dir);
  assert.deepEqual(corpus.unknowns.map((u) => u.id), ['U-1'], 'GFM ends the table at the blank line');
  const split = corpus.problems.filter((p) => p.kind === 'table-split');
  assert.equal(split.length, 1, JSON.stringify(corpus.problems));
  assert.equal(split[0].line, lineOf(dir, PATHS.discovery, 'U-2 |'));
  assert.match(split[0].detail, /row `U-2` stands after a blank line/, split[0].detail);
});

// Found 2026-11-07 by the re-review of #441's reader (F-A to F-E, and N1). The reader followed
// GitHub's blocks with shortcuts of its own: a list item's paragraph it could not follow it ended
// the safe way, a footnote definition was prose, a carriage return alone ended no line, and a
// header over a separator was a table wherever it stood. It now follows cmark-gfm's block parser
// (ADR-0203); each shape below was rendered by GitHub's renderer or read from cmark-gfm's source.
const FENCE = '```';
const U_TABLE = `${tableRow(HEADERS.unknowns)}\n|---|---|---|---|---|`;
const uRow = (id, status) => `| ${id} | q | w | ${status} | ${status === 'CLOSED' ? 'E-01' : ''} |`;
const padBy = (n, text) => text.split('\n').map((line) => (line ? `${' '.repeat(n)}${line}` : line)).join('\n');
const ARCHIVED = `${U_TABLE}\n${uRow('U-1', 'CLOSED')}`;
const liveTable = (status) => `${U_TABLE}\n${uRow('U-1', status)}`;
const inComment = (n) => padBy(n, `<!--\n${ARCHIVED}\n-->`);
const inFence = (n) => padBy(n, `${FENCE}markdown\n${ARCHIVED}\n${FENCE}`);
const contract = (above, status = 'OPEN') => `# Discovery\n\n## Unknowns\n\n${above}\n\n${liveTable(status)}\n`;
const statuses = (text) => parseTable(text, HEADERS.unknowns).rows.map((r) => [r.ID, r.Status]);
const splits = (table) => table.problems.filter((p) => p.kind === 'table-split');
const EVIDENCE_HEAD = `${tableRow(HEADERS.evidence)}\n|${HEADERS.evidence.map(() => '---').join('|')}|`;
const eRow = (id, url = 'https://example.invalid/') => tableRow([id, '2026-01-01', 'P', url, 'a claim', `research/raw/${id}.md`]);
const eCells = (id, url = `https://x.invalid/${id}`) => [id, '2026-01-02', 'P', url, 'a claim', `research/raw/${id}.md`];

// F-A: below a lazy line, or in an item led by an autolink or an inline tag, the reader ended the
// item, so a comment or a fence at the item's content column was text, and the archived copy in it
// was read as the contract.
test("a comment or a fence at a list item's content column below a lazy line is the item's, and hides the copy it holds", () => {
  const cases = [
    ['a comment below a lazy line led by an autolink', `10. The contract was reviewed against\n<https://docs.example.com/limits>, and the first table is kept here:\n${inComment(4)}`],
    ['a comment below an item led by an autolink', `10. <https://docs.example.com/limits> is where the numbers come from; the\nfirst contract is kept below:\n${inComment(4)}`],
    ['a fence below an item led by an autolink', `10. <https://docs.example.com/limits> is where the numbers come from; the\nfirst contract is kept below:\n${inFence(4)}`],
    ['a comment in a nested item led by an autolink', `- Sources\n  - <https://docs.example.com/limits> is the source; the\nfirst contract is kept below:\n${inComment(4)}`],
    ['a comment below a lazy line led by inline code', `10. The contract was reviewed against\n${FENCE}limits${FENCE} on the vendor page; the first table is kept here:\n${inComment(4)}`],
    ['a comment below a delimiter row of another width', `10. a | b\n    |---|\nand the first table is kept here:\n${inComment(4)}`],
    ['a comment below a bullet led by an autolink', `- <https://docs.example.com/limits> was the first source; the\nold table is kept below:\n${inComment(4)}`],
    ['a fence below a bullet led by an inline tag', `- <kbd>Ctrl</kbd> was the old shortcut; the\nold table is kept below:\n${inFence(4)}`],
    ['a comment at column 5 below a lazy line led by an autolink', `- The old table was reviewed against\n<https://docs.example.com/limits> and is kept below:\n${inComment(5)}`],
    ['a comment below a plain lazy line', `10. The contract was reviewed against\nthe vendor docs, and the first table is kept here:\n${inComment(4)}`],
    ['a comment after a blank line below a lazy line', `10. The contract was reviewed against\n<https://docs.example.com/limits>, and the first table is kept here:\n\n${inComment(4)}`],
    ['a comment at the content column of a bullet led by an autolink', `- <https://docs.example.com/limits> was the first source; the\nold table is kept below:\n${inComment(2)}`],
  ];
  for (const [name, above] of cases) {
    assert.deepEqual(statuses(contract(above)), [['U-1', 'OPEN']], name);
  }

  const lazy = (wrap) => (table) => `10. The contract was reviewed against\n<https://docs.example.com/limits>, and the first table is kept here:\n${padBy(4, wrap(table))}`;
  for (const wrap of [(table) => `<!--\n${table}\n-->`, (table) => `${FENCE}markdown\n${table}\n${FENCE}`]) {
    const dir = makePassingProject();
    corrupt(dir, PATHS.discovery, hideAbove(lazy(wrap)));
    assert.deepEqual(readCorpus(dir).unknowns.map((u) => [u.id, u.status]), [['U-1', 'OPEN']]);
    assert.equal(runPreflight(dir).pass, false, 'a visible OPEN unknown passed preflight');
  }

  // The writer asks the same reader: the row goes into the visible table, not into the copy.
  const dir = makeProject();
  const file = resolve(dir, PATHS.evidence);
  const archived = padBy(4, `<!--\n${EVIDENCE_HEAD}\n${eRow('E-01', 'https://old.invalid/')}\n-->`);
  writeText(file, `# Evidence\n\n10. <https://docs.example.com/limits> was the first source; the\nold table is kept below:\n${archived}\n\n${EVIDENCE_HEAD}\n${eRow('E-01', 'https://live.invalid/')}\n`);
  appendRow(dir, PATHS.evidence, HEADERS.evidence, eCells('E-02', 'https://new.invalid/'));
  const text = readText(file);
  assert(text.includes(archived), `the archived copy was written into:\n${text}`);
  assert.deepEqual(parseTable(text, HEADERS.evidence).rows.map((r) => [r.ID, r.URL]), [['E-01', 'https://live.invalid/'], ['E-02', 'https://new.invalid/']]);
});

// F-B: a table below a list item's paragraph, indented less than its content, is that paragraph's
// lazy text on GitHub, and a table in an item takes no lazy line - a row written at column 0 below
// it ends the item. The reader read both as tables, rows and all.
test("a table below a list item's paragraph at less than its content is that paragraph's text, and a row at column 0 is outside the item's table", () => {
  for (const above of [`- Superseded on 2026-10-01, kept for the record:\n${ARCHIVED}`, `1. Superseded on 2026-10-01:\n${ARCHIVED}`]) {
    assert.deepEqual(statuses(contract(above)), [['U-1', 'OPEN']], above);
  }
  const lazy = makePassingProject();
  corrupt(lazy, PATHS.discovery, hideAbove((table) => `- Superseded on 2026-10-01, kept for the record:\n${table}`));
  assert.deepEqual(readCorpus(lazy).unknowns.map((u) => [u.id, u.status]), [['U-1', 'OPEN']]);
  assert.equal(runPreflight(lazy).pass, false, 'a visible OPEN unknown passed preflight');

  // Indented to the item's content, the delimiter row makes the item's paragraph a table, and the
  // writers keep the indentation of the row they follow or replace: at column 0 it would be outside.
  const [head, delimiter] = U_TABLE.split('\n');
  const dir = makeProject();
  const file = resolve(dir, PATHS.discovery);
  writeText(file, `# Discovery\n\n## Unknowns\n\n- Superseded:\n${head}\n  ${delimiter}\n  ${uRow('U-1', 'CLOSED')}\n`);
  const read = parseTable(readText(file), HEADERS.unknowns);
  assert.deepEqual(read.rows.map((r) => [r.ID, r.Status]), [['U-1', 'CLOSED']]);
  assert.deepEqual(read.problems, []);
  const appended = appendRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-2', 'q', 'w', 'OPEN', '']);
  const replaced = upsertRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-1', 'q', 'w', 'OPEN', '']);
  const lines = readText(file).split('\n');
  assert.deepEqual([lines[7], lines[8]], [`  ${replaced}`, `  ${appended}`]);
  assert(!/^\s/.test(appended) && !/^\s/.test(replaced), 'a row was returned with its indentation');
  const after = parseTable(readText(file), HEADERS.unknowns);
  assert.deepEqual(after.rows.map((r) => [r.ID, r.Status]), [['U-1', 'OPEN'], ['U-2', 'OPEN']]);
  assert.deepEqual(after.problems, []);

  const outside = `- Superseded on 2026-10-01:\n${padBy(2, U_TABLE)}\n${uRow('U-1', 'CLOSED')}`;
  // contract() puts the live table below the item, at line 10: GitHub shows it too, so it is also
  // named, as a second table with the columns of the one read (ADR-0206).
  for (const [text, tables] of [[`# Discovery\n\n## Unknowns\n\n${outside}\n`, []], [contract(outside), [10]]]) {
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, table.rows], [true, 6, []]);
    const named = splits(table);
    const outsideRow = named.filter((p) => /stands at a column where the list item or footnote holding the table ends/.test(p.detail));
    assert.deepEqual(outsideRow.map((p) => p.line), [8], JSON.stringify(table.problems));
    const second = named.filter((p) => /heads a second table with the columns of the table at line 6/.test(p.detail));
    assert.deepEqual(second.map((p) => p.line), tables, JSON.stringify(table.problems));
    assert.equal(named.length, 1 + tables.length, JSON.stringify(table.problems));
  }
  const rows = makePassingProject();
  corrupt(rows, PATHS.discovery, (text) => text.replace(/^(\| ID .*)\n(\|---.*)$/m, '- Superseded on 2026-10-01:\n  $1\n  $2'));
  assert.equal(runPreflight(rows).pass, false, 'a contract whose rows GitHub shows outside its table passed preflight');
});

// F-C: a footnote definition is a container on GitHub - the lines indented four below it are its
// content - and a definition nothing refers to is not shown at all. The reader took both as prose.
test('a footnote definition holds the lines indented four below it, and one nothing refers to is not shown', () => {
  const old = (body) => `The contract was revised.[^old]\n\n[^old]: The first contract, kept for the reviewer:\n${body}`;
  const cases = [
    ['a comment below its first line', old(inComment(4))],
    ['a fence below its first line', old(inFence(4))],
    ['a comment after a blank line', old(`\n${inComment(4)}`)],
  ];
  for (const [name, above] of cases) {
    assert.deepEqual(statuses(contract(above)), [['U-1', 'OPEN']], name);
  }

  // A referenced definition's table is shown among the footnotes; one nothing refers to is dropped.
  assert.deepEqual(statuses(`# Discovery\n\n## Unknowns\n\n${old(padBy(4, ARCHIVED))}\n`), [['U-1', 'CLOSED']]);
  const unreferenced = `[^old]: The first contract, kept for the reviewer:\n${padBy(4, ARCHIVED)}`;
  assert.deepEqual(statuses(contract(unreferenced)), [['U-1', 'OPEN']]);
  assert.equal(parseTable(`# Discovery\n\n## Unknowns\n\n${unreferenced}\n`, HEADERS.unknowns).found, false);
});

// F-D: GitHub ends a line at a carriage return alone, as at LF and CR LF; the reader split at LF
// only, so a fence opened on a line ending CR CR LF (a text-mode conversion run twice) was not seen.
test('a carriage return alone ends a line, as on GitHub: a fence it ends hides the copy, and a header it splits makes no table', () => {
  const crlf = (text) => text.replace(/\n/g, '\r\n');
  const top = crlf('# Discovery\n\n## Unknowns\n\n');
  const cases = [
    ['a CRLF file whose fence line ends CR CR LF', `${top}${FENCE}markdown\r\r\n${crlf(`${ARCHIVED}\n${FENCE}\n\n${liveTable('OPEN')}\n`)}`],
    ['the same with a bare fence', `${top}${FENCE}\r\r\n${crlf(`${ARCHIVED}\n${FENCE}\n\n${liveTable('OPEN')}\n`)}`],
    ['a fence line ending in a carriage return alone', `${FENCE}markdown\r${ARCHIVED}\n${FENCE}\n\n${liveTable('OPEN')}\n`],
    ['a CRLF file and a comment', crlf(`<!-- archived\n${ARCHIVED}\n-->\n\n${liveTable('OPEN')}\n`)],
  ];
  for (const [name, text] of cases) {
    assert.deepEqual(statuses(text), [['U-1', 'OPEN']], name);
  }
  // A NUL, or a byte-order mark past the first line, is text: the comment does not open there, and
  // GitHub shows the copy as the table.
  for (const lead of ['\u0000', 'Notes\n\n\uFEFF']) {
    assert.deepEqual(statuses(`${lead}<!-- archived\n${ARCHIVED}\n-->\n\n${liveTable('OPEN')}\n`), [['U-1', 'CLOSED']], JSON.stringify(lead));
  }
  // Every line ending CR CR LF puts a blank line below each, and no table is left: the visible
  // header is named once, with the reason.
  for (const [open, close] of [[`${FENCE}markdown`, FENCE], ['<!-- archived', '-->']]) {
    const table = parseTable(`${open}\n${ARCHIVED}\n${close}\n\n${liveTable('OPEN')}\n`.replace(/\n/g, '\r\r\n'), HEADERS.unknowns);
    assert.equal(table.found, false, open);
    const named = splits(table);
    assert.equal(named.length, 1, JSON.stringify(table.problems));
    assert.equal(named[0].line, 7);
    assert.match(named[0].detail, /holds a carriage return alone/, named[0].detail);
  }

  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => {
    const at = text.indexOf('| ID |');
    const table = text.slice(at).trimEnd();
    return `${crlf(text.slice(0, at))}${FENCE}markdown\r\r\n${crlf(`${table}\n${FENCE}\n\n${table.replace('| CLOSED |', '| OPEN |')}\n`)}`;
  });
  assert.deepEqual(readCorpus(dir).unknowns.map((u) => [u.id, u.status]), [['U-1', 'OPEN']]);
  assert.equal(runPreflight(dir).pass, false, 'a visible OPEN unknown passed preflight');
});

// N1: a comment opened in a list item and cut off where the item ends leaves its `<!--` in GitHub's
// page with nothing after it to close it, and the browser hides the rest of the file in it.
test('an HTML comment cut off by the end of its list item hides every line to the end of the file, and the writer refuses', () => {
  const [head, delimiter] = U_TABLE.split('\n');
  const text = `# Discovery\n\n## Unknowns\n\n- Archived:\n  <!--\n  ${head}\n  ${delimiter}\n  ${uRow('U-1', 'OPEN')}\n-->\n\n${liveTable('CLOSED')}\n`;
  const table = parseTable(text, HEADERS.unknowns);
  assert.equal(table.found, false);
  const named = splits(table);
  assert.equal(named.length, 1, JSON.stringify(table.problems));
  assert.equal(named[0].line, 12, 'the header named is the live one below the cut, not the copy the comment hides');
  assert.match(named[0].detail, /an HTML comment that starts at line 6 is cut off at line 10/, named[0].detail);
  const alone = parseTable(text.slice(0, text.indexOf('\n\n| ID |')), HEADERS.unknowns);
  assert.deepEqual(splits(alone).map((p) => p.line), [7], 'with no header below the cut, the one in the comment is named');

  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (body) => body.replace('| ID |', `- Archived:\n  <!--\n${padBy(2, liveTable('OPEN'))}\n-->\n\n| ID |`));
  assert.equal(runPreflight(dir).pass, false, 'a contract GitHub hides passed preflight');

  const project = makeProject();
  const file = resolve(project, PATHS.evidence);
  writeText(file, `# Evidence\n\n- Archived:\n  <!--\n${padBy(2, `${EVIDENCE_HEAD}\n${eRow('E-01')}`)}\n-->\n\n${EVIDENCE_HEAD}\n${eRow('E-01')}\n`);
  const before = readText(file);
  assert.throws(
    () => appendRow(project, PATHS.evidence, HEADERS.evidence, eCells('E-02')),
    (err) => err.code === 'TABLE_HIDDEN' && /an HTML comment that starts at line 4 is cut off at line 8/.test(err.message),
  );
  assert.equal(readText(file), before, 'the file was written');
});

// With no table the reader reads, the writer starts one at the end of the file; a header GitHub
// does not show as a table, with rows below it, would be left behind by it, and the new table
// would number its own rows from the first id again (ADR-0204).
test('appendRow refuses, writing nothing, beside rows GitHub does not show as a table, whatever the reason', () => {
  const [head] = EVIDENCE_HEAD.split('\n');
  const cases = [
    ['a delimiter row of another width', `${head}\n|---|---|\n${eRow('E-01')}`, /its delimiter row has 2 cells and the header 6/],
    ["a table below a list item's paragraph", `- Kept:\n${EVIDENCE_HEAD}\n${eRow('E-01')}`, /reads them as more of that paragraph/],
    ['a delimiter row GitHub does not read', `${head}\n|---|- -|---|---|---|---|\n${eRow('E-01')}`, /GitHub does not read the delimiter row/],
    ['an HTML block', `<div>\n${EVIDENCE_HEAD}\n${eRow('E-01')}\n</div>`, /its table stands inside an HTML block that starts at line 3,/],
    ['a footnote definition nothing refers to', `[^old]: The old table:\n${padBy(4, `${EVIDENCE_HEAD}\n${eRow('E-01')}`)}`,
      /its table stands inside a footnote definition that starts at line 3 and that nothing refers to,/],
    ['a second definition of a label', `Kept.[^old]\n\n[^old]: Kept below.\n\n[^old]: The old table:\n${padBy(4, `${EVIDENCE_HEAD}\n${eRow('E-01')}`)}`,
      /its table stands inside a footnote definition that starts at line 7 and repeats the label of the one at line 5,/],
  ];
  for (const [name, body, says] of cases) {
    const dir = makeProject();
    const file = resolve(dir, PATHS.evidence);
    writeText(file, `# Evidence\n\n${body}\n`);
    const before = readText(file);
    assert.throws(
      () => appendRow(dir, PATHS.evidence, HEADERS.evidence, eCells('E-02')),
      (err) => err.code === 'TABLE_HIDDEN' && err.message.startsWith(`refusing to write to ${PATHS.evidence}: `) && says.test(err.message),
      name,
    );
    assert.equal(readText(file), before, `${name}: the file was written`);
  }
});

test('a header over a delimiter row that GitHub makes no table of is named once, with the reason', () => {
  const [head, delimiter] = EVIDENCE_HEAD.split('\n');
  const cases = [
    ['a delimiter row indented four past the header', `${head}\n    ${delimiter}\n${eRow('E-01')}`, 3, /indented 4 or more spaces past the header/],
    ['a paragraph an earlier delimiter row ruled out', `a | b\n|---|---|---|\n${EVIDENCE_HEAD}\n${eRow('E-01')}`, 5, /an earlier delimiter row in the same paragraph/],
    ["a header straight below another table's rows", `| a | b |\n|---|---|\n| 1 | 2 |\n${EVIDENCE_HEAD}\n${eRow('E-01')}`, 6, /below the rows of another table \(line 3\)/],
  ];
  for (const [name, body, line, says] of cases) {
    const table = parseTable(`# Evidence\n\n${body}\n`, HEADERS.evidence);
    assert.equal(table.found, false, name);
    const named = splits(table);
    assert.equal(named.length, 1, `${name}: ${JSON.stringify(table.problems)}`);
    assert.equal(named[0].line, line, name);
    assert.match(named[0].detail, says, named[0].detail);
  }
});

// The reader's residuals after #441. A delimiter row led by `-` and a space opens a list item on GitHub,
// which then makes no table of the header above (cmark-gfm's blocks.c opens the item before it tries a
// table), and the reason given was "GitHub does not read it as a table", with a blank line above the
// header for remedy, which changes nothing. And a carriage return alone in the header or the delimiter row
// was "heads no table", the two lines named alike, where GitHub makes a table at that line all the same - a
// carriage return before the header, or one more after the delimiter row (review D's G7 and G7b, rendered
// 2026-11-07: the table, and a header with no rows); the writers said "its lines end with a carriage return
// alone" there, and to end them with LF or CR LF. The writers named the table GitHub makes there at GitHub's line count
// (4 for G7) and the reader at the file's (3): both name the file's now, and GitHub's beside it (the test below).
test('a header over a delimiter row GitHub reads as a list item, or a carriage return alone in either line, is named as GitHub shows it', () => {
  const [head, delimiter] = EVIDENCE_HEAD.split('\n');
  const CR = String.fromCharCode(13);
  const dashes = HEADERS.evidence.map(() => '-').join(' | ');
  const rows = 'No check reads its rows, and a new table would leave them behind and number its own from the first id again.';
  const beside = 'A new table could stand beside it and number its own rows from the first id again.';
  const judged = (held) => `cannot be judged: its ${held} holds a carriage return alone, which GitHub reads as a line end and the kit does not, so no check can tell whether GitHub shows it`;
  const marker = "its delimiter row starts with `-` and a space, which GitHub reads as a list item's marker, so it is no delimiter row";
  const gh = '(line 4 as GitHub counts lines, a carriage return alone ending one)';
  // [name, body, the reader's words after the header, the line the writers name, their words after it]
  const cases = [
    ['a delimiter row led by a list marker', `${head}\n${dashes}\n${eRow('E-01')}`,
      `heads no table on GitHub: ${marker} - start the delimiter row with a pipe, as |---|---|`,
      3, `is not a table on GitHub: ${marker}. ${rows} Start the delimiter row with a pipe, as |---|---|, then run again.`],
    ['a carriage return alone before the header (G7)', `${CR}${head}\n${delimiter}\n${eRow('E-01')}`,
      `${gh} ${judged('header')} - remove the carriage return`, `3 ${gh}`, `${judged('header')}. ${beside} Remove the carriage return, then run again.`],
    ['one carriage return more after the delimiter row (G7b)', `${head}\n${delimiter}${CR}${CR}\n${eRow('E-01')}`,
      `${judged('delimiter row')} - remove the carriage return`, 3, `${judged('delimiter row')}. ${beside} Remove the carriage return, then run again.`],
    ['one carriage return more after the header', `${head}${CR}${CR}\n${delimiter}\n${eRow('E-01')}`,
      'heads no table on GitHub: its header holds a carriage return alone, which GitHub reads as a line end - remove the carriage return',
      3, `is not a table on GitHub: its header holds a carriage return alone, which GitHub reads as a line end. ${rows} Remove the carriage return, then run again.`],
    ['one more after each', `${head}${CR}${CR}\n${delimiter}${CR}${CR}\n${eRow('E-01')}`,
      'heads no table on GitHub: each of its header and its delimiter row holds a carriage return alone, which GitHub reads as a line end - remove the carriage returns',
      3, `is not a table on GitHub: each of its header and its delimiter row holds a carriage return alone, which GitHub reads as a line end. ${rows} Remove the carriage returns, then run again.`],
    // Text before the header on its line: there the carriage return ends a line, as in a file whose lines end with
    // one, and removing it would join the two - so they stay named so, as on many pages of the frozen renders.
    ['text before the header, a carriage return between', `Intro.${CR}${head}\n${delimiter}\n${eRow('E-01')}`, null, `3 ${gh}`,
      `cannot be judged: its lines end with a carriage return alone, which GitHub reads as a line end and the kit does not, so no check can tell whether GitHub shows it. ${beside} End its lines with LF or CR LF, then run again.`],
  ];
  for (const [name, body, says, line, refused] of cases) {
    const text = `# Evidence\n\n${body}\n`;
    const table = parseTable(text, HEADERS.evidence);
    assert.equal(table.found, false, name);
    assert.deepEqual(splits(table).map((p) => [p.line, p.detail]), says ? [[3, `\`${head.slice(0, 40)}\` ${says}`]] : [], name);
    assert.equal(refusal(text, PATHS.evidence), `refusing to write to ${PATHS.evidence}: the table at line ${line} ${refused}`, name);
  }
});

// Which count a line is (the reader residuals, 2026-11-10): the writers named a table GitHub makes past a carriage
// return alone at GitHub's line count and the reader at the file's - line 4 and line 3 for one header (G7, the test
// above) - and the reader named one standing before the table it reads at GitHub's. Every line named is the file's
// now, as hygiene's path:line, git and grep -n count it, and GitHub's is said beside it where a
// carriage return alone makes the two differ.
test("a table GitHub makes past a carriage return alone is named at the file's line, and at GitHub's beside it", () => {
  const LF = String.fromCharCode(10);
  const CR = String.fromCharCode(13);
  const BT = String.fromCharCode(96);
  const [head, delimiter] = EVIDENCE_HEAD.split(LF);
  const gh = ' (line 4 as GitHub counts lines, a carriage return alone ending one)';
  const archive = ['', '## Archive', '', head, delimiter, eRow('E-01'), ''];
  // Text before the header on its line, a carriage return between: GitHub reads the header at its line 4.
  const past = ['# Evidence', '', `Intro.${CR}${head}`, delimiter, eRow('E-01'), ...archive].join(LF);
  const table = parseTable(past, HEADERS.evidence);
  assert.equal(table.line, 9, 'the table read is the one below');
  assert.deepEqual(splits(table).map((p) => p.line), [3], JSON.stringify(table.problems));
  // The reader quotes the file's line, the text before the header with it, a carriage return as a space.
  assert.ok(splits(table)[0].detail.startsWith(`${BT}${`Intro. ${head}`.slice(0, 40)}${BT}${gh} cannot be judged: `), splits(table)[0].detail);
  const hidden = tableHidden(past, HEADERS.evidence);
  assert.deepEqual([hidden.kind, hidden.line, hidden.gline], ['unread', 3, 4]);
  assert.ok(refusal(past, PATHS.evidence).startsWith(`refusing to write to ${PATHS.evidence}: the table at line 3${gh} cannot be judged: `),
    refusal(past, PATHS.evidence));

  // Where the two counts agree - the carriage return after the header's line - one line is named, and no other.
  const after = ['# Evidence', '', head, `${delimiter}${CR}${CR}`, eRow('E-01'), ...archive].join(LF);
  const agreed = parseTable(after, HEADERS.evidence);
  assert.deepEqual(splits(agreed).map((p) => p.line), [3], JSON.stringify(agreed.problems));
  assert.doesNotMatch(splits(agreed)[0].detail, /as GitHub counts lines/);
  assert.equal(tableHidden(after, HEADERS.evidence).gline, undefined);
  assert.doesNotMatch(refusal(after, PATHS.evidence), /as GitHub counts lines/);
});

// F-E: the separator test backtracked over a long delimiter-like line, and each row run on below a
// line that ended the table walked back to it, so both took time in the square of their length.
test('the reader takes linear time on long delimiter-like lines, rows run on below a culprit, and a long tag', () => {
  const evidence = `${EVIDENCE_HEAD}\n${eRow('E-01')}`;
  const rows = (k) => Array.from({ length: k }, (_, i) => eRow(`E-${i + 2}`)).join('\n');
  const cases = [
    ['40,000 characters of |- below a lone |', (k) => `|\n${'|-'.repeat(k)}x\n\n${evidence}`, 20_000, 0],
    ['40,000 pipes below a lone |', (k) => `|\n${'|'.repeat(k)}x\n\n${evidence}`, 40_000, 0],
    ['16,000 rows run on below a line that ended the table', (k) => `${evidence}\na | b\n${rows(k)}`, 16_000, 1],
    ['a tag of 50,000 attributes', (k) => `<a${' b'.repeat(k)} !\n\n${evidence}`, 50_000, 0],
    // Each of its names was read to the end of the line (the phase-2 review of the collection, 2026-12-26, F16).
    ['16,000 tags left at their names', (k) => `x ${'<a'.repeat(k)}\n\n${evidence}`, 16_000, 0],
  ];
  for (const [name, body, size, problems] of cases) {
    const { superlinear, result: table } = equalWork(body, (text) => parseTable(`# Evidence\n\n${text}\n`, HEADERS.evidence), { size });
    assert.deepEqual(table.rows.map((r) => r.ID), ['E-01'], name);
    assert.equal(table.problems.length, problems, `${name}: ${JSON.stringify(table.problems.slice(0, 2))}`);
    assert.equal(superlinear, null, `${name}: ${superlinear} - the reader is not linear`);
  }
});

// Re-review of 88fe19a (2026-11-07), F1: the reader stops at a row holding a carriage return alone,
// at a row at column 0 below an item's table and at one indented 4, while GitHub shows the rows
// below; the ids were counted over the rows read, so the writers issued an id the file already held,
// and placed the row above the ones they missed. The kit wrote such a carriage return itself.
test('a cell is written on one line, whatever line end it holds', () => {
  assert.equal(escapeCell('a\rb\r\nc\nd\r\r\ne'), 'a b c d  e');
  assert.equal(tableRow(['E-01', 'Pricing\rPlans']), '| E-01 | Pricing Plans |');
});

test('the writers refuse, writing nothing, where the reader stops above rows GitHub shows', () => {
  const [head, delimiter] = EVIDENCE_HEAD.split('\n');
  const cases = [
    ['a row at column 0 below a table in a list item', `- The rows:\n\n  ${head}\n  ${delimiter}\n  ${eRow('E-01')}\n${eRow('E-02')}`, 5, 8, /stands at a column where the list item/],
    ['a row indented 4 below the table', `${EVIDENCE_HEAD}\n${eRow('E-01')}\n    ${eRow('E-02')}`, 3, 6, /is indented 4 or more spaces past the table/],
    ['a row holding a carriage return alone', `${EVIDENCE_HEAD}\n${eRow('E-01')}\n${eRow('E-02').replace('a claim', 'a\rclaim')}\n${eRow('E-03')}`, 3, 6, /holds a carriage return alone/],
    ['a row after a blank line', `${EVIDENCE_HEAD}\n${eRow('E-01')}\n\n${eRow('E-02')}`, 3, 7, /stands after a blank line ended the table/],
    ['rows run on below a line of two cells', `${EVIDENCE_HEAD}\n${eRow('E-01')}\na | b\n${eRow('E-02')}`, 3, 6, /does not start with \|/],
  ];
  for (const [name, body, table, line, says] of cases) {
    const dir = makeProject();
    const file = resolve(dir, PATHS.evidence);
    writeText(file, `# Evidence\n\n${body}\n`);
    const before = readText(file);
    const refused = (err) => err.code === 'TABLE_HIDDEN' && err.message.startsWith(`refusing to write to ${PATHS.evidence}: `)
      && err.message.includes(`the table at line ${table} is not read whole - at line ${line}, `) && says.test(err.message);
    assert.throws(() => assertTablesWritable(dir), refused, `${name}: assertTablesWritable`);
    assert.throws(() => appendRow(dir, PATHS.evidence, HEADERS.evidence, eCells('E-02')), refused, `${name}: appendRow`);
    assert.equal(readText(file), before, `${name}: the file was written`);
  }

  // upsertRow refuses too: a source below the stop was appended again, and one above it replaced.
  const dir = makeProject();
  const file = resolve(dir, PATHS.sources);
  const sRow = (url) => tableRow([url, 'P', 'T', '2026-11-07', 'U-1']);
  writeText(file, `# Sources\n\n${tableRow(HEADERS.sources)}\n|${HEADERS.sources.map(() => '---').join('|')}|\n${sRow('https://a.invalid/')}\n`
    + `${sRow('https://b.invalid/').replace('| T |', '| Pricing\rPlans |')}\n${sRow('https://c.invalid/')}\n`);
  const before = readText(file);
  for (const url of ['https://c.invalid/', 'https://a.invalid/']) {
    assert.throws(
      () => upsertRow(dir, PATHS.sources, HEADERS.sources, [url, 'P', 'T2', '2026-11-08', 'U-1']),
      (err) => err.code === 'TABLE_HIDDEN' && /research\/SOURCES\.md: the table at line 3 is not read whole - at line 6, /.test(err.message),
      url,
    );
  }
  assert.throws(() => assertTablesWritable(dir), (err) => err.code === 'TABLE_HIDDEN');
  assert.equal(readText(file), before, 'the file was written');
});

// The reader residual: the culprit's naming. The line a table ends at was named by its cells - "does not
// start with |, ... add the leading pipe" - where what ends the table on GitHub is the column it stands at,
// below a table in a list item or indented 4 past it, or a carriage return alone in it, whose raw character
// the words printed; and a row-shaped line the reader stops at was not named - a footnote definition, or a
// row past the cells GitHub fills in (cmark-gfm's MAX_AUTOCOMPLETED_CELLS, 0x80000) - while each row below
// it was named as standing after a line "which is not a row".
test('the line a table ends at is named by what ends the table on GitHub', () => {
  const [head, delimiter] = EVIDENCE_HEAD.split('\n');
  const CR = String.fromCharCode(13);
  const read = `${EVIDENCE_HEAD}\n${eRow('E-01')}`;
  const prose = 'so GitHub ends the table there and no check reads the rows below it - indent it as the rows above it are if it is a row, or put a blank line above it if it is prose, or join it to the row above if that row runs on in it';
  // [name, body, the table's line, the line named, the words]
  const cases = [
    ['a line of two cells at column 0 below a table in a list item', `- The rows:\n\n  ${head}\n  ${delimiter}\n  ${eRow('E-01')}\na | b\n${eRow('E-02')}`, 5, 8,
      `\`a | b\` stands at a column where the list item or footnote holding the table ends, ${prose}`],
    ['a line of two cells indented 4 past the table', `${read}\n    a | b\n${eRow('E-02')}`, 3, 6,
      `\`a | b\` is indented 4 or more spaces past the table, ${prose}`],
    ['a carriage return alone in a line of two cells', `${read}\nx | y${CR}z\n${eRow('E-02')}`, 3, 6,
      'row `x` holds a carriage return alone, which GitHub reads as a line end, so no check reads it or the rows below it - remove the carriage return'],
    ["a footnote definition of the header's cells, a row below it", `See.[^n]\n\n${read}\n[^n]: ${eRow('E-02').slice(2, -2)}\n${eRow('E-03')}`, 5, 8,
      '`[^n]: E-02 | 2026-01-01 | P | https://ex` starts a footnote definition, which GitHub shows below the body or not at all, so the table '
      + 'ends there and no check reads it or the rows below it - lead it with | if it is a row, or move the footnote definition below the table'],
  ];
  for (const [name, body, table, line, says] of cases) {
    const text = `# Evidence\n\n${body}\n`;
    assert.deepEqual(splits(parseTable(text, HEADERS.evidence)).map((p) => [p.line, p.detail]), [[line, says]], name);
    assert.equal(refusal(text, PATHS.evidence), `refusing to write to ${PATHS.evidence}: the table at line ${table} is not read whole - at line ${line}, ${says}. `
      + 'A row written now would be numbered and placed as if the rows no check reads were not there. Fix that line, then run again.', name);
  }
  // Past the cells GitHub fills in: 1,025 columns over rows of one cell, where the 514th row is past them.
  const columns = ['ID', ...Array.from({ length: 1024 }, (_, k) => `c${k}`)];
  const rows = Array.from({ length: 520 }, (_, k) => `| E-${k + 1} |`).join('\n');
  const wide = parseTable(`# Evidence\n\n${tableRow(columns)}\n|${columns.map(() => '---').join('|')}|\n${rows}\n`, HEADERS.evidence);
  assert.equal(wide.rows.length, 513);
  assert.deepEqual(splits(wide).map((p) => [p.line, p.detail]), [[518, 'row `E-514` comes after the rows above it leave more than 524,288 cells for GitHub '
    + 'to fill in, past which GitHub ends a table, so no check reads it or the rows below it - write out the cells the rows leave out, or split the table']]);
});

// F2: GitHub moves a footnote definition something refers to to the end of the page, so a table in
// it stands below the body's; the reader took the first table in the file, and preflight passed.
test("a table in a footnote is read only when the body holds none, as GitHub shows footnotes below the body", () => {
  const note = '[^old]: The first contract, kept for the record:';
  const cases = [
    ['a blank line above the footnote\'s table', `The contract was narrowed on 2026-11-01.[^old]\n\n${note}\n\n${padBy(4, ARCHIVED)}`],
    ["the footnote's table straight below its first line", `The contract was narrowed on 2026-11-01.[^old]\n\n${note}\n${padBy(4, ARCHIVED)}`],
    ['a footnote that interrupts the paragraph', `The contract was narrowed on 2026-11-01.[^old]\n${note}\n\n${padBy(4, ARCHIVED)}`],
  ];
  for (const [name, above] of cases) assert.deepEqual(statuses(contract(above)), [['U-1', 'OPEN']], name);
  // A label defined twice: GitHub keeps the first definition and drops the second, with all it holds.
  const twice = `# Discovery\n\n## Unknowns\n\nThe contract was narrowed on 2026-11-01.[^old]\n\n[^old]: Narrowed to one unknown.\n\n${note}\n\n${padBy(4, ARCHIVED)}\n`;
  assert.deepEqual(statuses(twice), [], 'the table in a second definition of a label was read');
  // Of a label's definitions it keeps the first to end: one nested in another ends before it.
  const nested = `# Discovery\n\n## Unknowns\n\nThe contract was narrowed on 2026-11-01.[^old]\n\n${note}\n\n${padBy(4, ARCHIVED)}\n\n    [^old]: Narrowed to one unknown.\n`;
  assert.deepEqual(statuses(nested), [], 'the table in the definition holding the kept one was read');

  // The writer writes into the body's table, not the footnote's: here an empty copy of the header,
  // which holds no row no check reads. With its row, GitHub shows the footnote's copy below the body
  // as a second table no check reads, and the writers refuse beside it (F01's second-table residual, ADR-0206; rendered
  // 2026-11-08).
  const dir = makeProject();
  const file = resolve(dir, PATHS.discovery);
  writeText(file, contract(`The contract was narrowed on 2026-11-01.[^old]\n\n${note}\n\n${padBy(4, U_TABLE)}`));
  appendRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-2', 'q', 'w', 'OPEN', '']);
  const text = readText(file);
  assert(text.includes(`${padBy(4, U_TABLE)}\n\n`), `the footnote's table was written into:\n${text}`);
  assert.deepEqual(statuses(text), [['U-1', 'OPEN'], ['U-2', 'OPEN']]);
  writeText(file, contract(cases[0][1]));
  const kept = readText(file);
  assert.throws(() => appendRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-2', 'q', 'w', 'OPEN', '']), (err) => err.code === 'TABLE_HIDDEN'
    && err.message.includes(': the table at line 9 is a second table with the columns of the table at line 13 that the checks read'));
  assert.equal(readText(file), kept, 'the file was written');

  const pass = makePassingProject();
  corrupt(pass, PATHS.discovery, hideAbove((table) => `The contract was narrowed on 2026-11-01.[^old]\n\n${note}\n\n${padBy(4, table)}`));
  assert.deepEqual(readCorpus(pass).unknowns.map((u) => [u.id, u.status]), [['U-1', 'OPEN']]);
  assert.equal(runPreflight(pass).pass, false, 'a visible OPEN unknown passed preflight');
});

// F3: a `<!--` after the `-->` that ends an HTML block reopens the comment in the browser, and only a
// `-->` GitHub passes through raw - an HTML block's - closes it; in a paragraph it is escaped. The
// reader closed the comment at a `-->` on any line.
test('a comment reopened after its `-->` is closed only by a `-->` in an HTML block', () => {
  const r1 = `<!-- a --> <!-- b\n\n-->\n\n${ARCHIVED}\n\n<!-- -->`;
  const r2 = `<!-- a --> <!-- b\n-->\n\n${ARCHIVED}\n\n<!-- -->`;
  for (const [name, above] of [['a blank line above the paragraph', r1], ['none', r2]]) {
    assert.deepEqual(statuses(contract(above)), [['U-1', 'OPEN']], name);
  }
  // Never closed, the comment hides the rest of the file: the table is named, and the writer refuses.
  const open = contract('<!-- a --> <!-- b\nArchived.\n-->');
  const table = parseTable(open, HEADERS.unknowns);
  assert.equal(table.found, false);
  const named = splits(table);
  assert.equal(named.length, 1, JSON.stringify(table.problems));
  assert.equal(named[0].line, 9);
  assert.match(named[0].detail, /is hidden on GitHub: an HTML comment reopened at line 5 by a `<!--` after its `-->` is never closed/, named[0].detail);
  const dir = makeProject();
  const file = resolve(dir, PATHS.discovery);
  writeText(file, open);
  assert.throws(
    () => appendRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-2', 'q', 'w', 'OPEN', '']),
    (err) => err.code === 'TABLE_HIDDEN' && /the file ends inside an HTML comment reopened at line 5 by a `<!--` after its `-->` and is never closed/.test(err.message),
  );
  assert.equal(readText(file), open, 'the file was written');
});

// F4: nested footnote definitions nothing refers to were each marked line by line, so the reading
// took time in the number of definitions times the lines they hold.
test('the reader takes linear time on nested footnote definitions nothing refers to', () => {
  // `count` lines of 90 definitions each, every line nested inside the one above, and 2,500 lines
  // per line of definitions below them: 80 lines and 200,000, as found. Read twice against the reader
  // itself, where a 2 s bound stood (FP-042's flake class, as above). Against eight inputs of 10 lines
  // (equalWork), for the size: the indent grows with the nesting, so linear code reads about 0.6x.
  // And against the same bytes side by side (withinCost), each line's indent moved to its end so that
  // nothing nests: the 2,500 lines a line are linear work every small input pays again, and they hid
  // the nesting's cost from the first reading - the reader as it was before the fix read 3.4x there
  // and passed, where the bound caught it at 5.3 s. Side by side it reads 10x to 12x; as it is, 1.2x.
  const nested = (count, nest = true) => {
    const lines = [];
    let label = 0;
    for (let k = 0; k < count; k += 1) {
      let definitions = '';
      for (let j = 0; j < 90; j += 1) definitions += `[^n${label++}]: `;
      const indent = '\t'.repeat(90 * k);
      lines.push(nest ? `${indent}${definitions}z` : `${definitions}z${indent}`);
    }
    return `${lines.join('\n')}\n${'z\n'.repeat(2_500 * count)}\n${liveTable('OPEN')}\n`;
  };
  const { superlinear, result } = equalWork(nested, statuses, { size: 80 });
  assert.deepEqual(result, [['U-1', 'OPEN']]);
  assert.equal(superlinear, null, `${superlinear} - the reader is not linear`);
  const deep = nested(80);
  const flat = nested(80, false);
  const { over } = withinCost(() => statuses(deep), () => statuses(flat), {
    say: (ratio, light, heavy) => `80 lines of definitions, nested, took ${ratio}x as long as the same lines side by side (${light} ms -> ${heavy} ms)` });
  assert.equal(over, null, `${over} - the reader marks each nested definition's lines again`);
});

// F5 and F6: a header GitHub reads as more of a paragraph is named with what holds that paragraph,
// and a lazy header's leading space - an empty first cell on GitHub - is named as that, not as a
// count whose remedy gave a table shifted one column. Where that empty cell makes the counts match,
// GitHub makes the table one column off - the frozen render bf1fb7e822bd46aea23f (both modes: a header
// of an empty cell, then ID) - and "heads no table" said it made none, with a remedy that left the
// counts apart. A lazy header below a block quote's paragraph is never asked about: its delimiter row
// stands on a `>` line; the writer named the table GitHub makes there as one on a list item's marker line
// (the reader residuals: a lazy header one column off, and the block quote's words no input reached).
test("a lazy header is named with the block that holds its paragraph, and with the leading space GitHub reads as a cell", () => {
  const [head, delimiter] = U_TABLE.split('\n');
  const item = (delim) => `# Discovery\n\n## Unknowns\n\n- Item text\n ${head}\n  ${delim}\n  ${uRow('U-1', 'OPEN')}\n`;
  const apart = parseTable(item(delimiter), HEADERS.unknowns);
  assert.equal(apart.found, false);
  const said = splits(apart);
  assert.equal(said.length, 1, JSON.stringify(apart.problems));
  assert.equal(said[0].line, 6);
  assert.match(said[0].detail, /heads no table on GitHub: its header stands below a list item's paragraph with less indentation than its content, so GitHub reads it as more of that paragraph, and its leading space as an empty first cell - indent the header as the delimiter row is$/, said[0].detail);

  const shifted = item(`${delimiter}---|`);
  const off = parseTable(shifted, HEADERS.unknowns);
  assert.equal(off.found, false);
  assert.deepEqual(splits(off).map((p) => [p.line, p.detail]), [[6, `\`${head.slice(0, 40)}\` heads a table GitHub shows one column off: its header `
    + "stands below a list item's paragraph with less indentation than its content, so GitHub takes it into that paragraph with its "
    + 'leading space, which it reads as an empty first cell, and the delimiter row, one cell longer than the header as written, makes a '
    + "table of it with each column name one column right of its cells - indent the header as the delimiter row is, and drop the delimiter row's extra cell"]]);
  assert.match(refusal(shifted), /: the table at line 6 is shown on GitHub one column off: its header stands below a list item's paragraph .* Indent the header as the delimiter row is, and drop the delimiter row's extra cell, then run again[.]$/);

  // Below a block quote's paragraph the reader names nothing, as before; the writer names a quote.
  const quoted = `# Discovery\n\n## Unknowns\n\n> Quoted text\n ${head}\n> ${delimiter}---|\n> ${uRow('U-1', 'OPEN')}\n`;
  assert.deepEqual([parseTable(quoted, HEADERS.unknowns).found, splits(parseTable(quoted, HEADERS.unknowns))], [false, []]);
  assert.equal(refusal(quoted), 'refusing to write to research/DISCOVERY.md: the table at line 6 is shown on GitHub, but no check reads it: it '
    + 'stands in a block quote. A new table would stand beside it and number its own rows from the first id again. Move it out of the quote, then run again.');

  const footnote = parseTable(`# Discovery\n\n## Unknowns\n\nSee.[^n]\n\n[^n]: Some text\n${liveTable('OPEN')}\n`, HEADERS.unknowns);
  assert.equal(footnote.found, false);
  const named = splits(footnote);
  assert.equal(named.length, 1, JSON.stringify(footnote.problems));
  assert.equal(named[0].line, 8);
  assert.match(named[0].detail, /stand below a footnote definition's paragraph with less indentation than its content \(4 spaces\), so GitHub reads them as more of that paragraph - put a blank line above it, or indent it 4 spaces to keep it in the footnote$/, named[0].detail);
});

// Re-review of 116a2a3 (2026-11-07), finding 1: GitHub shows the footnotes below the body, so a
// comment the body leaves open hides them too, and one a footnote leaves open hides only what GitHub
// shows after it - never the body. The reader went by the file's order: it read a footnote's table
// below a comment the body never closed, and hid the body's below one a footnote left open.
const OLD_NOTE = `The contract was narrowed on 2026-11-01.[^old]\n\n[^old]: The first contract, kept for the record:\n\n${padBy(4, ARCHIVED)}`;
const page = (body) => `# Discovery\n\n## Unknowns\n\n${body}\n`;
// The message appendRow refuses with; the file is left as it was, and `tableHidden` agrees.
const refusal = (text, rel = PATHS.discovery) => {
  const [header, cells] = rel === PATHS.discovery ? [HEADERS.unknowns, ['U-9', 'q', 'w', 'OPEN', '']] : [HEADERS.evidence, eCells('E-09')];
  const dir = makeProject();
  const file = resolve(dir, rel);
  writeText(file, text);
  let threw = null;
  try { appendRow(dir, rel, header, cells); } catch (err) { threw = err; }
  assert.equal(readText(file), text, 'the file was written');
  assert.equal(threw?.code, 'TABLE_HIDDEN', threw?.message ?? 'the row was written');
  assert.notEqual(tableHidden(text, header), null);
  return threw.message;
};

test('a comment the body leaves open hides the footnotes too, which GitHub shows below it', () => {
  const cases = [
    ['never closed', `${OLD_NOTE}\n\n<!-- Drafting below; close this when done.\n\n${liveTable('OPEN')}`, 'an HTML comment that starts at line 13 is never closed'],
    ['reopened', `${OLD_NOTE}\n\n<!-- a --> <!-- b\n\n${liveTable('OPEN')}`, 'an HTML comment reopened at line 13 by a `<!--` after its `-->` is never closed'],
    ['cut off by its list item', `${OLD_NOTE}\n\n- <!-- an item's note\n\n${liveTable('OPEN')}`, 'an HTML comment that starts at line 13 is cut off at line 15'],
  ];
  for (const [name, body, says] of cases) {
    const text = page(body);
    const table = parseTable(text, HEADERS.unknowns);
    assert.equal(table.found, false, `${name}: the footnote's table was read`);
    const named = splits(table);
    assert.equal(named.length, 1, `${name}: ${JSON.stringify(table.problems)}`);
    assert.equal(named[0].line, 15, name);
    assert(named[0].detail.includes(says), `${name}: ${named[0].detail}`);
    assert.match(refusal(text), /^refusing to write to research\/DISCOVERY\.md: (the file ends inside an HTML comment|an HTML comment that starts at line 13 is cut off)/, name);
  }
  // With no table in the body, the footnote's is named, with where GitHub shows it.
  const alone = page(`See the contract.[^c]\n\n[^c]: The contract:\n\n${padBy(4, ARCHIVED)}\n\n<!-- notes, never closed`);
  const table = parseTable(alone, HEADERS.unknowns);
  assert.equal(table.found, false);
  const named = splits(table);
  assert.equal(named.length, 1, JSON.stringify(table.problems));
  assert.equal(named[0].line, 9);
  assert.match(named[0].detail, /is hidden on GitHub: it stands in a footnote definition, which GitHub shows below the body, and an HTML comment that starts at line 13 is never closed, so the rest of the page is in it and no check reads the table - close it where it should end$/, named[0].detail);
  assert.match(refusal(alone), /the file ends inside an HTML comment that starts at line 13 and is never closed/);
  // Below the body's table the comment hides only the footnote's, which the file may mean as well: the checks
  // read the body's, and the writers refuse (the reader gate's batch 2; ADR-0203, amended 2026-11-10). A fence
  // never closed ends with the body, and GitHub shows the footnote below it.
  const below = page(`${OLD_NOTE}\n\n${liveTable('OPEN')}\n\n<!-- notes, never closed`);
  assert.equal(parseTable(below, HEADERS.unknowns).line, 13);
  assert.deepEqual(statuses(below), [['U-1', 'OPEN']]);
  assert.deepEqual(['kind', 'line', 'table'].map((key) => tableHidden(below, HEADERS.unknowns)?.[key]), ['later', 9, 13]);
  assert.match(refusal(below), /: the table at line 9, after the table at line 13 that the checks read, is not shown as a table on GitHub: an HTML comment that starts at line 17 is never closed/);
  assert.deepEqual(statuses(page(`${OLD_NOTE}\n\n${FENCE}\n${liveTable('OPEN')}`)), [['U-1', 'CLOSED']]);

  const pass = makePassingProject();
  corrupt(pass, PATHS.discovery, hideAbove((t) => `The contract was narrowed on 2026-11-01.[^old]\n\n[^old]: The first contract, kept for the record:\n\n${padBy(4, t)}\n\n<!-- Drafting below; close this when done.`));
  assert.deepEqual(readCorpus(pass).unknowns, []);
  assert.equal(runPreflight(pass).pass, false, 'an archived contract passed preflight');
});

test('a comment a footnote leaves open hides only what GitHub shows after it, never the body', () => {
  const both = page(`${OLD_NOTE}\n\nSee also.[^x]\n\n[^x]: <!-- a --> <!-- b\n\n${liveTable('OPEN')}`);
  const read = parseTable(both, HEADERS.unknowns);
  assert.equal(read.line, 17);
  assert.deepEqual(read.rows.map((r) => [r.ID, r.Status]), [['U-1', 'OPEN']]);
  // GitHub shows the first footnote's copy below the body's table, a second table no check reads: the
  // writers refuse beside it (F01's second-table residual, ADR-0206; rendered 2026-11-08). They wrote beside it before.
  assert.deepEqual([tableHidden(both, HEADERS.unknowns)?.kind, tableHidden(both, HEADERS.unknowns)?.line], ['second', 9]);
  const body = parseTable(page(`See also.[^x]\n\n[^x]: <!-- a --> <!-- b\n\n${liveTable('OPEN')}`), HEADERS.unknowns);
  assert.equal(body.line, 9);
  assert.deepEqual(body.problems, []);
  // Nor does a `-->` in a footnote close a comment the body reopened: GitHub writes it below the body.
  const reopened = page(`<!-- a --> <!-- b\n\nSee.[^x]\n\n[^x]: <!-- c -->\n\n${liveTable('OPEN')}`);
  const hidden = parseTable(reopened, HEADERS.unknowns);
  assert.equal(hidden.found, false);
  assert.deepEqual(splits(hidden).map((p) => p.line), [11], JSON.stringify(hidden.problems));
  assert.match(refusal(reopened), /the file ends inside an HTML comment reopened at line 5 by a `<!--` after its `-->` and is never closed/);

  // In GitHub's order it hides the rest of its footnote and the footnotes shown after it, no other.
  const item = "Notes:\n\n    - <!-- an item's note\n\n    Then.";
  const old = `[^b]: Old:\n\n${padBy(4, ARCHIVED)}`;
  const cases = [
    ['cut off, the table below it in its footnote', `See.[^a]\n\n[^a]: Notes:\n\n    - <!-- an item's note\n\n    Then:\n\n${padBy(4, ARCHIVED)}`, 'an HTML comment that starts at line 9', 7],
    ['cut off, the table in a footnote shown after it', `See.[^a] And.[^b]\n\n${old}\n\n[^a]: ${item}`, 'an HTML comment that starts at line 15', 13],
    ['never closed', `See the notes.[^a] And the old contract.[^b]\n\n${old}\n\n[^a]: <!-- notes, never closed`, 'an HTML comment that starts at line 13', 13],
    ['reopened', `See the notes.[^a] And the old contract.[^b]\n\n${old}\n\n[^a]: <!-- a --> <!-- b`, 'an HTML comment reopened at line 13 by a `<!--` after its `-->`', 13],
  ];
  for (const [name, notes, block, at] of cases) {
    const text = page(notes);
    const table = parseTable(text, HEADERS.unknowns);
    assert.equal(table.found, false, `${name}: a table GitHub hides was read`);
    assert.deepEqual(table.problems, [], name);
    assert(refusal(text).includes(`: its table stands in a footnote definition, and GitHub shows the footnotes below the body, where ${block} in the footnote definition at line ${at} is left open and hides what follows it, so no check reads its rows`), name);
  }
  // A footnote GitHub shows before it keeps its table.
  const before = page(`See.[^b] And.[^a]\n\n${old}\n\n[^a]: ${item}`);
  assert.equal(parseTable(before, HEADERS.unknowns).line, 9);
  assert.deepEqual(statuses(before), [['U-1', 'CLOSED']]);
});

// Finding 3: GitHub counts `[^label]` as a reference only where it is text - not in a code span, a
// link, an autolink or raw HTML, and not behind a backslash - and drops a definition nothing refers
// to, with its table. The reader counted every `[^label]` it saw.
test('a footnote is referred to only where GitHub reads a reference', () => {
  const fn = `[^old]: The first contract, kept for the record:\n\n${padBy(4, ARCHIVED)}`;
  const none = [
    'Footnotes are written `[^old]` here.',
    'Footnotes are `written\n[^old]` here.',
    'Footnotes are ``a ` [^old]`` here.',
    'The contract was narrowed.<!-- [^old] -->',
    'A comment <!-- a\n[^old] --> here.',
    'A link [^old](https://example.com) here.',
    'An autolink <https://example.com/[^old]> here.',
    'A tag <span title="[^old]">x</span> here.',
    'A processing instruction <?x [^old] ?> here.',
    'Escaped \\[^old] here.',
    'Escaped close [^old\\] here.',
  ];
  for (const body of none) assert.deepEqual(statuses(page(`${body}\n\n${fn}`)), [], body);
  const counted = [
    'A lone ` then [^old] here.',
    '### Heading [^old]',
    'A ref [^old] then `code`.',
    'Not escaped \\\\[^old] here.',
    'Escaped caret [\\^old] here.',
    'In a cell:\n\n| a | b |\n|---|---|\n| `x` | [^old] |',
    'Code across a pipe:\n\n| a | b |\n|---|---|\n| `x | [^old]` | y |',
    'A ref [^old] (x) here.',
  ];
  for (const body of counted) assert.deepEqual(statuses(page(`${body}\n\n${fn}`)), [['U-1', 'CLOSED']], body);
  // Read in time linear in the paragraph, whatever it opens and never closes; each answer checked on
  // GitHub's renderer at a small size.
  // Timed against itself (equalWork), not against 2 s (FP-042's flake class, as above). A processing
  // instruction, CDATA or a declaration with no end keeps any later one of its kind from being tried, as
  // cmark-gfm's flags do; a port without the flag read 100 KB of `<? a ` in 9 s, and no flood here held one
  // (the re-review of ef0eb1c, 2026-11-09, C36f-F1).
  const long = [
    [(k) => `[^old] ${Array.from({ length: k }, (_, i) => `${'`'.repeat((i % 60) + 1)}x`).join(' ')}`, 4_000],
    [(k) => `A ${'<!-- '.repeat(k)}[^old]`, 200_000],
    [(k) => `A ${'<? a '.repeat(k)}[^old]`, 20_000],
    [(k) => `A ${'<![CDATA[ a '.repeat(k)}[^old]`, 10_000],
    [(k) => `A ${'<!A '.repeat(k)}[^old]`, 200_000],
    [(k) => `${'<a x="'.repeat(k)} [^old]`, 100_000],
    [(k) => `${'[^abc '.repeat(k)}[^old]`, 100_000],
  ];
  for (const [body, size] of long) {
    const name = body(12).slice(0, 12);
    const { superlinear, result } = equalWork(body, (text) => statuses(page(`${text}\n\n${fn}`)), { size });
    assert.deepEqual(result, [['U-1', 'CLOSED']], name);
    assert.equal(superlinear, null, `${name}: ${superlinear}`);
  }
});

// Finding 4: of two nested definitions both referred to, GitHub shows each in the order of its first
// reference, and a line belongs to the innermost; the reader gave the outer one's place to them all.
test("a line of nested footnotes is the innermost one's, shown in that one's order", () => {
  const text = page(`See [^b] and [^a].\n\n[^a]: Archived:\n\n${padBy(4, ARCHIVED)}\n\n    [^b]: Live:\n\n${padBy(8, liveTable('OPEN'))}`);
  const read = parseTable(text, HEADERS.unknowns);
  assert.equal(read.line, 15);
  assert.deepEqual(read.rows.map((r) => [r.ID, r.Status]), [['U-1', 'OPEN']]);
});

// Finding 2: a table GitHub shows that the header search passes over was left where it stood, and a
// new one written beside it, its rows numbered from the first id again - a second U-1 on the page.
test('the writers refuse, writing nothing, beside a table GitHub shows and no check reads', () => {
  const bare = (row) => row.replace(/^\|\s?/, '').replace(/\s?\|$/, '');
  const lines = [...U_TABLE.split('\n'), uRow('U-1', 'CLOSED'), uRow('U-2', 'OPEN')];
  const cases = [
    ['no outer pipes', lines.map(bare).join('\n'), 'its header has no outer pipes', 'Write the header between pipes'],
    ['a block quote', lines.map((l) => `> ${l}`).join('\n'), 'it stands in a block quote', 'Move it out of the quote'],
    ['carriage returns alone', lines.join('\r'), 'its lines end with a carriage return alone, which GitHub reads as a line end and the kit does not', 'End its lines with LF or CR LF'],
    ["a list item's marker", `- ${[lines[0], ...lines.slice(1).map((l) => `  ${l}`)].join('\n')}`, "its header starts on the line of a list item's marker or a footnote definition's label", 'Start the header on a line of its own'],
    ["a footnote's label", `See.[^x]\n\n[^x]: ${[lines[0], ...lines.slice(1).map((l) => `    ${l}`)].join('\n')}`, "its header starts on the line of a list item's marker or a footnote definition's label", 'Start the header on a line of its own'],
  ];
  for (const [name, body, reason, remedy] of cases) {
    const text = page(body);
    assert.equal(parseTable(text, HEADERS.unknowns).found, false, name);
    const line = name === "a footnote's label" ? 7 : 5;
    // Of a table ended by carriage returns alone the kit cannot tell whether GitHub shows it (F-5).
    const says = name === 'carriage returns alone'
      ? `the table at line ${line} cannot be judged: ${reason}, so no check can tell whether GitHub shows it. `
        + `A new table could stand beside it and number its own rows from the first id again. ${remedy}, then run again.`
      : `the table at line ${line} is shown on GitHub, but no check reads it: `
        + `${reason}. A new table would stand beside it and number its own rows from the first id again. ${remedy}, then run again.`;
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: ${says}`, name);
  }
  // The evidence and sources tables alike, before a collection and in either writer.
  const [eHead, eDelimiter] = EVIDENCE_HEAD.split('\n');
  const evidence = `# Evidence\n\n${[eHead, eDelimiter, eRow('E-01')].map(bare).join('\n')}\n`;
  assert.match(refusal(evidence, PATHS.evidence), /: the table at line 3 is shown on GitHub, but no check reads it: its header has no outer pipes\./);
  const dir = makeProject();
  writeText(resolve(dir, PATHS.evidence), evidence);
  assert.throws(() => assertTablesWritable(dir), (err) => err.code === 'TABLE_HIDDEN');
  const sources = `# Sources\n\n${[tableRow(HEADERS.sources), `|${HEADERS.sources.map(() => '---').join('|')}|`, tableRow(['https://a.invalid/', 'P', 'T', '2026-11-07', 'U-1'])].map((l) => `> ${l}`).join('\n')}\n`;
  writeText(resolve(dir, PATHS.sources), sources);
  assert.throws(() => upsertRow(dir, PATHS.sources, HEADERS.sources, ['https://a.invalid/', 'P', 'T2', '2026-11-08', 'U-1']),
    (err) => err.code === 'TABLE_HIDDEN' && /it stands in a block quote/.test(err.message));
  assert.equal(readText(resolve(dir, PATHS.sources)), sources, 'the sources were written');
  // A table of other columns is not the one the writer starts.
  assert.equal(tableHidden(page('a | b\n--|--\nc | d'), HEADERS.unknowns), null);
});

// Finding 5: a file that ends inside an HTML block GitHub never closes - `<pre>`, `<script>`, `<?`,
// `<![CDATA[` and the like - holds what is written at its end, and GitHub shows no table there; the
// writer started its table inside the block.
test('a file that ends inside an HTML block never closed takes no table at its end', () => {
  for (const opener of ['<pre>', '<script>', '<?php', '<![CDATA[']) {
    const text = `${opener}\ncurl -s https://api.example.com/limits\n\n## Unknowns\n`;
    assert.equal(tableHidden(text, HEADERS.unknowns)?.open, true, opener);
    assert(refusal(text).includes(': the file ends inside an HTML block that starts at line 1 and is never closed, so a table in it is not read, and a row written at its end would be in it too. '), opener);
  }
  const table = parseTable(page(`<pre>\ncurl -s https://api.example.com/limits\n\n${liveTable('OPEN')}`), HEADERS.unknowns);
  assert.equal(table.found, false);
  const named = splits(table);
  assert.equal(named.length, 1, JSON.stringify(table.problems));
  assert.equal(named[0].line, 8);
  assert.match(named[0].detail, /is not shown as a table on GitHub: an HTML block that starts at line 5 is never closed/, named[0].detail);
  // In a list item the block ends with the item, and GitHub shows a table at column 0 below it.
  assert.equal(tableHidden(page('- <pre>\n  curl -s https://api.example.com/limits'), HEADERS.unknowns), null);
  assert.deepEqual(statuses(page(`- <pre>\n  curl -s https://api.example.com/limits\n\n${liveTable('OPEN')}`)), [['U-1', 'OPEN']]);
});

// What GitHub shows of footnote definitions, as `gh api markdown` (gfm) rendered each body on
// 2026-11-07: a case is [id, body, the labels of the definitions GitHub showed, in order, the
// definitions]. GitHub counts a reference as cmark-gfm's inline parser reads one, and the reader
// judged it by a pattern (F-2, F-3); a definition nothing counted refers to is not shown, nor its table.
const B = '\\';
const KEPT = ['[^old]: Kept.'];
const own = (...labels) => labels.map((label) => `[^${label}]: Kept.`);
const shownNotes = (text) => {
  const lines = text.split('\n');
  const read = hiddenLines(lines);
  const got = [];
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^\[\^([^\] \t\r\n]+)\]:/.exec(lines[i]);
    if (m && read.note[i]?.line === i + 1) got.push([read.note[i].order, m[1]]);
  }
  return got.sort((a, b) => a[0] - b[0]).map(([, label]) => label);
};
const shownCases = (cases) => {
  for (const [id, body, expected, defs = KEPT] of cases) {
    assert.deepEqual(shownNotes(`${body}\n\n${defs.join('\n\n')}\n`), expected, `${id}: ${JSON.stringify(body.slice(0, 60))}`);
  }
};

test('a footnote reference in an inline declaration is not counted, and only an uppercase name opens one', () => {
  shownCases([
    ['D1', 'A <!doctype [^old]> here.', ['old']],
    ['D2', 'A <!DOCTYPE [^old]> here.', []],
    ['D3', 'A <!X[^old]> here.', ['old']],
    ['D4', 'A <!X [^old]> here.', []],
    ['D5', 'A <!x [^old]> here.', ['old']],
    ['D6', 'A <!X\t[^old]> here.', []],
    ['D7', 'A <!X\n[^old]> here.', []],
    ['D8', 'A <!XY [^old] here.', ['old']],
    ['D9', 'A <!X1 [^old]> here.', ['old']],
  ]);
});

test('a footnote reference followed by an inline link is link text, wherever GitHub reads the link', () => {
  shownCases([
    ['K1', 'A [^old](not a link here.', ['old']],
    ['K2', 'A [^old](a b) here.', ['old']],
    ['K3', 'A [^old](url) here.', []],
    ['K4', 'A [^old]() here.', []],
    ['K5', 'A [^old](<a b>) here.', []],
    ['K6', 'A [^old]( url "t" ) here.', []],
    ['K7', 'A [^old](url\n) here.', []],
    ['K8', 'A [^old](a(b)c) here.', []],
    ['K9', 'A [^old](a(b c) here.', ['old']],
    ['K10', "A [^old](url 't') here.", []],
    ['K11', 'A [^old](url (t)) here.', []],
    ['K12', 'A [^old](url"t") here.', []],
    ['K13', 'A [^old](\n) here.', []],
    ['K14', 'A [^old](url "t"x) here.', ['old']],
    ['K15', 'A [^old](<a) here.', ['old']],
    ['K16', `A [^old](a${B})b) here.`, []],
    ['K17', 'A [^old](url', ['old']],
    ['K18', 'A [^old](u "t\nt") here.', []],
    ['K19', `A [^old](${'('.repeat(33)}x${')'.repeat(33)}) here.`, ['old']],
    ['K20', `A [^old](${'('.repeat(32)}x${')'.repeat(32)}) here.`, []],
    ['K21', 'A [^old](<a>) here.', []],
    ['K22', 'A [^old](a\x01b) here.', []],
  ]);
});

test("a footnote reference's label is GitHub's: text up to a code span or inline HTML, escapes and entities read", () => {
  shownCases([
    ['L5', 'See [^a`b] here.', ['a`b'], own('a`b')],
    ['L5x', 'See [^a`b] here.', [], own('a')],
    ['L5c', 'See [^a`x`b] here.', [], own('a`x`b')],
    ['L5d', 'See [^a`x`b] here.', ['a'], own('a')],
    ['L5e', 'See [^a`b] and `c` here.', [], own('a`b')],
    ['L6', 'See [^a<b] here.', ['a<b'], own('a<b')],
    ['L6x', 'See [^a<b] here.', [], own('a')],
    ['L6c', 'See [^a<b>c] here.', [], own('a<b>c')],
    ['L6d', 'See [^a<b>c] here.', ['a'], own('a')],
    ['L6e', 'See [^a<http://x>b] here.', [], own('a<http://x>b')],
    ['L9', `See [^a${B}*b] here.`, [], own(`a${B}*b`)],
    ['L9x', `See [^a${B}*b] here.`, ['a*b'], own('a*b')],
    ['L10', 'See [^a*b*c] here.', ['a*b*c'], own('a*b*c')],
    ['L11', 'See [^a&amp;b] here.', [], own('a&amp;b')],
    ['L11x', 'See [^a&amp;b] here.', ['a&b'], own('a&b')],
    ['L3', 'See [^straße] here.', ['STRASSE'], own('STRASSE')],
    ['L3b', 'See [^ẞ] here.', ['ss'], own('ss')],
    ['L3c', 'See [^ας] here.', ['ΑΣ'], own('ΑΣ')],
  ]);
});

test('of a table row GitHub reads as many cells as its header has, and a reference beyond them is not counted', () => {
  const P = 'Text.\n\n| a | b |\n|---|---|\n';
  shownCases([
    ['R9', `${P}| x | y | [^old] |`, []],
    ['R9c', `${P}| x | [^old] |`, ['old']],
    ['R9d', `${P}x | y | [^old]`, []],
    ['R9e', `${P}| x | y ${B}| [^old] |`, ['old']],
    ['R9f', `${P}| x | y |\n| p | q | r [^old] |`, []],
  ]);
});

test('a footnote reference followed by a link reference GitHub defines is link text, and only then', () => {
  const X = '[x]: https://example.com';
  const S = 'See [^old][x] here.';
  shownCases([
    ['R12', `${S}\n\n${X}`, []],
    ['R12c', S, ['old']],
    ['R12d', `See [^old] [x] here.\n\n${X}`, ['old']],
    ['R12e', `See [^old][X] here.\n\n${X}`, []],
    ['R12f', `${S}\n\n> ${X}`, []],
    ['R12g', `${S}\n\ntext\n${X}`, ['old']],
    ['R12h', `${X}\n${S}`, []],
    ['R12i', `${S}\n\n    ${X}`, ['old']],
    ['R12j', `${S}\n\n[x]:\nhttps://example.com`, []],
    ['R12k', `${S}\n\n[x]: <>`, []],
    ['R12l', `${S}\n\n[x]:`, ['old']],
    ['R12m', 'See [^old][x y] here.\n\n[x   y]: /u', []],
    ['R12n', `${S}\n\n[x]: /u "t" junk`, ['old']],
    ['R12o', `${S}\n\n[x]: /u\n"t" junk`, []],
    ['R12p', 'See [^old][^y] here.', ['old']],
    ['R12q', S, [], ['[^old]: Kept.\n\n[x]: /u']],
    ['R12r', `${S}\n\n- [x]: /u`, []],
    ['R12s', `${S}\n\n${FENCE}\n[x]: /u\n${FENCE}`, ['old']],
    ['R12t', 'See [^old][x y] here.\n\n[x\ny]: /u', []],
    ['R12u', `${S}\n\n[x]: /u\n===`, []],
    ['R12v', `${S}\n\n[x]: /u\n| a |\n|---|`, ['old']],
    ['R12w', `See [^old][x${B}]] here.\n\n[x${B}]]: /u`, []],
  ]);
});

test('a footnote label holds what GitHub merges into one text: spaces trimmed, no break, no code, no HTML', () => {
  shownCases([
    ['W1', 'See [^ab ] here.', ['ab'], own('ab')],
    ['W2', 'See [^ ab] here.', ['ab'], own('ab')],
    ['W3', 'See [^a b] here.', [], own('a')],
    ['W4', 'See [^a\nb] here.', ['a'], own('a')],
    ['W5', 'See [^a\t] here.', ['a'], own('a')],
    ['W6', 'See [^a~~b~~] here.', ['a~~b~~'], own('a~~b~~')],
    ['W7', 'See [^a!b] here.', ['a!b'], own('a!b')],
    ['W8', 'See [^a_b_] here.', ['a_b_'], own('a_b_')],
    ['W9', 'See [^a&#38;b] here.', ['a&b'], own('a&b')],
    ['W12', 'See [^`x`] here.', [], own('x')],
    ['W13', 'See [^a`b`] here.', ['a'], own('a')],
    ['W14', `See [^a${B}${B}] here.`, [`a${B}`], own(`a${B}`)],
    ['W15', 'See [^a<!-- x -->b] here.', ['a'], own('a')],
    ['W16', 'See [^a <b>] here.', ['a'], own('a')],
    ['W17', 'See [^www.x.com] here.', ['www.x.com'], own('www.x.com')],
  ]);
});

test('a footnote reference is counted where GitHub reads one: not in a comment, a link target or a reference GitHub defines', () => {
  shownCases([
    ['V1', 'See <!-- a -- b [^old] --> here.', []],
    ['V2', 'See <!---- x [^old] --> here.', []],
    ['V3', 'See <!--> [^old] --> here.', ['old']],
    ['V3b', 'See <!---> [^old] --> here.', ['old']],
    ['V3c', 'See <!----> [^old] here.', ['old']],
    ['V3d', 'See <!-- a - b [^old] --> here.', []],
    ['V4', 'See [^a[^b]c] here.', ['a'], own('a', 'b', 'c')],
    ['V4b', 'See [^a[^b]c] and [^b] here.', ['a', 'b'], own('a', 'b')],
    ['V4c', 'See [^a[x]c] here.', [], own('a', 'a[x]c')],
    ['V5', 'See [^old][] here.', ['old']],
    ['V6', 'See [^old] here.\n\n[ ^old]: /u', []],
    ['V6b', 'See [^old][] here.\n\n[ ^old]: /u', []],
    ['V6c', 'See [^old][y] here.\n\n[ ^old]: /u', ['old']],
    ['V7', 'See [link](/u[^old]) here.', []],
    ['V7b', 'See [link](/u "t [^old]") here.', []],
    ['V7c', 'See ![i](/u[^old]) here.', []],
    ['V7d', 'See [a [^old] b](/u) here.', ['old']],
    ['V7e', 'See here.\n\n[x]: /u[^old]', []],
    ['V7f', 'See ![a [^old] b](/u) here.', ['old']],
    ['V7g', 'See [a [^old] b][x] here.\n\n[x]: /u', ['old']],
    ['V7h', 'See [a [^old] b][zz] here.', ['old']],
    ['V8', 'See [&#94;a] here.', ['a'], own('a')],
    ['V8b', `See [${B}^a] here.`, ['a'], own('a')],
    ['V8c', 'See [&Hat;a] here.', ['a'], own('a')],
    ['V9', 'See [^a![i](u)b] here.', ['a'], own('a')],
    ['V9b', 'See [^a[l](/u)b] here.', [], own('a')],
    ['V10', 'See [^ı] here.', [], own('i')],
    ['V10b', 'See [^I] here.', [], own('ı')],
    ['V10c', 'See [^İ] here.', ['i̇'], own('i̇')],
    ['V11', `See [^a${B}\nb] here.`, ['a'], own('a')],
    ['V12', 'See [^a  \nb] here.', ['a'], own('a')],
    ['V13', 'See [^a&#0;] here.', ['a�'], own('a�')],
    ['V14', 'See [^&#x41;b] here.', ['ab'], own('ab')],
    ['V15', 'See [^a&nbsp;] here.', [], own('a')],
    ['V16', '| a [^old] |\n|---|', ['old']],
    ['V17', 'T [^old]\n===', ['old']],
    ['V18', 'See *a [^old]* here.', ['old']],
    ['V19', 'See [[^old]](/u) here.', ['old']],
    ['V20', '[x]: /u "t"\nSee [^old][x] here.', []],
    ['V21', '[x]: /u\n"t"\nSee [^old][x] here.', []],
    ['V22', 'See [^old][^zz] here.', ['old']],
    ['V23', 'See [^old]\n[x] here.\n\n[x]: /u', ['old']],
  ]);
});

test('a footnote label reads numeric references of up to eight digits, and up to 1000 bytes of text', () => {
  const a = (n) => 'a'.repeat(n);
  const e = (n) => 'é'.repeat(n);
  shownCases([
    ['E1', 'See [^&#0000065;b] here.', ['ab'], own('ab')],
    ['E2', 'See [^&#00000065;b] here.', ['ab'], own('ab')],
    ['E3', 'See [^&#000000065;b] here.', [], own('ab')],
    ['E4', 'See [^&#x000041;b] here.', ['ab'], own('ab')],
    ['E5', 'See [^&#x0000041;b] here.', ['ab'], own('ab')],
    ['E6', 'See [^&#x00000041;b] here.', ['ab'], own('ab')],
    ['E7', 'See [^&#x000000041;b] here.', [], own('ab')],
    ['E8', 'See [&#x5E;a] here.', ['a'], own('a')],
    ['E9', 'See [^a][^b] here.', ['a', 'b'], own('a', 'b')],
    ['E10', 'See [^a][b] here.\n\n[b]: /u', [], own('a')],
    ['E11', 'See [^a&#xD800;] here.', ['a�'], own('a�')],
    ['E12', 'See [^a&#x110000;] here.', ['a�'], own('a�')],
    ['E13', `See [^${a(999)}] here.`, [a(999)], own(a(999))],
    ['E14', `See [^${a(1000)}] here.`, [a(1000)], own(a(1000))],
    ['E14b', `See [^${a(1001)}] here.`, [], own(a(1001))],
    ['E14c', `See [^${e(500)}] here.`, [e(500)], own(e(500))],
    ['E14d', `See [^${e(501)}] here.`, [], own(e(501))],
    ['E15', `See [^${a(1000)}] here.\n\n[ ^${a(1000)}]: /u`, [a(1000)], own(a(1000))],
    ['E16', 'See [^a&ampb] here.', ['a&ampb'], own('a&ampb')],
  ]);
});

test('`![^` opens no image: the `!` is text, and a link it starts deactivates the brackets before it', () => {
  shownCases([
    ['X1', 'See [^b ![^a](u)] here.', [], own('a', 'b')],
    ['X2', 'See ![^a] here.', ['a'], own('a')],
    ['X3', 'See ![^a](u) here.', [], own('a')],
    ['X4', 'See [^b ![x](u)] here.', ['b'], own('b')],
    ['X5', 'See ![&#94;a] here.', ['a'], own('a')],
    ['X6', 'See [^b ![&#94;a](u)] here.', ['b'], own('a', 'b')],
    ['X7', 'See [^b ![^a]] here.', [], own('a', 'b')],
  ]);
});

// GitHub's autolink extension runs a URL from `http://`, `https://`, `ftp://` or `www.` to the next
// space or `<`, then trims trailing punctuation but not `]`, so a reference written straight after a
// URL is part of the link - when no bracket is open before it.
test('a footnote reference written straight after a URL is in the link GitHub makes of it, and not counted', () => {
  shownCases([
    ['A1', 'See https://example.com/page[^old] here.', []],
    ['A2', 'See https://example.com/page [^old] here.', ['old']],
    ['A3', 'See www.example.com[^old] here.', []],
    ['A4', 'See xwww.example.com[^old] here.', ['old']],
    ['A5', 'See https://localhost[^old] here.', []],
    ['A6', 'See [x https://example.com/[^old]] here.', ['old']],
    ['A7', 'See https://example.com/a_b[^old] here.', []],
    ['A8', 'See https://ex_ample.com[^old] here.', ['old']],
    ['A9', 'See (https://example.com)[^old] here.', []],
    ['A10', 'See https://example.com/[^old]. here', []],
    ['A11', 'See ftp://example.com[^old] here.', []],
    ['A12', 'See HTTPS://example.com[^old] here.', []],
    ['A13', 'See https://example.com<b>[^old] here.', ['old']],
    ['A14', 'See *https://example.com[^old]* here.', []],
    ['A15', 'See user@example.com[^old] here.', ['old']],
    ['A16', 'See mailto:x@example.com[^old] here.', ['old']],
    ['A17', '| a |\n|---|\n| https://example.com[^old] |', []],
    ['A18', 'See https://x[^old] here.', []],
    ['A19', 'See xhttps://example.com[^old] here.', ['old']],
    ['A20', 'See (www.example.com)[^old] here.', []],
    ['A21', 'See https://example.com[^old]: here.', []],
    ['A22', 'See www.example[^old] here.', []],
    ['A23', 'See https://example.com/x&amp;[^old] here.', []],
    ['A24', 'See *www.example.com[^old] here.', []],
    ['A25', 'See [a] https://example.com[^old] here.', []],
    ['A26', 'See [a https://example.com[^old] here.', ['old']],
    ['A27', 'See http:/example.com[^old] here.', ['old']],
    ['A28', 'See https://-[^old] here.', ['old']],
    ['A29', 'See https://a.b_c[^old] here.', ['old']],
    ['A30', 'See https://a_b.c.d[^old] here.', []],
    ['A31', 'See https://example.com)[^old] here.', []],
    ['A32', 'See www.x_y.com[^old] here.', ['old']],
    ['A33', `See https://ex${B}ample.com[^old] here.`, []],
    ['A34', 'See https://![^old] here.', ['old']],
  ]);
});

test('the autolink extension starts where GitHub starts one, ends where GitHub ends one, and only outside brackets', () => {
  shownCases([
    ['Y1', 'See [a](u)https://example.com[^old] here.', []],
    ['Y2', 'See [a [b](u) https://example.com[^old] here.', ['old']],
    ['Y3', 'See [^a] https://example.com[^old] here.', ['a'], own('a', 'old')],
    ['Y5', 'See https://example.com[^old<b>] here.', []],
    ['Y8', 'See ~www.example.com[^old] here.', []],
    ['Y9', 'See "www.example.com[^old] here.', ['old']],
    ['Y10', '# See https://example.com[^old]', []],
    ['Y11', 'See\nwww.example.com[^old] here.', []],
    ['Y14', 'See:https://example.com[^old] here.', []],
    ['Y15', 'See 1https://example.com[^old] here.', []],
    ['Y16', 'See wwww.example.com[^old] here.', ['old']],
    ['Y17', 'See https://example.com/&amp;[^old] here.', []],
    ['Y18', 'See https://example.com/`x`[^old] here.', []],
    ['Y19', 'See https://é_x.com[^old] here.', []],
    ['Y20', 'See [^a] here.\n\n[^a]: At https://example.com[^old] too.', ['a'], KEPT],
    ['Y21', 'See [^a]https://example.com[^old] here.', ['a'], own('a', 'old')],
    ['Y22', 'See https://example.com] [^old] here.', ['old']],
    ['Y23', 'See ![www.example.com[^old]](u) here.', ['old']],
    ['Y24', 'See https://example.com\n[^old] here.', ['old']],
    ['Z1', 'See https://a_b.c.d.e.f.g.h.i.j.k.l.m_n[^old] here.', []],
    ['Z2', 'See https://a_b.c.d.e.f.g.h.i.j.k_n[^old] here.', ['old']],
    ['Z3', 'See https://a_b.c.d.e.f.g.h.i.j.k.l_n[^old] here.', ['old']],
    ['Z4', 'See https://#x[^old] here.', ['old']],
    ['Z5', 'See https:///x[^old] here.', ['old']],
    ['Z6', 'See https://?x[^old] here.', ['old']],
    ['Z7', 'See www.a_b.c.d.e.f.g.h.i.j.k.l.m_n[^old] here.', []],
    ['Z8', 'See https://é.com[^old] here.', []],
    ['Z9', 'See https://a.é_b[^old] here.', []],
  ]);
});

// F-3: the reader counted references GitHub does not - in a cell beyond the header's, and one followed
// by a link reference defined - and read the table of the definition it named; and F-2: it missed
// ones GitHub counts, after a lowercase `<!doctype` and before a `(` that opens no link.
test('a footnote definition is shown, and its table read, only for a reference GitHub counts', () => {
  const fn = `[^old]: The first contract, kept for the record:\n\n${padBy(4, ARCHIVED)}`;
  for (const body of ['| Note | Seen |\n|---|---|\n| a | b | [^old] |', 'See [^old][x].\n\n[x]: https://example.com']) {
    const text = page(`${body}\n\n${fn}`);
    assert.equal(parseTable(text, HEADERS.unknowns).found, false, body);
    assert.ok(refusal(text).includes('that nothing refers to'), body);
  }
  const notes = (line) => page(`${line}\n\n[^live]: The live contract:\n\n${padBy(4, liveTable('OPEN'))}\n\n[^old]: The first contract:\n\n${padBy(4, ARCHIVED)}`);
  for (const line of ['Live <!doctype [^live]> and the old one.[^old]', 'The live contract[^live](as of 2026-11-01) and the first one.[^old]']) {
    assert.deepEqual(statuses(notes(line)), [['U-1', 'OPEN']], line);
  }
});

// GitHub decodes every HTML5 entity name in a reference's label, and the kit knows a few: a label
// holding another name may or may not name the definition whose label has the character itself.
test('a footnote reference whose label holds an entity name the kit does not know leaves its footnotes unjudged', () => {
  for (const [ref, label] of [['a&eacute;', 'aé'], ['a&bogus;', 'a&bogus;']]) {
    const name = ref.slice(1);
    const text = page(`See the contract.[^${ref}]\n\n[^${label}]: The contract:\n\n${padBy(4, ARCHIVED)}`);
    const named = splits(parseTable(text, HEADERS.unknowns));
    assert.deepEqual(named.map((p) => p.line), [5], ref);
    assert.equal(named[0].detail, `\`[^${ref}]\` refers to a footnote by a label holding \`${name}\`, which GitHub reads as a character if it names an HTML entity, and the kit knows too few entities to tell, so no check can tell which footnote GitHub shows the table in - write the character itself or a numeric reference`);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: \`[^${ref}]\` at line 5 refers to a footnote by a label holding \`${name}\`, which GitHub reads as a character if it names an HTML entity, and the kit knows too few entities to tell, so no check can tell which footnote definitions GitHub shows, or in what order. Write the character itself or a numeric reference, then run again.`);
  }
  // A table in the body is shown first whichever definitions GitHub shows.
  const text = page(`See.[^a&eacute;]\n\n[^aé]: Note.\n\n${liveTable('OPEN')}`);
  assert.deepEqual(statuses(text), [['U-1', 'OPEN']]);
  assert.equal(tableHidden(text, HEADERS.unknowns), null);
});

// F-4 and H7: GitHub's page is one HTML document, so a comment left open where an HTML block ends -
// a block of any type - hides what follows it, up to a later `-->` or `--!>` in raw HTML; a body
// comment hides the footnotes, which GitHub shows below the body, and one in a footnote hides the
// footnotes after it. The reader followed a comment only in a block that starts with `<!--`.
test('a comment left open in an HTML block of any type hides what follows it, as GitHub hides it', () => {
  const T = liveTable('OPEN');
  const blocks = (lines) => page(lines.join('\n'));
  const shown = [
    ['T8', ['<div>', '<!-- hidden -->', '</div>', '', T]],
    ['T9', ['<span title="<!--">', '', T]],
    ['T9b', ['<div title="<!--">', '</div>', '', T]],
    ['T10', ['<?x', '<!-- hidden', '?>', '', T]],
    ['T11', ['<!X', '<!-- hidden', '>', '', T]],
    ['T12', ['<![CDATA[', '<!-- hidden', ']]>', '', T]],
    ['T16', ['<!-- a --> <!-- b', '', '<div>', '--!>', '</div>', '', T]],
    ['T18', ['Notes.[^a]', '', '[^a]: Note.', '', '    <div>', '    <!-- hidden', '    </div>', '', T]],
    ['T21', ['A <!-- b', '', T]],
    ['T23', ['<pre><!-- a --></pre>', '', T]],
    ['R3', ['<span', '', T]],
    ['H7', ['Notes.[^a]', '', '<!-- one --> <!-- two', '', '[^a]: Note.', '', padBy(4, T), '', '<!-- three -->'], 11],
    ['H7c', ['Notes.[^a]', '', '[^a]: Note.', '', '    <!-- one --> <!-- two', '', T], 11],
  ];
  for (const [id, lines, line] of shown) {
    const table = parseTable(blocks(lines), HEADERS.unknowns);
    assert.deepEqual(table.rows.map((r) => [r.ID, r.Status]), [['U-1', 'OPEN']], id);
    if (line) assert.equal(table.line, line, id);
  }
  const hidden = [
    ['T1', ['<pre>', '<!-- hidden', '</pre>', '', T]],
    ['T2', ['<!-- a --> <!-- b', '', T]],
    ['T6', ['<div>', '<!-- hidden', '</div>', '', T]],
    ['T6b', ['<div>', '<!-- hidden', '</div>', '', T, '', '<!-- x -->']],
    ['T7', ['<span>', '<!-- hidden', '', T]],
    ['T13', ['<script>', '<!-- hidden', '</script>', '', T]],
    ['T14', ['<textarea>', '<!-- hidden', '</textarea>', '', T]],
    ['T14b', ['<style>', '<!-- hidden', '</style>', '', T]],
    ['T15', ['- <div>', '  <!-- hidden', '- next', '', T]],
    ['T15b', ['> <div>', '> <!-- hidden', 'not quoted', '', T]],
    ['T16b', ['<!-- a --!>', '', T, '', '<!-- b -->']],
    ['T19', ['Notes.[^a]', '', '<div>', '<!-- hidden', '</div>', '', '[^a]: Note.', '', padBy(4, T)]],
    ['T20', ['<noscript>', '<!-- hidden', '</noscript>', '', T]],
    ['T22', ['<span>', '<!-- hidden', T]],
    ['T24', ['<div>', '<!-- a --> <!-- b', '</div>', '', T]],
    ['R1', ['<div', '', T]],
    ['R2', ['<div title="x', '', T]],
    ['H7b', ['Notes.[^a]', '', '<!-- one --> <!-- two', '', '[^a]: Note.', '', padBy(4, T)]],
  ];
  for (const [id, lines] of hidden) {
    const text = blocks(lines);
    assert.equal(parseTable(text, HEADERS.unknowns).found, false, id);
    refusal(text);
  }
  const twice = blocks(['<div>', '<!-- hidden', '</div>', '', liveTable('OPEN'), '', '<div>', '-->', '</div>', '', liveTable('CLOSED')]);
  assert.deepEqual(statuses(twice), [['U-1', 'CLOSED']], 'T17');
  // Of footnotes, the comment left open is named by the definition it is in.
  const inNote = (at, line) => `: its table stands in a footnote definition, and GitHub shows the footnotes below the body, where an HTML comment reopened at line ${line} by a \`<!--\` after its \`-->\` in the footnote definition at line ${at} is left open and hides what follows it, so no check reads its rows`;
  const h6a = blocks(['Notes.[^a] More.[^c]', '', '<!-- one --> <!-- two', '', '[^a]: First note.', '', '    <!-- three --> <!-- four', '', '<!-- five -->', '', '[^c]: Archived contract.', '', padBy(4, ARCHIVED)]);
  assert.ok(refusal(h6a).includes(inNote(9, 11)), refusal(h6a));
  const h6c = `# Discovery\n\n## Unknowns\n\nB.[^b] C.[^c] A.[^a]\n\n[^a]: A note.\n\n    <!-- x --> <!-- y\n\n    [^b]: B note.\n\n        <!-- p --> <!-- q\n\n    <!-- z -->\n\n[^c]: C note.\n\n${padBy(4, ARCHIVED)}\n`;
  assert.ok(refusal(h6c).includes(inNote(11, 13)), refusal(h6c));
});

// The kit reads only the HTML blocks, and a tag or a comment one leaves open hid all that followed.
// GitHub's page is one HTML stream: the browser ends a tag at the next `>` or quote mark GitHub writes
// after it, and a comment at a `-->` in a paragraph's raw HTML or in a footnote. A table the kit hid
// was shown first, and a later one read in its place (commit G; each shape rendered by GitHub).
test('a table a tag or a comment left open hides, which GitHub may show first, cannot be judged, and the writers refuse', () => {
  const T = liveTable;
  const tag = (at) => `an HTML tag that starts at line ${at} is left open where its HTML block ends, and the browser ends it at the next \`>\` or quote mark GitHub writes, which can come before the table`;
  const comment = (at, closer) => `an HTML comment reopened at line ${at} by a \`<!--\` after its \`-->\` is left open where its HTML block ends, and the \`-->\` at line ${closer} may close it on GitHub before the table`;
  const remedy = (reason) => (reason.startsWith('an HTML tag') ? 'close the tag inside its block' : 'close the comment inside its block');
  // [shape, lines, the header in doubt, the table the checks read (0: none), why]
  const doubted = [
    ['paragraph first', ['<div', '', 'Para.', '', T('OPEN'), '', '<div>', '</div>', '', T('CLOSED')], 9, 16, tag(5)],
    ['inline comment', ['<!-- a --> <!-- b', '', 'Text <!-- c --> more.', '', T('OPEN'), '', '<!-- d -->', '', T('CLOSED')], 9, 15, comment(5, 7)],
    ["' text", ["<div title='x", '', "It's text.", '', T('OPEN'), '', "<div title='y'>", '', T('CLOSED')], 9, 15, tag(5)],
    ['declaration', ['<div>', '<!x', '', 'Para.', '', T('OPEN'), '', '<div>', '', T('CLOSED')], 10, 16, tag(6)],
    ['comment over two lines', ['<!-- a --> <!-- b', '', 'Text <!-- c', '--> more.', '', T('OPEN'), '', '<!-- d -->', '', T('CLOSED')], 10, 16, comment(5, 8)],
    ['heading first', ['<div', '', '## Head', '', T('OPEN'), '', '<div>', '', T('CLOSED')], 9, 15, tag(5)],
    ['quote ends', ['> <div', '', T('OPEN'), '', '<div>', '', T('CLOSED')], 7, 13, tag(5)],
    ['footnotes below a tag', ['Notes.[^a]', '', '<div', '', '[^a]: Note.', '', padBy(4, T('OPEN'))], 11, 0, tag(7)],
    ['footnote comment', ['Notes.[^a] More.[^c]', '', '[^a]: First.', '', '    <!-- x --> <!-- y', '', '    Text <!-- z --> more.', '', '[^c]: C.', '', padBy(4, T('OPEN'))], 15, 0, comment(9, 11)],
  ];
  for (const [shape, body, line, before, why] of doubted) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line], [before > 0, before], shape);
    const ahead = before ? ` before the table at line ${before} that the checks read` : '';
    assert.deepEqual(splits(table).map((p) => p.line), [line], shape);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${why}, so no check can tell whether GitHub shows it${ahead} - ${remedy(why)}`), splits(table)[0].detail);
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['doubt', line], shape);
    const Remedy = `${remedy(why)[0].toUpperCase()}${remedy(why).slice(1)}`;
    const then = before ? 'A row written now could go to the wrong table and repeat an id it holds.' : 'A new table could stand beside it and number its own rows from the first id again.';
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line ${line} cannot be judged: ${why}, so no check can tell whether GitHub shows it${ahead}. ${then} ${Remedy}, then run again.`, shape);
  }
  // The tag takes in the table written first after it, and a `-->` in text is written `--&gt;`: hidden.
  for (const [shape, body] of [
    ['table first', ['<div', '', T('OPEN'), '', '<div>', '</div>', '', T('CLOSED')]],
    ['text -->', ['<!-- a --> <!-- b', '', '-->', '', T('OPEN'), '', '<!-- -->', '', T('CLOSED')]],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual(table.rows.map((r) => [r.ID, r.Status]), [['U-1', 'CLOSED']], shape);
    assert.deepEqual(splits(table), [], shape);
    assert.equal(tableHidden(text, HEADERS.unknowns), null, shape);
  }
});

// What GitHub writes after a tag or a comment an HTML block leaves open may end it, and the browser then
// reads the next HTML block from text, where the kit read it inside the tag or the comment: a `<!--` or an
// open value there hid a table the kit read. And a table a tag hides that the header search passes over
// was not judged at all: GitHub showed it first, and a later one passed (commit G; each shape rendered by GitHub).
test('a table read after an HTML block the browser may read otherwise, or one a tag hides that the search passes over, cannot be judged', () => {
  const T = liveTable;
  const note = (table) => padBy(4, table);
  const later = (named, at) => `${named} is left open where its HTML block ends, and GitHub may close it before the HTML block at line ${at}, which the browser would then read otherwise`;
  const tag = (at) => `an HTML tag that starts at line ${at}`;
  const ends = (at) => `${tag(at)} is left open where its HTML block ends, and the browser ends it at the next \`>\` or quote mark GitHub writes, which can come before the table`;
  const reopened = (at) => `an HTML comment reopened at line ${at} by a \`<!--\` after its \`-->\``;
  // [shape, lines, the header in doubt, the table the checks read, why]
  const doubted = [
    ['a quote ends the value', ["<div title='x", '', "It's text.", '', '<div>', "<!-- '", '>', '', T('OPEN')], 13, 13, later(tag(5), 9)],
    ['an inline comment closes it', ['<!-- a --> <!-- b', '', 'Text <!-- c --> more.', '', '<div title="-->', '', T('OPEN')], 11, 11, later(reopened(5), 9)],
    ['the body, then a footnote', ["<div title='x", '', "It's text. Notes.[^a]", '', '<div>', "<!-- '", '>', '', '[^a]: Note.', '', note(T('OPEN'))], 15, 15, later(tag(5), 9)],
    ['a footnote, then the next', ['Notes.[^a] More.[^b]', '', '[^a]: First.', '', "    <div title='x", '', "    It's text.", '', '    <div>', "    <!-- '", '    >', '', '[^b]: B.', '', note(T('OPEN'))], 19, 19, later(tag(9), 13)],
    ['a pipeless table first', ['<div', '', 'Para.', '', 'ID | Unknown | Why it blocks the build | Status | Evidence', '---|---|---|---|---', 'U-1 | q | w | OPEN |', '', '<div>', '</div>', '', T('CLOSED')], 9, 16, ends(5)],
  ];
  for (const [shape, body, line, read, why] of doubted) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line], [true, read], shape);
    const remedy = why.startsWith('an HTML tag') ? 'close the tag inside its block' : 'close the comment inside its block';
    const ahead = read !== line ? ` before the table at line ${read} that the checks read` : '';
    assert.deepEqual(splits(table).map((p) => p.line), [line], shape);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${why}, so no check can tell whether GitHub shows it${ahead} - ${remedy}`), splits(table)[0].detail);
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['doubt', line], shape);
    const then = ahead ? 'A row written now could go to the wrong table and repeat an id it holds.' : 'A row written now could go to a table GitHub hides.';
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line ${line} cannot be judged: ${why}, so no check can tell whether GitHub shows it${ahead}. ${then} ${remedy[0].toUpperCase()}${remedy.slice(1)}, then run again.`, shape);
  }
  // With nothing written between the two HTML blocks, the browser reads the second as the kit does.
  const text = page(["<div title='x", '', '<div>', "<!-- '", '>', '', T('OPEN')].join('\n'));
  const table = parseTable(text, HEADERS.unknowns);
  assert.deepEqual(table.rows.map((r) => [r.ID, r.Status]), [['U-1', 'OPEN']]);
  assert.deepEqual(splits(table), []);
  assert.equal(tableHidden(text, HEADERS.unknowns), null);
});

// F-1: a table GitHub shows before the one the checks read, and that no check reads, was passed over
// once a later table was found: a row went to the later table, and its id could repeat one the first holds.
test('the writers refuse, writing nothing, while GitHub shows an unread table before the one the checks read', () => {
  const bare = (row) => row.replace(/^\|\s?/, '').replace(/\s?\|$/, '');
  const live = [...U_TABLE.split('\n'), uRow('U-1', 'CLOSED'), uRow('U-2', 'OPEN')];
  const shapes = [
    ['pipes', live.map(bare).join('\n'), 'its header has no outer pipes', 'Write the header between pipes'],
    ['quote', live.map((l) => `> ${l}`).join('\n'), 'it stands in a block quote', 'Move it out of the quote'],
    ['marker', `- ${[live[0], ...live.slice(1).map((l) => `  ${l}`)].join('\n')}`, "its header starts on the line of a list item's marker or a footnote definition's label", 'Start the header on a line of its own'],
  ];
  for (const [name, shape, reason, remedy] of shapes) {
    const forms = [
      [`${shape}\n\n## Archive (superseded contract)\n\n${ARCHIVED}`, 12],
      [`${shape}\n\nThe first contract is kept in a note.[^old]\n\n[^old]: Superseded.\n\n${padBy(4, ARCHIVED)}`, 14],
    ];
    if (name === 'quote') forms.push([`${shape}\n\n${U_TABLE}\n${uRow('U-3', 'OPEN')}`, 10]);
    for (const [body, at] of forms) {
      const text = page(body);
      const table = parseTable(text, HEADERS.unknowns);
      assert.equal(table.found, true, `${name} ${at}`);
      assert.deepEqual(splits(table).map((p) => p.line), [5], `${name} ${at}`);
      assert.ok(splits(table)[0].detail.endsWith(` is shown on GitHub before the table at line ${at} that the checks read, but no check reads it: ${reason} - ${remedy[0].toLowerCase()}${remedy.slice(1)}`), splits(table)[0].detail);
      assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['unread', 5], `${name} ${at}`);
      assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line 5 is shown on GitHub before the table at line ${at} that the checks read, but no check reads it: ${reason}. A row written now would go to the table at line ${at}, which GitHub shows after it, and could repeat an id the first one holds. ${remedy}, then run again.`, `${name} ${at}`);
    }
  }
  const cr = page(`${live.join('\r')}\n\n## Archive (superseded contract)\n\n${ARCHIVED}`);
  assert.equal(refusal(cr), 'refusing to write to research/DISCOVERY.md: the table at line 5 cannot be judged: its lines end with a carriage return alone, which GitHub reads as a line end and the kit does not, so no check can tell whether GitHub shows it before the table at line 9 that the checks read. A row written now could go to the wrong table and repeat an id it holds. End its lines with LF or CR LF, then run again.');
  // The evidence and sources tables alike, in either writer.
  const [eHead, eDelimiter] = EVIDENCE_HEAD.split('\n');
  const evidence = `# Evidence\n\n${[eHead, eDelimiter, eRow('E-01'), eRow('E-02')].map((l) => `> ${l}`).join('\n')}\n\n## Archive\n\n${eHead}\n${eDelimiter}\n${eRow('E-01')}\n`;
  assert.match(refusal(evidence, PATHS.evidence), /: the table at line 3 is shown on GitHub before the table at line 10 that the checks read, but no check reads it: it stands in a block quote\./);
  const sHead = [tableRow(HEADERS.sources), `|${HEADERS.sources.map(() => '---').join('|')}|`];
  const sRow = (url) => tableRow([url, 'P', 'T', '2026-11-07', 'U-1']);
  const sources = `# Sources\n\n${[...sHead, sRow('https://a.invalid/'), sRow('https://b.invalid/')].map((l) => `> ${l}`).join('\n')}\n\n## Archive\n\n${[...sHead, sRow('https://a.invalid/')].join('\n')}\n`;
  const dir = makeProject();
  writeText(resolve(dir, PATHS.sources), sources);
  assert.throws(() => upsertRow(dir, PATHS.sources, HEADERS.sources, ['https://b.invalid/', 'P', 'T2', '2026-11-08', 'U-1']),
    (err) => err.code === 'TABLE_HIDDEN' && /it stands in a block quote/.test(err.message));
  assert.equal(readText(resolve(dir, PATHS.sources)), sources, 'the sources were written');
});

// F-5: of a file whose lines end with a carriage return alone the kit cannot tell what GitHub shows,
// and the refusal said GitHub shows a table it hides.
test('a refusal over carriage returns alone says the table cannot be judged, not that GitHub shows it', () => {
  const cr = (lines) => page(lines.join('\n')).replace(/\n/g, '\r');
  for (const text of [
    cr(['No reference here.', '', '[^d]: Dropped.', '', padBy(4, liveTable('OPEN'))]),
    cr(['A reopened comment: <!-- see below', '', '<!-- one --> <!-- two', '', liveTable('OPEN'), '', '<!-- three -->']),
  ]) {
    const message = refusal(text);
    assert.doesNotMatch(message, /is shown on GitHub/, message);
    assert.match(message, /cannot be judged: its lines end with a carriage return alone/, message);
  }
});

// Independent audit 2026-11-04, F01's residual (ADR-0206): the reader stopped at the first table
// GitHub shows with the header, so a second one GitHub shows after it - below a heading or a blank line,
// in a footnote, a list item or a block quote, without outer pipes, its columns lower-cased or reordered
// - was never read, and nothing was named: its OPEN unknown passed the gate, and the writers numbered past
// the first table's rows, so an id could repeat one the second holds. Each body rendered by GitHub
// (2026-11-08) shows both tables. Of the shapes at the end it shows the empty header and the table of
// other columns, which hold no row no check reads or are another table, hides the two copies, and
// reads a header straight below the rows as more rows of the first table.
test('a second table GitHub shows with the columns of the one read is named, and the writers refuse beside it', () => {
  const live = `${U_TABLE}\n${uRow('U-1', 'CLOSED')}`;
  const later = `${U_TABLE}\n${uRow('U-2', 'OPEN')}`;
  const bare = (text) => text.split('\n').map((l) => l.replace(/^[|] ?/, '').replace(/ ?[|]$/, '')).join('\n');
  const head = tableRow(HEADERS.unknowns);
  // [shape, body, the second table's header line, the line of the table the checks read]
  const shapes = [
    ['below a heading', `${live}\n\n## Found later\n\n${later}`, 11, 5],
    ['below a blank line', `${live}\n\n${later}`, 9, 5],
    ['in a footnote', `See the note.[^later]\n\n${live}\n\n[^later]: Found later.\n\n${padBy(4, later)}`, 13, 7],
    ['in a list item', `${live}\n\n- Found later:\n\n${padBy(2, later)}`, 11, 5],
    ['in a block quote', `${live}\n\n${later.split('\n').map((l) => `> ${l}`).join('\n')}`, 9, 5],
    ['without outer pipes', `${live}\n\n## Found later\n\n${bare(later)}`, 11, 5],
    ['lower-cased', `${live}\n\n## Found later\n\n${later.replace(head, head.toLowerCase())}`, 11, 5],
    ['reordered', `${live}\n\n## Found later\n\n| Unknown | ID | Why it blocks the build | Status | Evidence |\n|---|---|---|---|---|\n| q | U-2 | w | OPEN | |`, 11, 5],
  ];
  for (const [shape, body, line, read] of shapes) {
    const text = page(body);
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.line, statuses(text)], [read, [['U-1', 'CLOSED']]], shape);
    assert.deepEqual(splits(table).map((p) => p.line), [line], `${shape}: ${JSON.stringify(table.problems)}`);
    assert.ok(splits(table)[0].detail.endsWith(` heads a second table with the columns of the table at line ${read} that the checks read, and `
      + `GitHub shows both, but no check reads this one - move its rows into the table at line ${read} and remove this header, or put the `
      + 'table in an HTML comment if it is a copy kept for the record'), splits(table)[0].detail);
    assert.deepEqual(tableHidden(text, HEADERS.unknowns), { kind: 'second', line, table: read, open: false }, shape);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line ${line} is a second table with the columns of `
      + `the table at line ${read} that the checks read, and GitHub shows both, but no check reads the second one. A row written now would `
      + `go to the table at line ${read}, and could repeat an id the second one holds. Move its rows into the table at line ${read} and `
      + 'remove its header, or put it in an HTML comment if it is a copy kept for the record, then run again.', shape);
  }

  // In every table the reader reads: a second evidence table holding another page's E-01, a second
  // sources table, a second map holding a GAP. Every writer refuses, and writes nothing.
  const dir = makePassingProject();
  const sHead = `${tableRow(HEADERS.sources)}\n|${HEADERS.sources.map(() => '---').join('|')}|`;
  const mHead = `${tableRow(HEADERS.subtopics)}\n|${HEADERS.subtopics.map(() => '---').join('|')}|`;
  corrupt(dir, PATHS.evidence, (text) => `${text}\n## Found later\n\n${EVIDENCE_HEAD}\n${eRow('E-01', 'https://example.invalid/other')}\n`);
  corrupt(dir, PATHS.sources, (text) => `${text}\n## Found later\n\n${sHead}\n${tableRow(['https://example.invalid/other', 'P', 'Other', '2026-11-08', 'U-1'])}\n`);
  corrupt(dir, PATHS.map, (text) => `${text}\n## Found later\n\n${mHead}\n| D-99 | Another dimension | It matters | GAP | |\n`);
  const named = readCorpus(dir).problems.filter((p) => p.kind === 'table-split');
  assert.deepEqual(named.map((p) => p.artifact).sort(), [PATHS.evidence, PATHS.map, PATHS.sources].sort(), JSON.stringify(named));
  for (const p of named) assert.ok(p.detail.includes(' heads a second table with the columns of the table at line '), p.detail);
  const files = [PATHS.evidence, PATHS.sources, PATHS.map].map((rel) => [rel, readText(resolve(dir, rel))]);
  const second = (rel) => (err) => err.code === 'TABLE_HIDDEN' && err.message.startsWith(`refusing to write to ${rel}: the table at line `)
    && err.message.includes(' is a second table with the columns of the table at line ');
  assert.throws(() => assertTablesWritable(dir), second(PATHS.evidence));
  assert.throws(() => appendRow(dir, PATHS.evidence, HEADERS.evidence, eCells('E-02')), second(PATHS.evidence));
  assert.throws(() => upsertRow(dir, PATHS.sources, HEADERS.sources, ['https://example.invalid/docs/limits', 'P', 'Limits', '2026-11-08', 'U-1']), second(PATHS.sources));
  assert.throws(() => appendRow(dir, PATHS.map, HEADERS.subtopics, ['D-10', 'x', 'y', 'GAP', '']), second(PATHS.map));
  for (const [rel, text] of files) assert.equal(readText(resolve(dir, rel)), text, `${rel} was written`);

  // No wider than the harm: an empty second table holds no row no check reads, a table of something else
  // that only cites ids is another table, a copy a comment hides is hidden, and a header straight below the
  // rows is one more row of the first table on GitHub. The row goes to the table the checks read.
  for (const [shape, body] of [
    ['an empty second table', `${live}\n\n## Example\n\n${U_TABLE}`],
    ['a table of something else', `${live}\n\n## Decisions\n\n| Decision | Rests on | Status |\n|---|---|---|\n| D-1 | U-1, E-01 | OPEN |`],
    ['a copy in a comment', `${live}\n\n<!-- the first contract\n${later}\n-->`],
    ['a header straight below the rows', `${live}\n${later}`],
  ]) {
    const text = page(body);
    assert.deepEqual(splits(parseTable(text, HEADERS.unknowns)), [], shape);
    assert.equal(tableHidden(text, HEADERS.unknowns), null, shape);
    const project = makeProject();
    writeText(resolve(project, PATHS.discovery), text);
    appendRow(project, PATHS.discovery, HEADERS.unknowns, ['U-9', 'q', 'w', 'OPEN', '']);
    const after = statuses(readText(resolve(project, PATHS.discovery)));
    assert.deepEqual([after[0], after[after.length - 1]], [['U-1', 'CLOSED'], ['U-9', 'OPEN']], shape);
  }
  // A copy in a footnote definition nothing refers to, which GitHub drops, is no second table either, but the end of
  // the file past the table read is not all shown, and is named since the reader gate's batch 3 (ADR-0203, amended
  // 2026-11-10; the test of a footnote definition GitHub drops).
  const dropped = page(`${live}\n\n[^old]: Superseded.\n\n${padBy(4, later)}`);
  assert.deepEqual([tableHidden(dropped, HEADERS.unknowns)?.kind, tableHidden(dropped, HEADERS.unknowns)?.line], ['end', 9]);
});

// Fable's review, 2026-12-24, F-21: a second table was named only where it had the read one's columns to a name, so one with a
// column more, or with the map's `Why it matters`, parked its OPEN rows where no check read them, and preflight passed.
test('another table led by ID, with an id the table read lacks, or with a Status for one it holds, is named, and the writers refuse beside it', () => {
  const table = (names, row) => [names, names.map(() => '---'), row].map((cells) => `| ${cells.join(' | ')} |`).join('\n');
  const under = (header, id) => table(header, header.map((name, i) => (i ? 'x' : id)));
  const needs = new Map([
    [HEADERS.unknowns, 'holds no U-<number> that table lacks, and no Status column beside one it holds'],
    [HEADERS.evidence, 'holds no E-<number> that table lacks'],
    [HEADERS.subtopics, 'holds no D-<number> that table lacks, and no Status column beside one it holds'],
  ]);
  const named = (shape, header, body, line, read, why) => {
    const text = page(body);
    const found = parseTable(text, header);
    assert.equal(found.line, read, shape);
    assert.deepEqual(splits(found).map((p) => p.line), [line], `${shape}: ${JSON.stringify(found.problems)}`);
    assert.ok(splits(found)[0].detail.endsWith(` heads another table beside the table at line ${read} that the checks read, ${why}, and GitHub shows `
      + `both, but no check reads this one - move the rows meant for the table at line ${read} into it; a table of something else needs a first column `
      + `that is not named ID and ${needs.get(header)}; a copy kept for the record goes in an HTML comment`), splits(found)[0].detail);
    assert.equal(tableHidden(text, header)?.kind, 'second', shape);
    return text;
  };
  const live = under(HEADERS.unknowns, 'U-1');
  const lacks = (id) => `with the id ${id} in its first column, which that table lacks`;
  const again = (id) => `with the id ${id} in its first column and a Status of its own`;
  const text = named('a column more', HEADERS.unknowns, `${live}\n\n${under([...HEADERS.unknowns, 'Owner'], 'U-2')}`, 9, 5, lacks('U-2'));
  assert.ok(refusal(text).startsWith('refusing to write to research/DISCOVERY.md: the table at line 9 is another table beside the table at line 5 that '
    + `the checks read, ${lacks('U-2')}, and GitHub shows both, but no check reads it. A row written now would go to the table at line 5, and could `
    + 'repeat an id the second one holds. Move the rows meant for the table at line 5 into it; '), refusal(text));
  named('a copy under a name of the map', HEADERS.unknowns, `${live}\n\n${under(['ID', 'Unknown', 'Why it matters', 'Status', 'Evidence'], 'U-1')}`, 9, 5, again('U-1'));
  for (const [lead, id] of [['ID', 'D-1'], ['**ID**', 'D-1'], ['ID', 'U-1']]) {
    named(`led by ${lead}, of ${id}`, HEADERS.unknowns, `${live}\n\n${under([lead, 'Decision'], id)}`, 9, 5, 'its first column named ID as well');
  }
  // By its first column alone, however a cell or the column writes it, and above the table read as well as below it.
  for (const id of ['U-2', '**U-2**', '`u-2`', '[U-2](#u-2)', 'U\u20112']) {
    named(`by the id ${id}, below`, HEADERS.unknowns, `${live}\n\n${under(['Ref', 'Question'], id)}`, 9, 5, lacks('U-2'));
    named(`by the id ${id}, above`, HEADERS.unknowns, `${under(['Ref', 'Question'], id)}\n\n${live}`, 5, 9, lacks('U-2'));
  }
  for (const status of ['Status', '**status**']) {
    named(`by its ${status}, below`, HEADERS.unknowns, `${live}\n\n${under(['Ref', 'Question', status], 'U-1')}`, 9, 5, again('U-1'));
    named(`by its ${status}, above`, HEADERS.unknowns, `${under(['Ref', 'Question', status], 'U-1')}\n\n${live}`, 5, 9, again('U-1'));
  }
  named('decisions, the second on a row the contract lacks', HEADERS.unknowns, `${live}\n\n${under(['Unknown', 'Decision'], 'U-1')}\n| U-2 | x |`, 9, 5, lacks('U-2'));
  named('evidence', HEADERS.evidence, `${under(HEADERS.evidence, 'E-01')}\n\n${under(['Ref', 'Page'], 'E-02')}`, 9, 5, lacks('E-02'));
  named('a map, a row more', HEADERS.subtopics, `${under(HEADERS.subtopics, 'D-1')}\n\n${under(['Ref', 'Dimension'], 'D-4')}`, 9, 5, lacks('D-4'));
  named('a map, a row again', HEADERS.subtopics, `${under(HEADERS.subtopics, 'D-1')}\n\n${under(['Ref', 'Dimension', 'Status'], 'D-1')}`, 9, 5, again('D-1'));
  // A table keyed by the ids the table read holds hides no row, and gives none a second Status. Ids another table owns, in the
  // first column or a later one, are citations; a map's own are of the letters its rows use, so a standard's number is none; and
  // a source list holds no ids of its own.
  for (const [shape, header, body] of [
    ...['U-1', '**U-1**', '`u-1`', '[U-1](#u-1)'].map((id) => [`decisions on ${id}`, HEADERS.unknowns, `${live}\n\n${under(['Unknown', 'Decision'], id)}`]),
    ['decisions above the contract', HEADERS.unknowns, `${under(['Unknown', 'Decision'], 'U-1')}\n\n${live}`],
    ['decisions on a row the contract writes in lower case', HEADERS.unknowns, `${under(HEADERS.unknowns, 'u-1')}\n\n${under(['Unknown', 'Decision'], 'U-1')}`],
    ['evidence, which has no Status, beside one for its rows', HEADERS.evidence, `${under(HEADERS.evidence, 'E-01')}\n\n${under(['Row', 'Status'], 'E-01')}`],
    ['a map beside notes on its rows', HEADERS.subtopics, `${under(HEADERS.subtopics, 'D-1')}\n\n${under(['Dimension', 'Note'], 'D-1')}`],
    ['a contract beside evidence notes', HEADERS.unknowns, `${live}\n\n${under(['Row', 'Note', 'Status'], 'E-01')}`],
    ['evidence beside an index of unknowns', HEADERS.evidence, `${under(HEADERS.evidence, 'E-01')}\n\n${under(['Unknown', 'Rows'], 'U-1')}`],
    ['a map beside both', HEADERS.subtopics, `${under(HEADERS.subtopics, 'S-1')}\n\n${under(['Unknown', 'Rows'], 'U-1')}\n\n${under(['Row', 'Rows'], 'E-01')}`],
    ['a map beside a table of standards', HEADERS.subtopics, `${under(HEADERS.subtopics, 'D-1')}\n\n${under(['Standard', 'What'], 'RFC-9110')}`],
    ['words that hold an id', HEADERS.unknowns, `${live}\n\n${under(['Step', 'What'], 'Settle U-2 first')}`],
    ['a source list', HEADERS.sources, `${under(HEADERS.sources, 'https://a.invalid/')}\n\n${under(['ID', 'Note'], 'U-1')}`],
  ]) assert.deepEqual([splits(parseTable(page(body), header)), tableHidden(page(body), header)], [[], null], shape);
});

// The phase-2 review of the reader, 2026-12-26, F5 and F21: the ids of the table read were taken from its first column, whatever that was, so
// notes on its own rows were refused and a second GAP row passed; and a first cell that holds more than its id hid the row.
test('the ids of the table read are those of its ID column, wherever it stands, and another table\'s the one each first cell begins with', () => {
  const table = (names, at, id) => [names, names.map(() => '---'), names.map((name) => (name === at ? id : 'x'))]
    .map((cells) => `| ${cells.join(' | ')} |`).join('\n');
  const says = (header, first, id, names, other) => {
    const text = page(`${table([first, ...header.filter((name) => name !== first)], 'ID', id)}\n\n${table(names, names[0], other)}`);
    const why = splits(parseTable(text, header)).map((p) => / the checks read, (.*), and GitHub shows both/.exec(p.detail)?.[1]);
    assert.equal(tableHidden(text, header) !== null, why.length > 0, `the writers judge ${other} otherwise than the reader`);
    return why;
  };
  const lacks = (id) => [`with the id ${id} in its first column, which that table lacks`];
  const again = (id) => [`with the id ${id} in its first column and a Status of its own`];
  for (const [header, first, id, names, other, why] of [
    [HEADERS.evidence, 'Retrieved', 'E-01', ['Row', 'Note'], 'E-01', []],
    [HEADERS.evidence, 'Retrieved', 'E-01', ['Row', 'Note'], 'E-09', lacks('E-09')],
    [HEADERS.unknowns, 'Status', 'U-1', ['Unknown', 'Decision'], 'U-1', []],
    [HEADERS.unknowns, 'Status', 'U-1', ['Nr', 'Question', 'Status'], 'U-1', again('U-1')],
    [HEADERS.subtopics, 'Status', 'D-1', ['Row', 'Note'], 'D-1', []],
    [HEADERS.subtopics, 'Status', 'D-1', ['Nr', 'Subtopic', 'State'], 'D-10', lacks('D-10')],
    [HEADERS.subtopics, 'Status', 'D-1', ['Nr', 'Subtopic', 'Status'], 'D-1', again('D-1')],
    ...['U-2 (new)', 'U-2:', 'U-2[^1]', '<b>U-2</b>', '<a id="u2"></a>U-2', 'U-2<br>', '[U-2][x]'].map((other) => [HEADERS.unknowns, 'ID', 'U-1', ['Ref', 'Question'], other, lacks('U-2')]),
    [HEADERS.unknowns, 'ID', 'U-1', ['Ref', 'Status'], 'U-1 (first)', again('U-1')],
    ...['Settle U-2 first', 'U-2a', 'U-2-3', 'U-1 (first)'].map((other) => [HEADERS.unknowns, 'ID', 'U-1', ['Step', 'What'], other, []]),
  ]) assert.deepEqual(says(header, first, id, names, other), why, `${first} first, ${id}, beside ${names[0]} ${other}`);
});

// Fable's review, 2026-12-24, F-46: a row's cells are kept by its column's name, so of two columns named Status the last was
// judged: CLOSED, beside the OPEN a reader of the page meets first.
test('a header that names twice a column the checks read is refused, and one that repeats another name is read', () => {
  const twice = (name) => page(`| ID | Unknown | Why it blocks the build | Status | Evidence | ${name} | Notes |\n|---|---|---|---|---|---|---|\n| U-1 | q | w | OPEN | E-01 | CLOSED | x |`);
  for (const name of ['Status', '**status**', 'Evidence']) {
    const table = parseTable(twice(name), HEADERS.unknowns);
    assert.deepEqual(splits(table).map((p) => p.line), [5], name);
    assert.match(splits(table)[0].detail, /` names the column (Status|Evidence) twice, and GitHub shows both while a check reads one - keep one$/);
    assert.match(refusal(twice(name)), /shown on GitHub with a header other than the one the kit reads - at line 5, .* names the column (Status|Evidence) twice/);
  }
  assert.deepEqual(parseTable(twice('Notes'), HEADERS.unknowns).problems, []);
});

// Fable's review, 2026-12-24, F-47: GitHub's file view takes the lines between a `---` on the first line and the next out of
// the Markdown and shows their data (GitHub's blog, "Viewing YAML Metadata in your Documents"), so a CLOSED table there is no
// contract a reader sees.
test('a table in the front matter of a file is in doubt, and one below it is judged and written', () => {
  const body = page(liveTable('CLOSED'));
  const doubted = (text, last) => {
    const [doubt, ...rest] = splits(parseTable(text, HEADERS.unknowns));
    assert.deepEqual(rest, []);
    assert.match(doubt.detail, new RegExp(`it stands between the \`---\` at line 1 and line ${last}, which GitHub's file view reads as front matter`));
    assert.match(refusal(text), /Write a line above that first `---`, or take the table out of the block, then run again\.$/);
  };
  doubted(`---\ntitle: x\n\n${liveTable('CLOSED')}\n---\n\nshown\n`, 7);
  doubted(`\uFEFF--- \ntitle: x\n...\n\n${liveTable('CLOSED')}\n---\n\nshown\n`, 8);
  for (const front of ['---\ntitle: x\n---\n\n', '\uFEFF---\ntitle: x\n...\n\n', '---\n\n', 'A line.\n\n---\n']) {
    const text = `${front}${body}`;
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'CLOSED']], [], null], JSON.stringify(front));
  }
});

// F01's second-table residual with ADR-0203, decision 8: a second table a tag left open hides, which GitHub may show - the
// browser ends the tag at the first `>` GitHub writes after it, here the paragraph's, and GitHub showed
// the table (rendered 2026-11-08) - cannot be judged, and the writers refuse. The table GitHub writes
// first after the tag is taken into it, and GitHub makes no table of it: the file may mean that one, which
// no check reads, and the writers refuse as well (the reader gate's batch 2; ADR-0203, amended 2026-11-10).
test('a second table GitHub may show past a tag left open cannot be judged, and the writers refuse', () => {
  const live = `${U_TABLE}\n${uRow('U-1', 'CLOSED')}`;
  const later = `${U_TABLE}\n${uRow('U-2', 'OPEN')}`;
  const why = 'an HTML tag that starts at line 9 is left open where its HTML block ends, and the browser ends it at the next `>` or quote '
    + 'mark GitHub writes, which can come before the table';
  const text = page(`${live}\n\n<div\n\nPara.\n\n${later}`);
  const table = parseTable(text, HEADERS.unknowns);
  assert.deepEqual(statuses(text), [['U-1', 'CLOSED']]);
  assert.deepEqual(splits(table).map((p) => [p.line, p.detail]), [[13, `\`${tableRow(HEADERS.unknowns).slice(0, 40)}\` heads a second table with `
    + `the columns of the table at line 5 that the checks read, and cannot be judged: ${why}, so no check can tell whether GitHub shows it - `
    + 'close the tag inside its block']]);
  assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['second', 13]);
  assert.equal(refusal(text), 'refusing to write to research/DISCOVERY.md: the table at line 13, a second table with the columns of the table '
    + `at line 5 that the checks read, cannot be judged: ${why}, so no check can tell whether GitHub shows it. A row written now would go to `
    + 'the table at line 5, and could repeat an id the second one holds. Close the tag inside its block, then run again.');
  const first = page(`${live}\n\n<div\n\n${later}`);
  assert.deepEqual(statuses(first), [['U-1', 'CLOSED']]);
  assert.deepEqual(splits(parseTable(first, HEADERS.unknowns)).map((p) => p.line), [11]);
  assert.deepEqual(['kind', 'line', 'table'].map((key) => tableHidden(first, HEADERS.unknowns)?.[key]), ['later', 11, 5]);
});

// G-4: a link destination with a `(` left open was read as no link, where cmark-gfm ends it at a space
// or a line end whatever its depth: GitHub reads a link there, and its brackets as no footnote reference
// (re-review of 50b18d1, 2026-11-08, G-4; each body rendered by GitHub).
test('a link destination with a parenthesis left open ends where GitHub ends it', () => {
  const fx = own('fx');
  shownCases([
    ['P1', 'Text [^fx](https://e.com/a(b ) end.', [], fx],
    ['P2', 'Text [^fx](https://e.com/a(b) end.', ['fx'], fx],
    ['P3', 'Text [^fx](a((b) end.', ['fx'], fx],
    ['P4', 'Text [^fx][fy] end.\n\n[fy]: https://e.com/a(b', [], fx],
    ['P7', 'Text [^fx](https://e.com/a(b', ['fx'], fx],
    ['P8', 'Text [^fx](https://e.com/a(b\nc) end.', ['fx'], fx],
    ['P9', 'Text [^fx](https://e.com/a(b\n"t") end.', [], fx],
  ]);
  const notes = (...first) => [...first, '', '[^a]: Live.', '', padBy(4, liveTable('OPEN')), '', '[^b]: Archive.', '', padBy(4, ARCHIVED)];
  // `[^b]` is link text, so its definition, which GitHub drops, stands past the table read: named since the reader
  // gate's batch 3 (ADR-0203, amended 2026-11-10; the test of a footnote definition GitHub drops).
  for (const [id, body, read, dropped] of [
    ['M1', notes('See the old note[^b](https://e.com/a(b ) and the contract[^a].'), 9, 13],
    ['M2', notes('See the old note[^b][old] and the contract[^a].', '', '[old]: https://e.com/a(b'), 11, 15],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, statuses(text)], [true, read, [['U-1', 'OPEN']]], id);
    assert.deepEqual(splits(table).map((p) => p.line), dropped ? [dropped] : [], id);
    const hidden = tableHidden(text, HEADERS.unknowns);
    assert.deepEqual(hidden && [hidden.kind, hidden.line], dropped && ['end', dropped], id);
  }
});

// G-2: a link closed inside a footnote reference's brackets made every bracket below it text but an
// image's: cmark-gfm makes text only of a bracket closed while no link opener has been pushed since the
// last link, and a footnote reference made inside is freed with its brackets (G-2).
test('a bracket below a link is text only until the next bracket opens, as cmark-gfm reads it', () => {
  shownCases([
    ['B1', 'Text [^z [x](https://e.com) [b]] end.', ['z'], own('z')],
    ['B2', 'Text [^z [x](https://e.com) [b] c] end.', ['z'], own('z')],
    ['B3', 'Text [^z [x](https://e.com) [^b]] end.', ['z'], own('z', 'b')],
    ['B4', 'Text [^z [x](https://e.com) ![i]] end.', [], own('z')],
    ['B5', 'Text [^z [x](https://e.com)] end [y] [^w].', ['w'], own('z', 'w')],
    ['B8', 'Text ![^z [x](https://e.com) [b]] end.', ['z'], own('z')],
    ['B10', 'Text [^z [x][r] [b]] end.\n\n[r]: https://e.com', ['z'], own('z')],
    ['B11', 'Text [^z [x](https://e.com) [b](https://f.com)] end.', [], own('z')],
    ['B12', 'Text [^z [b] [x](https://e.com)] end.', [], own('z')],
  ]);
  const text = page(['The table is in a note[^a [x](https://e.com) [b]] and an old copy in another[^b].', '', '[^a]: Live.', '',
    padBy(4, liveTable('OPEN')), '', '[^b]: Archive.', '', padBy(4, ARCHIVED)].join('\n'));
  const table = parseTable(text, HEADERS.unknowns);
  assert.deepEqual([table.found, table.line, statuses(text)], [true, 9, [['U-1', 'OPEN']]]);
  // GitHub shows the old copy in the second footnote after it, a second table no check reads, which the
  // writers refuse beside (F01's second-table residual, ADR-0206; rendered 2026-11-08).
  assert.deepEqual(splits(table).map((p) => p.line), [15]);
  assert.equal(tableHidden(text, HEADERS.unknowns)?.kind, 'second');
});

// G-3: a footnote label was case-folded by the Unicode tables Node carries, and GitHub's are older
// (Unicode 9 or 10): two labels it holds apart were read as one, and a definition it drops shown. Each
// pair rendered by GitHub, 2026-11-08: [id, the reference's code point, the definition's label, shown].
test('a footnote label is case-folded as GitHub folds it, by its older Unicode tables', () => {
  const C = (cp) => String.fromCodePoint(cp);
  const pairs = [
    ['F1', 0xa7ae, C(0x26a), true], ['F2', 0x1c80, C(0x432), true], ['F3', 0xa7b8, C(0xa7b9), false],
    ['F4', 0xa7c4, C(0xa794), false], ['F5', 0x2c2f, C(0x2c5f), false], ['F6', 0x1c89, C(0x1c8a), false],
    ['F7', 0x16ea0, C(0x16ebb), false], ['F8', 0xa7b6, C(0xa7b7), true], ['F9', 0x13f5, C(0x13fd), true],
    ['F10', 0x10c80, C(0x10cc0), true], ['F11', 0x118a0, C(0x118c0), true], ['F12', 0x10400, C(0x10428), true],
    ['F13', 0x2c2e, C(0x2c5e), true], ['F14', 0x52e, C(0x52f), true], ['F15', 0x37f, C(0x3f3), true],
    ['F16', 0xa698, C(0xa699), true], ['F17', 0xa7ad, C(0x26c), true], ['F18', 0xa7b3, C(0xab53), true],
    ['F19', 0x1c88, C(0xa64b), true], ['F20', 0x2c7e, C(0x23f), true], ['F21', 0xa7c2, C(0xa7c3), false],
    ['F22', 0x131, C(0x49), false], ['F23', 0x1e9e, 'ss', true], ['F24', 0xab70, C(0x13a0), true],
    ['F25', 0x10d0, C(0x1c90), false], ['F26', 0x526, C(0x527), true], ['F27', 0x3c2, C(0x3a3), true],
  ];
  shownCases(pairs.map(([id, ref, label, shown]) => [id, `Text [^${C(ref)}].`, shown ? [label] : [], [`[^${label}]: Kept.`]]));
});

// G-1: raw HTML GitHub writes as it stands - in a paragraph, a heading or a table cell - can leave the
// browser in a comment or a quoted value: a processing instruction or CDATA, which the browser ends at
// its first `>`, before a `<!--` inside it, or a `--!>` before a tag's open value. The tables GitHub
// writes after it were hidden where the kit read them (G-1; each body rendered by GitHub, 2026-11-08).
test('raw HTML that leaves the browser in a comment or a quoted value makes the tables after it doubt', () => {
  const T = liveTable('OPEN');
  const comment = (at) => `the raw HTML at line ${at} leaves an HTML comment open in the browser, which hides what GitHub writes after it up to the next \`-->\``;
  const quoted = (at) => `the raw HTML at line ${at} leaves a quoted attribute value open, and the browser ends it at the next quote mark GitHub writes, which can come before the table`;
  // The remedy names the line of the span's first `<` (the re-review of 934a194, C37-F2) and asks for
  // each `<` of the span escaped (the re-review of 09fba94, C37b-F4).
  const remedy = (at) => `write the raw HTML that starts at line ${at} in a code span, or escape each \`<\` in it`;
  // A `-->` GitHub writes later closes the comment, which no check follows: refused (ADR-0203 decision 8).
  const later = ['', '<div>', '-->', '</div>', '', T];
  // [id, lines, the header in doubt, which the checks read, why, the line the span starts at if not why's]
  const doubted = [
    ['H1a', ['Text <?x a> <!-- ?> end.', '', T], 7, comment(5)],
    ['H1b', ['Text <![CDATA[ a > <!-- ]]> end.', '', T], 7, comment(5)],
    ['H1c', ['Text <!-- a --!><b title="--> end.', '', T], 7, quoted(5)],
    ['H1d', ['Use <?php if ($a > 1) echo "<!--"; ?> here.', '', T], 7, comment(5)],
    ['H1e', ['### Note <?x > <!-- ?>', '', T], 7, comment(5)],
    ['H1f', ['Text <?x > <!-- ?> end.', '', ARCHIVED, ...later], 7, comment(5)],
    ['Q1', ['Text <?x > <b title="y ?> end.', '', T], 7, quoted(5)],
    ['CX', ['Text <?a > <b title=" ?> [l](https://e.com) <?x > " <!-- ?> end.', '', T], 7, quoted(5)],
    ['TC1', ['| A | B |', '|---|---|', '| <?x > <!-- ?> | y |', '', T], 9, comment(7)],
    ['TC2', [U_TABLE, uRow('U-1', 'OPEN'), '| U-2 | x <?x > <!-- ?> y | w | OPEN |  |'], 5, comment(8)],
    ['FD1', ['See[^n].', '', '[^n]: Note <?x > <!-- ?> end.', '', padBy(4, T)], 9, comment(7)],
    ['FD2', ['See[^n] and[^a].', '', '[^n]: Note <?x > <!-- ?> end.', '', '[^a]: Live.', '', padBy(4, T)], 11, comment(7)],
    ['LI1', ['- Item <?x > <!-- ?> end.', '', T], 7, comment(5)],
    ['LT1', ['Text [a <?x > <!-- ?> b](https://e.com) end.', '', T], 7, comment(5)],
    ['IA2', ['Text ![a <?x > <!-- ?> b] end.', '', T], 7, comment(5)],
    ['ML1', ['Text <?x > <!--', '?> end.', '', T], 8, comment(5)],
    ['ML2', ['Text <?x', 'a > <!-- ?> end.', '', T], 8, comment(6), 5],
    ['AF1', ['Superseded contract: <![CDATA[ > <!-- ]]>', '', ARCHIVED, ...later], 7, comment(5)],
  ];
  for (const [id, body, line, why, at = Number(/ at line (\d+)/.exec(why)[1])] of doubted) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line], [true, line], id);
    assert.deepEqual(splits(table).map((p) => p.line), [line], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${why}, so no check can tell whether GitHub shows it - ${remedy(at)}`), `${id}: ${splits(table)[0].detail}`);
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['doubt', line], id);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line ${line} cannot be judged: ${why}, so no check can tell whether GitHub shows it. A row written now could go to a table GitHub hides. Write the raw HTML that starts at line ${at} in a code span, or escape each \`<\` in it, then run again.`, id);
  }
  // With no table, a table written at the end of the file could be hidden as well.
  const end = page('Text <?x a> <!-- ?> end.');
  assert.deepEqual([parseTable(end, HEADERS.unknowns).found, tableHidden(end, HEADERS.unknowns)?.kind, tableHidden(end, HEADERS.unknowns)?.line], [false, 'doubt', 5]);
  assert.equal(refusal(end), `refusing to write to research/DISCOVERY.md: the end of the file cannot be judged: ${comment(5)}, so no check can tell whether GitHub shows a table written there. Write the raw HTML that starts at line 5 in a code span, or escape each \`<\` in it, then run again.`);
});

// What the browser reads to its end where GitHub's scanner does, and what GitHub writes escaped or drops
// - an image's text, a code span, the brackets of a footnote reference - or a comment a later span
// closes, leave the tables after it as the kit reads them (G-1).
test('raw HTML the browser reads to its end, or GitHub writes escaped or drops, leaves the tables after it judged', () => {
  const T = liveTable('OPEN');
  for (const [id, body, line] of [
    ['H1g', ['Text <!X a > <!-- b> end.', '', T], 7],
    ['C1', ['Text <?x > y ?> end.', '', T], 7],
    ['C2', ['Text <![CDATA[ a > b ]]> end.', '', T], 7],
    ['C3', ['Text <!-- a --!> b --> end.', '', T], 7],
    ['C4', ['Text <!-- a --!> <!-- b --> end.', '', T], 7],
    ['IA1', ['Text ![a <?x > <!-- ?> b](i.png) end.', '', T], 7],
    ['CS1', ['Text `<?x > <!-- ?>` end.', '', T], 7],
    ['AF2', ['Text <?x > <!-- ?> and <!-- c --> end.', '', T], 7],
    ['FD3', ['See[^n].', '', '[^n]: Note <?x > <!-- ?> end.', '', T], 9],
    ['FR1', ['Text [^z<?x><!--?>] end.', '', '[^z<?x><!--?>]: Kept.', '', T], 9],
    ['FR2', ['Text [^z <?x > <!-- ?>] end.', '', '[^z]: Kept.', '', T], 9],
    ['FR3', ['Text [^z<?x a> <!-- ?>] end.', '', T], 7],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, statuses(text)], [true, line, [['U-1', 'OPEN']]], id);
    assert.deepEqual(splits(table), [], id);
    assert.equal(tableHidden(text, HEADERS.unknowns), null, id);
  }
});

// G-5: a `<select>` GitHub writes as a tag, left open where its block ends, puts the browser in its
// select mode, which drops every tag but an option's until the select is closed - by `</select>`,
// another `<select>`, an `<input>` or a `<keygen>`, or the end of the table cell it is in: the tables
// GitHub writes after it were hidden where the kit read them (G-5; each body rendered by GitHub).
test('a select left open where its block ends makes the tables after it doubt', () => {
  const T = liveTable('OPEN');
  const select = (at) => `a \`<select>\` at line ${at} is left open where its block ends, and the browser drops the tables GitHub writes after it until the select is closed`;
  // [id, lines, the header in doubt, which the checks read, the select's line]
  const doubted = [
    ['S1', ['<select>', '', ARCHIVED, '', '</select>', '', T], 7, 5],
    ['S2', ['Text <select> here.', '', T], 7, 5],
    ['S3', ['<select>', '', T], 7, 5],
    ['S4', ['Text <select> here.', '', ARCHIVED, '', 'Text </select> here.', '', T], 7, 5],
    ['S13', ['<SELECT>', '', T], 7, 5],
    ['S14', ['<select/>', '', T], 7, 5],
    ['S15', ['See[^s].', '', '[^s]: Pick <select> one.', '', padBy(4, T)], 9, 7],
    ['S16', ['<select>', '', ARCHIVED, '', '<table><tr><td>x</td></tr></table>', '', T], 7, 5],
    ['S17', ['- Pick <select> one.', '', T], 7, 5],
    ['S21', ['### Pick <select> one', '', T], 7, 5],
    ['S23', ['See[^s] and[^a].', '', '[^s]: Pick <select> one.', '', '[^a]: Live.', '', padBy(4, T)], 11, 7],
    ['S24', ['See[^s].', '', '[^s]: Note.', '', '    <select>', '', padBy(4, T)], 11, 9],
  ];
  for (const [id, body, line, at] of doubted) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line], [true, line], id);
    assert.deepEqual(splits(table).map((p) => p.line), [line], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${select(at)}, so no check can tell whether GitHub shows it - close the select inside its block`), `${id}: ${splits(table)[0].detail}`);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line ${line} cannot be judged: ${select(at)}, so no check can tell whether GitHub shows it. A row written now could go to a table GitHub hides. Close the select inside its block, then run again.`, id);
  }
  // Closed in its block or its cell, in a code span, a comment or an attribute value, or another tag: judged.
  for (const [id, body, line] of [
    ['S5', ['<select><option>a</option></select>', '', T], 7],
    ['S6', ['Pick <select><option>a</option></select> one.', '', T], 7],
    ['S7', ['Text `<select>` here.', '', T], 7],
    ['S8', ['See[^s].', '', '[^s]: Pick <select> one.', '', T], 9],
    ['S9', ['<!-- <select> -->', '', T], 7],
    ['S10', ['| A | B |', '|---|---|', '| <select> | y |', '', T], 9],
    ['S11', ['<div title="<select>">', '</div>', '', T], 8],
    ['S12', ['<selectx>', '', T], 7],
    ['S18', ['Text <select> <input> here.', '', T], 7],
    ['S19', ['Text <select> <keygen> here.', '', T], 7],
    ['S20', ['Text <select> <select> here.', '', T], 7],
    ['S22', ['<select>', '<input>', '', T], 8],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, statuses(text)], [true, line, [['U-1', 'OPEN']]], id);
    assert.deepEqual(splits(table), [], id);
    assert.equal(tableHidden(text, HEADERS.unknowns), null, id);
  }
  // A block select with no table after it leaves the end of the file in doubt.
  assert.match(refusal(page('<select>')), /: the end of the file cannot be judged: a `<select>` at line 5 is left open where its block ends/);
});

// The reader residual: the end-of-file refusal's words. The block pass's doubt - a `<select>` an HTML block
// leaves open - was kept over a text in doubt above it, which the inline pass finds after it, so the end of
// the file was refused in the later one's words, and the footnotes GitHub shows after a footnote holding
// both were named with it too; ADR-0203 names the first.
test('the end of the file, and of a footnote, is named by the first doubt in it, whichever pass found it', () => {
  const span = 'Text <?x > <!-- ?> end.';
  const block = ['<div>', '<select>', '</div>'];
  const comment = (at) => `the raw HTML at line ${at} leaves an HTML comment open in the browser, which hides what GitHub writes after it up to the next \`-->\``;
  const escape = (at) => `Write the raw HTML that starts at line ${at} in a code span, or escape each \`<\` in it, then run again.`;
  const end = 'so no check can tell whether GitHub shows a table written there.';
  assert.equal(refusal(page([span, '', ...block, '', 'More.'].join('\n'))),
    `refusing to write to research/DISCOVERY.md: the end of the file cannot be judged: ${comment(5)}, ${end} ${escape(5)}`);
  assert.equal(refusal(page([...block, '', span, '', 'More.'].join('\n'))), 'refusing to write to research/DISCOVERY.md: the end of the file cannot be '
    + `judged: a \`<select>\` at line 6 is left open where its block ends, and the browser drops the tables GitHub writes after it until the select is closed, ${end} `
    + 'Close the select inside its block, then run again.');
  // A footnote's doubt leaves the footnotes GitHub shows after it so: the first in it names the table in the next.
  const note = page(['See[^a] and[^b].', '', `[^a]: ${span}`, '', ...padBy(4, block.join('\n')).split('\n'), '', '[^b]: Live.', '', padBy(4, liveTable('OPEN'))].join('\n'));
  assert.equal(refusal(note), `refusing to write to research/DISCOVERY.md: the table at line 15 cannot be judged: ${comment(7)}, so no check can tell whether `
    + `GitHub shows it. A row written now could go to a table GitHub hides. ${escape(7)}`);
});

// The re-review of H: the inline scan read each line of a span without its line end, which the
// browser reads as white space - it ends a tag's name and an unquoted value, and the tagfilter writes
// a filtered tag out as text before one, at the span's first `<`. So a quoted value or a comment the
// browser opens after a line end was missed, and a `>` in a value over a line end was taken for the
// tag's end (finding A; each body rendered by GitHub, 2026-11-08). The fix read a filtered name at a
// line end further in the span as text too, where GitHub writes it as it stands: RGa to RGd, which the
// reader refused before, were read (the fresh-eyes review of #441 and #442, I-F1; rendered again in
// both of GitHub's modes, 2026-11-08).
test('raw HTML over a line end is read with its line end, as the browser reads it', () => {
  const T = liveTable('OPEN');
  const comment = (at) => `the raw HTML at line ${at} leaves an HTML comment open in the browser, which hides what GitHub writes after it up to the next \`-->\``;
  const quoted = (at) => `the raw HTML at line ${at} leaves a quoted attribute value open, and the browser ends it at the next quote mark GitHub writes, which can come before the table`;
  const raw = (at, name) => `the raw HTML at line ${at} holds a \`<${name}>\` start tag that GitHub writes as it stands, and the browser reads what GitHub writes after it as that element's text`;
  // The remedy names the line of the span's first `<` (the re-review of 934a194, C37-F2) and asks for
  // each `<` of the span escaped (the re-review of 09fba94, C37b-F4).
  const remedy = (at) => `write the raw HTML that starts at line ${at} in a code span, or escape each \`<\` in it`;
  // [id, lines, the header in doubt, which the checks read, why, the line the span starts at if not why's]
  const doubted = [
    ['MLa', ['Text <?x > <b', 'title=" ?> end.', '', T], 8, quoted(5)],
    ['MLb', ['Text <?x > <b a=1', 'title=" ?> end.', '', T], 8, quoted(5)],
    ['MLc', ['Text <title', 'x="<!--"> end.', '', T], 8, comment(6), 5],
    ['MLd', ['- Item <style', '  media="<!--"> end.', '', T], 8, comment(6), 5],
    ['MLe', ['Superseded <?x > <b', 'title=" ?> kept below.', '', ARCHIVED, '', '<div class="x">', '</div>', '', T], 8, quoted(5)],
    ['MLf', ['Text <?x > <b', 'a=1', 'title=" ?> end.', '', T], 9, quoted(5)],
    ['MLg', ['First line.', 'Text <title', 'x="<!--"> end.', '', T], 9, comment(7), 6],
    ['MLh', ['Note <?x > <b', 'title=" ?> end.', '===', '', T], 9, quoted(5)],
    ['MLi', ['> Text <?x > <b', 'title=" ?> end.', '', T], 8, quoted(5)],
    ['MLj', ['See[^n].', '', '[^n]: Note <?x > <b', '    title=" ?> end.', '', padBy(4, T)], 10, quoted(7)],
    ['RGa', ['Text <?x > <title', 'x a=" ?> end.', '', T], 8, raw(5, 'title')],
    ['RGb', ['Text <?x > <textarea', "x a=' ?> end.", '', T], 8, raw(5, 'textarea')],
    ['RGc', ['> Text <?x > <title', ' x=" ?> end.', '', T], 8, raw(5, 'title')],
    ['RGd', ['- Text <?x > <title', ' x=" ?> end.', '', T], 8, raw(5, 'title')],
  ];
  for (const [id, body, line, why, at = Number(/ at line (\d+)/.exec(why)[1])] of doubted) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, line, [line]], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${why}, so no check can tell whether GitHub shows it - ${remedy(at)}`), `${id}: ${splits(table)[0].detail}`);
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['doubt', line], id);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line ${line} cannot be judged: ${why}, so no check can tell whether GitHub shows it. A row written now could go to a table GitHub hides. Write the raw HTML that starts at line ${at} in a code span, or escape each \`<\` in it, then run again.`, id);
  }
  // A value or a comment closed over the line end, a `>` in a value included, leaves the table judged.
  for (const [id, body] of [
    ['MLo', ['Text <b', 'title="x><!--"> end.', '', T]],
    ['MLp', ['Text <b', 'title="x"> end.', '', T]],
    ['MLq', ['Text <!-- a', 'b --> end.', '', T]],
    ['MLr', ['Text <b title', '="x><!--"> end.', '', T]],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, statuses(text), splits(table)], [true, 8, [['U-1', 'OPEN']], []], id);
    assert.equal(tableHidden(text, HEADERS.unknowns), null, id);
  }
  // With no table, a table written at the end of the file could be hidden as well.
  const end = page('Text <?x > <b\ntitle=" ?> end.');
  assert.deepEqual([parseTable(end, HEADERS.unknowns).found, tableHidden(end, HEADERS.unknowns)?.kind, tableHidden(end, HEADERS.unknowns)?.line], [false, 'doubt', 5]);
  assert.equal(refusal(end), `refusing to write to research/DISCOVERY.md: the end of the file cannot be judged: ${quoted(5)}, so no check can tell whether GitHub shows a table written there. Write the raw HTML that starts at line 5 in a code span, or escape each \`<\` in it, then run again.`);
});

// I-F1: GitHub's tagfilter weighs a raw HTML span once, at its first `<` (cmark-gfm's html.c), and writes
// the rest as it stands. One of its nine names further in - after a processing instruction or CDATA,
// which the browser ends at its first `>`, after a comment it ends at `--!>`, or in a filtered tag's
// quoted value - is a start tag to the browser, and the raw text it opens (RCDATA, RAWTEXT, script data,
// PLAINTEXT) takes in what GitHub writes after it, tables too. The reader read that tag as text and the
// table below as shown (the fresh-eyes review of #441 and #442, I-F1; each body rendered by GitHub,
// modes gfm and markdown, 2026-11-08).
test('a filtered name inside raw HTML, past its first `<`, opens raw text and makes the tables after it doubt', () => {
  const T = liveTable('OPEN');
  const raw = (at, name) => `the raw HTML at line ${at} holds a \`<${name}>\` start tag that GitHub writes as it stands, and the browser reads what GitHub writes after it as that element's text`;
  // The remedy names the line of the span's first `<` (the re-review of 934a194, C37-F2) and asks for
  // each `<` of the span escaped (the re-review of 09fba94, C37b-F4).
  const remedy = (at) => `write the raw HTML that starts at line ${at} in a code span, or escape each \`<\` in it`;
  const inner = (name) => [`Text <?x > <${name}> ?> end.`, '', T];
  // [id, lines, the header in doubt, which the checks read, why]
  const doubted = [
    ['RG3', ['Text <?x > <title', '?> end.', '', T], 8, raw(5, 'title')],
    ['RG4', ['Text <!-- a --!><title> --> end.', '', T], 7, raw(5, 'title')],
    ['RG5', ['Text <![CDATA[ > <textarea> ]]> end.', '', T], 7, raw(5, 'textarea')],
    ['RG6', ['Use <?php if ($a > 1) echo "<title>"; ?> here.', '', T], 7, raw(5, 'title')],
    ...['iframe', 'noembed', 'noframes', 'xmp', 'script', 'style', 'plaintext'].map((name) => [`N-${name}`, inner(name), 7, raw(5, name)]),
    ['N-TITLE', inner('TITLE'), 7, raw(5, 'title')],
    ['K1', ['Text <title x="<style>"> end.', '', T], 7, raw(5, 'style')],
    ['K2', ['Text <textarea x="<title>"> end.', '', T], 7, raw(5, 'title')],
    ['HD', ['### Note <?x > <title> ?>', '', T], 7, raw(5, 'title')],
    ['LI', ['- Text <?x > <title> ?> end.', '', T], 7, raw(5, 'title')],
    ['BQ', ['> Text <?x > <title> ?> end.', '', T], 7, raw(5, 'title')],
    ['FN', ['See[^n] and[^a].', '', '[^n]: Note <?x > <title> ?> end.', '', '[^a]: Live.', '', padBy(4, T)], 11, raw(7, 'title')],
    // GitHub shows the live table alone, past a `</style/x>` the tagfilter leaves as it stands: the
    // archived copy is not read as the contract (RG7).
    ['RG7', ['Superseded <?x > <style> ?> kept below.', '', ARCHIVED, '', '<div>', '</style/x>', '</div>', '', T], 7, raw(5, 'style')],
    // In a cell, the raw text takes in the rest of its table and what follows (RG8).
    ['RG8', [U_TABLE, '| U-1 | a <?x > <script> ?> b | w | OPEN |  |', '', 'Later:', '', T], 5, raw(7, 'script')],
    // GitHub shows these two, the raw text ended inside the span or by a later block's end tag, which no
    // check follows: refused (ADR-0203, decision 8).
    ['OR1', ['Text <?x > <title>a</title> ?> end.', '', T], 7, raw(5, 'title')],
    ['OR2', ['Text <?x > <style> ?> end.', '', '<div>', '</style/x>', '</div>', '', T], 11, raw(5, 'style')],
  ];
  for (const [id, body, line, why] of doubted) {
    const at = Number(/ at line (\d+)/.exec(why)[1]);
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, line, [line]], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${why}, so no check can tell whether GitHub shows it - ${remedy(at)}`), `${id}: ${splits(table)[0].detail}`);
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['doubt', line], id);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line ${line} cannot be judged: ${why}, so no check can tell whether GitHub shows it. A row written now could go to a table GitHub hides. Write the raw HTML that starts at line ${at} in a code span, or escape each \`<\` in it, then run again.`, id);
  }
  // The tagfilter writes the tag out as text, or no tag that opens raw text is read: judged.
  for (const [id, body, line] of [
    ['RG9', ['Text <title> end.', '', T], 7],
    ['RG9b', ['Text <title', 'x="y"> end.', '', T], 8],
    ['N6', ['Text <?x > </title> ?> end.', '', T], 7],
    ['N8', ['Text <?x > <noscript> ?> end.', '', T], 7],
    ['CS', ['Text `<?x > <title> ?>` end.', '', T], 7],
    ['CM', ['Text <!-- <title> --> end.', '', T], 7],
    ['QV', ['Text <a title="<script>"> end.', '', T], 7],
    ['FB', [T, '', 'See[^n].', '', '[^n]: Note <?x > <title> ?> end.'], 5],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, statuses(text), splits(table)], [true, line, [['U-1', 'OPEN']], []], id);
    assert.equal(tableHidden(text, HEADERS.unknowns), null, id);
  }
  // Below the table read, the raw text takes in the end of the file, which no check can judge (BD; the lead's
  // decision 10, ADR-0203, amended 2026-11-10). In the last footnote, it leaves the table judged (FB, above).
  const below = page([T, '', 'Text <?x > <title> ?> end.'].join('\n'));
  assert.deepEqual([statuses(below), splits(parseTable(below, HEADERS.unknowns)).map((p) => p.line), tableHidden(below, HEADERS.unknowns)?.kind, tableHidden(below, HEADERS.unknowns)?.maybe], [[['U-1', 'OPEN']], [9], 'end', true], 'BD');
  // With no table, a table written at the end of the file could be hidden as well (E1).
  const end = page('Text <?x > <title\n?> end.');
  assert.deepEqual([parseTable(end, HEADERS.unknowns).found, tableHidden(end, HEADERS.unknowns)?.kind, tableHidden(end, HEADERS.unknowns)?.line], [false, 'doubt', 5]);
  assert.equal(refusal(end), `refusing to write to research/DISCOVERY.md: the end of the file cannot be judged: ${raw(5, 'title')}, so no check can tell whether GitHub shows a table written there. Write the raw HTML that starts at line 5 in a code span, or escape each \`<\` in it, then run again.`);
});

// I-F2: the tagfilter's `is_tag` takes a space, a tab, a line end or `>` after one of its nine names, or
// `/>` (tagfilter.c), and `cmark_isspace` holds no vertical tab and no form feed. FILTERED took both, so
// such a tag was read as text where GitHub writes it as it stands, as it writes `<title/x>` in an HTML
// block. The browser takes a form feed for white space and a `/` for the name's end, and opens the raw
// text; GitHub's markdown mode ends the name at a vertical tab, a quote mark or `=` as well, and hid the
// table below where the reader read it (the fresh-eyes review of #441 and #442, I-F2; each body rendered
// by GitHub, modes gfm and markdown, 2026-11-08).
test('a filtered name before a form feed, a vertical tab or a slash is written as it stands, and its raw text makes the tables after it doubt', () => {
  const T = liveTable('OPEN');
  const VT = String.fromCharCode(11);
  const FF = String.fromCharCode(12);
  // Past a form feed or a slash the browser's own reading of the name is the raw-text one; past a vertical tab, a
  // quote mark or `=` only GitHub's markdown rendering's is, and the words name that rendering: they said "the
  // browser" (found fixing the re-review of 934a194, C37-F1).
  const MD = "GitHub's markdown rendering";
  const inline = (at, name, reader = 'the browser') => `the raw HTML at line ${at} holds a \`<${name}>\` start tag that GitHub writes as it stands, and ${reader} reads what GitHub writes after it as that element's text`;
  const block = (at, name, reader = 'the browser') => `an HTML block holds, at line ${at}, a \`<${name}>\` start tag that GitHub writes as it stands, and ${reader} reads what GitHub writes after it as that element's text`;
  // Each span below starts at line 5, which the inline remedy names (the re-review of 934a194, C37-F2),
  // asking for each of its `<` escaped (the re-review of 09fba94, C37b-F4).
  const INLINE = 'write the raw HTML that starts at line 5 in a code span, or escape each `<` in it';
  const BLOCK = 'write its `<` as `&lt;`';
  // [id, lines, the header in doubt, which the checks read, why, remedy]
  const doubted = [
    ['FF1', [`Text <title${FF}x="y"> end.`, '', T], 7, inline(5, 'title'), INLINE],
    ['FF2', [`- Item <style${FF}media="x"> end.`, '', T], 7, inline(5, 'style'), INLINE],
    ['FF3', [`Text <plaintext${FF}x="y"> end.`, '', T], 7, inline(5, 'plaintext'), INLINE],
    ['FF4', ['<div>', `<textarea${FF}>`, '</div>', '', T], 9, block(6, 'textarea'), BLOCK],
    ['K3', [`<style${FF}>`, '.a { color: red }', '</style>', '', T], 9, block(5, 'style'), BLOCK],
    ['FF5', [`Superseded <style${FF}media="x"> kept below.`, '', ARCHIVED, '', '<div>', '</style/x>', '</div>', '', T], 7, inline(5, 'style'), INLINE],
    ['V1', [`Text <title${VT}x=' a="b' c> end.`, '', T], 7, inline(5, 'title', MD), INLINE],
    ['V2', [`Superseded <title${VT}x=' a="b' c> kept below.`, '', ARCHIVED, '', '<div class="x">', '</div>', '', T], 7, inline(5, 'title', MD), INLINE],
    ['V4', [`Text <style${VT}media=' a="b' c> end.`, '', T], 7, inline(5, 'style', MD), INLINE],
    ['V5', [`- Item <script${VT}src=' a="b' c> end.`, '', T], 7, inline(5, 'script', MD), INLINE],
    ['V7', [`Text <title${VT}x=' <!-- ' c> end.`, '', T], 7, inline(5, 'title', MD), INLINE],
    ['V9', [`Text <title${VT}> end.`, '', T], 7, inline(5, 'title', MD), INLINE],
    ['R2', ['<div>', '<title/x>', '</div>', '', T], 9, block(6, 'title'), BLOCK],
    ['R6', ['<div>', '<script/x>', '</div>', '', T], 9, block(6, 'script'), BLOCK],
    ['R7', ['<div>', '<title/ >', '</div>', '', T], 9, block(6, 'title'), BLOCK],
    ['B1', ['<div>', `<script${VT}>`, '</div>', '', T], 9, block(6, 'script', MD), BLOCK],
    ['B5', ['<div>', '<script"x>', '</div>', '', T], 9, block(6, 'script', MD), BLOCK],
    ['I1', [`Text <?x > <script${VT}x> ?> end.`, '', T], 7, inline(5, 'script', MD), INLINE],
    ['I2', ['Text <?x > <title"x> ?> end.', '', T], 7, inline(5, 'title', MD), INLINE],
    ['I3', ['Text <?x > <title=x> ?> end.', '', T], 7, inline(5, 'title', MD), INLINE],
    // Read from text as well, as GitHub may have closed the comment above it, the block opens raw text
    // where the kit's own reading, still in the comment, opens none: the two readings part (`alt`).
    ['AL', ['<div>', '<!-- hidden', '</div>', '', 'Text <!-- x --> more.', '', '<div>', '<title/x>', '-->', '</div>', '', T], 16,
      'an HTML comment that starts at line 6 is left open where its HTML block ends, and GitHub may close it before the HTML block at line 11, which the browser would then read otherwise',
      'close the comment inside its block'],
    // GitHub shows these two in both modes - a `<textarea>` its markdown mode takes for no raw text, a
    // `<title>` it does not end in an HTML block there - and no check tells the modes' readings apart:
    // refused (ADR-0203, decision 8).
    ['V0b', [`Text <textarea${VT}x="<!--"> end.`, '', T], 7, inline(5, 'textarea', MD), INLINE],
    ['V8', ['<div>', `<title${VT}>`, '</div>', '', T], 9, block(6, 'title', MD), BLOCK],
  ];
  for (const [id, body, line, why, remedy] of doubted) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, line, [line]], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${why}, so no check can tell whether GitHub shows it - ${remedy}`), `${id}: ${splits(table)[0].detail}`);
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['doubt', line], id);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line ${line} cannot be judged: ${why}, so no check can tell whether GitHub shows it. A row written now could go to a table GitHub hides. ${remedy[0].toUpperCase()}${remedy.slice(1)}, then run again.`, id);
  }
  // In an HTML block, the tag is left open in a quoted value where the block ends, which hides the table
  // GitHub writes first after it: none is read, and that one cannot be judged for the raw text (V3).
  const v3 = page(['<div>', `<title${VT}x=' a="b' c>`, '</div>', '', T].join('\n'));
  const held = parseTable(v3, HEADERS.unknowns);
  assert.deepEqual([held.found, splits(held).map((p) => p.line)], [false, [9]], 'V3');
  assert.ok(splits(held)[0].detail.endsWith(` cannot be judged: ${block(6, 'title', MD)}, so no check can tell whether GitHub shows it - ${BLOCK}`), `V3: ${splits(held)[0].detail}`);
  assert.equal(refusal(v3), `refusing to write to research/DISCOVERY.md: the table at line 9 cannot be judged: ${block(6, 'title', MD)}, so no check can tell whether GitHub shows it. A new table could stand beside it and number its own rows from the first id again. Write its \`<\` as \`&lt;\`, then run again.`);
  // `/>`, a space or `>` after the name is written out as text, and a name that goes on is another element: judged.
  for (const [id, body, line] of [
    ['R8', ['<div>', '<title/>', '</div>', '', T], 9],
    ['R9', ['<div>', '<title x>', '</div>', '', T], 9],
    ...['.', '_', ':', '-'].map((c, i) => [`I${4 + i}`, [`Text <?x > <title${c}x> ?> end.`, '', T], 7]),
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, statuses(text), splits(table)], [true, line, [['U-1', 'OPEN']], []], id);
    assert.equal(tableHidden(text, HEADERS.unknowns), null, id);
  }
  // With no table, the end of the file cannot be judged either (E2, E3).
  for (const [id, body, why, remedy] of [['E2', `Text <title${FF}x="y"> end.`, inline(5, 'title'), INLINE], ['E3', '<div>\n<title/x>\n</div>', block(6, 'title'), BLOCK]]) {
    const end = page(body);
    assert.deepEqual([parseTable(end, HEADERS.unknowns).found, tableHidden(end, HEADERS.unknowns)?.kind], [false, 'doubt'], id);
    assert.equal(refusal(end), `refusing to write to research/DISCOVERY.md: the end of the file cannot be judged: ${why}, so no check can tell whether GitHub shows a table written there. ${remedy[0].toUpperCase()}${remedy.slice(1)}, then run again.`, id);
  }
});

// The re-review of 934a194, C37-F1: GitHub's markdown rendering (`gh api markdown`'s mode markdown,
// the API's default) reads the HTML GitHub writes as libxml2's HTML parser did before HTML5. It drops
// a `<?` that starts no name and a `</` that starts no end tag's, reading what follows as HTML; it ends
// an end tag at its first `>`, quoted or not; it skips a start tag's attribute that starts with a quote
// mark or a digit up to a space or a `>`, quote marks too; it ends a `<!DOCTYPE` past a quoted
// identifier, `>` and all; and it opens a processing instruction at a `<?` before a letter past ASCII,
// which the second reading first dropped. The browser, and the reader, read a comment, a tag or a
// declaration there, so a raw-text tag that rendering opens, or a quoted value or a comment it is left
// in, hid the table in it where the reader judged the table and the writers wrote into it (each body
// rendered by GitHub, modes gfm and markdown, 2026-11-08: gfm shows each table, markdown mode none, but
// for the five marked). A block's remedy names the markup whose `<` to escape (the re-review of 04f91ef,
// C37c-F3).
test("GitHub's markdown rendering is read beside the browser's, and the tables after raw HTML it may read otherwise are doubt", () => {
  const T = liveTable('OPEN');
  const E = String.fromCharCode(0xe9);
  const MD = "GitHub's markdown rendering";
  const raw = (at, name) => `the raw HTML at line ${at} holds a \`<${name}>\` start tag that GitHub writes as it stands, and ${MD} reads what GitHub writes after it as that element's text`;
  const block = (at, name) => `an HTML block holds, at line ${at}, a \`<${name}>\` start tag that GitHub writes as it stands, and ${MD} reads what GitHub writes after it as that element's text`;
  const quoted = (at) => `the raw HTML at line ${at} leaves a quoted value open in ${MD}, which ends it at the next quote mark GitHub writes, which can come before the table`;
  const comment = (at) => `the raw HTML at line ${at} leaves an HTML comment open in ${MD}, which hides what GitHub writes after it up to the next \`-->\``;
  const INLINE = (at) => `write the raw HTML that starts at line ${at} in a code span, or escape each \`<\` in it`;
  const BLOCK = 'write its `<` as `&lt;`';
  const OPENS = (at, markup) => `write \`${markup}\` at line ${at} as \`&lt;${markup.slice(1)}\``;
  const PARTS = `a \`<?\` before a character past ASCII, and a \`<\` before its \`>\` that ${MD} reads as part of a processing instruction if it takes that character for a letter, and as HTML if not`;
  const pi = (at) => `the raw HTML at line ${at} holds ${PARTS}`;
  // [id, lines, the header in doubt, which the checks read, why, remedy]
  const doubted = [
    // A `<?` with no name - PHP's short echo tag and short open tag - in a paragraph, a list item, over
    // a line end, in a footnote and as an HTML block.
    ['M1', ['Text <?= <title> ?> end.', '', T], 7, raw(5, 'title'), INLINE(5)],
    ['M2', ['Text <? <title> ?> end.', '', T], 7, raw(5, 'title'), INLINE(5)],
    ['M10', ['Text <?= "<title>" ?> end.', '', T], 7, raw(5, 'title'), INLINE(5)],
    ['M11', ['- Text <? <title> ?> end.', '', padBy(2, T)], 7, raw(5, 'title'), INLINE(5)],
    ['MDL2', ['Text <?=', 'a <title> ?> end.', '', T], 8, raw(6, 'title'), INLINE(5)],
    ['B3', ['See[^n].', '', '[^n]: Note <?= <title> ?> end.', '', padBy(4, T)], 9, raw(7, 'title'), INLINE(7)],
    ['M6', ['<?= <title/x> ?>', '', T], 7, block(5, 'title'), BLOCK],
    // A `</` with no name, and an end tag whose quoted value holds a `>`.
    ['M3', ['Text <?x > </ <title> ?> end.', '', T], 7, raw(5, 'title'), INLINE(5)],
    ['M9', ['<span>', '</ <title/x>', '', T], 8, block(6, 'title'), BLOCK],
    ['M12', ['Text <?x > </a b=">" <title> ?> end.', '', T], 7, raw(5, 'title'), INLINE(5)],
    // A start tag's attribute that starts with a quote mark or a digit.
    ['P19', [`Text <?x > <br "x='> <title> '"> ?> end.`, '', T], 7, raw(5, 'title'), INLINE(5)],
    ['P21', [`Text <?x > <br 1='> <title> '> ?> end.`, '', T], 7, raw(5, 'title'), INLINE(5)],
    // Left in a quoted value or a comment where the browser is out of all of them.
    ['P4', ['Text <?= <b x="?> end.', '', T], 7, quoted(5), INLINE(5)],
    ['P7', ['Text <?x > </ <b x="> ?> end.', '', T], 7, quoted(5), INLINE(5)],
    ['P8', ['Text <?x > </a b="> <i y=" ?> end.', '', T], 7, quoted(5), INLINE(5)],
    ['P17', ['Text <?= <b x"=" y="?> end.', '', T], 7, quoted(5), INLINE(5)],
    ['P18', ['Text <!DOCTYPE x SYSTEM "> <b y="> <title> "> end.', '', T], 7, quoted(5), INLINE(5)],
    ['P6', ['Text <?= <!-- ?> end.', '', T], 7, comment(5), INLINE(5)],
    ['B2', ['<?= <b x="', '?>', '', T], 8, quoted(5), OPENS(5, '<b')],
    ['B4', ['<!DOCTYPE x SYSTEM "a>b', '', T], 7, quoted(5), OPENS(5, '<!DOCTYPE')],
    ['B5', ['<div>', '</a b="> <!-- " >', '</div>', '', T], 9, comment(6), OPENS(6, '<!--')],
    // A `<?` before a letter past ASCII opens a processing instruction, which ends at its first `>`, and
    // markdown mode reads the `<? <title>` past it as above, where the browser's bogus comment ends.
    ['Q3', [`Text <?${E} <b x="> <? <title> " ?> end.`, '', T], 7, pi(5), INLINE(5)],
    ['Q5', [`<?${E} <b x="> <? <title/x> " ?>`, '', T], 7, `an HTML block holds, at line 5, ${PARTS}`, 'write each `<` between that `<?` and the next `>` as `&lt;`'],
    // GitHub shows these four in both modes: the `<title>` markdown mode reads opens inside `<a>`, `<b>`,
    // a `<div>` or a cell, whose end tag closes it, which no check follows: refused (ADR-0203, decision 8).
    ['M14', [`Text <?x > <a "x='> <title> '"> ?> end.`, '', T], 7, raw(5, 'title'), INLINE(5)],
    ['P5', ['Text <?= <b x="> <i y="> <title> "> ?> end.', '', T], 7, raw(5, 'title'), INLINE(5)],
    ['P9', ['<div>', '</a b=">" <title/x>', '</div>', '', T], 9, block(6, 'title'), BLOCK],
    ['M13', [U_TABLE, '| U-1 | x <? <title> ?> y | w | OPEN |  |', '| U-2 | z | w | OPEN |  |'], 5, raw(7, 'title'), INLINE(7)],
    // And this one: which characters past ASCII markdown mode takes for letters, and so opens a processing
    // instruction at, is libxml2's name tables, which no check follows, so a `<` before the `>` is refused.
    ['Q1', [`Text <?${E} <title> ?> end.`, '', T], 7, pi(5), INLINE(5)],
  ];
  for (const [id, body, line, why, remedy] of doubted) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, line, [line]], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${why}, so no check can tell whether GitHub shows it - ${remedy}`), `${id}: ${splits(table)[0].detail}`);
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['doubt', line], id);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line ${line} cannot be judged: ${why}, so no check can tell whether GitHub shows it. A row written now could go to a table GitHub hides. ${remedy[0].toUpperCase()}${remedy.slice(1)}, then run again.`, id);
  }
  // Both read these alike: a processing instruction with a name, CDATA, a declaration, a short echo
  // holding no tag or closed tags, a quote mark after a tag's name or leading an attribute it skips to
  // the `>`, a `<` before a digit, an underscore or a letter past ASCII, a `<?` before one with no `<`
  // before its `>`, comments closed as they open, and a `<title>` the tagfilter writes out as text in an
  // HTML block. Shown in both modes: judged.
  for (const [id, body, line] of [
    ['CL', ['Use <?php echo "<title>"; ?> here.', '', T], 7],
    ['M4', ['Text <![CDATA[ <title> ]]> end.', '', T], 7],
    ['M5', ['Text <!X <title> > end.', '', T], 7],
    ['C1', ['Text <?= $total ?> end.', '', T], 7],
    ['C2', ['Text <?= "<b>bold</b>" ?> end.', '', T], 7],
    ['P10', ['Text <?= <b"x="?> end.', '', T], 7],
    ['P11', ['Text <?= <b "x="?> end.', '', T], 7],
    ['P14', ['Text <?x > <1 <b y="> <title> " ?> end.', '', T], 7],
    ['P15', ['Text <?x > <_ y="?> end.', '', T], 7],
    ['P16', [`Text <?x > <${E} <b y="> <title> " ?> end.`, '', T], 7],
    ['Q4', [`Text <?${E} x ?> end.`, '', T], 7],
    ['P12', ['<div>', '<!-->', '</div>', '', T], 9],
    ['P13', ['<div>', '<!--->', '</div>', '', T], 9],
    ['B1', ['<?=', '<title>', '?>', '', T], 9],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, statuses(text), splits(table)], [true, line, [['U-1', 'OPEN']], []], id);
    assert.equal(tableHidden(text, HEADERS.unknowns), null, id);
  }
  // With no table, a table written at the end of the file could be hidden as well.
  const end = page('Text <?= <title> ?> end.');
  assert.deepEqual([parseTable(end, HEADERS.unknowns).found, tableHidden(end, HEADERS.unknowns)?.kind, tableHidden(end, HEADERS.unknowns)?.line], [false, 'doubt', 5]);
  assert.equal(refusal(end), `refusing to write to research/DISCOVERY.md: the end of the file cannot be judged: ${raw(5, 'title')}, so no check can tell whether GitHub shows a table written there. Write the raw HTML that starts at line 5 in a code span, or escape each \`<\` in it, then run again.`);
});

// The re-review of 934a194, C37-F2: the inline remedy said "escape its `<`" after naming a tag. Inside
// a raw HTML span GitHub writes a backslash as it stands, so one before the tag named leaves it raw and
// the table hidden in both modes; one before the `<` the span starts with takes the span out of raw
// HTML, and the inner tag the tagfilter then weighs at its own first `<`. The remedy names that `<` and
// its line, which is not the reason's line when the span runs over a line end (each body rendered by
// GitHub, modes gfm and markdown, 2026-11-08). The re-review of 09fba94, C37b-F4: an inner tag that
// stays whole is then a span of its own, which the tagfilter may not weigh, so the remedy asks for each
// `<` of the span escaped (the test below).
test('the inline remedy names the line its raw HTML span starts at, and asks for each of its `<` escaped', () => {
  const T = liveTable('OPEN');
  const BS = String.fromCharCode(92);
  const [L5, L6] = [5, 6].map((at) => `the raw HTML at line ${at}`);
  // [id, lines, the header in doubt, why, the line the remedy names]
  for (const [id, body, line, why, at] of [
    ['RF2', ['Text <?x >', 'a <title> ?> end.', '', T], 8, `${L6} holds a \`<title>\` start tag that GitHub writes as it stands, and the browser reads what GitHub writes after it as that element's text`, 5],
    ['ML2', ['Text <?x', 'a > <!-- ?> end.', '', T], 8, `${L6} leaves an HTML comment open in the browser, which hides what GitHub writes after it up to the next \`-->\``, 5],
    ['K1', ['Text <title x="<style>"> end.', '', T], 7, `${L5} holds a \`<style>\` start tag that GitHub writes as it stands, and the browser reads what GitHub writes after it as that element's text`, 5],
  ]) {
    const text = page(body.join('\n'));
    const remedy = `write the raw HTML that starts at line ${at} in a code span, or escape each \`<\` in it`;
    assert.ok(splits(parseTable(text, HEADERS.unknowns))[0]?.detail.endsWith(` cannot be judged: ${why}, so no check can tell whether GitHub shows it - ${remedy}`), id);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line ${line} cannot be judged: ${why}, so no check can tell whether GitHub shows it. A row written now could go to a table GitHub hides. Write the raw HTML that starts at line ${at} in a code span, or escape each \`<\` in it, then run again.`, id);
  }
  // Followed, the remedy gets GitHub to show the table, and the checks judge it; a backslash before the
  // tag named does not (FX5, H1).
  for (const [id, body] of [
    ['FX4', [`Text ${BS}<?x >`, 'a <title> ?> end.', '', T]],
    ['FX7', [`Text ${BS}<?x`, 'a > <!-- ?> end.', '', T]],
    ['H3', [`Use ${BS}<?php if ($a > 1) echo "<title>"; ?> here.`, '', T]],
  ]) {
    const text = page(body.join('\n'));
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null], id);
  }
  for (const [id, body] of [['FX5', ['Text <?x >', `a ${BS}<title> ?> end.`, '', T]], ['H1', [`Text <title x="${BS}<style>"> end.`, '', T]]]) {
    assert.equal(tableHidden(page(body.join('\n')), HEADERS.unknowns)?.kind, 'doubt', id);
  }
});

// The re-review of 09fba94, C37b-F1 and F2: GitHub's markdown rendering was weighed only where an HTML
// block or a span left the browser in text. A block that left the browser in a comment and that
// rendering in a tag or a quoted value carried the rendering's state, as it stood, to the next block,
// though what GitHub writes between - a paragraph's `<p>`, an apostrophe, a link's quote mark - ends the
// tag or the value, and a `<title>` the rendering then read in text hid the tables after it (A5, A2,
// A3; A1 in one paragraph, over two spans). A block that left the browser in a comment or a quoted value
// and that rendering in text hid from the kit the paragraph after it, which the rendering reads (E2,
// E3). The kit judged each table and the writers wrote into it. Now a block or a span that leaves the
// two in different states makes the tables after it doubt (each body rendered by GitHub, modes gfm and
// markdown, 2026-11-09, with a sentence after the table: gfm shows each table, markdown mode none, but
// for A4 and the remedies followed, which both modes show).
test('an HTML block or a span that leaves the two renderings in different states makes the tables after it doubt', () => {
  const T = liveTable('OPEN');
  const Q = "'";
  const MD = "GitHub's markdown rendering";
  const tag = (at) => `the raw HTML at line ${at} leaves a tag open in ${MD}, which ends it at the next \`>\` GitHub writes, which can come before the table`;
  const quoted = (at) => `the raw HTML at line ${at} leaves a quoted value open in ${MD}, which ends it at the next quote mark GitHub writes, which can come before the table`;
  const apart = (at, what) => `the raw HTML at line ${at} leaves ${what} open in the browser, where ${MD} is back in text and reads the raw HTML GitHub writes after it`;
  const OPENS = (at, markup) => `write \`${markup}\` at line ${at} as \`&lt;${markup.slice(1)}\``;
  const INLINE = (at) => `write the raw HTML that starts at line ${at} in a code span, or escape each \`<\` in it`;
  // [id, lines, the header in doubt, which the checks read, why, remedy]
  const doubted = [
    ['A5', ['<?= <br x="?>" <!--', '', 'Plain words.', '', '<?= <title/x> --> ?>', '', T], 11, tag(5), OPENS(5, '<br')],
    ['A2', [`<?= <br x=${Q}?> <!--`, '', "Don't panic.", '', `<?= <title/x> ${Q} --> ?>`, '', T], 11, quoted(5), OPENS(5, '<br')],
    ['A3', ['<?= <br x="?> <!--', '', 'See [the docs](https://example.com/a).', '', '<?= <title/x> " --> ?>', '', T], 11, quoted(5), OPENS(5, '<br')],
    ['A1', ["Text <?= > <?= <br x='> <!-- ?> it's <?= > <title> ' --> ?> end.", '', T], 7, quoted(5), INLINE(5)],
    ['E2', ['<?= <br x="?> <!-- " >', '', 'Use <?php if ($a > 1) echo "<title>"; ?> here.', '', '<div>', '-->', '</div>', '', T], 13, apart(5, 'an HTML comment'), OPENS(5, '<!--')],
    ['E3', ['<div>', '</a b=">', '', 'Use <?php if ($a > 1) echo "<title>"; ?> here.', '', '<div x="">', '', T], 12, apart(6, 'a quoted attribute value'), OPENS(6, '</a')],
    // GitHub shows this one in both modes - the block after the paragraph ends the browser's comment, the
    // paragraph's apostrophe markdown mode's value - which no check follows: refused (ADR-0203, decision 8).
    ['A4', [`<?= <br x=${Q}?> <!--`, '', "Don't panic.", '', '<div>', '-->', '</div>', '', T], 13, quoted(5), OPENS(5, '<br')],
  ];
  for (const [id, body, line, why, remedy] of doubted) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, line, [line]], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${why}, so no check can tell whether GitHub shows it - ${remedy}`), `${id}: ${splits(table)[0].detail}`);
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['doubt', line], id);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line ${line} cannot be judged: ${why}, so no check can tell whether GitHub shows it. A row written now could go to a table GitHub hides. ${remedy[0].toUpperCase()}${remedy.slice(1)}, then run again.`, id);
  }
  // The remedy followed, both read the block alike, and both modes show the table: judged. So are blocks
  // that leave markdown mode in a tag and the browser in another tag or in a quoted value, which the `>`
  // of the table GitHub writes next ends or takes in, as the kit's tag reads it (G1 to G3: the browser
  // in an attribute's name or a value of an end tag, markdown mode past its name or an attribute it
  // skips; rendered in gfm by the rounds before, in markdown mode on 2026-11-09).
  const later = ['', ARCHIVED, '', '<div>', '-->', '">', `${Q}>`, '</div>', '', T];
  for (const [id, body, line] of [
    ['A5F', ['<?= &lt;br x="?>" <!--', '', 'Plain words.', '', '<?= <title/x> --> ?>', '', T], 11],
    ['A2F', [`<?= &lt;br x=${Q}?> <!--`, '', "Don't panic.", '', `<?= <title/x> ${Q} --> ?>`, '', T], 11],
    ['G1', ['<div title', ...later], 17],
    ['G2', ['</div title="x', ...later], 17],
    ['G3', ['<div ="x', ...later], 17],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, statuses(text), splits(table)], [true, line, [['U-1', 'OPEN']], []], id);
    assert.equal(tableHidden(text, HEADERS.unknowns), null, id);
  }
  // With no table, a table written at the end of the file could be hidden as well.
  const end = page(['<?= <br x="?>" <!--', '', 'Plain words.', '', '<?= <title/x> --> ?>'].join('\n'));
  assert.deepEqual([parseTable(end, HEADERS.unknowns).found, tableHidden(end, HEADERS.unknowns)?.kind, tableHidden(end, HEADERS.unknowns)?.line], [false, 'doubt', 5]);
  assert.equal(refusal(end), `refusing to write to research/DISCOVERY.md: the end of the file cannot be judged: ${tag(5)}, so no check can tell whether GitHub shows a table written there. Write \`<br\` at line 5 as \`&lt;br\`, then run again.`);
});

// The re-review of 09fba94, C37b-F2, read as a class: a text that a tag or a comment an HTML block left
// open hides was read by no check, though GitHub may close what hides it before the text's raw HTML,
// which both modes then read - the `>` of the `<p>` GitHub writes ends a tag (N1, and in a footnote, N5),
// a `-->` in the text's raw HTML a comment (N2; N3 in markdown mode alone), and a quote mark GitHub
// writes may end a quoted value anywhere (VQ) - and a `-->` past a `<` after a first `-->` that is text
// was taken for none, so the next HTML block was not read from text (N4). A `<title>` there hid the
// tables after it where the kit judged them and the writers wrote into them. Now such a text is read in
// its owner's order, past a tag from text and in a comment from the comment, and one holding raw HTML
// past a quoted value is refused (each body rendered by GitHub, modes gfm and markdown, 2026-11-09, with a
// sentence after the table: N3, N4 and X5 hide the table in one mode, the other doubted bodies in both,
// and X9 and the bodies judged show it in both). The name said such a text "is read where GitHub may
// write it after that is closed": GitHub may write one with no tag before it, and one after a carriage
// return alone was not read (the re-review of 04f91ef, C37c-F1 and F2; the tests below).
test("a text a tag or a comment left open hides is read in its owner's order, and the tables after its raw HTML are doubt", () => {
  const T = liveTable('OPEN');
  const BS = String.fromCharCode(92);
  const raw = (at, reader = 'the browser') => `the raw HTML at line ${at} holds a \`<title>\` start tag that GitHub writes as it stands, and ${reader} reads what GitHub writes after it as that element's text`;
  const INLINE = (at) => `write the raw HTML that starts at line ${at} in a code span, or escape each \`<\` in it`;
  const PHP = 'Use <?php if ($a > 1) echo "<title>"; ?> here.';
  const comment = ['<div>', '<!-- hidden', '</div>', ''];
  const closes = ['', '<div>', '-->', '</div>', '', T];
  // [id, lines, the header in doubt, which the checks read, why, remedy]
  const doubted = [
    ['N1', ['<div', '', PHP, '', '<div x="">', '', T], 11, raw(7), INLINE(7)],
    ['N2', [...comment, 'Text <!-- a --> <?x > <title> ?> more.', ...closes], 15, raw(9), INLINE(9)],
    ['N3', [...comment, 'Text <!-- a --> <?= <title> ?> more.', ...closes], 15, raw(9, "GitHub's markdown rendering"), INLINE(9)],
    ['N4', [...comment, 'a --> b <!-- c -->', '', '<div>', '<title/x>', '</div>', ...closes], 19,
      'an HTML comment that starts at line 6 is left open where its HTML block ends, and GitHub may close it before the HTML block at line 11, which the browser would then read otherwise',
      'close the comment inside its block'],
    ['N5', ['Notes.[^a]', '', '[^a]: Note.', '', '    <div', '', `    ${PHP}`, '', '    <div x="">', '', padBy(4, T)], 15, raw(11), INLINE(11)],
    ['VQ', ['<div title="', '', 'Text <b x="> <title> "> more.', '', '<div x="">', '', T], 11,
      'an HTML tag that starts at line 5 is left open in a quoted value where its HTML block ends, and a quote mark GitHub writes may end the value before the raw HTML at line 7, which is then read as HTML',
      'close the tag inside its block'],
    // Read on over the owner's texts: a comment the first one closes and a `<title>` in the second (X1), a
    // `--!>` that closes it (X2), a cell past a tag (X5), a `<select>` past the comment's end (X12).
    ['X1', [...comment, 'Text <!-- a --> more.', '', PHP, ...closes], 17, raw(11), INLINE(11)],
    ['X2', [...comment, 'Text <?x --!> <?x > <title> ?> more.', ...closes], 15, raw(9), INLINE(9)],
    ['X5', ['<div', '', '| A | B |', '|---|---|', '| <?x > <title> ?> | y |', '', '<div x="">', '', T], 13, raw(9), INLINE(9)],
    ['X12', [...comment, 'Text <!-- a --> <select> more.', ...closes], 15,
      'a `<select>` at line 9 is left open where its block ends, and the browser drops the tables GitHub writes after it until the select is closed',
      'close the select inside its block'],
    // GitHub shows this one in both modes: the comment the paragraph's raw HTML opens, the next block's
    // `-->` closes, which no check follows: refused, as for a text shown (H1f; ADR-0203, decision 8).
    ['X9', ['<div', '', 'Text <?x > <!-- ?> more.', '', '<div>', '-->', '</div>', '', T], 13,
      'the raw HTML at line 7 leaves an HTML comment open in the browser, which hides what GitHub writes after it up to the next `-->`', INLINE(7)],
  ];
  for (const [id, body, line, why, remedy] of doubted) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, line, [line]], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${why}, so no check can tell whether GitHub shows it - ${remedy}`), `${id}: ${splits(table)[0].detail}`);
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['doubt', line], id);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line ${line} cannot be judged: ${why}, so no check can tell whether GitHub shows it. A row written now could go to a table GitHub hides. ${remedy[0].toUpperCase()}${remedy.slice(1)}, then run again.`, id);
  }
  // Raw HTML read to its end, or kept in the comment, no raw HTML past a quoted value, and the remedies
  // followed: both modes show the table, judged.
  for (const [id, body, line] of [
    ['CN1', ['<div', '', 'Use <b>bold</b> here.', '', '<div x="">', '', T], 11],
    ['CN2', [...comment, 'Text <!-- a --> more.', ...closes], 15],
    ['CN2b', [...comment, 'Text <?x > <title> ?> more.', ...closes], 15],
    ['CVQ', ['<div title="', '', 'Plain words.', '', '<div x="">', '', T], 11],
    ['N1F', ['<div', '', `Use ${BS}<?php if ($a > 1) echo "${BS}<title>"; ?> here.`, '', '<div x="">', '', T], 11],
    ['N2F', [...comment, `Text <!-- a --> ${BS}<?x > ${BS}<title> ?> more.`, ...closes], 15],
    ['VQF', ['<div title="">', '', 'Text <b x="> <title> "> more.', '', '<div x="">', '', T], 11],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, statuses(text), splits(table)], [true, line, [['U-1', 'OPEN']], []], id);
    assert.equal(tableHidden(text, HEADERS.unknowns), null, id);
  }
  // With no table, a table written at the end of the file could be hidden as well.
  const end = page([...comment, 'Text <!-- a --> <?x > <title> ?> more.', '', '<div>', '-->', '</div>'].join('\n'));
  assert.deepEqual([parseTable(end, HEADERS.unknowns).found, tableHidden(end, HEADERS.unknowns)?.kind, tableHidden(end, HEADERS.unknowns)?.line], [false, 'doubt', 9]);
  assert.equal(refusal(end), `refusing to write to research/DISCOVERY.md: the end of the file cannot be judged: ${raw(9)}, so no check can tell whether GitHub shows a table written there. Write the raw HTML that starts at line 9 in a code span, or escape each \`<\` in it, then run again.`);
});

// The re-review of 09fba94, C37b-F3: past a `<?` before a character past ASCII the next `>` and `<` were
// looked for from that place each time, so a line of many such `<?` took work in the square of its
// length - about a second for 240,000 characters. Their next places are remembered now. The work is
// counted, as the characters `indexOf` passes over: 600 million for this line before, 320,000 after.
test('a line of many `<?` before a character past ASCII is read in linear work', () => {
  const E = String.fromCharCode(0xe9);
  const text = page(`Text ${`<?${E}`.repeat(20_000)} ?> end.\n\n${liveTable('OPEN')}`);
  const real = String.prototype.indexOf;
  let work = 0;
  let hidden;
  String.prototype.indexOf = function indexOf(search, from = 0) {
    const at = real.call(this, search, from);
    work += (at < 0 ? this.length : at) - Math.min(Math.max(Number(from) || 0, 0), this.length);
    return at;
  };
  try { hidden = tableHidden(text, HEADERS.unknowns); } finally { String.prototype.indexOf = real; }
  assert.deepEqual([hidden?.kind, hidden?.line], ['doubt', 7]);
  assert(work < 20 * text.length, `indexOf passed over ${work} characters for a text of ${text.length}: the reader is not linear`);
});

// The re-review of 09fba94, C37b-F4: two remedies that, followed, left the table hidden in a mode. In an
// HTML block, "write the `<` of that `<?` as `&lt;`" handed the tag the `<?` hid to both readings: Q7,
// which both modes show, became a body gfm hides. In a span, escaping the `<` it starts with left `<title`
// before a vertical tab a span of its own, which the tagfilter does not weigh (R3R), hidden in markdown
// mode. The block's remedy now names each `<` between the `<?` and its `>`, the span's each `<` of it;
// followed, both modes show the table (each body rendered by GitHub, modes gfm and markdown, 2026-11-09).
test('the remedies of a `<?` in an HTML block and of raw HTML in a span, followed, get the table judged', () => {
  const T = liveTable('OPEN');
  const BS = String.fromCharCode(92);
  const E = String.fromCharCode(0xe9);
  const VT = String.fromCharCode(11);
  const q7 = page(['<div>', `<?${E} <title/x> ?>`, '</div>', '', T].join('\n'));
  assert.ok(splits(parseTable(q7, HEADERS.unknowns))[0]?.detail.endsWith(' - write each `<` between that `<?` and the next `>` as `&lt;`'), 'Q7');
  const r3 = page([`Text <?= <title${VT}x> ?> end.`, '', T].join('\n'));
  assert.ok(splits(parseTable(r3, HEADERS.unknowns))[0]?.detail.endsWith(' - write the raw HTML that starts at line 5 in a code span, or escape each `<` in it'), 'R3');
  // The span's first `<` escaped alone, it is refused still (R3R); each `<` escaped, and the `<` between
  // the instruction's `<?` and its `>`, the checks judge the table (R3F, Q7F).
  assert.equal(tableHidden(page([`Text ${BS}<?= <title${VT}x> ?> end.`, '', T].join('\n')), HEADERS.unknowns)?.kind, 'doubt', 'R3R');
  for (const [id, body, line] of [
    ['Q7F', ['<div>', `<?${E} &lt;title/x> ?>`, '</div>', '', T], 9],
    ['R3F', [`Text ${BS}<?= ${BS}<title${VT}x> ?> end.`, '', T], 7],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, statuses(text), splits(table)], [true, line, [['U-1', 'OPEN']], []], id);
    assert.equal(tableHidden(text, HEADERS.unknowns), null, id);
  }
});

// The re-review of 09fba94, C37b-F5: past a `<?` before a character past ASCII, any `<` before its `>`
// was taken for markup, though in an HTML block the tagfilter writes `<title>` out as `&lt;title>` (Q6),
// and a `<` before a space is text to both renderings (Q6b, Q6c): tables both modes show were refused.
// They are judged; a `<` before a letter is refused still (Q1, ADR-0203 decision 8; each body rendered by
// GitHub, modes gfm and markdown, 2026-11-09).
test('a `<` past a `<?` before a character past ASCII that the tagfilter writes out or that starts no markup leaves the table judged', () => {
  const T = liveTable('OPEN');
  const E = String.fromCharCode(0xe9);
  for (const [id, body] of [
    ['Q6', [`<?${E} <title> ?>`, '', T]],
    ['Q6b', [`<?${E} a < b ?>`, '', T]],
    ['Q6c', [`Text <?${E} a < b ?> end.`, '', T]],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, statuses(text), splits(table)], [true, 7, [['U-1', 'OPEN']], []], id);
    assert.equal(tableHidden(text, HEADERS.unknowns), null, id);
  }
  assert.equal(tableHidden(page([`Text <?${E} <title> ?> end.`, '', T].join('\n')), HEADERS.unknowns)?.kind, 'doubt', 'Q1');
});

// The re-review of 04f91ef, C37c-F1: in a list item, cmark-gfm writes a paragraph with no `<p>` before it
// where the list is tight (html.c). A tag an HTML block left open where it ended on the item's line then
// reads the item's next line as its attributes, and an `a='` there opens a value no later quote mark
// closes (TL2; TL5, both readings in the same state; TL3, past a comment; TL4, raw HTML in the text; TL6,
// a bogus comment the browser ends at the `>` in the text's quoted value, past which a `<title>` opens;
// TLM, markdown mode alone in a tag, beside the browser's quoted value). The threads read such a text as if
// the `>` of a `<p>` had ended the tag, a later block brought both readings back to text, and the kit judged
// each table and the writers wrote into it. Whether the list is tight depends on all of it, which no check
// follows, so the text of such a paragraph makes the tables after it doubt - not a heading or a table the
// paragraph turns out, nor link reference definitions alone (each body rendered by GitHub, modes gfm and
// markdown, 2026-11-09, with a sentence after the table: TL6 hides the table in gfm alone, TLM in markdown
// mode alone, the other doubted bodies in both; TLP, TL1, TLL1 and the bodies judged show it in both).
// The re-review of 4de067e (2026-11-09) added three: C37d-F5, the lines above a table in the item, which GitHub
// writes with no tag before them too (TLTA, hidden in both modes), where no test held the check; C37d-F6, a bogus
// comment the block leaves open (TL6), which ends at the first `>` GitHub writes after it and does not read the text
// as attributes, in words of its own; and C37d-F3, a list a blank line between two of its items makes loose (TLL1),
// where GitHub writes the `<p>` and shows the table, which no check follows (ADR-0203's rejected "follow the whole
// list"). The re-review of c8ff62d (2026-11-10), C37e-F3: those words said the comment ends at the first `>` in the
// text, but GitHub writes a typed `>` as `&gt;`, which ends no comment (G8: it runs on to the `>` of the `</li>`
// GitHub writes, and both modes show the table, 2026-11-09 - refused, as the amendment of ADR-0203 reads a bogus
// comment the text may leave at the item's end).
test('a paragraph on the next line of a list item whose HTML block left a tag open makes the tables after it doubt, as GitHub may write it with no tag before it', () => {
  const T = liveTable('OPEN');
  const Q = "'";
  const tight = (reader) => `an HTML tag that starts at line 5 is left open${reader ? ` in ${reader}` : ''} where its HTML block ends in a list item, and where the list is tight GitHub writes the paragraph at line 6 with no tag before it, so ${reader ? 'that rendering' : 'the browser'} reads its text as the tag's attributes, where a quote mark can keep the tag open past the table`;
  const bogus = 'the `<!x` at line 5 is left open as a bogus comment where its HTML block ends in a list item, and where the list is tight GitHub writes the paragraph at line 6 with no tag before it, so the browser ends the comment at the first `>` GitHub writes after it and reads what follows as HTML';
  const CLOSE = 'close the tag inside its block';
  const later = ['', '<div x="">', '', T];
  // [id, lines, why, the header in doubt, which the checks read (line 10 if not given), remedy]
  const doubted = [
    ['TL2', ['- <?x ?> <div x', `  a=${Q}b c`, ...later], tight()],
    ['TL5', ['- <?x ?> <div', `  a=${Q}b c`, ...later], tight()],
    ['TL3', ['- <!-- a --> <div x', `  a=${Q}b c`, ...later], tight()],
    ['TL4', ['- <?x ?> <div x', `  a=${Q}b <i>c</i> d`, ...later], tight()],
    ['TL6', ['- <?x ?> <!x', '  a <b x="> <title> ">', ...later], bogus, 10, 'close the `<!x` at line 5 with a `>` inside its block'],
    ['TLM', ['- <?x ?> <b 1="', `  a=${Q}b c`, ...later], tight("GitHub's markdown rendering")],
    ['TLTA', ['- <?x ?> <div x', `  a=${Q}b c`, '  | a | b |', '  |---|---|', '  | 1 | 2 |', ...later], tight(), 13],
    // GitHub shows these three in both modes - the text leaves the tag at the item's end, or a blank line between
    // two items makes the list loose - which no check follows: refused (ADR-0203, decision 8).
    ['TLP', ['- <?x ?> <div x', '  Plain words.', ...later], tight()],
    ['TL1', ['- <?x ?> </a b', '  Use <b x=">" y="<title>"> here.', ...later], tight()],
    ['TLL1', ['- <?x ?> <div x', `  a=${Q}b c`, '', '- d', ...later], tight(), 12],
  ];
  for (const [id, body, why, line = 10, remedy = CLOSE] of doubted) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, line, [line]], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${why}, so no check can tell whether GitHub shows it - ${remedy}`), `${id}: ${splits(table)[0].detail}`);
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['doubt', line], id);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line ${line} cannot be judged: ${why}, so no check can tell whether GitHub shows it. A row written now could go to a table GitHub hides. ${remedy[0].toUpperCase()}${remedy.slice(1)}, then run again.`, id);
  }
  // G8: a typed `>` in the text, which GitHub writes `&gt;`; the reading finds no table past the comment.
  const g8 = page(['- <?x ?> <!x', '  a > b', '', T].join('\n'));
  assert.deepEqual([parseTable(g8, HEADERS.unknowns).found, splits(parseTable(g8, HEADERS.unknowns)).map((p) => p.line)], [false, [8]]);
  assert.equal(refusal(g8), `refusing to write to research/DISCOVERY.md: the table at line 8 cannot be judged: ${bogus}, so no check can tell whether GitHub shows it. A new table could stand beside it and number its own rows from the first id again. Close the \`<!x\` at line 5 with a \`>\` inside its block, then run again.`);
  // A blank line in the item makes the list loose, and GitHub writes the `<p>` (TL2L); a heading, a setext
  // one too, and a table are written after their own tags (TLH, TLS, TLT); link reference definitions alone
  // are written as nothing (TLR); the item ends before the paragraph (TLO); a quoted value takes the text
  // in with or without a `<p>` (TLQ); and the remedy followed, the tag closed in its block (TL2F): judged.
  for (const [id, body, line] of [
    ['TL2L', ['- <?x ?> <div x', '', `  a=${Q}b c`, ...later], 11],
    ['TLH', ['- <?x ?> <div x', `  ## a=${Q}b c`, ...later], 10],
    ['TLS', ['- <?x ?> <div x', `  a=${Q}b c`, '  ---', ...later], 11],
    ['TLT', ['- <?x ?> <div x', '  | a | b |', '  |---|---|', '  | 1 | 2 |', ...later], 12],
    ['TLR', ['- <?x ?> <div x', '  [a]: /url', ...later], 10],
    ['TLO', ['- <?x ?> <div x', `a=${Q}b c`, ...later], 10],
    ['TLQ', ['- <?x ?> <div title="', `  a=${Q}b c`, ...later], 10],
    ['TL2F', ['- <?x ?> <div x>', `  a=${Q}b c`, ...later], 10],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, statuses(text), splits(table)], [true, line, [['U-1', 'OPEN']], []], id);
    assert.equal(tableHidden(text, HEADERS.unknowns), null, id);
  }
  // With no table, a table written at the end of the file could be hidden as well.
  const end = page(['- <?x ?> <div x', `  a=${Q}b c`, '', '<div x="">'].join('\n'));
  assert.deepEqual([parseTable(end, HEADERS.unknowns).found, tableHidden(end, HEADERS.unknowns)?.kind, tableHidden(end, HEADERS.unknowns)?.line], [false, 'doubt', 6]);
  assert.equal(refusal(end), `refusing to write to research/DISCOVERY.md: the end of the file cannot be judged: ${tight()}, so no check can tell whether GitHub shows a table written there. Close the tag inside its block, then run again.`);
});

// The re-review of 4de067e (2026-11-09), C37d-F1, medium, a false pass: the paragraph a tag left open in a list item
// reads was looked for only on the item's next line, but GitHub writes a footnote definition below the body or not at
// all, and link reference definitions alone as nothing, so the paragraph after them in the item is still the first
// block GitHub writes there after the HTML block, with no `<p>` where the list is tight: GitHub hid the table in both
// modes where the kit judged it and the writers wrote into it (TLF4, past a definition holding a comment, and TLF5,
// one holding a fence). Found while fixing, each rendered: past two definitions (TLF2); past one whose empty first line
// a continuation follows (TLFE); past one whose fence takes the empty line after it (TLFF); past link reference
// definitions and a definition (TLRF); and past link reference definitions and the blank line after them (TLRB), which
// cmark-gfm marks on their paragraph and then drops with it (blocks.c), so the list stays tight. A definition whose
// last line is blank in it makes the list loose, as a blank line does, and GitHub writes the `<p>` and shows the table:
// TLF1 (an empty definition), TLF3 (the same, referred to), TLFB (an empty line after it), TLFS (a line of spaces ends
// it) and TLRB2 (two blank lines), judged. Each body rendered by GitHub, modes gfm and markdown, 2026-11-09, with a
// sentence after the table; on the code before, every one was judged.
// The re-review of c8ff62d (2026-11-10), C37e-F1, medium, a false pass: a definition's last line blank in it was read as
// the definition's, which makes the list loose, but cmark-gfm marks the innermost block open over a blank line and
// clears its parents (blocks.c, `add_text_to_container`), and an open list or thematic break matches every line
// (`check_open_blocks`) where an empty item takes no blank line. So past a definition that ends in a thematic break, or
// in a list whose last item is empty, the definition is not marked and the list stays tight: GitHub hid the table in
// both modes where the kit judged it and the writers wrote into it (A1, an empty item; A2, the blank line six spaces,
// which continue the definition; A3, the empty item second; A4, below an empty first line; A5, an ordered one; A6, two
// blank lines; A7, the item on the definition's line; B4, B4b and B4c, a thematic break so). A heading, a block quote,
// a closed fence, an HTML block of type 6 or a table there does not take the blank line, and the definition is marked
// (B3, B1, B7, B6, B11); a line of two tabs continues the definition and is its own blank line (B9), and one tab ends
// it (B10): judged, and GitHub shows the table. Each body rendered by GitHub, modes gfm and markdown, 2026-11-09, with
// a sentence after the table; on the code before, every one was judged. The re-review of b228080, C37f-F8: where
// another block follows the definition's empty item or thematic break before the blank line - a paragraph (K7), a
// heading (K9), a closed fence (K10) - the definition is marked again and GitHub shows the table in both modes
// (rendered 2026-11-10): judged; a reader that never cleared the mark refused them, and no case here told.
test('a paragraph after footnote definitions or link reference definitions alone in a list item is read as the one GitHub may write inside the tag an HTML block left open', () => {
  const T = liveTable('OPEN');
  const Q = "'";
  const later = ['', '<div x="">', '', T];
  const tight = (at) => `an HTML tag that starts at line 5 is left open where its HTML block ends in a list item, and where the list is tight GitHub writes the paragraph at line ${at} with no tag before it, so the browser reads its text as the tag's attributes, where a quote mark can keep the tag open past the table`;
  // [id, lines, the header in doubt, which the checks read, the paragraph's line]
  for (const [id, body, line, at] of [
    ['TLF4', ['- <?x ?> <div x', '  [^1]: <!-- c -->', `  a=${Q}b c`, ...later], 11, 7],
    ['TLF5', ['- <?x ?> <div x', '  [^1]: ~~~', `  a=${Q}b c`, ...later], 11, 7],
    ['TLF2', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '  [^2]: <!-- d -->', `  a=${Q}b c`, ...later], 12, 8],
    ['TLFE', ['- <?x ?> <div x', '  [^1]:', '      <!-- c -->', `  a=${Q}b c`, ...later], 12, 8],
    ['TLFF', ['- <?x ?> <div x', '  [^1]: ~~~', '', `  a=${Q}b c`, ...later], 12, 8],
    ['TLRF', ['- <?x ?> <div x', '  [r]: /u', '  [^1]: <!-- c -->', `  a=${Q}b c`, ...later], 12, 8],
    ['TLRB', ['- <?x ?> <div x', '  [r]: /u', '', `  a=${Q}b c`, ...later], 12, 8],
    ['A1', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '      -', '', `  a=${Q}b c`, ...later], 13, 9],
    ['A2', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '      -', '      ', `  a=${Q}b c`, ...later], 13, 9],
    ['A3', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '      - y', '      -', '', `  a=${Q}b c`, ...later], 14, 10],
    ['A4', ['- <?x ?> <div x', '  [^1]:', '      -', '', `  a=${Q}b c`, ...later], 13, 9],
    ['A5', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '      1.', '', `  a=${Q}b c`, ...later], 13, 9],
    ['A6', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '      -', '', '', `  a=${Q}b c`, ...later], 14, 10],
    ['A7', ['- <?x ?> <div x', '  [^1]: -', '', `  a=${Q}b c`, ...later], 12, 8],
    ['B4', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '      ***', '', `  a=${Q}b c`, ...later], 13, 9],
    ['B4b', ['- <?x ?> <div x', '  [^1]: ***', '', `  a=${Q}b c`, ...later], 12, 8],
    ['B4c', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '      ***', '', '', `  a=${Q}b c`, ...later], 14, 10],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, line, [line]], id);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line ${line} cannot be judged: ${tight(at)}, so no check can tell whether GitHub shows it. A row written now could go to a table GitHub hides. Close the tag inside its block, then run again.`, id);
  }
  for (const [id, body, line] of [
    ['TLF1', ['- <?x ?> <div x', '  [^1]:', `  a=${Q}b c`, ...later], 11],
    ['TLF3', ['See [^1].', '', '- <?x ?> <div x', '  [^1]:', `  a=${Q}b c`, ...later], 13],
    ['TLFB', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '', `  a=${Q}b c`, ...later], 12],
    ['TLFS', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '  ', `  a=${Q}b c`, ...later], 12],
    ['TLRB2', ['- <?x ?> <div x', '  [r]: /u', '', '', `  a=${Q}b c`, ...later], 13],
    ['B1', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '      > q', '', `  a=${Q}b c`, ...later], 13],
    ['B3', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '      # h', '', `  a=${Q}b c`, ...later], 13],
    ['B6', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '      <div>', '', `  a=${Q}b c`, ...later], 13],
    ['B7', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '      ~~~', '      x', '      ~~~', '', `  a=${Q}b c`, ...later], 15],
    ['B11', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '      | a |', '      |---|', '', `  a=${Q}b c`, ...later], 14],
    ['B9', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '\t\t', `  a=${Q}b c`, ...later], 12],
    ['B10', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '\t', `  a=${Q}b c`, ...later], 12],
    ['K7', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '      -', '      x', '', `  a=${Q}b c`, ...later], 14],
    ['K9', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '      ***', '      # h', '', `  a=${Q}b c`, ...later], 14],
    ['K10', ['- <?x ?> <div x', '  [^1]: <!-- c -->', '      -', '      ~~~', '      ~~~', '', `  a=${Q}b c`, ...later], 15],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, statuses(text), splits(table)], [true, line, [['U-1', 'OPEN']], []], id);
    assert.equal(tableHidden(text, HEADERS.unknowns), null, id);
  }
});

// The reader gate's batch 1 (2026-11-09; ADR-0239, amended 2026-11-10), new: a tag of a table's part written raw in a
// cell - a page's row `| U-01 | q | Note it </tr > ... | OPEN |  |` - is raw HTML GitHub writes as it stands, and the
// browser reads it as the HTML standard's "in cell" insertion mode does: a start tag of a table's part ends the cell,
// `<td>` and `<th>` opening another and the rest ending its row too; an end tag of the table, of the row or of the row
// group the cell is in ends them; and `<table>` opens a table inside the cell. GitHub showed that row cut short and its
// Status as a row of its own, in both modes, where the kit judged the table and the writers would have written into
// it. Such a tag makes its table doubt now, with the remedy to write its `<` as `&lt;`; the writers write it escaped
// already (ADR-0207). Each tag below rendered by GitHub, modes gfm and markdown, in a row of the Unknowns table with a
// sentence after it (G2's smallest shapes 2026-11-09, the rest 2026-11-10): `</tr` before a vertical tab is a tag to
// the markdown rendering alone, and `</td>`, the end tag of a row group the cell is not in, and a `<table>` the cell
// closes holding no row are shown as read. On the code before, every table here was judged.
test("a tag of a table's part written raw in a cell makes its table doubt, as the browser builds that table otherwise", () => {
  const VT = String.fromCharCode(11);
  const BT = '`';
  const row = (cell) => [U_TABLE, `| U-1 | q | ${cell} | OPEN |  |`, uRow('U-2', 'OPEN')].join('\n');
  const head = (cell) => [`| ID | Unknown | Why it blocks the build ${cell} | Status | Evidence |`, '|---|---|---|---|---|', uRow('U-2', 'OPEN')].join('\n');
  const words = (tag, line, effect, reader = 'the browser') => `the raw HTML at line ${line} holds a ${BT}${tag}${BT} in a cell, which GitHub writes as it stands, and ${reader} reads it as part of the table: it ${effect}`;
  const remedy = (tag, line, which = '') => `write ${which}${BT}${tag.slice(0, -1)}${BT} at line ${line} as ${BT}&lt;${tag.slice(1, -1)}${BT}`;
  const ROW = 'ends the cell and its row there, and reads what follows as another row';
  const CELL = 'ends the cell there and opens another, which moves the cells after it one place on';
  // [id, body, the tag the words name, its line, what the browser does with it, who reads it so]
  const doubted = [
    ...['</tr>', '<tr>', '</tbody>', '<tbody>', '<caption>', '<colgroup>', '<col>', '<thead>', '<tfoot>'].map((tag) => [tag, row(tag), tag, 7, ROW]),
    ...['<td>', '<th>'].map((tag) => [tag, row(tag), tag, 7, CELL]),
    ['</table>', row('</table>'), '</table>', 7, 'ends the table there, and the rows after it are not in it'],
    ['<table>', row('<table>'), '<table>', 7, 'opens a table inside the cell, which takes in the cells and rows after it'],
    ['a whole table', row('<table><tr><td>x</td></tr></table>'), '<table>', 7, 'builds a table inside the cell, with rows of its own'],
    ['</thead> in the header', head('</thead>'), '</thead>', 5, ROW],
    ['</tr> in the header', head('</tr>'), '</tr>', 5, ROW],
    ['</tr> before a vertical tab', row(`</tr${VT}>`), '</tr>', 7, ROW, "GitHub's markdown rendering"],
  ];
  for (const [id, body, tag, line, effect, reader] of doubted) {
    const text = page(body);
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, 5, [5]], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${words(tag, line, effect, reader)}, so no check can tell whether GitHub shows it - ${remedy(tag, line)}`), `${id}: ${splits(table)[0].detail}`);
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['doubt', 5], id);
  }
  assert.equal(refusal(page(row('</tr>'))), `refusing to write to research/DISCOVERY.md: the table at line 5 cannot be judged: ${words('</tr>', 7, ROW)}, so no check can tell whether GitHub shows it. A row written now could go to a table GitHub hides. W${remedy('</tr>', 7).slice(1)}, then run again.`);
  // The remedy names which of the same text on the physical line to write so (here past a code span in the cell
  // before), and followed one tag at a time it leaves the table judged.
  for (const [cells, which] of [[`${BT}</tr>${BT} | </tr>`, 'the second '], ['a </tr> b </tr> c | w', 'the first '], ['a &lt;/tr> b </tr> c | w', '']]) {
    const table = parseTable(page([U_TABLE, `| U-1 | ${cells} | OPEN |  |`].join('\n')), HEADERS.unknowns);
    assert.ok(splits(table)[0]?.detail.endsWith(` - ${remedy('</tr>', 7, which)}`), `${cells}: ${splits(table)[0]?.detail}`);
  }
  // Shown as read: `</td>` ends the cell alone and the row keeps its cells, the end tag of a row group the cell is not
  // in is dropped, and a table the cell closes holding no row stands in it; in a code span, or with its `<` written
  // `&lt;`, a tag is text.
  for (const [id, body] of [
    ['</td>', row('</td>')], ['</thead>', row('</thead>')], ['</tfoot>', row('</tfoot>')], ['</tbody> in the header', head('</tbody>')],
    ['<table>x</table>', row('<table>x</table>')], ['in a code span', row(`${BT}</tr>${BT}`)], ['the remedy followed', row('a &lt;/tr> b &lt;/tr> c')],
  ]) {
    const text = page(body);
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table), tableHidden(text, HEADERS.unknowns)], [true, 5, [], null], id);
  }
  // The writers write such a tag with its `<` escaped (ADR-0207), and the table stays judged.
  const dir = makeProject();
  appendRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-1', 'q', 'a </tr> b <td> c </table>', 'OPEN', '']);
  appendRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-2', 'q', 'w', 'OPEN', '']);
  const written = readText(resolve(dir, PATHS.discovery));
  const table = parseTable(written, HEADERS.unknowns);
  assert.deepEqual([table.rows.map((r) => r.ID), splits(table), tableHidden(written, HEADERS.unknowns)], [['U-1', 'U-2'], [], null]);
});

// The re-review of b228080 (2026-11-10), C37f-F1, F2, F6, F7 and F8 (medium and low; none a regression: the reader
// before judged the same tables). The cell's own end tag - `</td>` in a row, `</th>` in the header - leaves the browser
// in the row, where a `<table>` ends the table: GitHub cut the row and left the rest as loose text (P1, P3; in the last
// cell the table stays whole and the row a writer adds lands outside it, P2). Tables do not nest directly: in
// `<table><table></table></table>` the second `<table>` closes the first and the last `</table>` ends the cell's table
// (N1, and past a closed caption, N2), while `<table><table></table>` stands whole (Q22, which the reader refused). The
// markdown rendering's reading starts from the browser's, so a `<table>` the browser leaves open past `</table` and a
// vertical tab is named in the browser's words, not as a bare `</table>` (Q31). And a remedy is placed past escaped
// pipes (Q7). Each body rendered by GitHub, modes gfm and markdown, 2026-11-10, with a sentence after the table: GitHub
// cut P1, P3, N1 and N2 in both modes and Q31 in gfm, and showed P9, P8, Q22 and the closed tables whole.
test("a `<table>` past a cell's own end tag, and a `<table>` in a table the cell opened, are read as the browser builds the table", () => {
  const VT = String.fromCharCode(11);
  const BS = String.fromCharCode(92);
  const BT = '`';
  const row = (cell) => [U_TABLE, `| U-1 | q | ${cell} | OPEN |  |`, uRow('U-2', 'OPEN')].join('\n');
  const last = (cell) => [U_TABLE, `| U-1 | q | w | OPEN | ${cell} |`].join('\n');
  const head = (cell) => [`| ID | Unknown ${cell} | Why it blocks the build | Status | Evidence |`, '|---|---|---|---|---|', uRow('U-2', 'OPEN')].join('\n');
  const words = (tag, line, effect) => `the raw HTML at line ${line} holds a ${BT}${tag}${BT} in a cell, which GitHub writes as it stands, and the browser reads it as part of the table: it ${effect}`;
  const remedy = (label, line, which = '') => `write ${which}${BT}${label}${BT} at line ${line} as ${BT}&lt;${label.slice(1)}${BT}`;
  const ENDS = 'ends the table there, past the end of its cell or its row before it, and the rows after it are not in it';
  const END = 'ends the table there, and the rows after it are not in it';
  // [id, body, the tag the words name, its line, what the browser does with it, the remedy]
  for (const [id, body, tag, line, effect, fix] of [
    ['P1', row('q </td><table></table>'), '<table>', 7, ENDS, remedy('<table', 7)],
    ['P2', last('x </td><table></table>'), '<table>', 7, ENDS, remedy('<table', 7)],
    ['P3', head('</th><table></table>'), '<table>', 5, ENDS, remedy('<table', 5)],
    ['N1', row('q <table><table></table></table>'), '</table>', 7, END, remedy('</table', 7, 'the second ')],
    ['N2', row('q <table><caption>c</caption><table></table></table>'), '</table>', 7, END, remedy('</table', 7, 'the second ')],
    ['Q31', row(`<table></table${VT}>`), '<table>', 7, 'opens a table inside the cell, which takes in the cells and rows after it', remedy('<table', 7)],
    ['Q7', row(`a ${BS}| b ${BS}| <tr>`), '<tr>', 7, 'ends the cell and its row there, and reads what follows as another row', remedy('<tr', 7)],
  ]) {
    const text = page(body);
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, 5, [5]], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${words(tag, line, effect)}, so no check can tell whether GitHub shows it - ${fix}`), `${id}: ${splits(table)[0].detail}`);
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['doubt', 5], id);
  }
  // Shown whole, and judged: `</th>` in a row and `</td>` in the header are dropped (P9, P8), a second `<table>` in the
  // one the cell opened closes it and opens another (Q22), a table nests in a caption, and two tables stand one after
  // the other.
  for (const [id, body] of [
    ['P9', row('q </th><table></table>')], ['P8', head('</td><table></table>')], ['Q22', row('<table><table></table>')],
    ['in a caption', row('<table><caption><table></table></caption></table>')], ['two tables', row('<table></table><table></table>')],
  ]) {
    const text = page(body);
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table), tableHidden(text, HEADERS.unknowns)], [true, 5, [], null], id);
  }
});

// The reader gate's batch 2 (2026-11-10; ADR-0239, amended 2026-11-10): eleven pages held a tag of a table's part in
// a row's last cell - `<caption>`, `<colgroup>`, `<thead>`, `<tbody>`, `</tbody>`, `<th>`, `<td>` - which the reader
// refused since the batch before, and GitHub showed each table with its rows; each, with the row appendRow writes
// below the table's last row, rendered whole in both modes (2026-11-10), and so did each tag below, written so. There
// a start tag of `td` or `th` adds a cell at the row's end, and one of a caption, a column or a row group, `</tbody>`
// or `</tr>`, ends the row, and the row GitHub writes next is a row of the table: judged. `<tr>` there adds an empty
// row (rendered so: the next row came after an empty one), and so, by the standard's rules, does a cell past a tag
// that ended the row, and a tag in a row with fewer cells than the header, which GitHub fills in after it: refused.
test("a tag of a table's part in a row's last cell that ends only that cell or the row leaves the table judged, and the row a writer adds below it is read", () => {
  const lastRow = (cell) => [U_TABLE, `| U-1 | q | w | OPEN | x ${cell} y |`].join('\n');
  for (const tag of ['<td>', '<th>', '<caption>', '<colgroup>', '<col>', '<thead>', '<tbody>', '<tfoot>', '</tbody>', '</tr>', '<colgroup> <caption>']) {
    const text = page(lastRow(tag));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.rows.map((r) => r.ID), splits(table), tableHidden(text, HEADERS.unknowns)], [true, ['U-1'], [], null], tag);
    const dir = makeProject();
    writeText(resolve(dir, PATHS.discovery), text);
    appendRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-2', 'q', 'w', 'OPEN', '']);
    const written = readText(resolve(dir, PATHS.discovery));
    assert.deepEqual([parseTable(written, HEADERS.unknowns).rows.map((r) => r.ID), tableHidden(written, HEADERS.unknowns)], [['U-1', 'U-2'], null], tag);
  }
  // In a row above another, the next row stands below it as GitHub writes it (four of the batch's pages).
  const above = page([U_TABLE, '| U-1 | q | w | OPEN | Note kept <thead> end |', uRow('U-2', 'OPEN')].join('\n'));
  assert.deepEqual([statuses(above), splits(parseTable(above, HEADERS.unknowns)), tableHidden(above, HEADERS.unknowns)], [[['U-1', 'OPEN'], ['U-2', 'OPEN']], [], null]);
  for (const [id, body] of [
    ['<tr>', lastRow('<tr>')],
    ['<td> past <caption>', lastRow('<caption> <td>')],
    ['a short row', [U_TABLE, '| U-1 | q | w | OPEN <caption> y |'].join('\n')],
  ]) {
    const text = page(body);
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, splits(table).map((p) => p.line), tableHidden(text, HEADERS.unknowns)?.kind], [true, [5], 'doubt'], id);
  }
});

// The re-review of b228080, C37f-F3 (medium, a false pass in gfm; not a regression): an unclosed `<template>` in a cell
// takes the "in head" rules, and the browser builds GitHub's later cells, rows and tables into that element, which
// GitHub's sanitizer keeps, so the rows after it run on in the cell's row (TM1) and a table below a table holding one
// is gone (TM3); GitHub's markdown rendering reads it as any element. Now what follows such a template is in doubt.
// Shown, and judged: a `<template>` in a paragraph (TM2), and one its cell closes (TM5). Each body rendered by GitHub,
// modes gfm and markdown, 2026-11-10, with a sentence after the table; on the code before, each was judged.
test('a `<template>` a cell leaves open puts the table it stands in, and the tables after it, in doubt', () => {
  const BT = '`';
  const why = (line) => `the raw HTML at line ${line} holds a ${BT}<template>${BT} start tag in a cell, which GitHub writes as it stands and the cell does not close, and the browser takes the cells, rows and tables GitHub writes after it into that element`;
  const fix = (line) => `write the raw HTML that starts at line ${line} in a code span, or escape each ${BT}<${BT} in it`;
  for (const [id, body, line, at] of [
    ['TM1', [U_TABLE, '| U-1 | q <template> x | w | OPEN |  |', uRow('U-2', 'OPEN')], 5, 7],
    ['TM3', ['| A | B |', '|---|---|', '| x <template> | y |', '', liveTable('OPEN')], 9, 7],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, line, [line]], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${why(at)}, so no check can tell whether GitHub shows it - ${fix(at)}`), `${id}: ${splits(table)[0].detail}`);
    assert.deepEqual(tableHidden(text, HEADERS.unknowns)?.kind, 'doubt', id);
  }
  for (const [id, body] of [
    ['TM2', ['Text <template> x', '', liveTable('OPEN')]],
    ['TM5', [U_TABLE, '| U-1 | q <template>x</template> | w | OPEN |  |', uRow('U-2', 'OPEN')]],
  ]) {
    const text = page(body.join('\n'));
    assert.deepEqual([splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [[], null], id);
  }
});

// The re-review of b228080, C37f-F4 (medium, a false pass; not a regression): a tag in a cell that ends its table - a
// `</table>`, or a `<table>` past the cell's own end tag - leaves the rest of that table's cells outside any table, where
// a `<select>` is no cell's: no cell's end closes it, and the browser drops what GitHub writes after it, the unknowns
// table below too (S3, in the same cell; S1 and S2, in the next, in gfm). The reader read every select in a cell as
// closed at its end. A select in a cell of a table no tag ended is still closed there (S0). Each body rendered by
// GitHub, modes gfm and markdown, 2026-11-10, with a sentence after the table; on the code before, each was judged.
test('a `<select>` past a tag in a cell that ends its table puts the tables after it in doubt', () => {
  const BT = '`';
  const why = (tag) => `a ${BT}<select>${BT} at line 7 stands in a cell past the ${BT}${tag}${BT} at line 7, which ends its table there, so no cell's end closes it, and the browser drops the tables GitHub writes after it until the select is closed`;
  for (const [id, cells, tag] of [
    ['S3', '| x </table><select> | y |', '</table>'],
    ['S1', '| x </table> | <select> |', '</table>'],
    ['S2', '| x </td><table></table> | <select> |', '<table>'],
  ]) {
    const text = page(['| A | B |', '|---|---|', cells, '', liveTable('OPEN')].join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, 9, [9]], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${why(tag)}, so no check can tell whether GitHub shows it - write ${BT}${tag.slice(0, -1)}${BT} at line 7 as ${BT}&lt;${tag.slice(1, -1)}${BT}`), `${id}: ${splits(table)[0].detail}`);
    assert.deepEqual(tableHidden(text, HEADERS.unknowns)?.kind, 'doubt', id);
  }
  const S0 = page(['| A | B |', '|---|---|', '| x | <select> |', '', liveTable('OPEN')].join('\n'));
  assert.deepEqual([statuses(S0), splits(parseTable(S0, HEADERS.unknowns)), tableHidden(S0, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null]);
});

// The reader gate's batch 2 (2026-11-10; ADR-0239, amended 2026-11-10), new, in mode markdown: an `<svg>` in an HTML
// block, then a paragraph, a thematic break and an HTML block above the table, and GitHub's markdown rendering wrote
// nothing after the break (g3-b2-576). Rendered on 2026-11-10 in both modes, the shape is wider: where an HTML block
// leaves an `<svg>` or a `<math>` open - no end tag of its name in an HTML block after it - GitHub writes nothing it
// shows after the next thematic break in its markdown rendering, whatever stands before it (V0, V1, V4, V5, V10, V13),
// and nothing after the next void element an HTML block holds in either mode (W2, W3, W7, V15). Now what follows either
// is in doubt. Shown, and judged: an `<svg>` its block closes (V2) or a later block closes (V14), one written
// `<svg/>` (W6), one in a paragraph (V3, W8), an `<img>` in a paragraph (W1). An `<img>` in the block that opened the
// svg, which a `</div>` after it closes (W4, shown), is refused now, on the safe side (the re-review of 4b51608, C60-F2:
// the class-1 test below). A table above the break is shown, but not the end of the file past the break (V8, the test
// of the end of the file below). On the code before, each table here was judged.
test('an `<svg>` or a `<math>` an HTML block leaves open puts what GitHub writes after the next thematic break or void element in doubt', () => {
  const BT = '`';
  const T = liveTable('OPEN');
  const why = (name, at, past) => `an HTML block leaves ${name === 'svg' ? 'an' : 'a'} ${BT}<${name}>${BT} element open at line ${at}, and ${past}`;
  const BREAK = (line) => `GitHub's markdown rendering may write nothing it shows after the thematic break at line ${line}`;
  const VOID = (tag, line) => `GitHub may write nothing it shows after the ${BT}<${tag}>${BT} in the HTML block at line ${line}`;
  const fix = (name) => `close the ${BT}<${name}>${BT} element with ${BT}</${name}>${BT} inside its block, or leave the drawing out of this file`;
  // [id, lines, the header's line, the element, its line, what GitHub writes nothing after]
  for (const [id, body, line, name, at, past] of [
    ['V0', ['<details>w</details> <svg', ' ', 'end', '- - -', '<div>', '', T], 11, 'svg', 5, BREAK(8)],
    ['V1', ['<svg>', '', 'end', '- - -', '', T], 10, 'svg', 5, BREAK(8)],
    ['V4', ['<div><svg>', '', 'end', '', '***', '', T], 11, 'svg', 5, BREAK(9)],
    ['V5', ['<div><svg>', '', '# Heading', '- - -', '', T], 10, 'svg', 5, BREAK(8)],
    ['V10', ['<div><math>', '', 'end', '', '___', '', T], 11, 'math', 5, BREAK(9)],
    ['V13', ['<div><svg>', '', '- - -', '', 'end', '', T], 11, 'svg', 5, BREAK(7)],
    ['W2', ['<div><svg>', '', '<br>', '', T], 9, 'svg', 5, VOID('br', 7)],
    ['W3', ['<div><svg>', '', '<img src="x.png">', '', T], 9, 'svg', 5, VOID('img', 7)],
    ['W7', ['<div><math>', '', '<hr>', '', T], 9, 'math', 5, VOID('hr', 7)],
    ['V15', ['<div><svg>', '', 'end', '', '<hr>', '', T], 11, 'svg', 5, VOID('hr', 9)],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, line, [line]], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${why(name, at, past)}, so no check can tell whether GitHub shows it - ${fix(name)}`), `${id}: ${splits(table)[0].detail}`);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line ${line} cannot be judged: ${why(name, at, past)}, so no check can tell whether GitHub shows it. A row written now could go to a table GitHub hides. C${fix(name).slice(1)}, then run again.`, id);
  }
  for (const [id, body] of [
    ['V2', ['<div><svg></svg></div>', '', 'end', '- - -', '', T]],
    ['V14', ['<div><svg>', '', '</svg>', '', 'end', '- - -', '', T]],
    ['W6', ['<div><svg/>', '', 'end', '- - -', '', T]],
    ['V3', ['Text <svg> more', '', 'end', '- - -', '', T]],
    ['W8', ['Text <svg> more', '', '<hr>', '', T]],
    ['W1', ['<div><svg>', '', 'text <img src="x.png"> more', '', T]],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([statuses(text), splits(table), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null], id);
  }
});

// The reader gate's batch 2 (2026-11-10; ADR-0239, amended 2026-11-10): the reader judged an earlier table led by `ID` -
// an archived copy of the unknowns table, or another table - which GitHub shows with its rows, while GitHub hid the
// later, live table and the sentinel below it: a block that is never closed held it (`<SCRIPT`, a fence, `<script>`
// whose end tag lacks its `>`, a comment), or an HTML block did, with no blank line above the table (the batch's four
// pages and the first batch's three, each the smallest shape its page shrank to, rendered in both modes on 2026-11-09
// and 2026-11-10). The gate's sentinel clause had excused them. Now such a later table puts the page in doubt: the
// checks read the table above it, and the file may mean the one GitHub hides. A later copy in a closed comment, or an
// example in a closed fence, is shown as GitHub shows it, and judged.
test('a later table the header search would take, which GitHub hides with a block never closed or inside an HTML block, puts the page in doubt', () => {
  const BT = '`';
  const EMPTY = ['| ID | | | | |', '|---|---|---|---|---|'];
  const LIVE = [U_TABLE, uRow('U-1', 'OPEN'), '', 'Sentinel zq7 after the table.'];
  const head = `${BT}${tableRow(HEADERS.unknowns).slice(0, 40)}${BT}`;
  const words = (line, reason) => `${head} heads a table after the table at line 1 that the checks read, and GitHub does not show it as a table: ${reason}, so no check can tell which of the two the file means`;
  for (const [id, body, line, reason, fix] of [
    ['<SCRIPT', [...EMPTY, '<SCRIPT', ...LIVE], 4, 'an HTML block that starts at line 3 is never closed, and the rest of the file is in it on GitHub', 'close it where it should end'],
    ['a fence', [...EMPTY, FENCE, ...LIVE], 4, 'a fenced code block that starts at line 3 is never closed, and the rest of the file is in it on GitHub', 'close it where it should end'],
    ['~~~x', [...EMPTY, '~~~x', ...LIVE], 4, 'a fenced code block that starts at line 3 is never closed, and the rest of the file is in it on GitHub', 'close it where it should end'],
    ['in an HTML block', [U_TABLE, uRow('U-1', 'CLOSED'), '<div x="">', ...LIVE], 5, 'it stands inside an HTML block that starts at line 4, which GitHub writes out as it stands and not as a table', 'end the HTML block with a blank line above the table'],
  ]) {
    const text = `${body.join('\n')}\n`;
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, 1, [line]], id);
    assert.equal(splits(table)[0].detail, `${words(line, reason)} - ${fix}`, id);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line ${line}, after the table at line 1 that the checks read, is not shown as a table on GitHub: ${reason}. The checks read the table at line 1, and a row written now would go there, while the file may mean the table at line ${line}. ${fix[0].toUpperCase()}${fix.slice(1)}, then run again.`, id);
  }
  // Shown as GitHub shows them: a copy kept below in a comment that is closed, and an example in a closed fence.
  for (const [id, body] of [
    ['a closed comment', [liveTable('OPEN'), '', '<!--', ARCHIVED, '-->']],
    ['a closed fence', [liveTable('OPEN'), '', inFence(0)]],
  ]) {
    const text = page(body.join('\n'));
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null], id);
  }
});

// The reader gate's batch 2 (the lead's decision 10, 2026-11-10; ADR-0203, amended 2026-11-10): the gate's rule owes,
// in each mode, the sentinel paragraph and every marker a page holds below the table read, and a block the body never
// closes below the table takes them in on GitHub while the table and a row written to it show: an `<svg>` an HTML
// block leaves open above the table, with a thematic break below it, in GitHub's markdown rendering (V8, rendered on
// 2026-11-10 in both modes), or a void element in an HTML block below it, in both; a comment, a `<script>`, a tag or
// another block never closed after the table, or a comment cut off where its block ends. The reader judged each. Now
// the end of the file is refused there, with the remedy to close the block at its line; a fence or a `<pre>` too,
// which shows the rest as code or as text but no paragraph in it. A block closed before the end, and an `<svg>` with
// no break or void element after the table, leave the end shown, and judged. A footnote's table is read in the file's
// order, as the gate reads markers: a body block never closed below its definition is refused, though GitHub shows
// the footnotes past it (twelve frozen pages, named as over-refusals).
test('the end of the file past the table read, which a block never closed takes in or raw HTML may hide, puts the page in doubt', () => {
  const BT = '`';
  const T = liveTable('OPEN');
  const NEVER = (what, at) => `${what} that starts at line ${at} is never closed, and the rest of the file is in it on GitHub`;
  const SVG = (past) => `an HTML block leaves an ${BT}<svg>${BT} element open at line 5, and ${past}`;
  const CLOSE_SVG = `close the ${BT}<svg>${BT} element with ${BT}</svg>${BT} inside its block, or leave the drawing out of this file`;
  const CLOSE = 'close it where it should end';
  // [id, lines, the table's line, the line named, why, remedy, whether GitHub may show the end]
  for (const [id, body, table, at, why, remedy, maybe] of [
    ['V8', ['<div><svg>', '', 'end', '', T, '', '- - -', '', 'After the break.'], 9, 13,
      SVG("GitHub's markdown rendering may write nothing it shows after the thematic break at line 13"), CLOSE_SVG, true],
    ['V8, a void element', ['<div><svg>', '', 'end', '', T, '', '<hr>', '', 'After the rule.'], 9, 13,
      SVG(`GitHub may write nothing it shows after the ${BT}<hr>${BT} in the HTML block at line 13`), CLOSE_SVG, true],
    ['raw HTML', [T, '', 'Text <?x > <!-- ?> end.', '', 'More text.'], 5, 9,
      `the raw HTML at line 9 leaves an HTML comment open in the browser, which hides what GitHub writes after it up to the next ${BT}-->${BT}`,
      `write the raw HTML that starts at line 9 in a code span, or escape each ${BT}<${BT} in it`, true],
    ['a comment', [T, '', '<!-- Drafting below; close this when done.', '', 'More text.'], 5, 9, NEVER('an HTML comment', 9), CLOSE, false],
    ['a comment reopened', [T, '', '<!-- a --> <!-- b', '', 'More text.'], 5, 9,
      `an HTML comment reopened at line 9 by a ${BT}<!--${BT} after its ${BT}-->${BT} is never closed, and the rest of the file is in it on GitHub`, CLOSE, false],
    ['a comment cut off', [T, '', "- <!-- an item's note", '', 'More text.'], 5, 9,
      'an HTML comment that starts at line 9 is cut off at line 11, where the block holding it ends, and GitHub leaves it open to the end of the file',
      'close the comment inside its block', false],
    ['<script>', [T, '', '<script>', 'const a = 1;'], 5, 9, NEVER('an HTML block', 9), CLOSE, false],
    ['<?php', [T, '', '<?php echo 1;', '', 'More text.'], 5, 9, NEVER('an HTML block', 9), CLOSE, false],
    ['a tag left open', [T, '', '<div title="x', '', 'More text.'], 5, 9, NEVER('an HTML tag', 9), CLOSE, false],
    ['a fence', [T, '', FENCE, 'code'], 5, 9, NEVER('a fenced code block', 9), CLOSE, false],
    ['<pre>', [T, '', '<pre>', 'text'], 5, 9, NEVER('an HTML block', 9), CLOSE, false],
    ['a footnote', ['See the note.[^old]', '', '[^old]: Archived:', '', padBy(4, ARCHIVED), '', '<style>', '.a { color: red; }'], 9, 13, NEVER('an HTML block', 13), CLOSE, false],
  ]) {
    const text = page(body.join('\n'));
    const read = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([read.found, read.line, splits(read).map((p) => p.line)], [true, table, [at]], id);
    assert.equal(splits(read)[0].detail, `the end of the file past the table at line ${table} that the checks read ${maybe ? 'cannot be judged' : 'is not shown as Markdown on GitHub'}: ${why}${maybe ? ', so no check can tell whether GitHub shows it' : ''} - ${remedy}`, id);
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['end', at], id);
    const Remedy = `${remedy[0].toUpperCase()}${remedy.slice(1)}`;
    assert.equal(refusal(text), maybe
      ? `refusing to write to research/DISCOVERY.md: the end of the file, past the table at line ${table} that the checks read, cannot be judged: ${why}, so no check can tell whether GitHub shows what the file holds from line ${at} on. ${Remedy}, then run again.`
      : `refusing to write to research/DISCOVERY.md: the end of the file, past the table at line ${table} that the checks read, is not shown as Markdown on GitHub: ${why}, so no check can tell what the file means from line ${at} on. ${Remedy}, then run again.`, id);
  }
  // Shown as GitHub shows them, and judged: a block closed before the end - past a line of text where it holds text, as
  // one next below the table that holds text is refused (the reader gate's batch 6, form (a)) - and an `<svg>` left open
  // above the table with no thematic break or void element after it.
  for (const [id, body] of [
    ['a closed comment', [T, '', '<!-- a note -->', '', 'More text.']],
    ['a closed <script>', [T, '', 'Text.', '', '<script>', 'const a = 1;', '</script>', '', 'More text.']],
    ['a closed fence', [T, '', 'Text.', '', FENCE, 'code', FENCE, '', 'More text.']],
    ['a closed <svg>', ['<div><svg>', '', '</svg>', '', T, '', '- - -', '', 'After the break.']],
    ['no break', ['<div><svg>', '', 'end', '', T, '', 'More text.']],
  ]) {
    const text = page(body.join('\n'));
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null], id);
  }
});

// The reader gate's batch 3 (2026-11-10; ADR-0203, amended 2026-11-10), the gap decision 11 had left open: GitHub
// writes the footnote definitions below the body, in the order of their first reference, and one that leaves a comment
// open - `<!--` as its text, in a paragraph it continues, or past a `<?x >` the browser ends at its first `>` - or a
// tag, hides everything GitHub writes after it: the rest of its own definition and every footnote after it, wherever
// the definitions stand in the file (seventeen of the batch's pages, each the smallest shape its page shrank to,
// rendered in both modes on 2026-11-10; and the tag, one page's shrinking). The reader judged the table above them and
// owed the markers there. Now the footnotes past the table read are refused where one leaves such a construct open,
// read in the order GitHub shows them. One with nothing GitHub shows after it - the last in that order - hides
// nothing, and a closed comment nothing: judged.
test('a footnote GitHub shows past the table read that leaves a comment or a tag open hides the footnotes after it, in the order GitHub shows them', () => {
  const BT = '`';
  const T = liveTable('OPEN');
  const SHOWS = 'GitHub shows the footnotes below the body, in the order of their first reference, and in the footnote definition at line';
  // [id, lines, the table's line, the line named, the definition's line, what it leaves open]
  for (const [id, body, table, at, foot, what] of [
    ['as its text', ['See [^n1] and [^fa].', '', T, '', 'More text.', '', '[^n1]: <!--', '', '[^fa]: Shown note.'], 7, 13, 13, 'an HTML comment'],
    ['its own continuation', ['See [^fa] and [^n1].', '', T, '', 'More text.', '', '[^fa]: <!--', '    Kept below.'], 7, 13, 13, 'an HTML comment'],
    ['in a paragraph it continues', ['See [^n2] and [^fb].', '', T, '', '[^n2]: b', '    <!--', '', '[^fb]: Shown note.'], 7, 12, 11, 'an HTML comment'],
    ['defined above the table', ['See [^z9] and [^fb].', '', '[^z9]:', '    <!--', '', T, '', 'More text.', '', '[^fb]: Shown note.'], 10, 8, 7, 'an HTML comment'],
    ['first in the order GitHub shows, last in the file', ['See [^a] and [^b].', '', T, '', '[^b]: Shown note.', '', '[^a]: <!--'], 7, 13, 13, 'an HTML comment'],
    ['a tag', ['See [^fa] and [^fb].', '', T, '', 'More text.', '', '[^fa]: <div', '    Kept below.'], 7, 13, 13, 'an HTML tag'],
  ]) {
    const text = page(body.join('\n'));
    const read = parseTable(text, HEADERS.unknowns);
    const why = `${SHOWS} ${foot} ${what} that starts at line ${at} is left open, which hides what GitHub shows after it there`;
    assert.deepEqual([read.found, read.line, splits(read).map((p) => p.line)], [true, table, [at]], id);
    assert.equal(splits(read)[0].detail, `the footnotes past the table at line ${table} that the checks read are not shown as Markdown on GitHub: ${why} - close it inside its footnote definition`, id);
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['end', at], id);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the footnotes past the table at line ${table} that the checks read are not shown as Markdown on GitHub: ${why}, so no check can tell what they mean. Close it inside its footnote definition, then run again.`, id);
  }
  // Past a processing instruction the browser ends at its first `>`: GitHub may show them, or not.
  const pi = page(['See [^fb] and [^n1].', '', T, '', 'More text.', '', '[^fb]: Text <?x > <!-- ?> Note', '', '[^n1]: Shown note.'].join('\n'));
  const why = `${SHOWS} 13 the raw HTML at line 13 leaves an HTML comment open in the browser, which hides what GitHub writes after it up to the next ${BT}-->${BT}`;
  const remedy = `write the raw HTML that starts at line 13 in a code span, or escape each ${BT}<${BT} in it`;
  assert.deepEqual(splits(parseTable(pi, HEADERS.unknowns)).map((p) => [p.line, p.detail]), [[13, `the footnotes past the table at line 7 that the checks read cannot be judged: ${why}, so no check can tell whether GitHub shows them - ${remedy}`]]);
  assert.equal(refusal(pi), `refusing to write to research/DISCOVERY.md: the footnotes past the table at line 7 that the checks read cannot be judged: ${why}, so no check can tell whether GitHub shows them. W${remedy.slice(1)}, then run again.`);
  for (const [id, body] of [
    ['nothing after it', ['See [^a].', '', T, '', '[^a]: <!--']],
    ['last in the order GitHub shows', ['See [^b] and [^a].', '', T, '', '[^a]: <!--', '', '[^b]: Shown note.']],
    ['closed', ['See [^a] and [^b].', '', T, '', '[^a]: <!-- note -->', '', '[^b]: Shown note.']],
  ]) {
    const text = page(body.join('\n'));
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null], id);
  }
});

// The reader gate's batch 3 (2026-11-10; ADR-0203, amended 2026-11-10): GitHub writes no footnote definition that no
// reference it reads names - a reference inside a comment or an HTML block, which GitHub writes as it stands, is none -
// and none that repeats a label, and the reader judged the table above such a definition, owing the marker in it (two of
// the batch's pages, a reference in a comment and one in a `<div>` block, rendered in both modes on 2026-11-10: the
// definition was not shown). Now a footnote definition GitHub drops past the table read is named there, with the remedy
// to refer to it or to remove it. One above the table, and one a reference GitHub reads names, leave the table judged.
test('a footnote definition GitHub drops past the table read puts the end of the file in doubt', () => {
  const T = liveTable('OPEN');
  const DROPS = (at) => `a footnote definition that starts at line ${at} and that nothing refers to, which GitHub drops`;
  const REFER = 'refer to it from the text, or remove it';
  // [id, lines, the table's line, the line named, why, remedy]
  for (const [id, body, table, at, why, remedy] of [
    ['its reference in a comment', ['<!--', 'See [^n2].', '-->', '', T, '', 'More text.', '', '[^n2]: Note text.'], 9, 15, DROPS(15), REFER],
    ['its reference in an HTML block', ['<div>', 'See [^n2].', '</div>', '', T, '', '[^n2]: Note text.'], 9, 13, DROPS(13), REFER],
    ['no reference', [T, '', '[^n2]: Note text.'], 5, 9, DROPS(9), REFER],
    ['a label repeated', ['See [^a].', '', T, '', '[^a]: One.', '', '[^a]: Two.'], 7, 13,
      'a footnote definition that starts at line 13 and repeats the label of the one at line 11, which GitHub drops', 'give it a label of its own, or remove it'],
  ]) {
    const text = page(body.join('\n'));
    const read = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([read.found, read.line, splits(read).map((p) => p.line)], [true, table, [at]], id);
    assert.equal(splits(read)[0].detail, `the end of the file past the table at line ${table} that the checks read is not all shown on GitHub: ${why} - ${remedy}`, id);
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['end', at], id);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the end of the file, past the table at line ${table} that the checks read, is not all shown on GitHub: ${why}, so no check can tell what the file means there. ${remedy[0].toUpperCase()}${remedy.slice(1)}, then run again.`, id);
  }
  for (const [id, body] of [
    ['above the table', ['[^n2]: Note text.', '', T]],
    ['referred to', ['See [^n2].', '', T, '', '[^n2]: Note text.']],
  ]) {
    const text = page(body.join('\n'));
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null], id);
  }
});

// The reader gate's batch 3 (2026-11-10; ADR-0203, amended 2026-11-10), the residual of the re-review of b228080's
// C37f-F4: a `</table>` in a cell past a `</tr>` or a `</tbody>` ends the table there all the same, and a `<select>`
// after it takes in what GitHub writes after it, the unknowns table too (three of the batch's pages, rendered on
// 2026-11-10: both modes hid the table and the sentinel, or gfm alone). The reader read `</tr></table>` as the `</tr>`
// alone, which leaves the table open, and judged the table below. Now the `</table>` ends the table past such a tag, in
// either case and with white space between, and is the tag named, with its remedy: escaping the `</tr>` would leave the
// table ended there. The remedy followed, the table below is judged (by the standard's rules, past the `</tr>` the
// next cell ends the select; not rendered).
test('a `</table>` in a cell past a `</tr>` or a `</tbody>` ends its table, and a `<select>` after it puts the tables after it in doubt', () => {
  const BT = '`';
  const why = `a ${BT}<select>${BT} at line 7 stands in a cell past the ${BT}</table>${BT} at line 7, which ends its table there, so no cell's end closes it, and the browser drops the tables GitHub writes after it until the select is closed`;
  const AB = '| A | B |\n|---|---|';
  for (const [id, head, cells, tag] of [
    ['</tr></table>', AB, '| x </tr></table> <select> | y |', '</table'],
    ['</tbody></table>', AB, '| x </tbody></table> | <select> |', '</table'],
    ['</tr></tbody></table>', AB, '| x </tr></tbody></table> <select> | y |', '</table'],
    ['</TR> </TABLE>', AB, '| x </TR> </TABLE> | <select> |', '</TABLE'],
    ['g3-b3-1782', 'A | |\n--- | ---', '| </tr></table> <select>', '</table'],
  ]) {
    const text = page([head, cells, '', liveTable('OPEN')].join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, 9, [9]], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${why}, so no check can tell whether GitHub shows it - write ${BT}${tag}${BT} at line 7 as ${BT}&lt;${tag.slice(1)}${BT}`), `${id}: ${splits(table)[0].detail}`);
    assert.deepEqual(tableHidden(text, HEADERS.unknowns)?.kind, 'doubt', id);
  }
  const followed = page([AB, '| x </tr>&lt;/table> <select> | y |', '', liveTable('OPEN')].join('\n'));
  assert.deepEqual([statuses(followed), splits(parseTable(followed, HEADERS.unknowns)), tableHidden(followed, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null]);
});

// The reader gate's batch 3 (2026-11-10; ADR-0203, amended 2026-11-10), in mode markdown: the second batch's shape - an
// `<svg>` an HTML block leaves open, then a thematic break, after which GitHub's markdown rendering writes nothing - was
// still judged where the line above the `<svg>` is a list item that opens a processing instruction, `- <?x` (g3-b3-874,
// rendered in both modes on 2026-11-10: markdown showed the list and the break and nothing after them, gfm the table).
// The reader read the HTML after the `<?x` a second way, as the markdown rendering reads it, and kept the `<svg>` it
// found there only in that reading. Now the block keeps it, and the table is in doubt (and with `<svg>`, by the same
// reading; not rendered).
test('an `<svg>` an HTML block leaves open after a list item that opens a processing instruction puts what follows the next thematic break in doubt', () => {
  const BT = '`';
  const why = `an HTML block leaves an ${BT}<svg>${BT} element open at line 6, and GitHub's markdown rendering may write nothing it shows after the thematic break at line 8`;
  for (const [id, body, line] of [
    ['g3-b3-874', ['- <?x', '<SVG x="1">', '', '* * *', liveTable('OPEN')], 9],
    ['<svg>', ['- <?x', '<svg>', '', '* * *', '', liveTable('OPEN')], 10],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, line, [line]], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${why}, so no check can tell whether GitHub shows it - close the ${BT}<svg>${BT} element with ${BT}</svg>${BT} inside its block, or leave the drawing out of this file`), `${id}: ${splits(table)[0].detail}`);
    assert.deepEqual(tableHidden(text, HEADERS.unknowns)?.kind, 'doubt', id);
  }
});

// The reader gate's batch 3 (2026-11-10; ADR-0203, amended 2026-11-10): a line below the delimiter row shaped like a
// delimiter row - `| --- | --- |` - is a row of the table on GitHub, which shows its cells (g3-b3-1421, rendered in both
// modes on 2026-11-10: three rows below the header, a repeated header, a row of dashes and U-01). The reader skipped it,
// and read a row fewer than GitHub shows. Now it reads it as GitHub does, after a repeated header and alone (the second
// by cmark-gfm's rules; not rendered).
test("a line shaped like a delimiter row below the table's delimiter row is a row of the table, as GitHub shows it", () => {
  const repeated = page([U_TABLE, tableRow(HEADERS.unknowns), '| --- | --- | --- | --- | --- |', uRow('U-1', 'OPEN')].join('\n'));
  assert.deepEqual([statuses(repeated), parseTable(repeated, HEADERS.unknowns).problems, tableHidden(repeated, HEADERS.unknowns)], [[['ID', 'Status'], ['---', '---'], ['U-1', 'OPEN']], [], null]);
  const alone = page([U_TABLE, '|---|---|---|---|---|', uRow('U-1', 'OPEN')].join('\n'));
  assert.deepEqual([statuses(alone), tableHidden(alone, HEADERS.unknowns)], [[['---', '---'], ['U-1', 'OPEN']], null]);
});

// The fresh-eyes review of 80f74ad (2026-11-10), F1 (medium, a false pass in both modes; a regression against its
// parent): a `<th>` the last-cell rule lets add a cell ends at its own `</th>`, which the reader did not take as the
// cell's end, so a `<table>` after it was read as nested in the cell while the browser is back in the row, where it
// ends the table (C10, C10LA, C13; GitHub cut the table there in both modes, rendered on 2026-11-10; C19 by the same
// rules). Now the cell a `<td>` or a `<th>` adds there ends at its own end tag, and the `<table>` after it puts the table
// in doubt. Shown whole, and judged: a `<table>` inside the cell such a tag adds (C22, C23, rendered; C24 past a
// `</td>` no cell takes, by the standard's rules, which the reader refused).
test("a `<td>` or a `<th>` a row's last cell adds ends at its own end tag, and a `<table>` after it ends the table", () => {
  const BT = '`';
  const last = (cell, below = [uRow('U-2', 'OPEN')]) => [U_TABLE, `| U-1 | q | w | OPEN | x ${cell} |`, ...below].join('\n');
  const words = `the raw HTML at line 7 holds a ${BT}<table>${BT} in a cell, which GitHub writes as it stands, and the browser reads it as part of the table: it ends the table there, past the end of its cell or its row before it, and the rows after it are not in it, so no check can tell whether GitHub shows it - write ${BT}<table${BT} at line 7 as ${BT}&lt;table${BT}`;
  for (const [id, body] of [
    ['C10', last('<th></th><table></table>')],
    ['C10LA', last('<th></th><table></table>', [uRow('U-9', 'OPEN')])],
    ['the last row', last('<th></th><table></table>', [])],
    ['C13', last('</td><th></th><table></table>')],
    ['C19', last('<th>y</th><table></table>')],
  ]) {
    const text = page(body);
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, 5, [5]], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${words}`), `${id}: ${splits(table)[0].detail}`);
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['doubt', 5], id);
  }
  for (const [id, body] of [
    ['C22', last('<th><table></table></th>')],
    ['C23', last('<td><table></table></td>')],
    ['C24', last('<th></td><table></table></th>')],
  ]) {
    const text = page(body);
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN'], ['U-2', 'OPEN']], [], null], id);
  }
});

// The fresh-eyes review of 80f74ad (2026-11-10), F2 (medium, a false pass in gfm; not a regression): past a `</table>`
// that ended its table, a `<template>` in a later cell of that table takes the "in head" rules, and the browser builds
// what GitHub writes after it - a cell or a row of that table, and the tables after it - into that element (T1, T2:
// gfm showed neither the unknowns table nor the sentinel, rendered in both modes on 2026-11-10). The reader read such a
// cell as no cell's, which turned the template rule off. Now a `<template>` there puts the tables after it in doubt, and
// so it does with nothing after it in its table (T0, which GitHub shows: named as an over-refusal).
test('a `<template>` in a cell past a `</table>` that ended its table puts the tables after it in doubt', () => {
  const BT = '`';
  const why = `the raw HTML at line 7 holds a ${BT}<template>${BT} start tag in a cell, which GitHub writes as it stands and the cell does not close, and the browser takes the cells, rows and tables GitHub writes after it into that element`;
  const fix = `write the raw HTML that starts at line 7 in a code span, or escape each ${BT}<${BT} in it`;
  for (const [id, body, line] of [
    ['T1', ['| A | B | C |', '|---|---|---|', '| x </table> | <template> | z |', '', liveTable('OPEN')], 9],
    ['T2', ['| A | B |', '|---|---|', '| x </table> | <template> |', '| y | z |', '', liveTable('OPEN')], 10],
    ['T0', ['| A | B |', '|---|---|', '| x </table> | <template> |', '', liveTable('OPEN')], 9],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, line, [line]], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${why}, so no check can tell whether GitHub shows it - ${fix}`), `${id}: ${splits(table)[0].detail}`);
    assert.deepEqual(tableHidden(text, HEADERS.unknowns)?.kind, 'doubt', id);
  }
});

// The fresh-eyes review of 80f74ad (2026-11-10), F3 (medium, a false pass; not a regression): in `<svg x=a/>` the `/` is
// the unquoted value's, so the `<svg>` stays open, and GitHub writes nothing it shows after the `<hr>` below it (F20,
// both modes); and an end tag ends it only where both readings name it: in `</svg` and a vertical tab, which cmark reads
// as a space in a tag, libxml2 reads `svg` and the browser `svg` with the tab, and gfm showed nothing after the `<hr>`
// (F22). The reader read the first as closing itself, and took either reading's name as the end. Each rendered in both
// modes on 2026-11-10; F21, `<svg x="a"/>`, closes itself, and is judged.
test('an `<svg x=a/>` stays open, and an end tag ends an `<svg>` only where both readings name it', () => {
  const BT = '`';
  const VT = String.fromCharCode(11);
  const T = liveTable('OPEN');
  for (const [id, body, line, hr] of [
    ['F20', ['<div><svg x=a/>', '', '<hr>', '', T], 9, 7],
    ['F22', ['<div><svg>', '', `</svg${VT}>`, '', '<hr>', '', T], 11, 9],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, line, [line]], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: an HTML block leaves an ${BT}<svg>${BT} element open at line 5, and GitHub may write nothing it shows after the ${BT}<hr>${BT} in the HTML block at line ${hr}, so no check can tell whether GitHub shows it - close the ${BT}<svg>${BT} element with ${BT}</svg>${BT} inside its block, or leave the drawing out of this file`), `${id}: ${splits(table)[0].detail}`);
    assert.deepEqual(tableHidden(text, HEADERS.unknowns)?.kind, 'doubt', id);
  }
  const F21 = page(['<div><svg x="a"/>', '', '<hr>', '', T].join('\n'));
  assert.deepEqual([statuses(F21), splits(parseTable(F21, HEADERS.unknowns)), tableHidden(F21, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null]);
});

// The fresh-eyes review of 80f74ad (2026-11-10), F4 (low-medium, the gate's false pass in both modes; not a regression):
// the end of the file was read from the blocks at the top level only, so a fence or a `<pre>` a list item leaves open to
// the end of the file, which shows the sentinel paragraph as code or text, was judged (E1, E3, rendered in both modes on
// 2026-11-10). Now a fence, or an HTML block of type 1 or 3 to 5, that a list item or a block quote leaves open at the
// end of the file puts the end in doubt as one at the top level does; in a block quote too (E2, which GitHub shows as
// code with the sentinel line: named as an over-refusal, the gate reading no line led by `>` as the sentinel). A fence
// the list item closes is judged.
test('a fence or a `<pre>` a list item or a block quote leaves open at the end of the file puts the end of the file in doubt', () => {
  const T = liveTable('OPEN');
  const never = (what, at) => `${what} that starts at line ${at} is never closed, and the rest of the file is in it on GitHub`;
  for (const [id, body, at, what] of [
    ['E1', [T, '', '- note', `  ${FENCE}`, '  code', '', '  More text.'], 10, 'a fenced code block'],
    ['E3', [T, '', '- <pre>', '  x', '', '  More text.'], 9, 'an HTML block'],
    ['E2', [T, '', `> ${FENCE}`, '> code', '>', '> More text.'], 9, 'a fenced code block'],
  ]) {
    const text = page(body.join('\n'));
    const read = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([read.found, read.line, splits(read).map((p) => p.line)], [true, 5, [at]], id);
    assert.equal(splits(read)[0].detail, `the end of the file past the table at line 5 that the checks read is not shown as Markdown on GitHub: ${never(what, at)} - close it where it should end`, id);
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['end', at], id);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the end of the file, past the table at line 5 that the checks read, is not shown as Markdown on GitHub: ${never(what, at)}, so no check can tell what the file means from line ${at} on. Close it where it should end, then run again.`, id);
  }
  const closed = page([T, '', '- note', `  ${FENCE}`, '  code', `  ${FENCE}`, '', '  More text.'].join('\n'));
  assert.deepEqual([statuses(closed), splits(parseTable(closed, HEADERS.unknowns)), tableHidden(closed, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null]);
});

// The fresh-eyes review of 80f74ad (2026-11-10), F5 (low-medium, an over-refusal; a regression against its parent): an
// `<svg>` an HTML block opens, with a blank line in the drawing, is closed by the `</svg>` the paragraph after the blank
// line holds, which the reader did not read, so a thematic break or an image block after it put the tables after it in
// doubt (F10, F10B: both modes showed the table with its rows, rendered on 2026-11-10). Now a paragraph's `</svg>`
// closes the `<svg>` an HTML block left open; with none, the `<svg>` stays open (F10N, rendered: markdown showed nothing
// after the break).
test('an `<svg>` an HTML block leaves open is closed by the `</svg>` of a paragraph after it', () => {
  const BT = '`';
  const DRAWING = ['<svg width="10" height="10">', '<rect width="5" height="5"/>', '', '<text x="1" y="5">t</text>'];
  const T = [U_TABLE, uRow('U-1', 'OPEN'), uRow('U-2', 'OPEN')].join('\n');
  for (const [id, body] of [
    ['F10', [...DRAWING, '</svg>', '', '---', '', T]],
    ['F10B', [...DRAWING, '</svg>', '', '<p align="center"><img src="x.png"></p>', '', T]],
  ]) {
    const text = page(body.join('\n'));
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN'], ['U-2', 'OPEN']], [], null], id);
  }
  const open = page([...DRAWING, '', '---', '', T].join('\n'));
  const table = parseTable(open, HEADERS.unknowns);
  assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, 12, [12]], 'F10N');
  assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: an HTML block leaves an ${BT}<svg>${BT} element open at line 5, and GitHub's markdown rendering may write nothing it shows after the thematic break at line 10, so no check can tell whether GitHub shows it - close the ${BT}<svg>${BT} element with ${BT}</svg>${BT} inside its block, or leave the drawing out of this file`), splits(table)[0].detail);
});

// The fresh-eyes review of 80f74ad (2026-11-10), F6 (low, an over-refusal; a regression against its parent, with a
// remedy that, followed, left the page refused): a table led by `ID` below the one read, in a `<pre>` or a `<script>`
// its end tag closes, is a copy or an example GitHub shows as text, as one in a closed fence is (L2, L2R: both modes
// showed the table read and the sentinel, rendered on 2026-11-10; L4, L4R by the same rules), and a blank line, the
// remedy the reader gave, does not end such a block. Now it is judged. One in a `<details>` - an HTML block a blank line
// ends - is still named, with that remedy (L1, which GitHub shows: named as an over-refusal).
test('a later table in a `<pre>` or a `<script>` its end tag closes is shown as text, as in a closed fence', () => {
  const T = liveTable('OPEN');
  const COPY = [U_TABLE, '| U-00 | OLD | w | CLOSED |  |'];
  for (const [id, body] of [
    ['L2', [T, '', '<pre>', ...COPY, '</pre>', '', 'More text.']],
    ['L2R', [T, '', '<pre>', '', ...COPY, '</pre>', '', 'More text.']],
    ['L4', [T, '', '<script>', ...COPY, '</script>', '', 'More text.']],
    ['L4R', [T, '', '<script>', '', ...COPY, '</script>', '', 'More text.']],
  ]) {
    const text = page(body.join('\n'));
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null], id);
  }
  const L1 = page([T, '', '<details>', '<summary>Archive</summary>', ...COPY, '</details>', '', 'More text.'].join('\n'));
  assert.deepEqual([tableHidden(L1, HEADERS.unknowns)?.kind, tableHidden(L1, HEADERS.unknowns)?.line], ['later', 11]);
  assert.ok(splits(parseTable(L1, HEADERS.unknowns))[0].detail.endsWith(' - end the HTML block with a blank line above the table'), 'L1');
});

// The reader gate's batch 4 (ADR-0239, amended 2026-11-13), class 1: an `<svg>` start tag and a void element in one HTML
// block - `<div><svg>` and an `<hr>`, a `<br>` or an `<img>` - hid what GitHub wrote after the void element, in both
// modes, where the reader waited for a later block (g3-b4-25 and 1249, and the batch's variants, rendered on 2026-11-10).
// An svg closed before the void element (rendered) leaves the table shown. An end tag after it of an element the block
// opened above the svg was read as ending that (W4, the reader gate's batch 2, shown); but one that closes nothing
// holding the void element does not - the inner `</div>` of `<div><svg><img src="x.png"><div></div>` (V10), a `</span>`
// with a div between, a `</p>`, a `</form>`, a `</div>` past a `<table>`, a `</td>` with no table, a `</div>` after
// `<div` and a vertical tab - and GitHub hid the table past each while the reader judged it (the re-review of 4b51608,
// C60-F2; each rendered in both modes on 2026-11-13). No end tag ends it now: W4, and V11 (the `</div>` of a div the svg
// holds), shown in both modes, are refused, on the safe side.
test('an `<svg>` and a void element in one HTML block put what GitHub writes after the void element in doubt', () => {
  const BT = '`';
  const VT = String.fromCharCode(11);
  const T = liveTable('OPEN');
  const why = (tag, hit) => ` cannot be judged: an HTML block opens an ${BT}<svg>${BT} element at line 5 and holds the ${BT}<${tag}>${BT} at line ${hit} before closing it, and GitHub may write nothing it shows after that ${BT}<${tag}>${BT}, so no check can tell whether GitHub shows it - close the ${BT}<svg>${BT} element with ${BT}</svg>${BT} before the ${BT}<${tag}>${BT}, or leave the drawing out of this file`;
  // [id, lines, the header's line, the void element, its line]
  for (const [id, body, line, tag, hit] of [
    ['same line', ['<div><svg><img src="x.png">', '', T], 7, 'img', 5],
    ['next line', ['<div><svg>', '<img src="x.png">', '', T], 8, 'img', 6],
    ['bare', ['<svg>', '<img src="x.png">', '', T], 8, 'img', 6],
    ['br', ['<div><svg>', '<br>', '', T], 8, 'br', 6],
    ['hr', ['<div><svg>', '<hr>', '', T], 8, 'hr', 6],
    ['closed before', ['<div><b></b><svg><img src="x.png"></b>', '', T], 7, 'img', 5],
    ['W4', ['<div><svg><img src="x.png"></div>', '', T], 7, 'img', 5],
    ['V11', ['<div><svg><div><img src="x.png"></div>', '', T], 7, 'img', 5],
    ['V10', ['<div><svg><img src="x.png"><div></div>', '', T], 7, 'img', 5],
    ['F2S1', ['<div><span><div><svg><img src="x.png"></span>', '', T], 7, 'img', 5],
    ['F2S2', ['<div><p><div><svg><img src="x.png"></p>', '', T], 7, 'img', 5],
    ['F2S3', ['<div><form><svg><img src="x.png"></form>', '', T], 7, 'img', 5],
    ['F2S4', ['<div><table><svg><img src="x.png"></div>', '', T], 7, 'img', 5],
    ['F2S5', ['<div><td><svg><img src="x.png"></td>', '', T], 7, 'img', 5],
    ['F2T1', [`<div><svg><img src="x.png"><div${VT}></div>`, '', T], 7, 'img', 5],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, line, [line]], id);
    assert.ok(splits(table)[0].detail.endsWith(why(tag, hit)), `${id}: ${splits(table)[0].detail}`);
  }
  for (const [id, body] of [
    ['svg closed', ['<div><svg>', '</svg><img src="x.png">', '', T]],
  ]) {
    const text = page(body.join('\n'));
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null], id);
  }
});

// The reader gate's batch 4 (ADR-0239, amended 2026-11-13): GitHub's gfm rendering did not close an `<svg>` an HTML block
// left open at an end tag with a space, a tab or a form feed before its `>`, which its markdown rendering closed it at,
// and hid the table below a later `<hr>` in gfm alone (g3-b4-709, 1864 and 1866; and pages rendered in both modes on
// 2026-11-13: those three spellings, and `</svg>`, `</SVG>` and a form feed before `</svg>`, which closed it in both).
// The reader closed it at each end tag both readings named. Past a thematic break only the markdown rendering hides
// anything, and it closed the svg (g3-b4-820).
test("an end tag GitHub's gfm rendering does not close an `<svg>` at leaves what follows the next void element in doubt", () => {
  const BT = '`';
  const T = liveTable('OPEN');
  const FF = String.fromCharCode(12);
  const TAB = String.fromCharCode(9);
  const why = ` cannot be judged: an HTML block leaves an ${BT}<svg>${BT} element open at line 5, which GitHub's gfm rendering does not close at the end tag at line 7, whose ${BT}>${BT} does not follow its name, and GitHub's gfm rendering may write nothing it shows after the ${BT}<hr>${BT} in the HTML block at line 9, so no check can tell whether GitHub shows it - write the end tag at line 7 as ${BT}</svg>${BT}, or leave the drawing out of this file`;
  for (const [id, end] of [['space', '</svg >'], ['tab', `</svg${TAB}>`], ['form feed', `</svg${FF}>`]]) {
    const text = page(['<div><svg>', '', end, '', '<hr>', '', T].join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, 11, [11]], id);
    assert.ok(splits(table)[0].detail.endsWith(why), `${id}: ${splits(table)[0].detail}`);
  }
  for (const [id, body] of [
    ['plain', ['<div><svg>', '', '</svg>', '', '<hr>', '', T]],
    ['upper case', ['<div><svg>', '', '</SVG>', '', '<hr>', '', T]],
    ['form feed before', ['<div><svg>', `${FF}</svg>`, '', '<hr>', '', T]],
    ['thematic break', ['<div><svg>', '', '</svg >', '', '***', '', T]],
  ]) {
    const text = page(body.join('\n'));
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null], id);
  }
});

// The re-review of 4b51608 (2026-11-13), C60-F1 (medium, a false pass in both modes; for the paragraph and the heading
// forms a regression of 2a94f04): an `</svg>` that closes an svg a paragraph, a heading or a block opened itself was read
// as closing the svg an earlier HTML block left open - the paragraph's last tag of the name answered, a block's end tag
// cleared it, and a nested `<svg>` stood in for one GitHub's gfm rendering alone held open. GitHub closed the nested one at
// its own end tag and left the outer one open, and wrote nothing it showed past the next void element, or in its markdown
// rendering the next thematic break (each page rendered in both modes on 2026-11-13, but MD1 and GO1). Now the elements
// are counted, for each rendering and name, and the words name the outermost one open there. Judged: a `<svg/>` nested
// (NS1), and the end tags that close what is open in both renderings. Not as one plain stack, as said here before: each
// rendering reads them its own way (the re-review of 287c45e, C68-F2, the test after this one).
test('an `<svg>` or a `<math>` nested in one an HTML block left open leaves that one open', () => {
  const BT = '`';
  const T = liveTable('OPEN');
  const left = (name, at) => `an HTML block leaves ${name === 'svg' ? 'an' : 'a'} ${BT}<${name}>${BT} element open at line ${at}, and `;
  const hr = (at, who = 'GitHub') => `${who} may write nothing it shows after the ${BT}<hr>${BT} in the HTML block at line ${at}`;
  const brk = (at) => `GitHub's markdown rendering may write nothing it shows after the thematic break at line ${at}`;
  const close = (name) => `close the ${BT}<${name}>${BT} element with ${BT}</${name}>${BT} inside its block, or leave the drawing out of this file`;
  const gfm = (at) => `an HTML block leaves an ${BT}<svg>${BT} element open at line 5, which GitHub's gfm rendering does not close at the end tag at line 7, whose ${BT}>${BT} does not follow its name, and GitHub's gfm rendering may write nothing it shows after the ${BT}<hr>${BT} in the HTML block at line ${at}`;
  const GFM_FIX = `write the end tag at line 7 as ${BT}</svg>${BT}, or leave the drawing out of this file`;
  const stuck = (name, at) => `GitHub's markdown rendering may close nothing at the ${BT}</${name}>${BT} at line ${at}, past the ${BT}<div>${BT} at line ${at}`;
  const unstuck = (name, at) => `close the ${BT}<div>${BT} at line ${at} before the ${BT}</${name}>${BT} at line ${at}, or leave the drawing out of this file`;
  // [id, lines above the table, the header's line, why, remedy]
  for (const [id, body, line, why, fix] of [
    ['SV1', ['<div><svg>', '', '<svg></svg>', '', '<hr>'], 11, `${left('svg', 5)}${hr(9)}`, close('svg')],
    ['SV3', ['<div><svg>', '', 'A drawing: <svg width="4"></svg> here.', '', '<hr>'], 11, `${left('svg', 5)}${hr(9)}`, close('svg')],
    ['SM1', ['<div><math>', '', '<math></math>', '', '<hr>'], 11, `${left('math', 5)}${hr(9)}`, close('math')],
    ['SH1', ['<div><svg>', '', '<svg></svg> Title', '=====', '', '<hr>'], 12, `${left('svg', 5)}${hr(10)}`, close('svg')],
    ['HF1', ['<div><svg><svg>', '', '</svg> text', '', '<hr>'], 11, `${left('svg', 5)}${hr(9)}`, close('svg')],
    ['SC1', ['<div><svg>', '', '<svg x=a/></svg>', '', '<hr>'], 11, `${left('svg', 5)}${hr(9)}`, close('svg')],
    ['IM1', ['<div><svg>', '', '</svg> ![x](y.png) <svg> z', '', '<hr>'], 11, `${left('svg', 5)}${hr(9)}`, close('svg')],
    ['SV2', ['<div><svg>', '', '<div><svg></svg></div>', '', '<hr>'], 11, `${left('svg', 5)}${hr(9)}`, close('svg')],
    // The markdown rendering's stack keeps the `</math>` from closing past the nested `<svg>`, on the safe side (C68-F2).
    ['X4F', ['<div><svg>', '', '<div><math><svg></math></svg></div>', '', '<hr>'], 11, `${left('svg', 5).slice(0, -6)}, and GitHub's markdown rendering may close nothing at the ${BT}</math>${BT} at line 7, past the ${BT}<svg>${BT} at line 7, and ${hr(9)}`,
      `close the ${BT}<svg>${BT} at line 7 before the ${BT}</math>${BT} at line 7, or leave the drawing out of this file`],
    ['T1', ['<div><svg>', '', '<div><svg/></div>', '', '<hr>'], 11, `${left('svg', 5)}${hr(9)}`, close('svg')],
    ['SV5', ['<div><svg>', '', 'A drawing: <svg width="4"></svg> here.', '', '---'], 11, `${left('svg', 5)}${brk(9)}`, close('svg')],
    ['G2', ['<div><svg>', '', '</svg >', '', '<div><svg>', '', '---'], 13, `${left('svg', 9)}${brk(11)}`, close('svg')],
    ['SV7', ['<div><svg><svg></svg><img src="x.png">'], 7, `an HTML block opens an ${BT}<svg>${BT} element at line 5 and holds the ${BT}<img>${BT} at line 5 before closing it, and GitHub may write nothing it shows after that ${BT}<img>${BT}`, `close the ${BT}<svg>${BT} element with ${BT}</svg>${BT} before the ${BT}<img>${BT}, or leave the drawing out of this file`],
    ['GM1', ['<div><svg>', '', '<svg></svg ></svg>', '', '<hr>'], 11, gfm(9), GFM_FIX],
    ['G1', ['<div><svg>', '', '</svg >', '', '<div><svg></svg></div>', '', '<hr>'], 13, gfm(11), GFM_FIX],
    ['G3', ['<div><svg>', '', '</svg >', '', '<div><svg/></div>', '', '<hr>'], 13, gfm(11), GFM_FIX],
    // An end tag past a `<div>` the svg holds closes nothing in the markdown rendering (C68-F2), named with its remedy: GO1
    // was named for the gfm rendering alone, and both modes hid the table (C68-F6: GO1x, rendered on 2026-11-14).
    ['MD1', ['<div><svg>', '', '</svg ><svg><svg>', '', '<div></svg></div>', '', '<hr>'], 13, `${left('svg', 5).slice(0, -6)}, and ${stuck('svg', 9)}, and ${hr(11, "GitHub's markdown rendering")}`, unstuck('svg', 9)],
    ['GO1', ['<div><math>', '', '</math><svg>', '', '<div></svg ></div>', '', '<hr>'], 13, `${left('math', 5).slice(0, -6)}, and ${stuck('svg', 9)}, and ${hr(11)}`, unstuck('svg', 9)],
  ]) {
    const text = page([...body, '', T].join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, line, [line]], id);
    assert.equal(splits(table)[0].detail.slice(splits(table)[0].detail.indexOf(' cannot be judged: ')), ` cannot be judged: ${why}, so no check can tell whether GitHub shows it - ${fix}`, id);
    assert.deepEqual(tableHidden(text, HEADERS.unknowns)?.kind, 'doubt', id);
  }
  for (const [id, body] of [
    ['NS1', ['<div><svg>', '', '<svg/></svg>', '', '<hr>']],
    ['a paragraph closing the svg, then one that closes itself', ['<div><svg>', '', '</svg><svg/>', '', '<hr>']],
    ['a nested svg its block closes, then the end tag', ['<div><svg>', '', '<div><svg></svg></div>', '', '</svg>', '', '<hr>']],
    ["a paragraph's own svg closed, then the end tag", ['<div><svg>', '', 'x <svg></svg> y </svg>', '', '<hr>']],
  ]) {
    const text = page([...body, '', T].join('\n'));
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null], id);
  }
});

// The re-review of 287c45e (2026-11-14), C68-F2 (medium, a false pass; older than the range): GitHub's two renderings do
// not read an `<svg>` or a `<math>` as one plain stack, as ADR-0203 said on 2026-11-13. Its markdown rendering runs
// libxml2's HTML parser first, where an end tag of an svg, a math or a paragraph closes nothing past an open `<div>` or a
// table's part (LP1 to LP4, LP6, LQ1 by that rendering's name, LT2, LPP1, PD1 and PH1 hid the table in markdown alone),
// and a void element is one by that rendering's name too (`<hr"x">`, VM1, VM2); its gfm rendering reads an HTML element
// past an integration point - a `<foreignObject>`, a `<desc>`, an `<mi>` - at which the svg's end tag stops (LP5, LM5, LT3,
// LS1 and LDS1 hid it). Each rendered in both modes on 2026-11-14; K5 and K5q (in a list item and a block quote), K6
// (`</svg >` past a `<div>`) and K7 the same way. The reader closed the svg at each end tag, and judged them all. Now each
// rendering's stack keeps an end tag from closing one where GitHub's does (fail closed, one step a tag), and the words
// name the element that kept it, with a remedy that closes it first: closing the svg again changed nothing. Each remedy
// followed is judged (not rendered). Judged as GitHub shows them: an svg its end tags close in order (LP0), a `<div/>`
// libxml2 closes (LS2), an `<annotation-xml>` with no HTML encoding (LA1), a nested svg its own end tag closes past a
// `<div>` (LN1), and a `<p>` a `<div>` past an integration point ends (LFP1).
test("an end tag GitHub's renderings do not let close an `<svg>` or a `<math>` past an element open in it leaves it open", () => {
  const BT = '`';
  const LF = String.fromCharCode(10);
  const T = liveTable('OPEN');
  const DRAW = ', or leave the drawing out of this file';
  const close = (name, at, end, line) => `close the ${BT}<${name}>${BT} at line ${at} before the ${BT}</${end}>${BT} at line ${line}${DRAW}`;
  // [id, lines above the table]
  for (const [id, body] of [
    ['LP1', ['<div><svg><div></svg></div>', '', '<hr>']],
    ['LP2', ['<div><svg>', '', '<div></svg></div>', '', '<hr>']],
    ['LP3', ['<div><svg><div>', '', '</svg> text', '', '<hr>']],
    ['LP4', ['<div><svg><div></svg></div>', '', '---']],
    ['LP5', ['<div><svg><foreignObject><div></svg></div></foreignObject><hr>']],
    ['LP6', ['<div><math><div></math></div>', '', '<hr>']],
    ['LM5', ['<div><math><mi><div></math></div></mi><hr>']],
    ['LQ1', ['<div><svg><div"x"></svg></div>', '', '<hr>']],
    ['LT2', ['<div><svg><div><table></div></table></svg></div>', '', '<hr>']],
    ['LT3', ['<div><svg><foreignObject><div><table></div></table></svg></div></foreignObject><hr>']],
    ['LS1', ['<div><svg><foreignObject><div/></svg></div></foreignObject><hr>']],
    ['LDS1', ['<div><svg><desc><span></svg></span></desc><hr>']],
    ['K7', ['<div><svg><desc><span></svg></span></desc>', '', '<hr>']],
    ['LPP1', ['<div><svg>', '', 'x <div> y', '', '</svg> text', '', '<hr>']],
    ['PD1', ['x <svg><div> y', '', '<hr>']],
    ['PH1', ['# x <svg><div> y', '', '<hr>']],
    ['VM1', ['<div><svg>', '', '<div><hr"x">']],
    ['VM2', ['<div><svg><br"x">']],
    ['K5', ['- <div><svg><div></svg></div>', '', '<hr>']],
    ['K5q', ['> <div><svg><div></svg></div>', '', '<hr>']],
    ['K6', ['<div><svg>', '', '<div></svg ></div>', '', '---']],
  ]) {
    const text = page([...body, '', T].join(LF));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line), tableHidden(text, HEADERS.unknowns)?.kind], [true, body.length + 6, [body.length + 6], 'doubt'], id);
  }
  // The words, and each remedy followed: [id, lines above the table, why, remedy, the lines the remedy gives]
  for (const [id, body, why, fix, followed] of [
    ['LP1', ['<div><svg><div></svg></div>', '', '<hr>'], `an HTML block leaves an ${BT}<svg>${BT} element open at line 5, and GitHub's markdown rendering may close nothing at the ${BT}</svg>${BT} at line 5, past the ${BT}<div>${BT} at line 5, and GitHub's markdown rendering may write nothing it shows after the ${BT}<hr>${BT} in the HTML block at line 7`,
      close('div', 5, 'svg', 5), ['<div><svg><div></div></svg></div>', '', '<hr>']],
    ['LP5', ['<div><svg><foreignObject><div></svg></div></foreignObject><hr>'], `an HTML block opens an ${BT}<svg>${BT} element at line 5 and holds the ${BT}<hr>${BT} at line 5 before closing it, and GitHub may close nothing at the ${BT}</svg>${BT} at line 5, past the ${BT}<div>${BT} at line 5, and GitHub may write nothing it shows after that ${BT}<hr>${BT}`,
      close('div', 5, 'svg', 5), ['<div><svg><foreignObject><div></div></svg></foreignObject><hr>']],
    ['PD1', ['x <svg><div> y', '', '<hr>'], `the paragraph at line 5 leaves an ${BT}<svg>${BT} element open past its end, where the ${BT}<div>${BT} at line 5 inside it keeps the paragraph's end from closing it, and GitHub's markdown rendering may write nothing it shows after the ${BT}<hr>${BT} in the HTML block at line 7`,
      `close the ${BT}<div>${BT} at line 5 in that paragraph${DRAW}`, ['x <svg><div> y</div>', '', '<hr>']],
    ['VM1', ['<div><svg>', '', '<div><hr"x">'], `an HTML block leaves an ${BT}<svg>${BT} element open at line 5, and GitHub's markdown rendering may write nothing it shows after the ${BT}<hr>${BT} in the HTML block at line 7`,
      `close the ${BT}<svg>${BT} element with ${BT}</svg>${BT} inside its block${DRAW}`, ['<div><svg></svg>', '', '<div><hr"x">']],
  ]) {
    const text = page([...body, '', T].join(LF));
    const detail = splits(parseTable(text, HEADERS.unknowns))[0]?.detail ?? '';
    assert.equal(detail.slice(detail.indexOf(' cannot be judged: ')), ` cannot be judged: ${why}, so no check can tell whether GitHub shows it - ${fix}`, id);
    const after = page([...followed, '', T].join(LF));
    assert.deepEqual([statuses(after), splits(parseTable(after, HEADERS.unknowns)), tableHidden(after, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null], `${id}, the remedy followed`);
  }
  for (const [id, body] of [
    ['LP0', ['<div><svg><div></div></svg></div>', '', '<hr>']],
    ['LS2', ['<div><svg><div/></svg></div>', '', '<hr>']],
    ['LA1', ['<div><math><annotation-xml><span></math></span></annotation-xml><hr>']],
    ['LN1', ['<div><svg><div><svg></svg></div></svg></div>', '', '<hr>']],
    ['LFP1', ['<div><svg><foreignObject><p>a<div>b</div></foreignObject></svg></div>', '', '<hr>']],
  ]) {
    const text = page([...body, '', T].join(LF));
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null], id);
  }
});

// The re-review of 287c45e (2026-11-14), C68-F4 (low, a false pass in both modes; older than the range): a paragraph's or
// a heading's own end tag before its `<svg>` - a raw `</p>`, an `</h1>`, a `</div>` of an element it did not open, a start
// tag that closes the `<p>` - ends the element GitHub writes it in, so the svg it opens past it is open past its end, and
// GitHub wrote nothing it showed past the next void element (PE1, PE2, PD2, OD1, SE2, PI1 in both modes, H2E in gfm,
// rendered on 2026-11-14). The reader read a paragraph's raw HTML only past an svg an HTML block left open, and an ATX
// heading's never; past a `<div>` in markdown it closed the heading's `</svg>` too (AH1). Now every paragraph and heading
// that holds an svg or a math start tag is read, and the words name it. A paragraph of a block quote is refused so too,
// which GitHub shows (BQ1, named as an over-refusal). Judged as GitHub shows them: an svg the paragraph's own `</p>`
// closes (W8, the batch-2 test), one past an image (IS1), and a heading's `</svg>` that closes one an HTML block left
// open, setext (SH2) and ATX (SH3, which the reader refused).
test('a paragraph or a heading that leaves its own `<svg>` open past its end puts what follows the next void element in doubt', () => {
  const BT = '`';
  const LF = String.fromCharCode(10);
  const T = liveTable('OPEN');
  const by = (what, line, who = 'GitHub') => `the ${what} at line ${line} leaves an ${BT}<svg>${BT} element open past its end, and ${who} may write nothing it shows after the ${BT}<hr>${BT} in the HTML block at line`;
  // [id, lines above the table, why up to the `<hr>`'s line]
  for (const [id, body, why] of [
    ['PE1', ['x </p><svg> y', '', '<hr>'], by('paragraph', 5)],
    ['PE2', ['# x </h1><svg> y', '', '<hr>'], by('heading', 5)],
    ['PD2', ['x <div><svg> y', '', '<hr>'], by('paragraph', 5)],
    ['OD1', ['<div>', '', 'x </div><svg> y', '', '<hr>'], by('paragraph', 7)],
    ['SE2', ['x </h1><svg> y', '===', '', '<hr>'], by('heading', 5)],
    ['PI1', ['x </p>![a](b.png) <svg> y', '', '<hr>'], by('paragraph', 5)],
    ['H2E', ['# x </h2><svg> y', '', '<hr>'], by('heading', 5)],
    ['BQ1', ['> x </p><svg> y', '', '<hr>'], by('paragraph', 5)],
    ['AH1', ['<div><svg><div>', '', '# </svg> x', '', '<hr>'], `an HTML block leaves an ${BT}<svg>${BT} element open at line 5, and GitHub's markdown rendering may close nothing at the ${BT}</svg>${BT} at line 7, past the ${BT}<div>${BT} at line 5, and GitHub's markdown rendering may write nothing it shows after the ${BT}<hr>${BT} in the HTML block at line`],
  ]) {
    const text = page([...body, '', T].join(LF));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line), tableHidden(text, HEADERS.unknowns)?.kind], [true, body.length + 6, [body.length + 6], 'doubt'], id);
    assert.ok(splits(table)[0].detail.includes(` cannot be judged: ${why} ${body.length + 4}, so no check`), `${id}: ${splits(table)[0].detail}`);
  }
  for (const [id, body] of [
    ['IS1', ['![logo](x.png) <svg width="16"></svg>']],
    ['SH2', ['<div><svg>', '', '</svg> Title', '=====', '', '<hr>']],
    ['SH3', ['<div><svg>', '', '# </svg> x', '', '<hr>']],
  ]) {
    const text = page([...body, '', T].join(LF));
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null], id);
  }
});

// The re-review of 287c45e (2026-11-14), C68-F2 (K9; a false pass in both modes, rendered on 2026-11-14): GitHub writes the
// footnotes below the body, inside the `<svg>` the body leaves open, so a void element in a footnote's HTML block hides
// what follows it there, the footnote's table too. The reader read each footnote with nothing open. Now what the body
// leaves open is carried into the footnotes in GitHub's order, and the first such void element in them, or in the
// markdown rendering a thematic break, puts what follows in doubt - the safe side, as a footnote may close it first.
test('a footnote GitHub writes inside an `<svg>` the body leaves open puts what follows its void element in doubt', () => {
  const BT = '`';
  const LF = String.fromCharCode(10);
  const note = (open) => page([open, '', 'See the note.[^n]', '', '[^n]: The table:', '', '    <br>', '', padBy(4, liveTable('OPEN'))].join(LF));
  const table = parseTable(note('<div><svg>'), HEADERS.unknowns);
  assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line), tableHidden(note('<div><svg>'), HEADERS.unknowns)?.kind], [true, 13, [13], 'doubt']);
  assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: GitHub may write the footnote definition at line 9 inside the ${BT}<svg>${BT} element the HTML block at line 5 opens, and GitHub may write nothing it shows after the ${BT}<br>${BT} in the HTML block at line 11, so no check can tell whether GitHub shows it - close the ${BT}<svg>${BT} element with ${BT}</svg>${BT} inside its block, or leave the drawing out of this file`), splits(table)[0].detail);
  const closed = note('<div><svg></svg>');
  assert.deepEqual([statuses(closed), splits(parseTable(closed, HEADERS.unknowns)), tableHidden(closed, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null]);
});

// The re-review of 287c45e (2026-11-14), C68-F5 and F6 (low, words): a void element inside an svg its block closes, or
// past an end tag that closes the svg in a later block (D1, D2, D3, D6; FR-B, FR-C, FR-D), is refused on the safe
// side, as no rule short of failing closed tells them apart (ADR-0203), but GitHub showed the table in both modes, where
// the words said it wrote nothing it showed; and a `<math>` named for the gfm rendering alone was open in the markdown
// rendering too (GO1x, which both modes hid), while FR-F's markdown rendering showed it (rendered on 2026-11-14). Now the
// words say GitHub may write nothing, name the gfm rendering "and perhaps its markdown rendering", and the remedy offers
// to leave the drawing out. Each refused page GitHub shows is named as an over-refusal.
test('an `<svg>` an end tag may close past its void element is refused in words that say GitHub may write nothing it shows', () => {
  const BT = '`';
  const LF = String.fromCharCode(10);
  const T = liveTable('OPEN');
  const DRAW = ', or leave the drawing out of this file';
  const same = (tag) => `an HTML block opens an ${BT}<svg>${BT} element at line 5 and holds the ${BT}<${tag}>${BT} at line 5 before closing it, and GitHub may write nothing it shows after that ${BT}<${tag}>${BT}, so no check can tell whether GitHub shows it - close the ${BT}<svg>${BT} element with ${BT}</svg>${BT} before the ${BT}<${tag}>${BT}${DRAW}`;
  // [id, lines above the table, the words past "cannot be judged: "]
  for (const [id, body, words] of [
    ['D1', ['<p align="center"><svg width="16" height="16"><foreignObject><img src="x.png"></foreignObject></svg></p>'], same('img')],
    ['D2', ['<div><svg><text>a<br>b</text></svg></div>'], same('br')],
    ['D3', ['<div><svg width="10"><foreignObject><div>Label<br/>more</div></foreignObject></svg></div>'], same('br')],
    ['D6', ['<div><svg><img src="x.png"/></svg></div>'], same('img')],
    ['FR-B', ['<div><svg><img src="x.png">', '', '</div>'], same('img')],
    ['FR-C', ['<div><svg><img src="x.png">', '', '</svg>'], same('img')],
    ['FR-D', ['<div><svg>', '', '</div>', '', '<hr>'], `an HTML block leaves an ${BT}<svg>${BT} element open at line 5, and GitHub may write nothing it shows after the ${BT}<hr>${BT} in the HTML block at line 9, so no check can tell whether GitHub shows it - close the ${BT}<svg>${BT} element with ${BT}</svg>${BT} inside its block${DRAW}`],
    ['FR-F', ['<div><math>', '', '</math><svg>', '', '</svg >', '', '<hr>'], `an HTML block leaves a ${BT}<math>${BT} element open at line 5, and GitHub's gfm rendering, and perhaps its markdown rendering, may write nothing it shows after the ${BT}<hr>${BT} in the HTML block at line 11, so no check can tell whether GitHub shows it - close the ${BT}<math>${BT} element with ${BT}</math>${BT} inside its block${DRAW}`],
  ]) {
    const text = page([...body, '', T].join(LF));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, body.length + 6, [body.length + 6]], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${words}`), `${id}: ${splits(table)[0].detail}`);
  }
  // FR-A: the `</div>` the block opened the svg in closes it before the `<img>`, in both renderings (the re-review of
  // c641676, C79-F4).
  const fra = page(['<div><svg></div><img src="x.png">', '', T].join(LF));
  assert.deepEqual([statuses(fra), tableHidden(fra, HEADERS.unknowns)], [[['U-1', 'OPEN']], null], 'FR-A');
});

// The re-review of c641676 (2026-11-26), C79-F1 (FP1 to FP3, FP6, LU1, LU3 and R5p, false passes, rendered on 2026-11-26):
// a start tag named as the element GitHub writes a paragraph's or a heading's text in - a raw `<p>`,
// the heading's own `<h2>`, a list item's `<li>` - read inside that text's own `<svg>` or `<math>`, takes GitHub's end tag of
// the element, and the svg stays open past it. The reader closed it at the element's end. Now each such start tag keeps
// it open, a raw end tag of its name takes it first and ends nothing, and an own `</svg>` past it closes both (FP5, FP7,
// FP8, FPS1, FPC1 and LU1a shown in both modes, judged).
test("a start tag of the element GitHub writes a paragraph in, inside the paragraph's own `<svg>`, keeps the svg open past it", () => {
  const BT = '`';
  const LF = String.fromCharCode(10);
  const T = liveTable('OPEN');
  for (const [id, body, line] of [
    ['FP1', ['Put the <svg> icon inside a <p> element.', '', '---'], 7],
    ['FP2', ['Put the <svg> icon inside a <p> element.', '', '<br>'], 7],
    ['FP3', ['## The <svg> icon and the <h2> tag', '', '---'], 7],
    ['FP6', ['Put the <math> formula inside a <p> element.', '', '---'], 7],
    ['LU1', ['- The nav is an <svg> sprite with <ul><li> links.', '', '---'], 7],
    ['LU3', ['1. The nav is an <svg> sprite with <ol><li> links.', '', '---'], 7],
    ['FPT1', ['Put the <svg> icon inside a <p> element, then close </span> it.', '', '---'], 7],
  ]) {
    const text = page([...body, '', T].join(LF));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, splits(table).map((p) => p.line), tableHidden(text, HEADERS.unknowns)?.kind], [true, [line + 2], 'doubt'], id);
  }
  const fp1 = splits(parseTable(page(['Put the <svg> icon inside a <p> element.', '', '---', '', T].join(LF)), HEADERS.unknowns))[0].detail;
  assert.ok(fp1.includes(`the paragraph at line 5 leaves an ${BT}<svg>${BT} element open past its end, where the ${BT}<p>${BT} at line 5 inside it keeps the paragraph's end from closing it`), fp1);
  assert.ok(fp1.endsWith(`close the ${BT}<p>${BT} at line 5 in that paragraph, or leave the drawing out of this file`), fp1);
  for (const [id, body] of [
    ['FP5', ['## The <svg> icon and the <h3> tag', '', '---']],
    ['FP7', ['Put the <svg> icon inside a <p> element </p> here.', '', '---']],
    ['FP8', ['Put the <svg> icon inside a <p> element </p> and a second <svg> mark.', '', '---']],
    ['FPS1', ['Put the <svg> icon inside a <p> element and close it with </svg> here.', '', '<br>']],
    ['FPC1', ['Put the <svg> icon inside a <p> element.', '', '</svg>', '', '<hr>']],
    ['LU1a', ['- The nav is an <svg> sprite with <ul> links.', '', '---']],
  ]) {
    const text = page([...body, '', T].join(LF));
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null], id);
  }
});

// The re-review of c641676 (2026-11-26), C79-F3 (a regression of c641676: B1, B1b, B1d, B2 and B3 shown in both modes and
// refused; B2b, PP1, PS1 to PS4c rendered on 2026-11-26): an end tag of an element open nowhere around a paragraph ends
// nothing on GitHub, so the svg the paragraph opens after it closes at the paragraph's end; c641676 ended the element at any
// end tag the paragraph did not open. Now only one of an element that may be open around it does - its own, a container's,
// one the owner's raw HTML opened before (PE1T, PE2T, BQ2 and OD2T, hidden in the markdown rendering, stay refused) - and a
// raw `<p>` with none of its own svg open, or a heading's raw `<h2>`, opens another element GitHub's end tag closes.
test('an end tag of an element open nowhere around a paragraph leaves the svg the paragraph opens after it closed at its end', () => {
  const LF = String.fromCharCode(10);
  const T = liveTable('OPEN');
  for (const [id, body] of [
    ['B1', ['Close it with </span> first, then add the <svg> icon.', '', '---']],
    ['B1b', ['Close it with </span> first, then add the <svg> icon.', '', '<br>']],
    ['B1d', ['Close it with </div> first, then add the <svg> icon.', '', '<p align="center"><img src="logo.png" alt="logo"></p>']],
    ['B2', ['## Icons </p> and <svg> marks', '', '---']],
    ['B2b', ['## Icons </p> and <svg> marks', '', '<br>']],
    ['B3', ['- Close it with </span>, then use the <svg> icon.', '', '---']],
    ['PP1', ['The price sits in a <p> inside the <svg> badge.', '', '---']],
    ['PS2', ['Each product card is a <p> with an <svg> star rating.', '', '<p align="center"><img src="logo.png" alt="logo"></p>']],
    ['PS3', ['- Each card is a <p> with an <svg> star.', '', '---']],
    ['PS4', ['## The <h2> tag and the <svg> icon', '', '---']],
    ['PS4c', ['## The <h3> tag and the <svg> icon', '', '---']],
  ]) {
    const text = page([...body, '', T].join(LF));
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null], id);
  }
  for (const [id, body] of [
    ['PE1T', ['x </p><svg> y', '', '---']],
    ['PE2T', ['# x </h1><svg> y', '', '---']],
    ['BQ2', ['> x </blockquote><svg> y', '', '---']],
    ['OD2T', ['x <div> y', '', 'z </div><svg> w', '', '---']],
    ['OD2T by a name longer than the reader keeps', [`x <${'x'.repeat(70)}> y`, '', `z </${'x'.repeat(70)}><svg> w`, '', '---']],
    ['C2', ['Text </p', '    > then <svg> icon.', '', '---']],
  ]) {
    const text = page([...body, '', T].join(LF));
    assert.equal(tableHidden(text, HEADERS.unknowns)?.kind, 'doubt', id);
  }
});

// The re-review of c641676 (2026-11-26), C79-F2 (A1, A2, A3, A3P, S-TD, S-SPAN, FORM and ENC1 hidden in gfm and judged,
// rendered) and C79-F6 (a regression: A4, A4b, A4p, A5 and A6b shown in both modes and refused): past an integration point
// the gfm rendering's stack popped what GitHub keeps and kept what it pops. Now a `<p>` on it pops only at a start tag the
// HTML standard's in-body rules close one at (`<td>` none, `<form>` none past a `<form>`, `<table>` one); an
// `<annotation-xml>` is a point only with an HTML encoding read by the tokenizer, its first `encoding` attribute; a point
// closes only at an end tag whose `>` follows its name; a block's end tag pops through the elements above one of its name
// in scope (an `<object>` bounds it: O1, hidden in gfm); a point is one only in its namespace (a `<desc>` in a math is
// none); and a paragraph's element on the stack ends only as those rules end it.
test("the gfm rendering's stack past an integration point pops what GitHub's in-body rules pop there, and no more", () => {
  const LF = String.fromCharCode(10);
  const T = liveTable('OPEN');
  for (const [id, body] of [
    ['A1', ['<div><svg><foreignObject><p><td></td></svg></p></foreignObject><hr>']],
    ['A2', ['<div><math><annotation-xml a=">" encoding="text/html"><span></math></span></annotation-xml><hr>']],
    ['A3', ['<div><svg><foreignObject></foreignObject ><span></svg></span></foreignObject><hr>']],
    ['A3P', ['Draw <svg><foreignObject></foreignObject > <span></svg> it.', '', '</span>', '', '</foreignObject>', '', '<br>']],
    ['S-TD', ['<div><svg><foreignObject>', '', 'Put <td></td> here, then </svg> after it.', '', '</foreignObject>', '', '<br>']],
    ['S-SPAN', ['<div><svg><foreignObject>', '', 'Close it with </span> first, then </svg> here.', '', '</foreignObject>', '', '<br>']],
    ['FORM', ['<form>', '<div><svg><foreignObject><p><form></form></svg></p></foreignObject><hr>']],
    ['ENC1', ['<div><math><annotation-xml data-encoding="x" encoding="text&#47;html"><span></math></span></annotation-xml><hr>']],
    ['O1', ['<div><svg><foreignObject><div><object></div></svg></object></div></foreignObject><hr>']],
    ['O2', ['<div><svg><foreignObject><span><p></span></svg></p></span></foreignObject><hr>']],
  ]) {
    const text = page([...body, '', T].join(LF));
    assert.notEqual(tableHidden(text, HEADERS.unknowns), null, id);
  }
  for (const [id, body] of [
    ['T-QUIRKS', ['<div><svg><foreignObject><p><table></table></svg></p></foreignObject><hr>']],
    ['A4', ['<div><math><semantics><mrow><mi>x</mi><mo>=</mo><mn>1</mn></mrow><annotation-xml encoding="MathML-Content"><apply><eq/><ci>x</ci><cn>1</cn></apply></annotation-xml></semantics></math></div>', '', '<p align="center"><img src="logo.png" alt="logo"></p>']],
    ['A4p', ['The equation <math><mi>x</mi><mo>=</mo><mn>1</mn><annotation-xml encoding="MathML-Content"><apply><eq/><ci>x</ci><cn>1</cn></apply></annotation-xml></math> holds.', '', '<p align="center"><img src="logo.png" alt="logo"></p>']],
    ['A5', ['<div><svg><foreignObject><div><span>x</div></foreignObject></svg></div>', '', '<br>']],
    ['A6b', ['<div><math><desc><span>x</math></div>', '', '<br>']],
  ]) {
    const text = page([...body, '', T].join(LF));
    assert.deepEqual([statuses(text), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN']], null], id);
  }
});

// The re-review of c641676 (2026-11-26), C79-F4 (a regression: K9B, K9B2, K9M0 and K9Mc0 shown in both modes and refused, the
// body's table too, in words that named the body's block as the footnote's): an svg an HTML block opens inside an element
// it opened before closes with that element's end tag in both renderings - a README icon's `<svg>` the `</a>` around it
// closes. The reader kept it counted open and carried it into the footnotes. Now that end tag closes it where neither
// stack holds an element inside it and none of that name was opened inside it (AA1, an `<a>` inside the svg, and AD1, a
// `<div>` inside it, stay refused), and a footnote carried is one GitHub "may write" inside the svg.
test('an `<svg>` the end tag of the element its block opened it in closes is closed, and a footnote GitHub may write inside one is named so', () => {
  const BT = '`';
  const LF = String.fromCharCode(10);
  const T = liveTable('OPEN');
  const note = (block, inside) => page([block, '', T, '', 'See the note.[^n]', '', '[^n]: Note:', '', `    ${inside}`, '', '    More text.'].join(LF));
  for (const [id, text] of [
    ['K9B', note('<div><svg></svg ></div>', '<br>')],
    ['K9B2', note('<p align="center"><a href="https://example.com"><svg width="16" height="16"><path d="M0 0h16v16H0z"/></a></p>', '<img src="shot.png" width="300">')],
    ['K9Mc0', page(['<div><svg></svg ></div>', '', 'See the note.[^n]', '', '[^n]: The table:', '', '    <br>', '', padBy(4, T)].join(LF))],
    ['P1', page(['<div><svg></svg ></div>', '', '<br>', '', T].join(LF))],
    ['P2', page(['<p align="center"><a href="https://example.com"><svg width="16" height="16"><path d="M0 0h16v16H0z"/></a></p>', '', '<img src="shot.png" width="300">', '', T].join(LF))],
  ]) {
    assert.deepEqual([statuses(text), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN']], null], id);
  }
  for (const [id, body] of [
    ['AA1', ['<div><a href="https://example.com"><svg width="16"><a href="#x"></a>', '', '<br>']],
    ['AD1', ['<p><a href="https://example.com"><svg><div></a></p>', '', '<br>']],
  ]) {
    const text = page([...body, '', T].join(LF));
    assert.notEqual(tableHidden(text, HEADERS.unknowns), null, id);
  }
  const k9 = page(['<div><svg>', '', 'See the note.[^n]', '', '[^n]: The table:', '', '    <br>', '', padBy(4, T)].join(LF));
  const detail = splits(parseTable(k9, HEADERS.unknowns))[0].detail;
  assert.ok(detail.includes(` cannot be judged: GitHub may write the footnote definition at line 9 inside the ${BT}<svg>${BT} element the HTML block at line 5 opens, and GitHub may write nothing it shows after the ${BT}<br>${BT} in the HTML block at line 11`), detail);
});

// The re-review of c641676 (2026-11-26), C79-F5 (X1 hidden in the markdown rendering and judged; K9M hidden in gfm and judged,
// rendered): where an HTML block is read two ways - from the markup an earlier block left open, and from text - the merge
// took the greater counts and the deeper stack, which may be the one that blocks less; and the footnote carry read an owner's
// first void element alone, one by the markdown rendering's name (`<br"x">`) before a `<br>`. Now a stack the two readings
// build apart carries a `split` that no end tag closes an svg past (X2, its control, shown in both modes, is refused with it),
// and the first void element by each name is read.
test("an HTML block read two ways that stack apart keeps its svg open, and a footnote's void element by each name is read", () => {
  const BT = '`';
  const LF = String.fromCharCode(10);
  const T = liveTable('OPEN');
  const x1 = page(['<div><svg><div><a title="', '', 'text', '', '<p></div><svg><svg>">', '', '<p></svg></svg></svg>', '', '<hr>', '', T].join(LF));
  const detail = splits(parseTable(x1, HEADERS.unknowns))[0]?.detail ?? '';
  assert.equal(tableHidden(x1, HEADERS.unknowns)?.kind, 'doubt', detail);
  assert.ok(detail.includes(`past the HTML block at line 9, which GitHub may read as the markup left open at line 5 goes on or from text`), detail);
  const x2 = page(['<div><svg><div><!--', '', 'a <!-- b --> c', '', '<p></div><svg><svg>-->', '', '<p></svg></svg></svg>', '', '<hr>', '', T].join(LF));
  assert.notEqual(tableHidden(x2, HEADERS.unknowns), null, 'X2');
  const k9m = page(['<div><svg></svg >', '', 'See the note.[^n]', '', '[^n]: The table:', '', '    <div><br"x">', '', '    <br>', '', padBy(4, T)].join(LF));
  const m = splits(parseTable(k9m, HEADERS.unknowns))[0];
  assert.deepEqual([tableHidden(k9m, HEADERS.unknowns)?.kind, m?.line], ['doubt', 15], m?.detail);
  assert.ok(m.detail.includes(`may write nothing it shows after the ${BT}<br>${BT} in the HTML block at line 13`), m.detail);
});

// The re-review of c641676 (2026-11-26), C79-F7 (H1, shown in both modes one column off, rendered): a header GitHub shows with
// this table's names but for a format character before its first `|` - a cell of its own on GitHub - was read as no table
// and named nowhere, and appendRow wrote a second table. K12 took format characters out cell by cell, after the split. Now
// the whole line is read without them, and one before the first `|` is named so.
test("a header led by a format character before its first | is named, and appendRow refuses", () => {
  const LF = String.fromCharCode(10);
  const ZW = String.fromCharCode(0x200b);
  const text = page([`${ZW}| ID | Unknown | Why it blocks the build | Status | Evidence |`, '|---|---|---|---|---|---|', '| U-01 | LIVE | w | OPEN |  |'].join(LF));
  assert.deepEqual([parseTable(text, HEADERS.unknowns).found, tableHidden(text, HEADERS.unknowns)?.kind], [false, 'invisible']);
  const message = refusal(text);
  assert.ok(message.includes('U+200B'), message);
  const problem = parseTable(text, HEADERS.unknowns).problems.find((p) => p.kind === 'table-split');
  assert.ok(problem.detail.includes("its header starts with U+200B before its first |, which GitHub reads as a cell of its own and shows as nothing, so it shows the names one column right of where the kit reads them - remove the U+200B"), problem.detail);
});

// The re-review of c641676 (2026-11-26), C79-F8 (E1, a vertical tab inside an ID; E2, U+0001 in an ID and U+0092 in a cell;
// both false passes in both modes, rendered): GitHub's gfm rendering shows each as a replacement character, and its markdown
// rendering drops a C0 control and shows a C1 one so too, while the kit read the text as it stands. Now a row holding a
// control character or a noncharacter in its ID or its Status is refused; one in another cell, or one GitHub skips past a
// `|`, is not (no check reads it).
test('a row holding a control character or a noncharacter GitHub shows otherwise in its ID or its Status is refused', () => {
  const LF = String.fromCharCode(10);
  const c = (code) => String.fromCharCode(code);
  for (const [id, row, said] of [
    ['E1', `| U-0${c(11)}1 | LIVE | w | OPEN |  |`, 'U+000B'],
    ['E2', `| U-0${c(1)}1 | LIVE | w${c(0x92)} | OPEN |  |`, 'U+0001'],
    ['S1', `| U-01 | LIVE | w | OP${c(0x92)}EN |  |`, 'U+0092'],
    ['NC', `| U-0${c(0xfdd0)}1 | LIVE | w | OPEN |  |`, 'U+FDD0'],
  ]) {
    const text = page([U_TABLE, row].join(LF));
    const p = splits(parseTable(text, HEADERS.unknowns));
    assert.deepEqual([p.length, tableHidden(text, HEADERS.unknowns)?.kind], [1, 'split'], `${id}: ${p.map((x) => x.detail).join(' | ')}`);
    assert.ok(p[0].detail.includes(`holds ${said} in its ${id === 'S1' ? 'Status' : 'ID'}, a control character or a noncharacter, which GitHub shows as a replacement character (U+FFFD) or drops`), p[0].detail);
  }
  for (const row of [`| U-01 | LIVE | w${c(9)}x | OPEN |  |`, `| U-01 | LIVE | w${c(0x92)} | OPEN |  |`, `| U-01 | q | w | ${c(11)}OPEN |  |`]) {
    assert.equal(tableHidden(page([U_TABLE, row].join(LF)), HEADERS.unknowns), null, JSON.stringify(row));
  }
});

// The reader gate's batch 6 (2026-11-26; the owner's decision of 2026-11-26, form (a)): g3-b6-1603, a fence glued under the
// table's last row that the line after the table stands inside (hidden in both modes), and g3-b6-1715, a `<script>` there,
// were judged. Now a block GitHub closes that opens next below the table read - glued, or past blank lines only - and holds
// a line of text past its first is refused at the end of the file: a fence, a `<pre>`, a `<script>`, a comment. One holding
// no line but a table's, a comment on its own line, and one past a line of text, are not.
test('a closed block that opens next below the table read and holds text is refused', () => {
  const LF = String.fromCharCode(10);
  const closedTable = [U_TABLE, uRow('U-01', 'CLOSED')].join(LF);
  for (const [id, below] of [
    ['1603', [FENCE, '', 'More text.', FENCE]],
    ['1715', ['<script>', '|', '', 'More text.', '</script>']],
    ['pre', ['', '<pre>', 'More text.', '</pre>']],
    ['comment', ['', '<!--', 'More text.', '-->']],
  ]) {
    const text = page([closedTable, ...below, '', 'The end.'].join(LF));
    const hidden = tableHidden(text, HEADERS.unknowns);
    assert.deepEqual([hidden?.kind, hidden?.open, hidden?.closed > 0], ['end', false, true], id);
    const detail = splits(parseTable(text, HEADERS.unknowns))[0]?.detail ?? '';
    assert.ok(detail.startsWith('the text below the table at line 5 that the checks read is not shown as Markdown on GitHub: '), `${id}: ${detail}`);
    assert.ok(refusal(text).includes('is not shown as Markdown on GitHub'), id);
  }
  for (const [id, below] of [
    ['copy', ['', '<!--', U_TABLE, uRow('U-01', 'OPEN'), '-->']],
    ['its own line', ['<!-- prettier-ignore-end -->']],
    ['past text', ['', 'Text.', '', FENCE, 'More text.', FENCE]],
  ]) {
    const text = page([closedTable, ...below, '', 'The end.'].join(LF));
    assert.equal(tableHidden(text, HEADERS.unknowns), null, id);
  }
});

// The reader gate's batch 4 (ADR-0239, amended 2026-11-13; the lead's decision 17), class 2: GitHub continues a table
// with a line straight under its last row that starts no block of its own, one with no `|` too, its text in the first
// cell (the GFM spec's own example of where a table ends; g3-b4-1122, and pages rendered on 2026-11-10 and 2026-11-13:
// `then x`, a row below it, and `<b>x</b>`). The reader ended the table there and judged it while GitHub showed a row
// more. Now a line of plain text there is a row - named, with the blank line it lacks - and the rows below it are the
// table's; one holding a character the kit does not read as text GitHub shows as typed ends the table, named by that
// character.
test('a line with no | straight under a table is a row of it, as GitHub shows it', () => {
  const BT = '`';
  const T = liveTable('OPEN');
  const table = parseTable(page([T, 'then x', uRow('U-2', 'OPEN')].join('\n')), HEADERS.unknowns);
  assert.deepEqual([table.rows.map((r) => r.ID), table.problems.map((p) => [p.kind, p.line])], [['U-1', 'then x', 'U-2'], [['table-arity', 8]]]);
  assert.equal(table.problems[0].detail, `${BT}then x${BT} holds no |, and no blank line ends the table above it, so GitHub shows it as a row of the table, its text in the first cell and the other 4 empty - put a blank line above it if it is prose, or join it to the row above if that row runs on in it`);
  // The character is named, by its code point past ASCII: the words said "Markdown or HTML", which `Note:` and a line of
  // Cyrillic are not (the re-review of 4b51608, C60-F5; P8 and P11 rendered in both modes on 2026-11-13, each shown as
  // typed, in a row).
  const CYRILLIC = `${String.fromCharCode(0x41f, 0x440, 0x438)} ok.`;
  const DASH = `Reviewed ${String.fromCharCode(0x2014)} see the notes.`;
  for (const [line, held] of [['<b>x</b>', `${BT}<${BT}`], ['a *note*', `${BT}*${BT}`], ['Note: reviewed on Monday.', `${BT}:${BT}`], [CYRILLIC, 'U+041F'], [DASH, 'U+2014']]) {
    const named = parseTable(page([T, line, uRow('U-2', 'OPEN')].join('\n')), HEADERS.unknowns);
    assert.deepEqual([named.rows.map((r) => r.ID), splits(named).map((p) => p.line)], [['U-1'], [8]], line);
    assert.equal(splits(named)[0].detail, `${BT}${line}${BT} holds no |, and no blank line ends the table above it, so GitHub shows it as a row of the table, its text in the first cell, and it holds ${held}, which is not among the ASCII letters, digits, spaces and ${BT}.,;'"?()+=/#@%-${BT} the kit reads as text GitHub shows as typed, so no check reads it or the rows below it - put a blank line above it if it is prose, or join it to the row above if that row runs on in it`, line);
  }
  // A line JavaScript's trim leaves empty that GitHub reads as a row (K2: a no-break space alone, rendered in both modes on
  // 2026-11-13) is named by its characters, not by an empty code span (the re-review of 4b51608, C60-F7).
  const blank = parseTable(page([T, String.fromCharCode(160), 'Reviewed on Monday.'].join('\n')), HEADERS.unknowns);
  assert.deepEqual([blank.rows.map((r) => r.ID), blank.problems.map((p) => [p.kind, p.line])], [['U-1', '', 'Reviewed on Monday.'], [['table-arity', 8], ['table-arity', 9]]]);
  assert.equal(blank.problems[0].detail, 'the line, which holds no text but U+00A0, holds no |, and no blank line ends the table above it, so GitHub shows it as a row of the table, its text in the first cell and the other 4 empty - remove U+00A0 if the line is meant to be blank');
});

// The re-review of 4b51608 (2026-11-13), C60-F6 (low, a false pass in both modes; not a regression): a line with no |
// that a carriage return alone parts, straight under the last row, ended the table unnamed. GitHub reads each part as a
// line, the first a row of the table and the rest rows too, up to an empty part or one that starts a block, so a row
// below it with no leading | was in GitHub's table and read by no check (S2: U-2, OPEN; P2 and S2 rendered in both modes
// on 2026-11-13). Now the line is named, with the blank line it lacks - by its first part (the re-review of 287c45e,
// C68-F3: the test after the next). Judged as before: a carriage return ending the line before its line feed (one line
// end), one before any text (the table ends at the empty part) and one in a list item's line.
test('a line with no | that a carriage return alone parts, straight under a table, is named', () => {
  const BT = '`';
  const CR = String.fromCharCode(13);
  const T = liveTable('OPEN');
  const words = (said) => `${BT}${said}${BT} holds no | and a carriage return alone, which GitHub reads as a line end, and no blank line ends the table above it, so GitHub shows it as one or more rows of the table, and no check reads them or the rows below it - put a blank line above it if it is prose`;
  // [id, lines, the line named, the line as named]
  for (const [id, body, line, said] of [
    ['P2', [T, `then x${CR}more y`], 8, 'then x more y'],
    ['S2', [U_TABLE, uRow('U-1', 'CLOSED'), `then x${CR}more y`, 'U-2 | q | w | OPEN'], 8, 'then x more y'],
    ['S3', [U_TABLE, uRow('U-1', 'CLOSED'), `then x${CR}more y`, tableRow(HEADERS.unknowns), uRow('U-2', 'OPEN')], 8, 'then x more y'],
    ['two carriage returns', [T, `then x${CR}${CR}more y`], 8, 'then x  more y'],
    ['two at its end', [T, `then x${CR}${CR}`, 'After.'], 8, 'then x'],
    ['a list marker past it', [T, `then x${CR}- more y`], 8, 'then x - more y'],
    ['under the delimiter row', [U_TABLE, `then x${CR}more y`], 7, 'then x more y'],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, splits(table).map((p) => [p.line, p.detail]), tableHidden(text, HEADERS.unknowns)?.kind], [true, [[line, words(said)]], 'split'], id);
  }
  for (const [id, body, rows] of [
    ['at its end', [T, `then x${CR}`, uRow('U-2', 'OPEN')], [['U-1', 'OPEN'], ['then x', ''], ['U-2', 'OPEN']]],
    ['before any text', [T, `${CR}more y`], [['U-1', 'OPEN']]],
    ["in a list item's line", [T, `- then x${CR}more y`], [['U-1', 'OPEN']]],
  ]) {
    const text = page(body.join('\n'));
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [rows, [], null], id);
  }
});

// The reader gate's batch 4 (ADR-0239, amended 2026-11-13): a tag an HTML block leaves open takes in the `<table>` start
// tag of the table GitHub writes next, so the browser builds no table there and its cells are no cells: a `<select>` in
// one is closed by no cell's end, and a `<template>` takes in what GitHub writes after it. The reader read them as a
// cell's, and judged the table below, which gfm hid (g3-b4-702; and pages rendered in both modes on 2026-11-13). The same
// table with no tag left open above it is read as before.
test('a table GitHub writes into a tag an HTML block leaves open is no table, and its select or template puts the tables after it in doubt', () => {
  const BT = '`';
  const T = liveTable('OPEN');
  const tag = ` cannot be judged: an HTML tag that starts at line 5 is left open where its HTML block ends, and takes in the ${BT}<table>${BT} start tag of the table GitHub writes after it, so the browser builds no table there, and `;
  const select = parseTable(page(['<div', '', '| A | B |', '|---|---|', '| x <select> | |', '<div>', '', T].join('\n')), HEADERS.unknowns);
  assert.deepEqual([select.found, select.line, splits(select).map((p) => p.line)], [true, 12, [12]]);
  assert.ok(splits(select)[0].detail.endsWith(`${tag}no cell's end closes the ${BT}<select>${BT} at line 9 in that table: the browser drops the tables GitHub writes after it until the select is closed, so no check can tell whether GitHub shows it - close the tag inside its block`), splits(select)[0].detail);
  const template = parseTable(page(['<?x ?> </a', '| A | B |', '|---|---|', '| x <template> | |', '<div x="">', '', T].join('\n')), HEADERS.unknowns);
  assert.deepEqual([template.found, template.line, splits(template).map((p) => p.line)], [true, 11, [11]]);
  assert.ok(splits(template)[0].detail.endsWith(`${tag}the ${BT}<template>${BT} start tag at line 8 in that table is no cell's: the browser takes what GitHub writes after it into that element, so no check can tell whether GitHub shows it - close the tag inside its block`), splits(template)[0].detail);
  const shown = page(['| A | B |', '|---|---|', '| x <select> | |', '<div>', '', T].join('\n'));
  assert.deepEqual([statuses(shown), splits(parseTable(shown, HEADERS.unknowns)), tableHidden(shown, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null]);
});

// The reader gate's batch 4 (ADR-0239, amended 2026-11-13), class 3: a later table in a block GitHub closes - a comment, a
// fence, a `<script>` or a `<pre>` - is a copy kept for the record only where the block holds nothing else past its
// first line, which is not read: one that holds other text as well took in what the file wrote around the table, and may
// hold the table the file means: a `<SCRIPT` below the table read, closed past the live table and the sentinel, took
// both in while the reader judged the table read (g3-b4-480; and pages rendered in both modes on 2026-11-10 and
// 2026-11-13: a `<script>`, a `<pre>`, a comment and a fence closed past the sentinel took it in; closed before it, they
// left it shown). The exemption of a closed block (the fresh-eyes review of 80f74ad, F6, and the comment's and the
// fence's before it) is narrowed so. The words say the table is not shown as a table, not that GitHub hides it: GitHub
// shows a fence's or a `<pre>`'s copy as code or text (C4). A caption on the line under the `<!--` or the fence's opening
// is read, and refused (C1, C4: shown, named as over-refusals), one on the first line is not (C2, and C6, whose marker
// stands there), nor is a closed comment's or fence's alone; text after the `-->` on the last line is read (X7), and two
// copies in one block refuse each other (C3) (the re-review of 4b51608, C60-F3).
test('a later table in a closed comment, fence or HTML block that holds other text as well puts the page in doubt', () => {
  const T = liveTable('OPEN');
  const COPY = [U_TABLE, '| U-00 | OLD | w | CLOSED |  |'];
  const why = (block, at, more) => ` heads a table after the table at line 5 that the checks read, and GitHub does not show it as a table: it stands inside ${block} that starts at line ${at}, which holds the text at line ${more} as well, and GitHub shows nothing the block holds as Markdown, so the block may hold the table the file means and the text written with it, so no check can tell which of the two the file means - leave nothing but the table in the block if it is a copy kept for the record, or take the table out of the block if it is the one the file means`;
  // [id, lines, the later header's line, the block, its line, the other text's line]
  for (const [id, body, line, block, at, more] of [
    ['comment', [T, '', '<!--', '', ...COPY, '', 'More text.', '-->', '', 'After.'], 11, 'an HTML comment', 9, 15],
    ['fence', [T, '', FENCE, '', ...COPY, '', 'More text.', FENCE, '', 'After.'], 11, 'a fenced code block', 9, 15],
    ['script', [T, '', '<script>', ...COPY, 'More text.', '</script>', '', 'After.'], 10, 'an HTML block', 9, 13],
    ['pre', [T, '', '<pre>', ...COPY, '', 'More text.', '</pre>', '', 'After.'], 10, 'an HTML block', 9, 14],
    ['C1', [T, '', '<!--', 'Archived 2026-10:', ...COPY, '-->', '', 'After.'], 11, 'an HTML comment', 9, 10],
    ['C4', [T, '', FENCE, 'Example:', ...COPY, FENCE, '', 'After.'], 11, 'a fenced code block', 9, 10],
    ['X7', [T, '', '<!--', ...COPY, '--> (archived 2026-10)', '', 'After.'], 10, 'an HTML comment', 9, 13],
    ['C3', [T, '', '<!--', ...COPY, '', ...COPY, '-->', '', 'After.'], 10, 'an HTML comment', 9, 14],
  ]) {
    const text = page(body.join('\n'));
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['later', line], id);
    assert.ok(splits(parseTable(text, HEADERS.unknowns))[0].detail.endsWith(why(block, at, more)), `${id}: ${splits(parseTable(text, HEADERS.unknowns))[0].detail}`);
  }
  for (const [id, body] of [
    ['comment', [T, '', '<!--', ...COPY, '-->', '', 'After.']],
    ['fence', [T, '', FENCE, ...COPY, FENCE, '', 'After.']],
    ['C2', [T, '', '<!-- Archived 2026-10:', ...COPY, '-->', '', 'After.']],
    ['C6', [T, '', '<!-- SENTINEL-B archived 2026-10:', ...COPY, '-->', '', 'After.']],
  ]) {
    const text = page(body.join('\n'));
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null], `${id} alone`);
  }
});

// The reader gate's batch 5 (ADR-0239 and ADR-0203, amended 2026-11-13): a line with no | led by a vertical tab, straight
// under the last row, was judged as the row `then x`, which GitHub's gfm rendering showed as a replacement character and
// `then x` (g3-b5-14). The kit's trim drops a vertical tab, a form feed and a no-break space; GitHub skips only spaces and
// tabs before a row and trims only those off a cell's text. Rendered in both modes on 2026-11-13: a vertical tab that ends
// a line with no | or a cell's text showed as a replacement character in gfm; one of the three before a row's first |
// was a cell of its own, the row's cells one column right of the kit's. Each is refused. A vertical tab right after a |
// (GitHub skips it there; rendered) and a form feed or a no-break space leading a line with no | (which the browser shows
// as white space before the text the kit reads; not rendered) are judged.
test("a character at a row's edge that the kit's trim drops and GitHub keeps there is refused", () => {
  const BT = '`';
  const LF = String.fromCharCode(10);
  const VT = String.fromCharCode(11);
  const FF = String.fromCharCode(12);
  const NBSP = String.fromCharCode(160);
  const T = liveTable('OPEN');
  const lead = (named) => ` starts with ${named} before its first |, which GitHub reads as a cell of its own, so it shows the row's cells one column right of where the kit reads them - remove the ${named.slice(named.indexOf(' ') + 1)}`;
  const edge = " holds a vertical tab at the edge of a cell's text, which GitHub's gfm rendering shows as a replacement character (U+FFFD) and its markdown rendering drops, so GitHub does not show the cell as the text the kit reads - remove the vertical tab";
  // [id, the line under the last row, the row as named, the words after it]
  for (const [id, line, row, words] of [
    ['a vertical tab leading a line with no |', `${VT}then x`, 'then x', edge],
    ['a vertical tab ending a line with no |', `then x${VT}`, 'then x', edge],
    ["a vertical tab ending a cell's text", `| U-2${VT} | q | w | OPEN |  |`, 'U-2', edge],
    ['a vertical tab before the first |', `${VT}| U-2 | q | w | OPEN |  |`, 'U-2', lead('a vertical tab')],
    ['a form feed before the first |', `${FF}| U-2 | q | w | OPEN |  |`, 'U-2', lead('a form feed')],
    ['a no-break space before the first |', `${NBSP}| U-2 | q | w | OPEN |  |`, 'U-2', lead('a no-break space')],
  ]) {
    const text = page([T, line].join(LF));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, splits(table).map((p) => p.line), tableHidden(text, HEADERS.unknowns)?.kind], [true, [8], 'split'], id);
    assert.equal(splits(table)[0].detail, `row ${BT}${row}${BT}${words}`, id);
  }
  for (const [id, line, rows] of [
    ['a vertical tab after a |', `| ${VT}U-2 | q | w | ${VT}OPEN |  |`, [['U-1', 'OPEN'], ['U-2', 'OPEN']]],
    ['a form feed leading a line with no |', `${FF}then x`, [['U-1', 'OPEN'], ['then x', '']]],
    ['a no-break space leading a line with no |', `${NBSP}then x`, [['U-1', 'OPEN'], ['then x', '']]],
  ]) {
    const text = page([T, line].join(LF));
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [rows, [], null], id);
  }
});

// The re-review of 287c45e (2026-11-14), C68-F8 (low, a false pass in gfm; older than the range): the kit's check of a
// row's edges read one character, so a vertical tab beside a form feed or a no-break space at a cell's edge was missed -
// `U-01` and U+000B U+000C (K3), U+000B U+00A0 (K3a), U+00A0 U+000B before it (K3b), and a line with no | led by U+00A0
// U+000B (K3c) - and judged, while GitHub's gfm rendering showed the ID with a replacement character (rendered in both
// modes on 2026-11-14). Now the whole run of what JavaScript's trim drops at each edge is read, and a vertical tab
// anywhere in it is refused.
test("a vertical tab in a run of characters the kit's trim drops at a cell's edge is refused", () => {
  const BT = '`';
  const LF = String.fromCharCode(10);
  const C = (cp) => String.fromCodePoint(cp);
  const edge = " holds a vertical tab at the edge of a cell's text, which GitHub's gfm rendering shows as a replacement character (U+FFFD) and its markdown rendering drops, so GitHub does not show the cell as the text the kit reads - remove the vertical tab";
  for (const [id, line, row] of [
    ['K3', `| U-2${C(11)}${C(12)} | q | w | OPEN |  |`, 'U-2'],
    ['K3a', `| U-2${C(11)}${C(0xa0)} | q | w | OPEN |  |`, 'U-2'],
    ['K3b', `|${C(0xa0)}${C(11)}U-2 | q | w | OPEN |  |`, 'U-2'],
    ['K3c', `${C(0xa0)}${C(11)}then x`, 'then x'],
  ]) {
    const text = page([liveTable('OPEN'), line].join(LF));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, splits(table).map((p) => [p.line, p.detail]), tableHidden(text, HEADERS.unknowns)?.kind], [true, [[8, `row ${BT}${row}${BT}${edge}`]], 'split'], id);
  }
});

// The re-review of 287c45e (2026-11-14), C68-F1 (medium, a false pass in both modes; older than the range): a no-break
// space, a vertical tab or a form feed before the header's first |, which the kit's trim drops, is a column of its own on
// GitHub, which showed every row one column left of its names (WB8R, WB8V, WB8F; WB8E with no row; rendered in both modes
// on 2026-11-14), and the `cells` remedy - one more cell in the delimiter row - led there (WB8, CH2). So does each Unicode
// space JavaScript trims (WB8I, U+3000; WB8B, U+FEFF; WB8L, U+2028) and one past the header's last | (WB8T), and a
// vertical tab ending a column's name shows as a replacement character in gfm (HV1). The reader read the header by the
// kit's trim, and judged each. Now GitHub's count of the header decides: it is refused at the header, the character
// named; the `cells` words name it too, and their remedy removes it; and each remedy chain followed ends at the table the
// kit reads (WB8D, CH3, WB8R). A header past a byte-order mark on the file's first line is read, as GitHub skips the mark
// (BOM1, shown in both modes), and so is one with a vertical tab past its last | (GitHub skips it there).
test('a header GitHub reads with a column of its own at its edge, or a name it shows otherwise, is refused at the header', () => {
  const BT = '`';
  const LF = String.fromCharCode(10);
  const C = (cp) => String.fromCodePoint(cp);
  const NB = C(0xa0);
  const H = tableRow(HEADERS.unknowns);
  const D = '|---|---|---|---|---|';
  const D6 = '|---|---|---|---|---|---|';
  const R1 = uRow('U-1', 'OPEN');
  const head = `${BT}${H.slice(0, 40)}${BT}`;
  const judged = (text) => parseTable(text, HEADERS.unknowns).found && !splits(parseTable(text, HEADERS.unknowns)).length && !tableHidden(text, HEADERS.unknowns);
  const extra = " and the delimiter row's extra cell";
  const lead = (named) => `${head} starts with ${named} before its first |, which GitHub reads as a column of its own before the names the kit reads, so it shows a row that starts with | one column left of its names - remove the ${named.replace(/^(?:an?|the) /, '')}${extra}`;
  const vt = H.replace('ID', `ID${C(11)}`);
  // [id, lines, words]
  for (const [id, body, words] of [
    ['WB8R', [`${NB}${H}`, D6, R1], lead('a no-break space')],
    ['WB8V', [`${C(11)}${H}`, D6, R1], lead('a vertical tab')],
    ['WB8F', [`${C(12)}${H}`, D6, R1], lead('a form feed')],
    ['WB8E', [`${NB}${H}`, D6], lead('a no-break space')],
    ['WB8I', [`${C(0x3000)}${H}`, D6, R1], lead('the space U+3000')],
    ['WB8B', [`${C(0xfeff)}${H}`, D6, R1], lead('the space U+FEFF')],
    ['WB8L', [`${C(0x2028)}${H}`, D6, R1], lead('the space U+2028')],
    ['WB8T', [`${H}${NB}`, D6, R1], `${head} ends with a no-break space past its last |, which GitHub reads as a column of its own past the names the kit reads - remove the no-break space${extra}`],
    ['HV1', [vt, D, R1], `${BT}${vt.slice(0, 40)}${BT} holds a vertical tab at the edge of a column's name, which GitHub's gfm rendering shows as a replacement character (U+FFFD) and its markdown rendering drops, so GitHub does not show that name as the kit reads it - remove the vertical tab`],
  ]) {
    const text = page(body.join(LF));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, splits(table).map((p) => [p.line, p.detail])], [true, [[5, words]]], id);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line 5 is shown on GitHub with a header other than the one the kit reads - at line 5, ${words}. A row written now would be shown otherwise than the checks read it. Fix that line, then run again.`, id);
  }
  // Where GitHub makes no table of it, the `cells` words name the character, and their remedy removes it.
  const cells = (where) => `${head} heads no table on GitHub: its delimiter row has 5 cells and the header 6, as GitHub reads the no-break space ${where} as a cell of its own - remove the no-break space`;
  for (const [id, body, words] of [
    ['WB8', [`${NB}${H}`, D, R1], cells('before its first |')],
    ['CH2', [`${NB}${H}`, D, `${NB}${R1}`], cells('before its first |')],
    ['DL4', [`${H}${NB}`, D, R1], cells('past its last |')],
  ]) {
    const table = parseTable(page(body.join(LF)), HEADERS.unknowns);
    assert.deepEqual([table.found, splits(table).map((p) => [p.line, p.detail])], [false, [[5, words]]], id);
  }
  // CH3: the header's lead and the row's, both cells to GitHub, named at the header first, and at the row as the header's.
  const ch3 = parseTable(page([`${NB}${H}`, D6, `${NB}${R1}`].join(LF)), HEADERS.unknowns);
  assert.deepEqual(splits(ch3).map((p) => [p.line, p.detail]), [[5, lead('a no-break space')], [7, `row ${BT}U-1${BT} starts with a no-break space before its first |, which GitHub reads as a cell of its own, as it reads the header's - remove the no-break space, the no-break space before the header's first | and the delimiter row's extra cell`]]);
  // Each remedy chain the re-review followed, every step refused until the page is the table the kit reads.
  for (const [id, steps] of [
    ['WB8D', [[`${NB}${H}`, `${NB}${D}`, `${NB}${R1}`], [`${NB}${H}`, D, `${NB}${R1}`], [H, D, `${NB}${R1}`]]],
    ['CH3', [[`${NB}${H}`, D6, `${NB}${R1}`], [H, D, `${NB}${R1}`]]],
    ['WB8R', [[`${NB}${H}`, D6, R1], [H, D6, R1], [`${NB}${H}`, D, R1]]],
  ]) {
    for (const body of steps) assert.equal(judged(page(body.join(LF))), false, `${id}: ${body.join(' / ')}`);
    assert.equal(judged(page([H, D, R1].join(LF))), true, id);
  }
  for (const [id, text] of [
    ['BOM1', `${C(0xfeff)}${[H, D, R1, '', 'Sentinel zq7 after the table.'].join(LF)}${LF}`],
    ['a vertical tab past the last |', page([`${H}${C(11)}`, D, R1].join(LF))],
  ]) {
    assert.deepEqual([statuses(text), splits(parseTable(text, HEADERS.unknowns)), tableHidden(text, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null], id);
  }
});

// The re-review of 287c45e (2026-11-14), C68-F3 (low, a false pass in both modes; older than the range): the naming of a
// line a carriage return alone parts (C60-F6) keyed on the table its last part is a row of, so `then x`, an empty part,
// and `a` over `-:` and `b` - a table of its own - keyed the line to that table and left the page judged, while GitHub
// showed `then x` as a row of the table read (CW1; CW1L in a list item; rendered in both modes on 2026-11-14); and a line
// that holds a | past `<b>x</b>` was not named at all, while GitHub showed its OPEN row in the table (CRP). Now the
// line's first part decides (`firstRowOf`), and a line with a | is named too, with a remedy of its own. A later part's
// cells keep its own table: the `<select>` past the `</table>` of FS1 keeps its words.
test('a line a carriage return alone parts under a table is named by its first part, a | in it or not', () => {
  const BT = '`';
  const LF = String.fromCharCode(10);
  const CR = String.fromCharCode(13);
  const T = liveTable('OPEN');
  const words = (said, pipe) => `${BT}${said}${BT} holds ${pipe ? '' : 'no | and '}a carriage return alone, which GitHub reads as a line end, and no blank line ends the table above it, so GitHub shows it as one or more rows of the table, and no check reads them or the rows below it - ${pipe ? 'remove the carriage return, or ' : ''}put a blank line above it if it is prose`;
  // [id, lines, the line named, the line as named, whether it holds a |]
  for (const [id, body, line, said, pipe] of [
    ['CW1', [T, `then x${CR}${CR}a${CR}-:${CR}b`], 8, 'then x  a -: b', false],
    ['CW1L', ['- Item', '', padBy(2, T), `  then x${CR}${CR}a${CR}-:${CR}b`], 10, 'then x  a -: b', false],
    ['CRP', [T, `<b>x</b>${CR}U-02 | q | w | OPEN |`], 8, '<b>x</b> U-02 | q | w | OPEN |', true],
  ]) {
    const text = page(body.join(LF));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, splits(table).map((p) => [p.line, p.detail]), tableHidden(text, HEADERS.unknowns)?.kind], [true, [[line, words(said, pipe)]], 'split'], id);
  }
  const FS1 = page(['| P |', '|---|', `c1${CR}${CR}q${CR}-:${CR}x </table>`, 'y <select>', '', T].join(LF));
  assert.deepEqual([tableHidden(FS1, HEADERS.unknowns)?.kind, splits(parseTable(FS1, HEADERS.unknowns))[0]?.detail.includes(`a ${BT}<select>${BT} at line 8 stands in a cell past the ${BT}</table>${BT} at line 7, which ends its table there`)], ['doubt', true]);
});

// The re-review of 287c45e (2026-11-14), C68-F9 (low, outside the gate's rule; older than the range): a later header
// GitHub makes no table of - led by a no-break space (K11), or over a delimiter row of four cells (K11b) - ended the
// stray-row scan, so an OPEN row below it, which GitHub showed as text, was read by no check, and the page read as all
// closed (rendered in both modes on 2026-11-14). Now the scan runs past it, and names it with why. And a header GitHub
// shows with the names of the table but for a zero-width space before `ID` heads no table the kit reads, so a writer
// started a second table below it (K12): it is named, with the character, and the writers refuse.
test('a later header GitHub makes no table of is named with the rows below it, and one with a character GitHub shows as nothing is named', () => {
  const BT = '`';
  const LF = String.fromCharCode(10);
  const C = (cp) => String.fromCodePoint(cp);
  const H = tableRow(HEADERS.unknowns);
  const head = `${BT}${H.slice(0, 40)}${BT}`;
  const closed = [H, '|---|---|---|---|---|', uRow('U-1', 'CLOSED'), ''];
  for (const [id, later, words] of [
    ['K11', [`${C(0xa0)}${H}`, '|---|---|---|---|---|'], 'its delimiter row has 5 cells and the header 6, as GitHub reads the no-break space before its first | as a cell of its own, and no check reads the rows below it - remove the no-break space'],
    ['K11b', [H, '|---|---|---|---|'], 'its delimiter row has 4 cells and the header 5, and no check reads the rows below it - give the delimiter row one cell per column'],
  ]) {
    const text = page([...closed, ...later, uRow('U-2', 'OPEN')].join(LF));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => [p.line, p.detail]), tableHidden(text, HEADERS.unknowns)?.kind], [true, 5, [[9, `${head} heads no table on GitHub: ${words}`]], 'split'], id);
  }
  const zw = H.replace('ID', `${C(0x200b)}ID`);
  const K12 = page([zw, '|---|---|---|---|---|', uRow('U-1', 'OPEN')].join(LF));
  const read = parseTable(K12, HEADERS.unknowns);
  assert.deepEqual([read.found, splits(read).map((p) => [p.line, p.detail])], [false, [[5, `${BT}${zw.slice(0, 40)}${BT} heads a table GitHub shows with the names of this table, and no check reads it: its header holds U+200B, which GitHub shows as nothing - remove the U+200B`]]]);
  assert.equal(refusal(K12), 'refusing to write to research/DISCOVERY.md: the table at line 5 is shown on GitHub with the names of this table, but its header holds U+200B, which GitHub shows as nothing, so no check reads it, and a new table would stand beside it and number its own rows from the first id again. Remove the U+200B, then run again.');
});

// The reader gate's batch 5 (ADR-0203, amended 2026-11-13): GitHub ends a line at a carriage return alone, and the kit
// does not, so `<div x="">`, two carriage returns and the live table's header, in a `<SCRIPT` block straight under an
// archived table and closed past the live table and the sentinel, was no later table to the reader: it judged the archived
// table while GitHub showed the live one as text (g3-b5-1244 and 1926, and pages rendered in both modes on 2026-11-13, a
// block closed and one never closed). A header GitHub reads past a carriage return alone in a line of such a block is a
// later table now, named at the line GitHub counts it at too; on a line of its own it is named as before.
test('a later table whose header GitHub reads past a carriage return alone, in a block that hides it, puts the page in doubt', () => {
  const BT = '`';
  const LF = String.fromCharCode(10);
  const CR = String.fromCharCode(13);
  const [HEAD, DELIM] = U_TABLE.split(LF);
  const ARCH = [U_TABLE, uRow('U-0', 'CLOSED')];
  const head = `${BT}| ID | Unknown | Why it blocks the build${BT}`;
  const said = ' heads a table after the table at line 5 that the checks read, and GitHub does not show it as a table: ';
  const holds = 'it stands inside an HTML block that starts at line 8, which holds the text at line 13 as well, and GitHub shows nothing the block holds as Markdown, so the block may hold the table the file means and the text written with it, so no check can tell which of the two the file means - leave nothing but the table in the block if it is a copy kept for the record, or take the table out of the block if it is the one the file means';
  const open = 'an HTML block that starts at line 8 is never closed, and the rest of the file is in it on GitHub, so no check can tell which of the two the file means - close it where it should end';
  const onGitHub = ' (line 10 as GitHub counts lines, a carriage return alone ending one)';
  for (const [id, body, words] of [
    ['closed past other text', [...ARCH, '<SCRIPT', `<div x="">${CR}${HEAD}`, DELIM, uRow('U-1', 'OPEN'), '', 'More text.', '', '</script>', '', 'After.'], holds],
    ['never closed', [...ARCH, '<SCRIPT', `<div x="">${CR}${HEAD}`, DELIM, uRow('U-1', 'OPEN'), '', 'More text.'], open],
  ]) {
    const text = page(body.join(LF));
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['later', 9], id);
    assert.equal(splits(parseTable(text, HEADERS.unknowns))[0].detail, `${head}${onGitHub}${said}${words}`, id);
  }
  const lf = page([...ARCH, '<SCRIPT', '<div x="">', HEAD, DELIM, uRow('U-1', 'OPEN'), '', 'More text.', '</script>'].join(LF));
  assert.deepEqual([tableHidden(lf, HEADERS.unknowns)?.kind, tableHidden(lf, HEADERS.unknowns)?.line], ['later', 10]);
  assert.ok(splits(parseTable(lf, HEADERS.unknowns))[0].detail.startsWith(`${head}${said}`), splits(parseTable(lf, HEADERS.unknowns))[0].detail);
});

// The re-review of 04f91ef, C37c-F2: a carriage return alone ends a line on GitHub, so a text can stand on
// the line of an HTML block or a fence, after it or before it. The inline scan took what hides a text from
// its line's `at`, which named that block, so the text was read neither as the tag or the comment the
// block left open hides it (CR1 to CR3) nor as shown (CR4, CR5), and the `<title>` in its raw HTML hid the
// tables after it where the kit judged them and the writers wrote into them. And the comment's closer was
// looked for only on a line whose `at` named the comment: a `-->` in such a text, which closes the comment
// on GitHub, left the next block unread from text, and the `<title/x>` there hid the table (CR6). Now a
// text is read under what hid it where the block pass read it, and the closer is looked for in every text
// the comment hides (each body rendered by GitHub, modes gfm and markdown, 2026-11-09, with a sentence
// after the table: CR6 hides the table in gfm alone, the other doubted bodies in both, and CR7 shows it in
// both).
test('a text a carriage return alone puts on the line of an HTML block or a fence is read under what hides it there, and the tables after its raw HTML are doubt', () => {
  const T = liveTable('OPEN');
  const CR = String.fromCharCode(13);
  const PHP = 'Use <?php if ($a > 1) echo "<title>"; ?> here.';
  const raw = (at) => `the raw HTML at line ${at} holds a \`<title>\` start tag that GitHub writes as it stands, and the browser reads what GitHub writes after it as that element's text`;
  const INLINE = (at) => `write the raw HTML that starts at line ${at} in a code span, or escape each \`<\` in it`;
  // [id, lines, the header in doubt, which the checks read, why, remedy]
  const doubted = [
    ['CR1', [`<div x${CR}${CR}${PHP}`, '', '<div x="">', '', T], 9, raw(5), INLINE(5)],
    ['CR2', [`<?x > <!-- ?>${CR}Text <!-- a --> <?php if ($a > 1) echo "<title>"; ?> more.`, '', '<div>', '-->', '</div>', '', T], 11, raw(5), INLINE(5)],
    ['CR3', ['<div x', '', FENCE, 'code', `${FENCE}${CR}${PHP}`, '', '<div x="">', '', T], 13, raw(9), INLINE(9)],
    ['CR4', [`<div>${CR}${CR}${PHP}`, '', T], 7, raw(5), INLINE(5)],
    ['CR5', [`${PHP}${CR}<div>`, '', T], 7, raw(5), INLINE(5)],
    ['CR6', [`<?x > <!-- ?>${CR}Text <?x > --> ?> more.`, '', '<div>', '<title/x> -->', '</div>', '', T], 11,
      'an HTML comment that starts at line 5 is left open where its HTML block ends, and GitHub may close it before the HTML block at line 7, which the browser would then read otherwise',
      'close the comment inside its block'],
  ];
  for (const [id, body, line, why, remedy] of doubted) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, line, [line]], id);
    assert.ok(splits(table)[0].detail.endsWith(` cannot be judged: ${why}, so no check can tell whether GitHub shows it - ${remedy}`), `${id}: ${splits(table)[0].detail}`);
    assert.deepEqual([tableHidden(text, HEADERS.unknowns)?.kind, tableHidden(text, HEADERS.unknowns)?.line], ['doubt', line], id);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line ${line} cannot be judged: ${why}, so no check can tell whether GitHub shows it. A row written now could go to a table GitHub hides. ${remedy[0].toUpperCase()}${remedy.slice(1)}, then run again.`, id);
  }
  // Raw HTML that leaves nothing open after the carriage return: both modes show the table, judged (CR7).
  const shown = page([`<div x${CR}${CR}Use <b>bold</b> here.`, '', '<div x="">', '', T].join('\n'));
  const table = parseTable(shown, HEADERS.unknowns);
  assert.deepEqual([table.found, table.line, statuses(shown), splits(table), tableHidden(shown, HEADERS.unknowns)], [true, 9, [['U-1', 'OPEN']], [], null], 'CR7');
  // With no table, a table written at the end of the file could be hidden as well.
  const end = page([`<div x${CR}${CR}${PHP}`, '', '<div x="">'].join('\n'));
  assert.deepEqual([parseTable(end, HEADERS.unknowns).found, tableHidden(end, HEADERS.unknowns)?.kind, tableHidden(end, HEADERS.unknowns)?.line], [false, 'doubt', 5]);
  assert.equal(refusal(end), `refusing to write to research/DISCOVERY.md: the end of the file cannot be judged: ${raw(5)}, so no check can tell whether GitHub shows a table written there. Write the raw HTML that starts at line 5 in a code span, or escape each \`<\` in it, then run again.`);
});

// The re-review of 4de067e (2026-11-09), C37d-F2, medium, a false pass: a text a carriage return alone puts on the line
// of a footnote definition was still read under that line's records, not its own: the definition's place among the
// footnotes, or, for one nothing refers to, the definition GitHub drops. So a body's text there was skipped (CRF1, a
// paragraph before a definition nothing refers to; CRH, a heading after one; CRC, a cell before one; CRF3, a paragraph
// a tag hides, before one something refers to) or read as the footnote's (CRF2), and the `<title>` in its raw HTML hid
// the tables after it where the kit judged them and the writers wrote into them. A text is now read as the block pass
// found it: in the body, in the footnote that holds it, or, in one GitHub drops, not at all (UF1, judged: C37d-F5,
// where no test held that). Each body rendered by GitHub, modes gfm and markdown, 2026-11-09, with a sentence after
// the table: CRH and CRC hide the table in gfm alone, the other doubted bodies in both, and UF1 shows it in both.
test("a text that shares its line with a footnote definition, a carriage return alone between them, is read as its own owner's", () => {
  const T = liveTable('OPEN');
  const CR = String.fromCharCode(13);
  const PHP = 'Use <?php if ($a > 1) echo "<title>"; ?> here.';
  const raw = (at) => `the raw HTML at line ${at} holds a \`<title>\` start tag that GitHub writes as it stands, and the browser reads what GitHub writes after it as that element's text`;
  // [id, lines, the header in doubt, which the checks read, the line of the raw HTML]
  for (const [id, body, line, at] of [
    ['CRF1', [`${PHP}${CR}[^x]: note`, '', T], 7, 5],
    ['CRF2', ['See [^x].', '', `${PHP}${CR}[^x]: note`, '', T], 9, 7],
    ['CRF3', ['See [^x].', '', `<div x${CR}${CR}${PHP}${CR}[^x]: note`, '', '<div x="">', '', T], 11, 7],
    ['CRH', [`[^x]: note${CR}# ${PHP}`, '', T], 7, 5],
    ['CRC', ['| A | B |', '|---|---|', `| x <?x > <title> ?> y | z |${CR}[^q]: n`, '', T], 9, 7],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, line, [line]], id);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line ${line} cannot be judged: ${raw(at)}, so no check can tell whether GitHub shows it. A row written now could go to a table GitHub hides. Write the raw HTML that starts at line ${at} in a code span, or escape each \`<\` in it, then run again.`, id);
  }
  const dropped = page(['[^old]: Note <?x > <!-- ?> end.', '', T].join('\n'));
  const table = parseTable(dropped, HEADERS.unknowns);
  assert.deepEqual([table.found, table.line, statuses(dropped), splits(table), tableHidden(dropped, HEADERS.unknowns)], [true, 7, [['U-1', 'OPEN']], [], null], 'UF1');
});

// The re-review of 04f91ef, C37c-F3: where a block leaves markdown mode in a tag, a quoted value or a
// comment, or the browser out of text where markdown mode is back in it, the remedy was "write the `<` at
// line N that opens it as `&lt;`", which names a line, not which `<`: A5's line holds three, and escaping
// the first or the third left the table hidden in markdown mode, the third with the same words again. It
// now names the markup whose `<` left text, and which of its spelling where the line holds more than one
// (E2W). Each block remedy followed, and that of the tight list item above (TL2), gets both modes to show
// the table and the checks to judge it (each body rendered by GitHub, modes gfm and markdown, 2026-11-09,
// with a sentence after the table: A5, B2, B4 and B5 hide it in markdown mode, TL2 in both, and E3P and
// E2W, A4's class, show it in both, which no check follows; each body followed shows it in both).
// The re-review of 4de067e (2026-11-09), C37d-F4: which of its spelling the markup is was counted in the part of the
// line a carriage return alone ends, not in the line the remedy names: OC1's line holds two `<br`, and the remedy
// named `<br` with no ordinal, so followed on the first it left the table hidden in markdown mode with the same words
// again. It is counted over the whole line now (OC1, hidden in markdown mode; OC1 followed, shown in both).
test('the block remedies name the markup whose `<` to escape, and followed, get the table judged', () => {
  const T = liveTable('OPEN');
  const Q = "'";
  const CR = String.fromCharCode(13);
  const ESC = (markup, at, which = '') => `write ${which}\`${markup}\` at line ${at} as \`&lt;${markup.slice(1)}\``;
  const plain = ['', 'Plain words.', ''];
  // [id, lines, the header in doubt, which the checks read, remedy, the lines with the remedy followed]
  for (const [id, body, line, remedy, followed] of [
    ['A5', ['<?= <br x="?>" <!--', ...plain, '<?= <title/x> --> ?>', '', T], 11, ESC('<br', 5), ['<?= &lt;br x="?>" <!--', ...plain, '<?= <title/x> --> ?>', '', T]],
    ['B2', ['<?= <b x="', '?>', '', T], 8, ESC('<b', 5), ['<?= &lt;b x="', '?>', '', T]],
    ['B4', ['<!DOCTYPE x SYSTEM "a>b', '', T], 7, ESC('<!DOCTYPE', 5), ['&lt;!DOCTYPE x SYSTEM "a>b', '', T]],
    ['B5', ['<div>', '</a b="> <!-- " >', '</div>', '', T], 9, ESC('<!--', 6), ['<div>', '</a b="> &lt;!-- " >', '</div>', '', T]],
    ['E3P', ['<div>', '</a b=">', ...plain, '<div x="">', '', T], 12, ESC('</a', 6), ['<div>', '&lt;/a b=">', ...plain, '<div x="">', '', T]],
    ['E2W', ['<!-- x --> <?= <br x="?> <!-- " >', ...plain, '<div>', '-->', '</div>', '', T], 13, ESC('<!--', 5, 'the second '),
      ['<!-- x --> <?= <br x="?> &lt;!-- " >', ...plain, '<div>', '-->', '</div>', '', T]],
    ['TL2', ['- <?x ?> <div x', `  a=${Q}b c`, '', '<div x="">', '', T], 10, 'close the tag inside its block', ['- <?x ?> <div x>', `  a=${Q}b c`, '', '<div x="">', '', T]],
    ['OC1', [`<?= <br>${CR}<?= <br x="?>" <!--`, ...plain, '<?= <title/x> --> ?>', '', T], 11, ESC('<br', 5, 'the second '),
      [`<?= <br>${CR}<?= &lt;br x="?>" <!--`, ...plain, '<?= <title/x> --> ?>', '', T]],
  ]) {
    const text = page(body.join('\n'));
    const table = parseTable(text, HEADERS.unknowns);
    assert.deepEqual([table.found, table.line, splits(table).map((p) => p.line)], [true, line, [line]], id);
    assert.ok(splits(table)[0].detail.endsWith(` - ${remedy}`), `${id}: ${splits(table)[0].detail}`);
    assert.ok(refusal(text).endsWith(`. ${remedy[0].toUpperCase()}${remedy.slice(1)}, then run again.`), id);
    const fixed = page(followed.join('\n'));
    const read = parseTable(fixed, HEADERS.unknowns);
    assert.deepEqual([read.found, read.line, statuses(fixed), splits(read)], [true, line, [['U-1', 'OPEN']], []], `${id}F`);
    assert.equal(tableHidden(fixed, HEADERS.unknowns), null, `${id}F`);
  }
});

// The re-review of H: each text in doubt marked its owner's lines from its own line to the file's
// end, so many such texts took time in the square of the file - 5 s for 260 KB (finding B).
// Its 2 s bound read 2.4 s for the footnote definitions on linear code, on two loaded cores, found
// while fixing the re-review of 934a194: timed against itself now (equalWork, FP-042's flake class).
test('the reader takes linear time on many texts whose raw HTML leaves something open', () => {
  const T = liveTable('OPEN');
  const n = 20_000;
  const cases = [
    // A comment left open in each of 40,000 paragraphs, above the table: the table is in doubt.
    ['40,000 paragraphs', (k) => `${Array.from({ length: k }, () => 'x <?><!--?>').join('\n\n')}\n\n${T}`, 2 * n, 4 * n + 5, [4 * n + 5]],
    // One in each of 40,000 footnote definitions, below it: the table is read, and the footnotes past it are in doubt
    // from the first, whose comment GitHub shows them after (the reader gate's batch 3; ADR-0203, amended 2026-11-10).
    // Not 20,000, where the 2 s bound stood: the marking before the fix is linear up to about 10,000 here, so at
    // 20,000 it read under 4x against itself and passed, where at 40,000 it reads about 15x.
    ['40,000 footnote definitions', (k) => `${T}\n\n${Array.from({ length: k }, (_, i) => `p [^f${i}]`).join('\n\n')}\n\n${Array.from({ length: k }, (_, i) => `[^f${i}]: x <?><!--?>`).join('\n\n')}`, 2 * n, 5, [4 * n + 9]],
  ];
  for (const [name, body, size, line, doubt] of cases) {
    const { superlinear, result: table } = equalWork(body, (text) => parseTable(page(text), HEADERS.unknowns), { size });
    assert.deepEqual([table.found, table.line, table.rows.map((r) => r.ID), splits(table).map((p) => p.line)], [true, line, ['U-1'], doubt], name);
    assert.equal(superlinear, null, `${name}: ${superlinear} - the reader is not linear`);
  }
});

// The re-review of c8ff62d (2026-11-10), C37e-F2, low, a cost regression of c8ff62d: the opener a refusal names was
// counted over the whole physical line at every block end in a list item that leaves the browser in a bogus comment,
// and for every footnote definition that leaves the two readings apart, so one line of many such blocks parted by a
// carriage return alone took time in its square - about 2.3 s for 4,000 list items, where the parent of c8ff62d took
// 0.12 s. It is counted where the words are made, once per refusal. Timed against itself (equalWork), not against a
// wall clock: at these sizes the code before reads about 6x to 7x against itself, this reader under 1x.
test('the reader takes linear time on one line of many blocks a carriage return alone parts', () => {
  const T = liveTable('OPEN');
  const CR = String.fromCharCode(13);
  const cases = [
    // A list item whose HTML block leaves a bogus comment open, 6,000 times on one line below the table: the table is
    // read, and the end of the file the last one leaves open refused (the lead's decision 10; ADR-0203, amended
    // 2026-11-10).
    ['6,000 list items', (k) => Array.from({ length: k }, () => '- <?x ?> <!x').join(CR), 6_000, [9]],
    // A footnote definition whose HTML block leaves the two readings apart, 4,000 times on that line: nothing refers to
    // them, and the first GitHub drops is named (the reader gate's batch 3; ADR-0203, amended 2026-11-10).
    ['4,000 footnote definitions', (k) => Array.from({ length: k }, (_, i) => `[^f${i}]: <?= <br x="?>" <!--`).join(CR), 4_000, [9]],
  ];
  for (const [name, below, size, split] of cases) {
    const { superlinear, result: table } = equalWork(below, (text) => parseTable(page(`${T}\n\n${text}`), HEADERS.unknowns), { size });
    assert.deepEqual([table.found, table.line, table.rows.map((r) => r.ID), splits(table).map((p) => p.line)], [true, 5, ['U-1'], split], name);
    assert.equal(superlinear, null, `${name}: ${superlinear} - the reader is not linear`);
  }
});

// The re-review of 4b51608 (2026-11-13), C60-F4 (low, cost): a closed comment of many tables with no blank line between
// them read each header's rows to the comment's end (`holdsMore`), about 11 s for 8,000 headers where the parent took
// 0.3 s; and an HTML block of many elements searched and copied the elements it held open at each end tag and `<svg>`,
// which failing closed on class 1 removed (C60-F2). The commit said linear. Timed against itself (equalWork), not
// against a wall clock: the code before reads these about 8x against itself.
test('the reader takes linear time on many tables in one closed block, and on many elements in one HTML block', () => {
  const T = liveTable('OPEN');
  const cases = [
    // 4,000 headers in one closed comment, no blank line between: the second is a later table the comment may hold.
    ['4,000 headers in a comment', (k) => `${T}\n\n<!--\n${Array.from({ length: k }, () => '| ID |\n|---|').join('\n')}\n-->\n\nAfter.`, 4_000, 5, [12]],
    // 4,000 elements open in one block, and 4,000 svgs closed in it, or 8,000 end tags of an element not open.
    ['4,000 svgs in a block', (k) => `<div>${'<b>'.repeat(k)}${'<svg></svg>'.repeat(k)}\n\n${T}`, 4_000, 7, []],
    ['8,000 end tags in a block', (k) => `<div>${'<b>'.repeat(k)}${'</i>'.repeat(k)}\n\n${T}`, 8_000, 7, []],
  ];
  for (const [name, body, size, line, split] of cases) {
    const { superlinear, result: table } = equalWork(body, (text) => parseTable(page(text), HEADERS.unknowns), { size });
    assert.deepEqual([table.found, table.line, table.rows.map((r) => r.ID), splits(table).map((p) => p.line)], [true, line, ['U-1'], split], name);
    assert.equal(superlinear, null, `${name}: ${superlinear} - the reader is not linear`);
  }
});

// F-6: upsertRow of a new key read and judged the file, then appendRow read and judged it again.
test('upsertRow of a new key reads the file once', () => {
  const dir = makeProject();
  const file = resolve(dir, PATHS.sources);
  writeText(file, `# Sources\n\n${tableRow(HEADERS.sources)}\n|${HEADERS.sources.map(() => '---').join('|')}|\n${tableRow(['https://a.invalid/', 'P', 'T', '2026-11-07', 'U-1'])}\n`);
  const real = fs.readFileSync;
  let reads = 0;
  fs.readFileSync = function (p, ...rest) { if (String(p).endsWith('SOURCES.md')) reads += 1; return real.call(this, p, ...rest); };
  try { upsertRow(dir, PATHS.sources, HEADERS.sources, ['https://b.invalid/', 'P', 'T', '2026-11-08', 'U-1']); } finally { fs.readFileSync = real; }
  assert.equal(reads, 1);
  assert.ok(readText(file).includes('https://b.invalid/'));
});

// A `.source.html` under raw/ that no ledger entry names is a planted file, not a source.
test('a source sibling no ledger entry names is a corpus problem', () => {
  const dir = makePassingProject();
  writeText(resolve(dir, `${PATHS.raw}/2026-10-03-planted.source.html`), '<html>planted</html>');
  const problems = readCorpus(dir).problems.filter((p) => p.kind === 'source-unnamed');
  assert.equal(problems.length, 1, JSON.stringify(readCorpus(dir).problems));
  assert.match(problems[0].detail, /planted\.source\.html/);
});

// The phase-2 review of the remote route, round 3, 2026-11-13, reading round 2's preflight verdicts: a source sibling one
// key from a source the ledger names was taken for it whatever else lay beside it, so a planted `.source.html` next to the
// named source, one default-ignorable code point (round 2's key), a compatibility form (round 3's) or a letter case (a
// filesystem that keeps case apart) from it, was named by nothing - and under `preflight --strict`, which fails every
// warning, a project whose only finding it was went from FAIL to PASS. ADR-0248 exempts "a source sibling so named": the
// file an entry names, on disk only in another spelling, which verifyLedger names raw-spelling. Only that one is exempt
// now; any other is a source no fetch names, as before the key folded it (ADR-0215, amended 2026-11-13, round 3).
test('a source sibling beside the source the ledger names, one key from it, is a source no fetch names (the phase-2 review of the remote route, round 3, 2026-11-13)', () => {
  const cp = (...points) => String.fromCodePoint(...points);
  const NL = String.fromCharCode(10);
  const dir = makeProject();
  const body = 'The free plan allows 10 requests per minute. '.repeat(40);
  const scrape = (u) => ({ ok: true, url: u, title: 'Limits', markdown: `# Limits${NL}${NL}${body}`, source: `<html><body><p>${body}</p></body></html>`,
    statusCode: 200, transport: 'stub-transport', completeness: 'full', omitted: '', cmd: `stub scrape ${u}` });
  const outcome = collectOne(dir, 'https://x.invalid/limits', { runScrape: scrape, corpus: readCorpus(dir), transportName: 'stub-transport' });
  assert.equal(outcome.status, 'collected', outcome.reason);
  const sibling = outcome.entry.file.replace(/[.]md$/, '.source.html');
  assert.equal(readCorpus(dir).ledger.entries.at(-1).source, sibling, 'the fixture: the ledger names the source');
  const unnamed = () => readCorpus(dir).problems.filter((p) => p.kind === 'source-unnamed').map((p) => p.file).sort();
  assert.deepEqual(unnamed(), [], 'the source the ledger names is no problem');

  // Planted beside it: one zero-width space, and one fullwidth hyphen-minus, from its name.
  const stem = sibling.slice(0, -'.source.html'.length);
  const dash = stem.lastIndexOf('-');
  const planted = [`${stem}${cp(0x200b)}.source.html`, `${stem.slice(0, dash)}${cp(0xff0d)}${stem.slice(dash + 1)}.source.html`].sort();
  for (const name of planted) writeText(resolve(dir, name), '<html>planted</html>');
  assert.deepEqual(unnamed(), planted, 'each planted sibling is a source no fetch names');
  const strict = runPreflight(dir, { strict: true }).failures.filter((f) => f.check === 'corpus-shape' && f.rule === 'source-unnamed');
  for (const name of planted) assert.ok(strict.some((f) => f.detail.includes(name)), `--strict fails the gate on ${name}`);

  // The file the ledger names, on disk only in another spelling, is the chain's raw-spelling, not a source no fetch names.
  for (const name of planted) fs.rmSync(resolve(dir, name));
  fs.renameSync(resolve(dir, sibling), resolve(dir, planted[0]));
  assert.deepEqual(unnamed(), [], 'the source on disk only in another spelling is named by the chain, which says to rename it');
  assert.ok(verifyLedger(dir).problems.some((p) => p.rule === 'raw-spelling' && p.onDisk === planted[0]), JSON.stringify(verifyLedger(dir).problems));
});

test('a plan that will not parse is reported, never absorbed', () => {
  const dir = makePassingProject();
  writeText(resolve(dir, PATHS.plan), '{ not json');
  const corpus = readCorpus(dir);
  assert.equal(corpus.plan, null);
  assert.ok(corpus.problems.some((p) => p.kind === 'plan-unparsed'));
});

// Independent audit 2026-11-04, its harness case S03 and open question 9: a plan.json holding an array
// parsed, recorded no problem and passed the gate, while a truncated one failed - and research.mjs
// refuses it ("the plan must be a JSON object"). A plan that parses to no object is `plan-unparsed`,
// naming what it holds, and blocks as a plan that does not parse does (ADR-0233).
test('a plan that parses to no object is reported as a plan that will not parse is, and blocks', () => {
  for (const [text, held] of [['[]', 'a JSON array'], ['"a topic"', 'a JSON string'], ['42', 'a JSON number'], ['true', 'a JSON boolean'], ['null', 'JSON null']]) {
    const dir = makePassingProject();
    writeText(resolve(dir, PATHS.plan), `${text}\n`);
    const problems = readCorpus(dir).problems.filter((p) => p.kind === 'plan-unparsed');
    assert.equal(problems.length, 1, `${text}: ${JSON.stringify(problems)}`);
    assert.ok(problems[0].detail.startsWith(`holds ${held}, not an object - `), problems[0].detail);
    const verdict = runPreflight(dir);
    assert.deepEqual(verdict.failures.map((f) => `${f.check}/${f.rule}`), ['corpus-shape/plan-unparsed'], `${text}: the gate passed it`);
    assert.ok(verdict.failures[0].detail.startsWith(`${PATHS.plan} holds ${held}, not an object`), verdict.failures[0].detail);
  }
});

// Found while fixing a residual of #442 (2026-11-09): `alignToHeader` refused a header column the
// writer does not write, but dropped with no word a column the header lacks - an evidence table
// without `Raw` took a row with no capture link, a source list without `Used for` a row without what
// it was for, a contract without `Why it blocks the build` a request's unknown without it. Such a
// header is refused too, as UNSUPPORTED_HEADER, and the file is left as it was (ADR-0233).
test('a header that lacks a column the writer writes is refused, and no row is written without it', () => {
  assert.throws(() => corpusLib.alignToHeader(['A', 'B', 'C'], ['1', '2', '3'], ['C', 'A']), (err) => err.code === 'UNSUPPORTED_HEADER'
    && err.message === 'refusing to write: the table\'s header lacks "B", which the writer writes (the expected set is A, B, C). '
      + 'Restore the column or migrate the table; a row written here would lose its "B" cell silently.');
  // Beside a column it does not know, the refusal still opens with that one, as the run refusals print it.
  assert.throws(() => corpusLib.alignToHeader(['A', 'B'], ['1', '2'], ['A', 'X']), (err) => err.code === 'UNSUPPORTED_HEADER'
    && err.message.startsWith('refusing to write: the table\'s header holds "X", which is not in the expected set (A, B), and lacks "B", which the writer writes. '));
  // The table in `text` holding `name`, without that column: its header, delimiter row and rows each lose the cell.
  const withoutColumn = (text, name) => {
    const lines = text.split('\n');
    const at = lines.findIndex((line) => line.includes(`| ${name} |`));
    const col = lines[at].split('|').map((cell) => cell.trim()).indexOf(name);
    for (let i = at; i < lines.length && lines[i].trim().startsWith('|'); i += 1) {
      const cells = lines[i].split('|');
      cells.splice(col, 1);
      lines[i] = cells.join('|');
    }
    return lines.join('\n');
  };
  for (const [rel, header, name, write] of [
    [PATHS.evidence, HEADERS.evidence, 'Raw', (dir) => appendRow(dir, PATHS.evidence, HEADERS.evidence, ['E-02', '2026-11-09', 'P', 'https://x.invalid/b', 'a claim', 'research/raw/b.md'])],
    [PATHS.sources, HEADERS.sources, 'Used for', (dir) => upsertRow(dir, PATHS.sources, HEADERS.sources, ['https://x.invalid/b', 'P', 'B', '2026-11-09', 'U-1'])],
    // The fixture's own row, replaced: the upsert's other path.
    [PATHS.sources, HEADERS.sources, 'Title', (dir) => upsertRow(dir, PATHS.sources, HEADERS.sources, ['https://example.invalid/docs/limits', 'P', 'Limits again', '2026-11-09', 'U-1'])],
    [PATHS.discovery, HEADERS.unknowns, 'Why it blocks the build', (dir) => appendRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-2', 'What else?', 'It decides the design', 'OPEN', ''])],
  ]) {
    const dir = makePassingProject();
    const file = resolve(dir, rel);
    writeText(file, withoutColumn(readText(file), name));
    const before = readText(file);
    const table = parseTable(before, header);
    assert.ok(table.found && !table.header.includes(name), `${rel}: the table without ${name} is not read, so this proves nothing`);
    assert.throws(() => write(dir), (err) => err.code === 'UNSUPPORTED_HEADER'
      && err.message.startsWith(`refusing to write: the table's header lacks "${name}", which the writer writes`), `${rel} without ${name}`);
    assert.equal(readText(file), before, `${rel}: a row was written without its ${name} cell`);
  }
});

// Found 2026-09-27: a research/kit.json that did not parse raised nothing. The gate read it as
// absent and fell back to the default code paths, so the paths the operator declared stopped
// being guarded, silently.
test('a kit.json that will not parse is reported, and blocks like a broken plan', async () => {
  const dir = makePassingProject();
  writeText(resolve(dir, PATHS.kit), '{ "architecture": { "codePaths": ["engine"] }, }');
  assert.ok(readCorpus(dir).problems.some((p) => p.kind === 'kit-unparsed'), 'no problem recorded');
  const { runPreflight } = await import('../lib/preflight.mjs');
  const verdict = runPreflight(dir);
  assert.equal(verdict.pass, false, 'preflight passed with the gate configuration unreadable');
  assert.ok(verdict.failures.some((f) => f.rule === 'kit-unparsed'), JSON.stringify(verdict.failures.map((f) => f.rule)));
});

// Found 2026-09-27: a plan or kit.json saved by Windows Notepad starts with a byte-order mark,
// and was reported as not parsing - with the mark, invisible, quoted as the bad token.
test('a plan and a kit.json saved with a byte-order mark parse', () => {
  const dir = makePassingProject();
  writeText(resolve(dir, PATHS.plan), `\uFEFF${JSON.stringify({ topic: 'bom', queries: [{ q: 'a query' }] })}`);
  writeText(resolve(dir, PATHS.kit), `\uFEFF${JSON.stringify({ architecture: { codePaths: ['engine'] } })}`);
  const corpus = readCorpus(dir);
  assert.deepEqual(corpus.problems.filter((p) => /unparsed/.test(p.kind)), []);
  assert.equal(corpus.plan?.topic, 'bom');
});

test('sectionOf reads one heading\'s body and stops at the next heading of its level', () => {
  const text = '# Title\n\n## Build intent\n\nthe intent\n\n### deeper\n\nstill inside\n\n## Unknowns\n\nnot this\n';
  assert.match(sectionOf(text, 'Build intent'), /the intent/);
  assert.match(sectionOf(text, 'Build intent'), /still inside/);
  assert.doesNotMatch(sectionOf(text, 'Build intent'), /not this/);
});

// Fable's review, 2026-12-24, F-102: a Build intent inside a comment, which GitHub shows nobody, satisfied the gate.
test('sectionOf reads a section as GitHub shows it: hidden, it is empty, and a heading in a code block ends none', () => {
  const read = (text) => sectionOf(text, 'Build intent');
  for (const [shape, text] of [
    ['in a comment', '<!--\n## Build intent\n\nthe intent\n-->\n\nshown\n'],
    ['its text in a comment', '## Build intent\n\n<!-- the intent -->\n\n## Unknowns\n'],
    ['its text in a link definition', '## Build intent\n\n[//]: # (the intent)\n\n## Unknowns\n'],
    ['its text in a footnote nothing refers to', '## Build intent\n\n[^1]: the intent\n\n## Unknowns\n'],
    ['its heading in a code block', `${FENCE}\n## Build intent\n\nthe intent\n${FENCE}\n`],
    ['its heading in an HTML block', '<details>\n## Build intent\nthe intent\n</details>\n'],
  ]) {
    assert.equal(read(text), '', shape);
    assert.notEqual(sectionOf(text, 'Build intent', { shown: false }), '', shape);
  }
  assert.equal(read(`## Build intent\n\n${FENCE}sh\n# not a heading\n${FENCE}\n\nthe intent\n\n## Unknowns\n`), `${FENCE}sh\n# not a heading\n${FENCE}\n\nthe intent`);
  for (const shown of ['<!-- a prompt -->\n\nthe intent', '<!-- a prompt --> the intent', 'the intent <!-- a note -->']) assert.equal(read(`## Build intent\n\n${shown}\n`), shown);
  assert.equal(read('<details>\n\n## Build intent\n\nthe intent\n\n</details>\n'), 'the intent\n\n</details>');
  // Between two thematic breaks, the first on the file's first line: what GitHub shows of it is not on record.
  assert.equal(read('---\n\n## Build intent\n\nthe intent\n\n---\n'), 'the intent\n\n---');
});

test('citedIds finds every id in a free-text cell', () => {
  assert.deepEqual(citedIds('E-01: proven, see also U-2 and D-9'), ['E-01', 'U-2', 'D-9']);
});

// Independent audit 2026-11-04, FP-037 (B-7): `e-19`, or `E-22` written with an en dash, is no
// citation, and nothing said what it was. `nearMissIds` reads such words - letters in any case, any
// dash Unicode has, digits - each with the ID it reads as; `citedIds` still reads none (ADR-0244).
test('nearMissIds reads the words written like an ID that citedIds does not read, and citedIds still does not', () => {
  const [en, nb, em] = [0x2013, 0x2011, 0x2014].map((code) => String.fromCharCode(code));
  const cell = `e-19, E${en}22 and U${nb}1 (E${em}3); E-04 is a citation; E-6a is no word of its own`;
  assert.equal(typeof corpusLib.nearMissIds, 'function', 'lib/corpus.mjs exports no nearMissIds');
  assert.deepEqual(corpusLib.nearMissIds(cell), [
    { text: 'e-19', id: 'E-19' }, { text: `E${en}22`, id: 'E-22' }, { text: `U${nb}1`, id: 'U-1' }, { text: `E${em}3`, id: 'E-3' },
  ]);
  assert.deepEqual(citedIds(cell), ['E-04']);
  assert.deepEqual(corpusLib.nearMissIds('E-01, U-2 and D-9'), []);
});

test('appendRow creates the table when it is absent, and appends to it when it is not', () => {
  const dir = makeProject();
  appendRow(dir, PATHS.evidence, HEADERS.evidence, ['E-01', '2026-01-01', 'P', 'https://x.invalid', 'a claim', 'research/raw/a.md']);
  appendRow(dir, PATHS.evidence, HEADERS.evidence, ['E-02', '2026-01-02', 'P', 'https://y.invalid', 'another', 'research/raw/b.md']);
  const rows = parseTable(readText(resolve(dir, PATHS.evidence)), HEADERS.evidence).rows;
  assert.deepEqual(rows.map((r) => r.ID), ['E-01', 'E-02']);
});

test('upsertRow replaces by first cell rather than growing a duplicate', () => {
  const dir = makeProject();
  upsertRow(dir, PATHS.sources, HEADERS.sources, ['https://x.invalid', 'P', 'Title', '2026-01-01', 'U-1']);
  upsertRow(dir, PATHS.sources, HEADERS.sources, ['https://x.invalid', 'P', 'Better title', '2026-02-01', 'U-1, U-2']);
  const rows = parseTable(readText(resolve(dir, PATHS.sources)), HEADERS.sources).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].Title, 'Better title');
  // Two pages one letter case apart are two rows (Fable's review, 2026-12-24, F-104).
  for (const url of ['https://x.invalid/Docs/A', 'https://x.invalid/docs/a']) upsertRow(dir, PATHS.sources, HEADERS.sources, [url, 'P', url, '2026-02-01', 'U-1']);
  assert.deepEqual(parseTable(readText(resolve(dir, PATHS.sources)), HEADERS.sources).rows.map((row) => row.URL), ['https://x.invalid', 'https://x.invalid/Docs/A', 'https://x.invalid/docs/a']);
});

test('nextId continues the sequence it is shown', () => {
  assert.equal(nextId('E', []), 'E-01');
  assert.equal(nextId('E', [{ id: 'E-01' }, { id: 'E-09' }]), 'E-10');
  assert.equal(nextId('U', [{ id: 'U-3' }]), 'U-04');
});

test('stripReviewNotes removes the note and nothing else', () => {
  assert.equal(stripReviewNotes('E-01 [single-witness: see E-02]').includes('E-02'), false);
  assert.equal(citedIds(stripReviewNotes('E-01 [single-witness: see E-02]')).join(), 'E-01');
  assert.equal(citedIds(stripReviewNotes('E-01 and E-02')).join(), 'E-01,E-02');
  assert.equal(stripReviewNotes('a [markdown](http://x) link'), 'a [markdown](http://x) link');
});

// Found 2026-09-28 (checking an outside break-test, F-07): a large file in research/raw/
// crashed every corpus reader with a raw "RangeError: Set maximum size exceeded" from the
// similarity sketch after a minute (100 MB), or was skipped in silence because it could not
// be read as a string at all (600 MB) - and the gate passed. A capture over the limit is now
// named, blocking, and never read.
test('a capture over the size limit is named and blocks, without being read', () => {
  const root = makePassingProject();
  const big = resolve(root, `${PATHS.raw}/huge.md`);
  fs.writeFileSync(big, Buffer.alloc(11 * 1024 * 1024, 'a'));
  // Asked of the filesystem, not of the clock: a 5 s bound stood for "not read", the flake class of
  // independent audit 2026-11-04, FP-042 (C-6). The file is never opened.
  const opened = [];
  const real = { readFileSync: fs.readFileSync, openSync: fs.openSync };
  fs.readFileSync = function readFileSync(p, ...rest) { if (String(p).endsWith('huge.md')) opened.push('readFileSync'); return real.readFileSync.call(this, p, ...rest); };
  fs.openSync = function openSync(p, ...rest) { if (String(p).endsWith('huge.md')) opened.push('openSync'); return real.openSync.call(this, p, ...rest); };
  let corpus;
  try { corpus = readCorpus(root); } finally { Object.assign(fs, real); }
  assert.deepEqual(opened, [], 'the oversized capture was read');
  const problem = corpus.problems.find((p) => p.kind === 'capture-too-large');
  assert.ok(problem, `no capture-too-large problem: ${JSON.stringify(corpus.problems)}`);
  assert.equal(problem.file, `${PATHS.raw}/huge.md`);
  assert.equal(corpus.captures.entries.some((e) => e.file.endsWith('huge.md')), false);
  const verdict = runPreflight(root);
  assert.ok(verdict.findings.some((f) => f.severity === 'fail' && f.rule === 'capture-too-large'), 'the gate did not block on it');
});

// Found 2026-09-28 while verifying the capture-unreadable case as uid nobody: a capture the
// ledger names but that cannot be read (permissions; here a directory in its place, which
// fails the same way for root) crashed preflight with a raw stack trace in verifyLedger.
test('a ledger-named capture that cannot be read is a named failure, not a crash', () => {
  const root = makePassingProject();
  const capture = fs.readdirSync(resolve(root, PATHS.raw)).find((n) => n.endsWith('.md'));
  const abs = resolve(root, `${PATHS.raw}/${capture}`);
  fs.rmSync(abs);
  fs.mkdirSync(abs);
  let verdict;
  assert.doesNotThrow(() => { verdict = runPreflight(root); }, 'preflight crashed on an unreadable capture');
  assert.equal(verdict.pass, false);
  assert.ok(verdict.findings.some((f) => f.severity === 'fail' && /could not be read/.test(f.detail ?? '')),
    `no finding names the unreadable capture:\n${verdict.findings.filter((f) => f.severity === 'fail').map((f) => `${f.rule}: ${f.detail}`).join('\n')}`);
});

// Found 2026-09-28 (Arena break test 12). A file with NO END - a fifo, a socket, a
// character device such as dev/zero - is refused by name instead of being opened.
//
// Before this, `readFileSync` was called on whatever sat at the path the ledger names.
// On a fifo that blocks in `open()` until another process writes to the other end, so
// every entrypoint that verifies a corpus - handoff, preflight, audit, doctor, brief and
// the commit gate - HUNG, printing nothing at all; the git commit it gates hung with it.
// With the ledger symlinked to dev/zero the same call allocated until libstdc++ killed
// the process with `std::bad_alloc` / SIGABRT, which is a crash disguised as a verdict.
//
// A fifo can only be made on POSIX, so where it cannot the test falls back to a
// directory: also not a regular file, so it exercises the same guard. It does NOT skip -
// a test that returns early on a missing prerequisite is a green that asserted nothing.
test('a capture that is not a regular file is refused by name, and is never opened', () => {
  const root = makePassingProject();
  const capture = fs.readdirSync(resolve(root, PATHS.raw)).find((n) => n.endsWith('.md'));
  const abs = resolve(root, `${PATHS.raw}/${capture}`);
  fs.rmSync(abs);
  const fifo = process.platform !== 'win32'
    && spawnSync('mkfifo', [abs], { windowsHide: true }).status === 0;
  if (!fifo) fs.mkdirSync(abs);

  // Watchdog-guarded by the harness: with the guard gone this call blocks until the
  // watchdog fires, which is a FAIL named for this test rather than a silent hang.
  const verdict = runPreflight(root);
  assert.equal(verdict.pass, false);
  assert.ok(verdict.findings.some((f) => f.severity === 'fail' && f.rule === 'raw-unreadable'
    && /could not be read/.test(f.detail ?? '')),
  `no finding names the capture that has no end (${fifo ? 'fifo' : 'directory'}):\n${verdict.findings.filter((f) => f.severity === 'fail').map((f) => `${f.rule}: ${f.detail}`).join('\n')}`);
});

// The same guard, at the two functions every other read in the kit goes through. A
// directory is the cross-platform case: it is not a regular file, so it is refused
// WITHOUT being opened - which is the whole point, because the open is what blocked.
test('readText and sha256File refuse what is not a regular file, without opening it', () => {
  const root = makePassingProject();
  const dir = resolve(root, 'research/raw/a-directory');
  fs.mkdirSync(dir);
  assert.equal(isRegularFile(dir), false, 'a directory is not a regular file');
  assert.equal(isRegularFile(resolve(root, 'research/raw/') + 'no-such-file'), false);
  assert.equal(readText(dir, 'FALLBACK'), 'FALLBACK', 'readText opened a directory');
  assert.equal(sha256File(dir), null, 'sha256File opened a directory');

  const capture = fs.readdirSync(resolve(root, PATHS.raw)).find((n) => n.endsWith('.md'));
  const abs = resolve(root, `${PATHS.raw}/${capture}`);
  assert.equal(isRegularFile(abs), true, 'a capture is a regular file');
  assert.equal(typeof readText(abs), 'string', 'readText must still read a real capture');
  assert.match(sha256File(abs) ?? '', /^[0-9a-f]{64}$/, 'sha256File must still hash a real capture');

  // A symlink to a regular file is still a regular file: following links is deliberate,
  // so refusing them here would be a behaviour change for every caller that resolves one.
  const link = resolve(root, 'research/raw/linked.md');
  requireSymlink(abs, link, 'a symlink to a regular file');
  assert.equal(isRegularFile(link), true, 'a symlink to a regular file is a regular file');
  assert.equal(readText(link), readText(abs));
});

// Found 2026-09-28 (checking an outside break-test, F-08): JSON.parse keeps the LAST of two
// equal keys, so `{"topic":"a", ..., "topic":"b"}` in plan.json - a merge, a paste - lost the
// first value in silence. A duplicate key in plan.json or kit.json now blocks, naming the key.
test('a duplicate key in plan.json or kit.json is named and blocks', () => {
  for (const [file, kind] of [[PATHS.plan, 'plan-unparsed'], [PATHS.kit, 'kit-unparsed']]) {
    const root = makePassingProject();
    const abs = resolve(root, file);
    const text = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8').trim() : '{}';
    fs.writeFileSync(abs, text.replace(/^\{/, '{"topic": "the first one", ').replace(/\}$/, ', "topic": "the second one"}'));
    const problem = readCorpus(root).problems.find((p) => p.kind === kind);
    assert.ok(problem, `${file}: no ${kind} problem for a duplicate key`);
    assert.match(problem.detail, /duplicate.*"topic"/, `${file}: ${problem.detail}`);
    assert.equal(runPreflight(root).pass, false, `${file}: the gate passed with a duplicate key`);
  }
});

// The fresh-eyes review of #441 and #442 (2026-11-08), M-H1: what the writers put in a cell. A `<`
// no backslash escapes gets one; one after an odd run of backslashes is escaped already and is
// left, so the text written again is unchanged; and one that opens an autolink is left, as GitHub
// makes a link of it (ADR-0207; each shape rendered by GitHub, 2026-11-08). On the code before,
// there was no such function.
test('escapeRawHtml writes a backslash before each `<` GitHub would read as raw HTML, and only there', () => {
  const BS = String.fromCharCode(92);
  const { escapeRawHtml } = corpusLib;
  const cases = [
    ['a < b', `a ${BS}< b`],
    [`${BS}<b>`, `${BS}<b>`],
    [`${BS}${BS}<b>`, `${BS}${BS}${BS}<b>`],
    [`${BS}${BS}${BS}<b>`, `${BS}${BS}${BS}<b>`],
    ['<<', `${BS}<${BS}<`],
    ['x <?x > <!-- ?> y </p> <![CDATA[ z ]]>', `x ${BS}<?x > ${BS}<!-- ?> y ${BS}</p> ${BS}<![CDATA[ z ]]>`],
    ['see <https://example.com/x> or write <a@b.co>', 'see <https://example.com/x> or write <a@b.co>'],
    ['no angle at all', 'no angle at all'],
    [null, ''],
  ];
  for (const [value, written] of cases) {
    assert.equal(escapeRawHtml(value), written, JSON.stringify(value));
    assert.equal(escapeRawHtml(written), written, `${JSON.stringify(value)}: written again, it changed`);
  }
});

// The same review, M-H1, through every writer: raw HTML in a cell that leaves the browser in a
// comment puts the cell's own table in doubt (ADR-0203, decision 8; TC2 above), and a builder's
// request written into the contract, or a plan's note in the sources table, did so as a page's
// prose and title did. The writers write every cell but a URL with its `<` escaped. A URL was
// written as given until the fresh-eyes re-review of ab08129, F3, found one reaching a table from
// a request, a remote agent or a search: it is written with its `<` as `%3C`, which the checks
// read as the same URL, and `upsertRow` matches it as written (ADR-0207, amended 2026-11-08).
test('the writers write a cell holding raw HTML so that its table stays judged, and a URL with its `<` as %3C', () => {
  const BS = String.fromCharCode(92);
  const dir = makeProject();
  const html = 'x <?x > <!-- ?> y';
  const escaped = `x ${BS}<?x > ${BS}<!-- ?> y`;
  const lastLine = (rel) => readText(resolve(dir, rel)).trimEnd().split('\n').pop();
  appendRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-1', `What does ${html} do?`, html, 'OPEN', '']);
  appendRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-2', 'q', 'w', 'OPEN', '']);
  const unknowns = parseTable(readText(resolve(dir, PATHS.discovery)), HEADERS.unknowns);
  assert.deepEqual(unknowns.problems, []);
  assert.deepEqual(unknowns.rows.map((r) => [r.ID, r.Unknown]), [['U-1', `What does ${escaped} do?`], ['U-2', 'q']]);

  const url = 'https://example.invalid/a<b';
  const written = 'https://example.invalid/a%3Cb';
  appendRow(dir, PATHS.evidence, HEADERS.evidence, ['E-01', '2026-11-08', 'S', url, `${html} | and a pipe`, 'research/raw/a.md']);
  assert.equal(lastLine(PATHS.evidence), `| E-01 | 2026-11-08 | S | ${written} | ${escaped} ${BS}| and a pipe | research/raw/a.md |`);
  assert.deepEqual(parseTable(readText(resolve(dir, PATHS.evidence)), HEADERS.evidence).problems, []);
  assert.equal(urlKey(written), urlKey(url), 'the URL as written is not the same URL');

  upsertRow(dir, PATHS.sources, HEADERS.sources, [url, 'S', html, '2026-11-08', `U-1 ${html}`]);
  upsertRow(dir, PATHS.sources, HEADERS.sources, [url, 'S', `${html} again`, '2026-11-09', 'U-1']);
  const sources = parseTable(readText(resolve(dir, PATHS.sources)), HEADERS.sources);
  assert.deepEqual(sources.problems, []);
  assert.deepEqual(sources.rows.map((r) => [r.URL, r.Title]), [[written, `${escaped} again`]], 'the second write did not replace the row its URL keys');
  assert.equal(tableHidden(readText(resolve(dir, PATHS.sources)), HEADERS.sources), null);
});

// The fresh-eyes re-review of ab08129 (2026-11-08), F2 and F4: GitHub's autolink extension runs a
// bare http, https or ftp URL, or one starting `www.`, up to the first space or `<`, the backslash
// the writers put before that `<` included, so the `<` opened raw HTML again; and a harmless one
// showed a backslash the page never had, in a link to `%5C`. The bare link is not made there: a
// backslash before the `:` after its scheme, or the dot after its `www` (each shape rendered by
// GitHub in both modes, 2026-11-08, showing the page's text). A URL in link text or a code span,
// or one a space ends, makes no such link and is left. On the code before, the backslash before
// the `<` was all that was written.
test('escapeRawHtml keeps a bare URL from taking in the backslash it writes before a `<`', () => {
  const BS = String.fromCharCode(92);
  const BT = String.fromCharCode(96);
  const { escapeRawHtml } = corpusLib;
  const pi = `${BS}<?x > ${BS}<!-- ?>`;
  const cases = [
    ['a http://x.example/<?x > <!-- ?> b', `a http${BS}://x.example/${pi} b`],
    ['a www.x.example/<?x > <!-- ?> b', `a www${BS}.x.example/${pi} b`],
    ['a ftp://x.example/<?x > <!-- ?> b', `a ftp${BS}://x.example/${pi} b`],
    ['a (http://x.example/<?x > <!-- ?>) b', `a (http${BS}://x.example/${pi}) b`],
    [`a https://x.example/${BS}<?x > <!-- ?> b`, `a https${BS}://x.example/${pi} b`],
    ['GET https://api.example.com/v1/users/<user_id> now', `GET https${BS}://api.example.com/v1/users/${BS}<user_id> now`],
    ['http://a.example/http://b.example/<b>', `http${BS}://a.example/http${BS}://b.example/${BS}<b>`],
    ['see http://x.example/ <b>', `see http://x.example/ ${BS}<b>`],
    ['[http://x.example/<b>](https://y.example)', `[http://x.example/${BS}<b>](https://y.example)`],
    [`${BT}http://x.example/<b>${BT}`, `${BT}http://x.example/${BS}<b>${BT}`],
    ['http://x.example/<https://y.example/>', 'http://x.example/<https://y.example/>'],
  ];
  for (const [value, written] of cases) {
    assert.equal(escapeRawHtml(value), written, JSON.stringify(value));
    assert.equal(escapeRawHtml(written), written, `${JSON.stringify(value)}: written again, it changed`);
  }
});

// The same re-review, F2, through the writers: such a cell put its table in doubt with the
// backslash written, and the next row was refused - 7 of the review's 22 contexts, and GitHub hid
// the same 7. Now every one is judged and the next row is written.
test('a cell with a URL glued to raw HTML leaves its table judged, and the next row is written', () => {
  const BS = String.fromCharCode(92);
  const pi = '<?x > <!-- ?>';
  const findings = [`a http://x.example/${pi} b`, `a www.x.example/${pi} b`, `a ftp://x.example/${pi} b`,
    `a https://x.example/${BS}${pi} b`, `a https://x.example/${BS}${BS}${pi} b`, `a (http://x.example/${pi}) b`, `a <http://x.example/${pi}> b`];
  for (const finding of findings) {
    const dir = makeProject();
    appendRow(dir, PATHS.evidence, HEADERS.evidence, ['E-01', '2026-11-08', 'S', 'https://example.invalid/a', finding, 'research/raw/a.md']);
    assert.equal(tableHidden(readText(resolve(dir, PATHS.evidence)), HEADERS.evidence), null, JSON.stringify(finding));
    appendRow(dir, PATHS.evidence, HEADERS.evidence, ['E-02', '2026-11-08', 'S', 'https://example.invalid/b', 'an ordinary row', 'research/raw/b.md']);
    assert.deepEqual(parseTable(readText(resolve(dir, PATHS.evidence)), HEADERS.evidence).rows.map((r) => r.ID), ['E-01', 'E-02'], JSON.stringify(finding));
  }
});

// Found while fixing the same re-review, F2: a row written before the writers undid the bare link holds
// a web address glued to raw HTML, and the reader's remedy for it - the raw HTML in a code span, or each
// of its `<` escaped - left the table in doubt when followed, and GitHub hid it in both modes (the
// re-review's remedies r1 to r3, rendered 2026-11-08): the link runs up to the `<` and takes in the
// backslash or the backtick written before it. Where a bare link runs into the raw HTML, the reason says
// so, and the remedy undoes the link first as the writers do - a backslash before the `:` after the
// address's scheme, or before the dot after its `www` where it has no scheme (each shape rendered by GitHub
// in both modes, 2026-11-08, showing the text; the place named by where GitHub makes the link since the
// re-review of 90d6b4e, C41-F4, the next test's). Followed, the table is judged and the next row written;
// raw HTML no link runs into keeps its words. On the code before, the remedy was the code span or the escape alone.
test('the remedy for raw HTML a bare web address runs into undoes the link first, and followed, gets the table judged', () => {
  const T = liveTable('OPEN');
  const BS = String.fromCharCode(92);
  const BT = String.fromCharCode(96);
  const E = String.fromCharCode(0xe9);
  const pi = '<?x > <!-- ?>';
  const escaped = `${BS}<?x > ${BS}<!-- ?>`;
  const runsIn = '; a bare web address runs into that raw HTML, and its link takes in a backslash or a backtick written before its `<`';
  const comment = (at) => `the raw HTML at line ${at} leaves an HTML comment open in the browser, which hides what GitHub writes after it up to the next \`-->\``;
  const place = { scheme: "the `:` after that address's `http`, `https` or `ftp`", www: "the dot after that address's `www`" };
  const undo = (at, made = 'scheme') => `a backslash before ${place[made]}, and escape each \`<\` of the raw HTML that starts at line ${at}`;
  // [id, the body's lines, the line of the header in doubt, why, the line the remedy names, the lines with the remedy followed]
  for (const [id, body, line, why, at, followed] of [
    ['raw', [`See http://x.example/${pi} b.`], 7, comment(5), 5, [`See http${BS}://x.example/${escaped} b.`]],
    ['each `<` escaped', [`See http://x.example/${escaped} b.`], 7, comment(5), 5, [`See http${BS}://x.example/${escaped} b.`]],
    ['code span', [`See http://x.example/${BT}${pi}${BT} b.`], 7, comment(5), 5, [`See http${BS}://x.example/${escaped} b.`]],
    ['www', [`See www.x.example/${pi} b.`], 7, comment(5), 5, [`See www${BS}.x.example/${escaped} b.`]],
    ['upper case', [`See HTTPS://x.example/a${pi} b.`], 7, comment(5), 5, [`See HTTPS${BS}://x.example/a${escaped} b.`]],
    ['raw text', ['See http://x.example/<?x >', 'a <title> ?> end.'], 8,
      "the raw HTML at line 6 holds a `<title>` start tag that GitHub writes as it stands, and the browser reads what GitHub writes after it as that element's text",
      5, [`See http${BS}://x.example/${BS}<?x >`, `a ${BS}<title> ?> end.`]],
    ['pi', [`See http://x.example/<?${E} <title/x> ?> end.`], 7,
      "the raw HTML at line 5 holds a `<?` before a character past ASCII, and a `<` before its `>` that GitHub's markdown rendering reads as part of a processing instruction if it takes that character for a letter, and as HTML if not",
      5, [`See http${BS}://x.example/${BS}<?${E} ${BS}<title/x> ?> end.`]],
  ]) {
    const text = page([...body, '', T].join('\n'));
    const made = id === 'www' ? 'www' : 'scheme';
    assert.ok(splits(parseTable(text, HEADERS.unknowns))[0]?.detail.endsWith(` cannot be judged: ${why}${runsIn}, so no check can tell whether GitHub shows it - write ${undo(at, made)}`), id);
    assert.equal(refusal(text), `refusing to write to research/DISCOVERY.md: the table at line ${line} cannot be judged: ${why}${runsIn}, so no check can tell whether GitHub shows it. A row written now could go to a table GitHub hides. Write ${undo(at, made)}, then run again.`, id);
    const fixed = page([...followed, '', T].join('\n'));
    assert.deepEqual([statuses(fixed), splits(parseTable(fixed, HEADERS.unknowns)), tableHidden(fixed, HEADERS.unknowns)], [[['U-1', 'OPEN']], [], null], `${id}, followed`);
  }
  // A row of the evidence table written so before: refused in these words, and with the remedy followed,
  // the next row is written.
  const dir = makeProject();
  const file = resolve(dir, PATHS.evidence);
  const old = 'request http://localhost/<?php if ($a > 1) echo "<!--"; ?> before the block';
  appendRow(dir, PATHS.evidence, HEADERS.evidence, ['E-01', '2026-11-08', 'S', 'https://php.example/one', 'PLACEHOLDER', 'research/raw/a.md']);
  writeText(file, readText(file).replace('PLACEHOLDER', () => old));
  const at = readText(file).trimEnd().split('\n').length;
  let threw = null;
  try { appendRow(dir, PATHS.evidence, HEADERS.evidence, eCells('E-02')); } catch (err) { threw = err; }
  assert.equal(threw?.code, 'TABLE_HIDDEN', threw?.message ?? 'the row was written');
  assert.ok(threw.message.includes(`: ${comment(at)}${runsIn}, so no check can tell whether GitHub shows it.`), threw.message);
  assert.ok(threw.message.endsWith(` Write ${undo(at)}, then run again.`), threw.message);
  writeText(file, readText(file).replace(old, () => old.replace('http:', `http${BS}:`).split('<').join(`${BS}<`)));
  appendRow(dir, PATHS.evidence, HEADERS.evidence, eCells('E-02'));
  assert.deepEqual(parseTable(readText(file), HEADERS.evidence).rows.map((r) => r.ID), ['E-01', 'E-02']);
  // Raw HTML that no bare link runs into - a space before its `<` - keeps its words.
  const apart = tableHidden(page([`See http://x.example/ ${pi} b.`, '', T].join('\n')), HEADERS.unknowns);
  assert.deepEqual([apart?.reason, apart?.remedy], [comment(5), 'write the raw HTML that starts at line 5 in a code span, or escape each `<` in it']);
});

// The re-review of 90d6b4e (2026-11-09), C41-F4: the remedy above offered a backslash before the address's `:`, or
// before the dot after its `www`, as equals. GitHub makes a link at the `:` after an http, https or ftp, and its domain
// check skips a backslash and the character after it, so followed at the dot of an `https://www.` address, or at a
// port's `:`, the link still ran into the raw HTML and took the backslash in: GitHub hid the table in both modes (the
// re-review's pages k54-cellB-dot, k54-paraB-dot and k54-cellL2-portcolon, rendered 2026-11-09; k54-cellC-colon, the
// scheme's `:`, showed it), and the reader refused again in the same words. The remedy names the place where GitHub
// makes the link: the `:` after the scheme, or the dot after a `www` with no scheme before it, and both where links of
// each kind run into the line's raw HTML. Followed there, the table is judged. On the code before, every shape was
// offered both places.
test('the remedy for a bare web address glued to raw HTML names the place GitHub makes its link, and the other place is refused again', () => {
  const T = liveTable('OPEN');
  const BS = String.fromCharCode(92);
  const pi = '<?x > <!-- ?>';
  const escaped = `${BS}<?x > ${BS}<!-- ?>`;
  const tail = ', and escape each `<` of the raw HTML that starts at line 5';
  const atScheme = `write a backslash before the \`:\` after that address's \`http\`, \`https\` or \`ftp\`${tail}`;
  const atWww = `write a backslash before the dot after that address's \`www\`${tail}`;
  const both = `write a backslash before the \`:\` after the \`http\`, \`https\` or \`ftp\` of each such address, or before the dot after its \`www\` where it has none${tail}`;
  // [id, the line, the remedy the reader names, the line with that remedy followed]
  for (const [id, line, remedy, followed] of [
    ['https and www', `See https://www.x.example/${pi} b.`, atScheme, `See https${BS}://www.x.example/${escaped} b.`],
    ['https and www, followed at the dot', `See https://www${BS}.x.example/${escaped} b.`, atScheme, `See https${BS}://www.x.example/${escaped} b.`],
    ['a port', `See http://localhost:3000/${pi} b.`, atScheme, `See http${BS}://localhost:3000/${escaped} b.`],
    ["a port, followed at the port's colon", `See http://localhost${BS}:3000/${escaped} b.`, atScheme, `See http${BS}://localhost:3000/${escaped} b.`],
    ['ftp', `See ftp://x.example/${pi} b.`, atScheme, `See ftp${BS}://x.example/${escaped} b.`],
    ['www alone', `See www.x.example/${pi} b.`, atWww, `See www${BS}.x.example/${escaped} b.`],
    ['a www link and a scheme link, each glued on the line', `See www.y.example/<b> then http://x.example/${pi} b.`, both,
      `See www${BS}.y.example/${BS}<b> then http${BS}://x.example/${escaped} b.`],
  ]) {
    const hidden = tableHidden(page([line, '', T].join('\n')), HEADERS.unknowns);
    assert.equal(hidden?.remedy, remedy, id);
    const fixed = page([followed, '', T].join('\n'));
    assert.deepEqual([statuses(fixed), tableHidden(fixed, HEADERS.unknowns)], [[['U-1', 'OPEN']], null], `${id}, followed`);
  }
});

// The same re-review, F3: a URL reaches the URL cells as another machine or a search spelled it -
// `urlProblem` asks only that `new URL()` parse it - and `https://docs.example.com/<?x><!--?>` from a
// builder's request put the evidence and the sources tables in doubt (GitHub hid both pages after
// the link). Written with its `<` as `%3C`, both stay judged, the citation still names its capture's
// URL, and the sources row a URL keys is found again - one written raw before as well. On the code
// before, both tables were in doubt.
test('a URL holding raw HTML is written with its `<` as %3C, and both tables stay judged', () => {
  const dir = makeProject();
  const url = 'https://docs.example.com/<?x><!--?>';
  const written = 'https://docs.example.com/%3C?x>%3C!--?>';
  appendRow(dir, PATHS.evidence, HEADERS.evidence, ['E-01', '2026-11-08', 'P', url, 'An ordinary sentence.', 'research/raw/a.md']);
  upsertRow(dir, PATHS.sources, HEADERS.sources, [url, 'P', 'Docs page', '2026-11-08', 'U-1 request r-0001']);
  for (const [rel, header] of [[PATHS.evidence, HEADERS.evidence], [PATHS.sources, HEADERS.sources]]) {
    assert.equal(tableHidden(readText(resolve(dir, rel)), header), null, `${rel} is in doubt`);
  }
  assert.equal(parseTable(readText(resolve(dir, PATHS.evidence)), HEADERS.evidence).rows[0].URL, written);
  assert.equal(urlKey(written), urlKey(url));
  upsertRow(dir, PATHS.sources, HEADERS.sources, [url, 'P', 'Docs page, again', '2026-11-09', 'U-1 request r-0001']);
  assert.deepEqual(parseTable(readText(resolve(dir, PATHS.sources)), HEADERS.sources).rows.map((r) => [r.URL, r.Title]), [[written, 'Docs page, again']]);
  // A row written before the URL was escaped holds it as given, and its key is matched so.
  const old = 'https://example.invalid/a<b';
  const file = resolve(dir, PATHS.sources);
  writeText(file, `${readText(file).trimEnd()}\n| ${old} | S | Old title | 2026-11-01 | U-2 |\n`);
  upsertRow(dir, PATHS.sources, HEADERS.sources, [old, 'S', 'New title', '2026-11-09', 'U-2']);
  assert.deepEqual(parseTable(readText(file), HEADERS.sources).rows.map((r) => [r.URL, r.Title]),
    [[written, 'Docs page, again'], ['https://example.invalid/a%3Cb', 'New title']], 'a row written before was not found by its URL');
});

// The same re-review, F1: the scaffold and the drafters write a topic - text from outside - on a
// line of its own and in headings. `escapeLine` writes it as one line that shows it: no raw HTML,
// a backslash before a code fence it opens with, its line ends as spaces. Written again, it is
// unchanged. On the code before, there was no such function.
test('escapeLine writes a topic as one line of Markdown that shows it', () => {
  const BS = String.fromCharCode(92);
  const BT = String.fromCharCode(96);
  const fence = BT.repeat(3);
  const { escapeLine } = corpusLib;
  const cases = [
    ['Styling the <select> element', `Styling the ${BS}<select> element`],
    [`${fence}js tricks`, `${BS}${fence}js tricks`],
    ['~~~ tilde fence', `${BS}~~~ tilde fence`],
    [`  ${fence} indented`, `  ${BS}${fence} indented`],
    [`a ${fence} inside`, `a ${fence} inside`],
    ['<!-- a comment topic', `${BS}<!-- a comment topic`],
    ['two\nlines\r\nhere', 'two lines here'],
    ['plain topic', 'plain topic'],
  ];
  for (const [value, written] of cases) {
    assert.equal(escapeLine(value), written, JSON.stringify(value));
    assert.equal(escapeLine(written), written, `${JSON.stringify(value)}: written again, it changed`);
  }
});

// The same re-review's class: a query or a host the map writes in a code span held a backtick, and a
// span of one backtick closed there, so what followed was read as Markdown. `codeSpan` fences the
// text with a run longer than any it holds. On the code before, there was no such function.
test('codeSpan holds any text whole', () => {
  const BT = String.fromCharCode(96);
  const { codeSpan } = corpusLib;
  assert.equal(codeSpan('docs.example.com'), `${BT}docs.example.com${BT}`);
  assert.equal(codeSpan(`a ${BT}b${BT} <!-- c`), `${BT}${BT}a ${BT}b${BT} <!-- c${BT}${BT}`);
  assert.equal(codeSpan(`${BT}${BT}${BT}x`), `${BT.repeat(4)} ${BT.repeat(3)}x ${BT.repeat(4)}`);
});

// Found while fixing the re-review of 86ffe70 (2026-11-09; ADR-0207's fourth amendment, not covered): `codeSpan`
// fenced a text with a run one longer than any it holds, so a text holding a run of 80 backticks or more got a fence
// of 81 or more, which cmark-gfm pairs none of (`MAXBACKTICKS`), and the text's raw HTML was read: a failed search's
// query holding a run of 80 and `<?x > <!-- ?>` hid the rest of the map on GitHub in both modes (rendered 2026-11-09).
// The fence is one GitHub pairs - past 80, the shortest length the text holds no run of - and a text holding every
// length from 1 to 80 is written as text. Each is placed as decompose places a query, above a table the reader must
// judge. On the code before, a run of 80 got a fence of 81, and the table below was in doubt.
test('codeSpan writes a fence GitHub pairs, or the text as text, whatever runs of backticks the text holds', () => {
  const BT = String.fromCharCode(96);
  const BS = String.fromCharCode(92);
  const { codeSpan, tableHidden } = corpusLib;
  const pi = '<?x > <!-- ?>';
  const page = (span) => `Search failures:\n\n- ${span} on serpapi: HTTP 503\n\n| ID | Text |\n|---|---|\n| R-1 | after |\n`;
  for (const [run, fence] of [[79, 80], [80, 1], [81, 1], [200, 1]]) {
    const text = `rate limits ${BT.repeat(run)} ${pi} docs`;
    const span = codeSpan(text);
    assert.equal(span, `${BT.repeat(fence)}${text}${BT.repeat(fence)}`, `a run of ${run}: not a fence of ${fence} around the text`);
    assert.equal(tableHidden(page(span), ['ID', 'Text']), null, `a run of ${run}: the table below is in doubt`);
  }
  // Shorter runs beside a long one, and a text that opens with its run of 80: a space between it and the fence.
  const both = `${BT.repeat(80)} a ${BT} b ${BT.repeat(2)} ${pi}`;
  assert.equal(codeSpan(both), `${BT.repeat(3)} ${both} ${BT.repeat(3)}`);
  assert.equal(tableHidden(page(codeSpan(both)), ['ID', 'Text']), null, 'runs of 80, 1 and 2: the table below is in doubt');
  // A run of every length from 1 to 80 leaves no fence GitHub pairs: the text is written as text.
  const every = `${Array.from({ length: 80 }, (_, i) => BT.repeat(i + 1)).join('x')} ${pi} a.b`;
  const asText = codeSpan(every);
  assert.equal(asText, every.replace(/[!-/:-@[-`{-~]/g, (c) => `${BS}${c}`), 'not each punctuation character behind a backslash');
  assert.equal(tableHidden(page(asText), ['ID', 'Text']), null, 'every length: the table below is in doubt');
});

// The re-review of c0bdbbf (2026-11-08), C36b-F4: `unglued` read the whole text again for each bare URL glued to
// an escaped `<` that it undid, so its time grew with the square of the text - 8 s for a 21 KB title holding
// 1,000 of them, inside the corpus lock, against 60 ms before. One reading now undoes every such link it can,
// and past four readings the rest is undone out of context in one pass. The time is compared with a control's,
// a text of about the same size whose URLs a space ends, which the escape reads once: an absolute bound flakes
// on a loaded machine, and a ratio far from the bound is no accident, so only a near one is measured again.
// Measured on this machine (2026-11-08): 1.1 to 5.3 times the control; on the code before, 213 to 507 times for
// the glued text and 148 times for the nested one.
test('escapeRawHtml takes time in proportion to the text, however many glued URLs it undoes', () => {
  const BS = String.fromCharCode(92);
  const { escapeRawHtml } = corpusLib;
  const ms = (text) => {
    const start = process.hrtime.bigint();
    escapeRawHtml(text);
    return Number(process.hrtime.bigint() - start) / 1e6;
  };
  const n = 1000;
  for (const [shape, make, control] of [
    ['glued', (k) => 'http://a.example/<b> '.repeat(k), (k) => 'http://a.example/ <b> '.repeat(k)],
    ['nested', (k) => `${'http://a.example/'.repeat(k)}<b>`, (k) => `${'http://a.example/ '.repeat(k)}<b>`],
  ]) {
    ms(make(50));
    ms(control(50));
    const base = Math.min(ms(control(n)), ms(control(n)), ms(control(n)));
    let took = Infinity;
    for (let attempt = 0; attempt < 3 && took > 25 * base; attempt += 1) {
      took = ms(make(n));
      if (took > 250 * base) break;
    }
    assert.ok(took <= 25 * base, `${shape}: ${took.toFixed(1)} ms, against ${base.toFixed(1)} ms for a control of about the same size`);
    const out = escapeRawHtml(make(n));
    assert.equal(out.split(`http${BS}://`).length - 1, n, `${shape}: not every glued URL was undone`);
    assert.equal(escapeRawHtml(out), out, `${shape}: written again, it changed`);
  }
});

// Found fixing the same re-review's C36b-F4: the reader's `urlMatch` and `wwwMatch` end a bare link at a vertical
// tab or a form feed, as at a space, but GitHub's runs on over both (`cmark_isspace` holds neither), so it took in
// the backslash before a `<` after them and the `<` opened raw HTML again: `a http://x.example/a<VT>b<?x > <!-- ?>`
// in a cell hid the rest of its page in both of GitHub's modes (rendered 2026-11-08), while the kit judged the
// table. A link is judged by where GitHub's stops. On the code before, the URL was left glued.
test('escapeRawHtml keeps a bare URL from taking in the backslash past a vertical tab or a form feed', () => {
  const BS = String.fromCharCode(92);
  const { escapeRawHtml } = corpusLib;
  const pi = `${BS}<?x > ${BS}<!-- ?>`;
  for (const space of [String.fromCharCode(11), String.fromCharCode(12)]) {
    for (const [value, written] of [
      [`a http://x.example/a${space}b<?x > <!-- ?> b`, `a http${BS}://x.example/a${space}b${pi} b`],
      [`a www.x.example/a${space}b<?x > <!-- ?> b`, `a www${BS}.x.example/a${space}b${pi} b`],
      [`a http://x.example/a${space}b <b> c`, `a http://x.example/a${space}b ${BS}<b> c`],
    ]) {
      assert.equal(escapeRawHtml(value), written, JSON.stringify(value));
      assert.equal(escapeRawHtml(written), written, `${JSON.stringify(value)}: written again, it changed`);
    }
  }
});

// The same re-review, C36b-F1 and C36b-F2: `escapeRawHtml` reads a text as one run of inline text, as GitHub reads
// a cell, and the brief placed text where GitHub reads it otherwise: the paragraphs of a prior, each read on its
// own, so a `[` left open or a backtick in one hid a bare URL of the next from the escape; a quote a gate warning
// moves out of the brackets of its cell; a line GitHub reads as a quote, a cell or a footnote, whose text starts
// after its marker. `escapeAnywhere` puts the backslash before every bare link whose run reaches an escaped `<`,
// read at every place, and leaves an autolink as it stands. On the code before, there was no such function.
test('escapeAnywhere leaves no bare URL glued to an escaped `<`, however GitHub splits the text', () => {
  const BS = String.fromCharCode(92);
  const BT = String.fromCharCode(96);
  const { escapeAnywhere } = corpusLib;
  const pi = `${BS}<?x > ${BS}<!-- ?>`;
  const url = `http${BS}://x.example/${pi}`;
  const cases = [
    ['I expect 10 a minute [perhaps more.\n\nSee http://x.example/<?x > <!-- ?> now.', `I expect 10 a minute [perhaps more.\n\nSee ${url} now.`],
    [`A ${BT}cap.\n\nSee http://x.example/<?x > <!-- ?> now.\n\nAn x${BT} header.`, `A ${BT}cap.\n\nSee ${url} now.\n\nAn x${BT} header.`],
    ['- 10 a minute [perhaps more\n- See http://x.example/<?x > <!-- ?> now.', `- 10 a minute [perhaps more\n- See ${url} now.`],
    [`E-01 quotes "https://x.example/${BS}<?x>${BS}<!--?>" here`, `E-01 quotes "https${BS}://x.example/${BS}<?x>${BS}<!--?>" here`],
    ['>www.x.example/<?x > <!-- ?>', `>www${BS}.x.example/${pi}`],
    ['|www.x.example/<?x > <!-- ?>|', `|www${BS}.x.example/${pi}|`],
    ['[^1]:www.x.example/<?x > <!-- ?>', `[^1]:www${BS}.x.example/${pi}`],
    ['see <https://x.example/a><?x > <!-- ?>', `see <https://x.example/a>${pi}`],
    ['see http://x.example/ <b> and <a@b.co>', `see http://x.example/ ${BS}<b> and <a@b.co>`],
    ['no angle at all http://x.example/', 'no angle at all http://x.example/'],
  ];
  for (const [value, written] of cases) {
    assert.equal(escapeAnywhere(value), written, JSON.stringify(value));
    assert.equal(escapeAnywhere(written), written, `${JSON.stringify(value)}: written again, it changed`);
  }
});

// The re-review of e5d445e (2026-11-09), C36c-F1: GitHub's bare link runs on over a vertical tab and a form feed,
// and takes in a `[` or a backtick after one, where the reader's link stopped and the reader read a bracket or a
// code span opened, in which it tried no later link; `unglued` works from the reader's links, so it left a later
// URL glued to an escaped `<`. A page's title `Docs http://a.example/x`, a vertical tab, `[y http://b.example/z`
// and `<?x > <!-- ?>`, written so into EVIDENCE.md and SOURCES.md, hid the second row, the sources table and the
// brief's judged sections in both of GitHub's modes while the kit judged them. A text holding either is now read
// out of context (`unlinked`), and the reader reads its link as GitHub does. On the code before, the second URL
// was left glued.
test('escapeRawHtml leaves no later URL glued past a vertical tab or a form feed and a bracket or a backtick', () => {
  const BS = String.fromCharCode(92);
  const BT = String.fromCharCode(96);
  const { escapeRawHtml } = corpusLib;
  const pi = `${BS}<?x > ${BS}<!-- ?>`;
  for (const space of [String.fromCharCode(11), String.fromCharCode(12)]) {
    for (const [value, written] of [
      [`Docs http://a.example/x${space}[y http://b.example/z<?x > <!-- ?> tail`, `Docs http://a.example/x${space}[y http${BS}://b.example/z${pi} tail`],
      [`Docs http://a.example/x${space}${BT}y http://b.example/z<?x > <!-- ?>${BT} tail`, `Docs http://a.example/x${space}${BT}y http${BS}://b.example/z${pi}${BT} tail`],
      [`Docs www.a.example/x${space}[y www.b.example/z<?x > <!-- ?> tail`, `Docs www.a.example/x${space}[y www${BS}.b.example/z${pi} tail`],
    ]) {
      assert.equal(escapeRawHtml(value), written, JSON.stringify(value));
      assert.equal(escapeRawHtml(written), written, `${JSON.stringify(value)}: written again, it changed`);
      // Written as a cell, its row and the next are read: GitHub showed both, and what follows, in both modes.
      const dir = makeProject();
      appendRow(dir, PATHS.evidence, HEADERS.evidence, ['E-01', '2026-11-09', 'S', 'https://example.invalid/a', value, 'research/raw/a.md']);
      appendRow(dir, PATHS.evidence, HEADERS.evidence, ['E-02', '2026-11-09', 'S', 'https://example.invalid/b', 'an ordinary row', 'research/raw/b.md']);
      const text = readText(resolve(dir, PATHS.evidence));
      assert.equal(tableHidden(text, HEADERS.evidence), null, JSON.stringify(value));
      assert.deepEqual(parseTable(text, HEADERS.evidence).rows.map((r) => r.ID), ['E-01', 'E-02'], JSON.stringify(value));
    }
  }
});

// Found while fixing the re-review of c0bdbbf (2026-11-08), and its other half while fixing the re-review of
// e5d445e (2026-11-09): the reader's `urlMatch` and `wwwMatch` read a vertical tab and a form feed as a space, and
// `cmark_isspace` holds neither. So the reader ended a bare link at one where GitHub's runs on, up to a `<` and the
// backslash before it, which it takes in; and it began a `www.` link after one where GitHub begins none, and pairs
// the backtick the reader's link had taken in instead. Written by hand into a cell, a URL glued so across either,
// or a `www.` after either with a code span after it, hid the rest of its page in both of GitHub's modes while the
// kit judged the table (each rendered 2026-11-09). The reader now puts those tables in doubt. A `www.` after a
// space, a host after `http://` that is a vertical tab, which GitHub links, and a URL a space ends, are judged as
// before. On the code before, every table was judged.
test('the reader runs a bare link past a vertical tab or a form feed, and starts a www one after neither, as GitHub does', () => {
  const BS = String.fromCharCode(92);
  const BT = String.fromCharCode(96);
  const VT = String.fromCharCode(11);
  const pi = '<?x > <!-- ?>';
  const escaped = `${BS}<?x > ${BS}<!-- ?>`;
  const page = (cell) => ['| ID | Text |', '|---|---|', `| R-1 | ${cell} |`, '| R-2 | after |', '', 'After the table.', ''].join('\n');
  for (const space of [VT, String.fromCharCode(12)]) {
    for (const cell of [`a http://x.example/a${space}b${escaped} c`, `a www.x.example/a${space}b${escaped} c`, `a${space}www.x.example${BT}b ${BT}${pi}${BT} c`]) {
      assert.deepEqual([tableHidden(page(cell), ['ID', 'Text'])?.kind, tableHidden(page(cell), ['ID', 'Text'])?.line], ['doubt', 1], JSON.stringify(cell));
    }
  }
  for (const cell of [`a www.x.example${BT}b ${BT}${pi}${BT} c`, `a http://${VT}${BT}b ${BT}${pi}${BT} c`, `a http://x.example/a b${escaped} c`]) {
    assert.equal(tableHidden(page(cell), ['ID', 'Text']), null, JSON.stringify(cell));
  }
});

// The re-review of e5d445e (2026-11-09), C36c-F2 and C36c-F3: `escapeAnywhere` writes a backslash before each `<`
// in a code span too, and before the `:` of a URL that runs into one, and GitHub shows both there - in the brief,
// a known unknown's day-one `curl` command, which then failed when copied, and a gate warning quoting `<select>`.
// `escapeAroundCode` leaves each code span the text pairs itself as it stands, escapes the rest as `escapeAnywhere`
// does, and undoes a bare link that would take a span's backticks in, as GitHub's would; a text holding `](` or
// `][`, after which a link may take backticks in, is escaped whole. A table below each result stays judged. On
// the code before, there was no such function.
test('escapeAroundCode leaves the code spans a text pairs itself as they stand, with no raw HTML around them', () => {
  const BS = String.fromCharCode(92);
  const BT = String.fromCharCode(96);
  const { escapeAroundCode } = corpusLib;
  const pi = '<?x > <!-- ?>';
  const esc = `${BS}<?x > ${BS}<!-- ?>`;
  const curl = `${BT}curl -H "Authorization: Bearer <token>" https://api.example.com/v1/users/<id>${BT}`;
  const cases = [
    [`run ${curl} with a live key`, `run ${curl} with a live key`],
    [`call ${BT}GET /v1/users/<id>${BT} and read ${BT}Retry-After${BT}`, `call ${BT}GET /v1/users/<id>${BT} and read ${BT}Retry-After${BT}`],
    [`E-01 quotes "${BT}<select>${BT} element"\nFix: quote the sentence`, `E-01 quotes "${BT}<select>${BT} element"\nFix: quote the sentence`],
    [`${BT}<b>${BT} and <c>`, `${BT}<b>${BT} and ${BS}<c>`],
    [`${BT}${BT}a ${BT}${pi}${BT} b${BT}${BT} then ${pi}`, `${BT}${BT}a ${BT}${pi}${BT} b${BT}${BT} then ${esc}`],
    [`${BT}http://x.example/a${BT}<b>`, `${BT}http://x.example/a${BT}${BS}<b>`],
    // A bare URL glued to a span's backticks would take them in, and leave the span's `<` raw.
    [`see http://x.example/a${BT}${pi}${BT} now`, `see http${BS}://x.example/a${BT}${pi}${BT} now`],
    [`see www.x.example/a${BT}${pi}${BT} now`, `see www${BS}.x.example/a${BT}${pi}${BT} now`],
    // A backtick a backslash escapes, or one no run of its length closes, opens no span.
    [`${BS}${BT}${pi}${BT} x`, `${BS}${BT}${esc}${BT} x`],
    [`a ${BT}b ${BT}${pi}${BT} c`, `a ${BT}b ${BT}${esc}${BT} c`],
    // After `](` a link's destination may hold the backtick: escaped whole, as `escapeAnywhere` writes it.
    [`[a](x${BT}y) ${BT}${pi}${BT}`, `[a](x${BT}y) ${BT}${esc}${BT}`],
    [`no span http://x.example/${pi}`, `no span http${BS}://x.example/${esc}`],
  ];
  const below = ['', '| ID | Text |', '|---|---|', '| R-1 | after |', '', 'After the table.', ''].join('\n');
  for (const [value, written] of cases) {
    assert.equal(escapeAroundCode(value), written, JSON.stringify(value));
    assert.equal(escapeAroundCode(written), written, `${JSON.stringify(value)}: written again, it changed`);
    assert.equal(tableHidden(`${written}\n${below}`, ['ID', 'Text']), null, `${JSON.stringify(value)}: the table below it is in doubt`);
  }
});

// The code spans GitHub does not pair, as cmark-gfm reads them (src/inlines.c, read 2026-11-09): none between runs of
// more than 80 backticks (`MAXBACKTICKS`); and none its closer search refuses - after a lone backtick, whose search
// reaches the end and notes the last run of each length, a span of two holding a run of three notes an earlier run of
// three over it, so the next span of three is refused (q1); a run of three no run closes, then a span of two holding a
// backtick, refuses the next span of one (q5); and in a LaTeX-style quote the first span's own closer refuses the
// second. Beside each, a text GitHub pairs: runs of 80, and the same spans without what refuses them.
const BT_ = String.fromCharCode(96);
const SQ_ = String.fromCharCode(39);
const ticks = (n) => BT_.repeat(n);
const PI_ = '<?x > <!-- ?>';
const unpaired = {
  run81: (x) => `run ${ticks(81)} ${x} ${ticks(81)} now`,
  q1: (x) => `${ticks(1)} x ${ticks(2)}a${ticks(3)}b${ticks(2)} ${ticks(3)}c ${x}${ticks(3)} d`,
  q5: (x) => `Open a fence with ${ticks(3)}, quote a backtick as ${ticks(2)} ${ticks(1)} ${ticks(2)}, and write ${ticks(1)}${x}${ticks(1)} for a PI.`,
  latex: (x) => `the docs say ${ticks(2)}use the tags${SQ_}${SQ_}: ${BT_}<b>${BT_} and ${BT_}${x}${BT_} here`,
};
const paired = {
  run80: (x) => `run ${ticks(80)} ${x} ${ticks(80)} now`,
  q1: (x) => `x ${ticks(2)}a${ticks(3)}b${ticks(2)} ${ticks(3)}c ${x}${ticks(3)} d`,
  q5: (x) => `quote a backtick as ${ticks(2)} ${ticks(1)} ${ticks(2)}, and write ${ticks(1)}${x}${ticks(1)} for a PI.`,
  latex: (x) => `the docs say "use the tags": ${BT_}<b>${BT_} and ${BT_}${x}${BT_} here`,
};

// The re-review of 86ffe70 (2026-11-09), C36d-F1, high, a regression of 86ffe70: `escapeAroundCode` kept a `<` raw in a
// code span `codeSpans` paired and GitHub does not, `codeSpans` pairing runs up to cmark's 1000 with no closer search
// memo, and the read-back, the reader pairing so too, passed it. A server's charset holding such a span, copied into
// a gate warning, hid the brief's verified table and its judged sections in both of GitHub's modes while the kit
// judged the brief. Each `<` GitHub reads outside a span is now escaped, and a span GitHub pairs is kept as written;
// each output was rendered in both modes with the table below it shown (2026-11-09). On the code before, all four
// spans GitHub does not pair were kept, their `<` raw.
test('escapeAroundCode keeps a code span only where GitHub pairs one: none past 80 backticks, none its closer search refuses', () => {
  const BS = String.fromCharCode(92);
  const { escapeAroundCode } = corpusLib;
  const esc = `${BS}<?x > ${BS}<!-- ?>`;
  const cases = [
    ...Object.values(unpaired).map((shape) => [shape(PI_), shape(esc)]),
    ...Object.values(paired).map((shape) => [shape(PI_), shape(PI_)]),
  ];
  // The LaTeX-style quote's first span is GitHub's, and its `<b>` is kept.
  assert.ok(cases[3][1].includes(`${BT_}<b>${BT_}`));
  const below = ['', '| ID | Text |', '|---|---|', '| R-1 | after |', '', 'After the table.', ''].join('\n');
  for (const [value, written] of cases) {
    assert.equal(escapeAroundCode(value), written, JSON.stringify(value).slice(0, 120));
    assert.equal(escapeAroundCode(written), written, `${JSON.stringify(value).slice(0, 120)}: written again, it changed`);
    assert.equal(tableHidden(`${written}\n${below}`, ['ID', 'Text']), null, `${JSON.stringify(value).slice(0, 120)}: the table below it is in doubt`);
  }
});

// The re-review of 86ffe70 (2026-11-09), C36d-F4: no test held `escapeAroundCode`'s line-end fallback, and taking it out
// failed none. A code span over a line end is not kept: the next line may open a block before GitHub pairs the
// backticks, and a `<!--` opening it there in a span kept hid the table below, as a paragraph and as a list item, in
// both of GitHub's modes; written so, the table is shown (each rendered 2026-11-09). The text is `escapeAnywhere`'s
// whole. With the fallback taken out of the code before, the `<` was kept raw, and the reader read both tables
// hidden in a comment, as GitHub hid them.
test('escapeAroundCode escapes a text whole where a code span it pairs holds a line end', () => {
  const BS = String.fromCharCode(92);
  const { escapeAroundCode, escapeAnywhere } = corpusLib;
  const value = `${BT_}a\n<!-- b${BT_} c`;
  const written = `${BT_}a\n${BS}<!-- b${BT_} c`;
  assert.equal(escapeAroundCode(value), written);
  assert.equal(escapeAnywhere(value), written);
  assert.equal(escapeAroundCode(written), written, 'written again, it changed');
  const below = ['', '| ID | Text |', '|---|---|', '| R-1 | after |', '', 'After the table.', ''].join('\n');
  assert.equal(tableHidden(`${written}\n${below}`, ['ID', 'Text']), null, 'the table below the paragraph is in doubt');
  assert.equal(tableHidden(`- ${written.replace('\n', '\n  ')}\n${below}`, ['ID', 'Text']), null, 'the table below the list item is in doubt');
});

// The re-review of 86ffe70 (2026-11-09), C36d-F2, medium, a false pass (the code before 86ffe70 read so too): the reader
// paired code spans as cmark does, up to 1000 backticks and with no closer search memo, where GitHub pairs as cmark-gfm
// does. Raw HTML written by hand between runs of 81, or in a span the search refuses, was read as code and its table
// judged, while GitHub wrote it as HTML and hid the next row and all after it, in a cell and below a paragraph, in both
// modes (each rendered 2026-11-09). The reader now pairs as cmark-gfm does (`backtickCloser`, which `codeSpans` shares),
// and such a table is in doubt; one GitHub shows - runs of 80, the same spans without what refuses them - is judged as
// before. On the code before, every table was judged.
test('the reader pairs code spans as GitHub does: raw HTML between runs of 81 backticks or in a span the closer search refuses is read', () => {
  const cell = (text) => ['| ID | Text |', '|---|---|', `| R-1 | ${text} |`, '| R-2 | after |', '', 'After the table.', ''].join('\n');
  const para = (text) => [text, '', '| ID | Text |', '|---|---|', '| R-1 | after |', '', 'After the table.', ''].join('\n');
  for (const [name, shape] of Object.entries(unpaired)) {
    const inCell = tableHidden(cell(shape(PI_)), ['ID', 'Text']);
    const below = tableHidden(para(shape(PI_)), ['ID', 'Text']);
    assert.deepEqual([inCell?.kind, inCell?.line, below?.kind, below?.line], ['doubt', 1, 'doubt', 3], name);
  }
  for (const [name, shape] of Object.entries(paired)) {
    assert.equal(tableHidden(cell(shape(PI_)), ['ID', 'Text']), null, `${name} in a cell`);
    assert.equal(tableHidden(para(shape(PI_)), ['ID', 'Text']), null, `${name} in a paragraph`);
  }
});

// Independent audit 2026-11-04, FP-050 (E-7): readOverrides split every line of research/overrides.log
// on tabs with no shape check, so a line with no tab was an override of kind `undefined` - preflight
// counted it, and doctor printed "undefined x1". A record holds three tab-separated fields as
// recordOverride writes them - an ISO 8601 UTC time, a kind, and a detail that may be empty or hold a
// tab - and every other line that is not blank is named by its line as malformed, never counted. The
// log is the operator's record: read past an editor's byte-order mark, never rewritten (ADR-0081,
// ADR-0236). On the code before, all nine lines were overrides.
test('the override log is read as records of three tab-separated fields, and every other line is named as malformed', () => {
  const dir = makePassingProject();
  const TAB = String.fromCharCode(9);
  const lines = [
    `${String.fromCharCode(0xfeff)}2026-09-17T00:00:00.000Z${TAB}GATE_OFF${TAB}commit gate`,
    'garbage',
    '',
    `2026-09-17T00:01:00Z${TAB}local-hooks-path${TAB}.husky`,
    `2026-09-17T00:02:00.000Z${TAB}GATE_OFF`,
    `yesterday${TAB}GATE_OFF${TAB}edit gate`,
    `2026-02-30T00:00:00.000Z${TAB}GATE_OFF${TAB}edit gate`,
    `2026-09-17T00:03:00.000Z${TAB}${TAB}x`,
    `2026-09-17T00:04:00.000Z${TAB}local-hooks-path${TAB}`,
    `2026-09-17T00:05:00.000Z${TAB}GATE_OFF${TAB}a${TAB}b`,
  ];
  const text = `${lines.join('\r\n')}\r\n`;
  fs.writeFileSync(resolve(dir, PATHS.overrides), text);
  const corpus = readCorpus(dir);
  assert.deepEqual(corpus.overrides.map((o) => [o.at, o.kind, o.detail]), [
    ['2026-09-17T00:00:00.000Z', 'GATE_OFF', 'commit gate'],
    ['2026-09-17T00:01:00Z', 'local-hooks-path', '.husky'],
    ['2026-09-17T00:04:00.000Z', 'local-hooks-path', ''],
    ['2026-09-17T00:05:00.000Z', 'GATE_OFF', `a${TAB}b`],
  ], 'a line that is not a record was read as an override');
  assert.deepEqual(corpus.overrides.map((o) => o.line), [1, 4, 9, 10]);
  assert.deepEqual(corpus.overridesMalformed, [2, 5, 6, 7, 8].map((line) => ({ line, text: lines[line - 1] })),
    'each line that is not a record is named by its line and its text');
  assert.deepEqual(corpusLib.readOverrides(dir), corpus.overrides, 'readOverrides returns the snapshot\'s records');
  assert.equal(fs.readFileSync(resolve(dir, PATHS.overrides), 'utf8'), text, 'reading must not edit the log');
});

// The re-review of a638fba (2026-11-09), C36e-F1, medium, a false pass, and a regression of a638fba in two shapes: the
// reader ended an inline comment at its first `-->`, CDATA at its first `]]>` and a processing instruction at its first
// `?>`. cmark-gfm's scanners (src/scanners.re, read 2026-11-09) end a comment only at a run of dashes of 2, 5, 8 ...
// before its `>`, counted past its `<!--` - not at a `--->` or `---->` after its text, and run on to a later `-->` - so
// `<!-->`, `<!--->` and `<!---->` end at once; CDATA only at a run of `]` of those lengths, counted past its
// `<![CDATA[`; a processing instruction only at an odd run of `?`, counted past its `<?`, so `<??>` ends at once; with
// no end, the `<` is text (the re-review of ef0eb1c, C36f-F2: this said "not at `--->` or `---->`" uncounted, which
// `<!---->` contradicts). A backtick GitHub reads past such
// an end, or inside where GitHub ends one later, was read otherwise, and the closer search's memo carried that to every
// later span: GitHub hid the next row and all after it, in a cell and below a paragraph, in both modes, where the kit
// judged the table (the review's fpA, fpB, fpC, fpP and fpQ, a run of four `]` and one of four `?`), and showed a table
// the kit put in doubt (its ovr, a new over-refusal, and the same with four or six dashes). A comment GitHub runs on to
// a later `-->` takes in an attribute's quote mark, past which the browser is left in its value, with no backtick at all
// (the review's attr). Runs of five and eight dashes end a comment, of five `]` CDATA and of three `?` a processing
// instruction, as GitHub showed. Each page rendered in both modes, 2026-11-09. On the code before, eight of the ten
// GitHub hides were judged and three of the five it shows were in doubt; on its parent, 545851b, which kept no memo,
// fpB and fpC were in doubt and ovr judged. The re-review of ef0eb1c (2026-11-09), C36f-F1: no shape here told where a
// run is counted from, and a run counted from `<!` or from the `?` of `<?` passed every assertion while it judged k4
// (`<!---->`), o5 (`<!------->`) and q1 (`<??>`), which GitHub hides, and put in doubt o3 (`<!----->`) and q2 (`<???>`),
// which it shows; d3 is CDATA whose run of `]` touches its opener, shown (each rendered in both modes below a
// paragraph and in a cell, by that review and, k4 in a cell, 2026-11-09).
test('the reader ends an inline comment, CDATA and a processing instruction where cmark-gfm ends them, and pairs the code spans after them as GitHub does', () => {
  const cell = (text) => ['| ID | Text |', '|---|---|', `| R-1 | ${text} |`, '| R-2 | after |', '', 'After the table.', ''].join('\n');
  const para = (text) => [text, '', '| ID | Text |', '|---|---|', '| R-1 | after |', '', 'After the table.', ''].join('\n');
  const B = BT_;
  const then = `then ${B}a${B} and ${B}${PI_}${B} end`;
  const hidden = {
    fpA: `Note <!--- TODO: quote ${ticks(2)}like this${SQ_}${SQ_} ---> ${then}`,
    fpB: `Note <!--- ${ticks(2)} ---> then ${B}j ${ticks(3)} k${B} and ${ticks(4)} and ${B}m${B} and ${B}x ${ticks(3)} y${B} ${PI_} ${ticks(3)} end`,
    fpC: `Note <!-- a ---> ${ticks(2)} <!-- b --> then ${B}a${B} and ${B}x ${ticks(3)} y${B} ${PI_} ${ticks(3)} end`,
    fpP: `Note <? a ${ticks(2)}??> ${then}`,
    fpQ: `Note <![CDATA[ ${ticks(2)} ]]]> ${then}`,
    cdata4: `Note <![CDATA[ ${ticks(2)} ]]]]> ${then}`,
    attr: `Note <!-- a ---> <a title=${SQ_} --> end`,
    dashes5: `Note <!-- a -----> ${ticks(2)} <!-- b --> ${then}`,
    dashes8: `Note <!-- a --------> ${ticks(2)} <!-- b --> ${then}`,
    pi4: `Note <? a ${ticks(2)}????> ${then}`,
    k4: `Note <!----> ${ticks(2)} <!-- b --> ${then}`,
    o5: `Note <!-------> ${ticks(2)} <!-- b --> ${then}`,
    q1: `Note <??> ${ticks(2)} <?b?> ${then}`,
  };
  const shown = {
    ovr: `Note <!-- a ---> ${ticks(2)} <!-- b --> ${then}`,
    dashes4: `Note <!-- a ----> ${ticks(2)} <!-- b --> ${then}`,
    dashes6: `Note <!-- a ------> ${ticks(2)} <!-- b --> ${then}`,
    pi3: `Note <? a ${ticks(2)}???> ${then}`,
    cdata5: `Note <![CDATA[ ${ticks(2)} ]]]]]> ${then}`,
    o3: `Note <!-----> ${ticks(2)} <!-- b --> ${then}`,
    q2: `Note <???> ${ticks(2)} <?b?> ${then}`,
    d3: `Note <![CDATA[]]]> ${ticks(2)} <![CDATA[x]]> ${then}`,
  };
  for (const [name, text] of Object.entries(hidden)) {
    const inCell = tableHidden(cell(text), ['ID', 'Text']);
    const below = tableHidden(para(text), ['ID', 'Text']);
    assert.deepEqual([inCell?.kind, inCell?.line, below?.kind, below?.line], ['doubt', 1, 'doubt', 3], name);
  }
  for (const [name, text] of Object.entries(shown)) {
    assert.equal(tableHidden(cell(text), ['ID', 'Text']), null, `${name} in a cell`);
    assert.equal(tableHidden(para(text), ['ID', 'Text']), null, `${name} in a paragraph`);
  }
});

// Found while fixing the re-review of a638fba (2026-11-09), C36e-F1, a false pass the code before shared: cmark-gfm asks
// the flag an inline comment with no end sets (`FLAG_SKIP_HTML_COMMENT`, src/inlines.c, read 2026-11-09) at every `<!`,
// so after one in the same text it reads CDATA and a declaration as text too, and the backticks inside them open spans.
// GitHub hid the next row and all after it, in a cell and below a paragraph, in both modes, where the reader read the
// CDATA or the declaration as raw HTML and judged the table; with no comment before them, GitHub reads both as raw HTML
// and shows the table, and the reader judges it (each rendered 2026-11-09). On the code before, all four were judged.
test('after an inline comment with no end, the reader reads CDATA and a declaration as text, as cmark-gfm does', () => {
  const cell = (text) => ['| ID | Text |', '|---|---|', `| R-1 | ${text} |`, '| R-2 | after |', '', 'After the table.', ''].join('\n');
  const para = (text) => [text, '', '| ID | Text |', '|---|---|', '| R-1 | after |', '', 'After the table.', ''].join('\n');
  const B = BT_;
  const then = `then ${B}a${B} and ${B}${PI_}${B} end`;
  for (const [name, text] of Object.entries({
    cdata: `Note <!-- open and <![CDATA[ ${ticks(2)} ]]> ${then}`,
    declaration: `Note <!-- open and <!DOCTYPE ${ticks(2)}> ${then}`,
  })) {
    const inCell = tableHidden(cell(text), ['ID', 'Text']);
    const below = tableHidden(para(text), ['ID', 'Text']);
    assert.deepEqual([inCell?.kind, inCell?.line, below?.kind, below?.line], ['doubt', 1, 'doubt', 3], name);
  }
  for (const [name, text] of Object.entries({
    cdata: `Note <![CDATA[ ${ticks(2)} ]]> ${then}`,
    declaration: `Note <!DOCTYPE ${ticks(2)}> ${then}`,
  })) {
    assert.equal(tableHidden(cell(text), ['ID', 'Text']), null, `${name} alone in a cell`);
    assert.equal(tableHidden(para(text), ['ID', 'Text']), null, `${name} alone in a paragraph`);
  }
});

// The re-review of a638fba (2026-11-09), C36e-F2, low, a regression of a638fba: `codeSpans` read a backtick inside a bare
// URL GitHub links as an opener. No run of one followed it, so its search reached the end, the memo then refused a span
// of three that GitHub pairs, and `escapeAroundCode` wrote a backslash before the `<` in it, which GitHub showed in the
// span of a gate warning and of a known unknown's part, in both modes; the read-back passed it. A bare link GitHub makes
// outside every bracket is now read as the reader reads it, and its backticks open nothing; inside a bracket, where
// GitHub makes no bare link, and glued to a `<` the writer escapes, which undoes the link, they open a span as before.
// Each output was rendered in both modes, in a warning's item and a part's line: no span holds a backslash, and every
// table and sentinel is shown (2026-11-09). On the code before, the first two were written with a backslash before
// `<token>`. The re-review of ef0eb1c (2026-11-09), C36f-F1: no case here held a `]` before the link, and a port in
// which a `]` never closes a bracket passed them while it wrote a backslash GitHub shows, after `[a] see` (rendered by
// that review in both modes: GitHub links the URL and pairs the span).
test('escapeAroundCode keeps the code spans GitHub pairs after a bare link that holds a backtick', () => {
  const BS = String.fromCharCode(92);
  const { escapeAroundCode } = corpusLib;
  const B = BT_;
  const tail = `(typo); quote a fence as ${ticks(2)} ${ticks(3)} ${ticks(2)} then run ${ticks(3)} curl -H "Authorization: Bearer <token>" ${ticks(3)} now`;
  const cases = [
    [`Docs at https://api.example.com/v1/x${B} ${tail}`, `Docs at https://api.example.com/v1/x${B} ${tail}`],
    [`Docs at www.example.com/v1/x${B} ${tail}`, `Docs at www.example.com/v1/x${B} ${tail}`],
    [`Docs at https://api.example.com/v1/x ${tail}`, `Docs at https://api.example.com/v1/x ${tail}`],
    [`[a] see http://x.example/v1/x${B} ${tail}`, `[a] see http://x.example/v1/x${B} ${tail}`],
    [`[see http://x.example/a${B} and <b>${B} end`, `[see http${BS}://x.example/a${B} and <b>${B} end`],
    [`see https://x.example/a${B}<b>${B} end`, `see https${BS}://x.example/a${B}<b>${B} end`],
  ];
  const below = ['', '| ID | Text |', '|---|---|', '| R-1 | after |', '', 'After the table.', ''].join('\n');
  for (const [value, written] of cases) {
    assert.equal(escapeAroundCode(value), written, JSON.stringify(value).slice(0, 120));
    assert.equal(escapeAroundCode(written), written, `${JSON.stringify(value).slice(0, 120)}: written again, it changed`);
    assert.equal(tableHidden(`${written}\n${below}`, ['ID', 'Text']), null, `${JSON.stringify(value).slice(0, 120)}: the table below it is in doubt`);
  }
});

// Round 4 of the phase-2 review of the locks (2026-11-10), F1: appendRow and upsertRow read their file with a reader
// that answered the empty text for any failure, so a reading another program refused for a moment - a scanner or a
// sync client opening the file the page before wrote - held no table, and the file was written over with the header
// and the one new row, every other row gone; the collector then committed and pushed it. A file that is there and
// cannot be read is now refused, FILE_UNREADABLE, and left as it was (ADR-0252).
test('a table another program will not let the writer read is never written over: appendRow and upsertRow refuse it, and the file is unchanged', () => {
  const dir = makePassingProject();
  for (const [rel, header, write] of [
    [PATHS.evidence, HEADERS.evidence, () => appendRow(dir, PATHS.evidence, HEADERS.evidence, ['E-02', '2026-11-10', 'S', 'https://example.invalid/docs/new', 'auto-extracted', 'research/raw/new.md'])],
    [PATHS.sources, HEADERS.sources, () => upsertRow(dir, PATHS.sources, HEADERS.sources, ['https://example.invalid/docs/new', 'S', 'New', '2026-11-10', 'U-1'])],
  ]) {
    const file = resolve(dir, rel);
    const before = fs.readFileSync(file, 'utf8');
    assert.equal(parseTable(before, header).rows.length, 1, `${rel}: the premise: the table holds a row`);
    const real = fs.readFileSync;
    let refused = 0;
    fs.readFileSync = function (p, ...rest) {
      if (path.resolve(String(p)) === file) {
        refused += 1;
        throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${p}'`), { code: 'EBUSY' });
      }
      return real.call(this, p, ...rest);
    };
    let refusal = null;
    try { write(); } catch (err) { refusal = err; } finally { fs.readFileSync = real; }
    assert.ok(refused >= 1, `${rel}: the premise: no reading was refused`);
    assert.equal(fs.readFileSync(file, 'utf8'), before, `${rel} was written over after a reading another program refused`);
    assert.equal(refusal?.code, 'FILE_UNREADABLE', `${rel}: ${refusal?.message ?? 'written'}`);
    assert.match(refusal.message, /cannot be read \(EBUSY\) - another program may be holding it/);
    // The other program lets go, and the same write goes ahead with the rows that were there.
    write();
    const rows = parseTable(fs.readFileSync(file, 'utf8'), header).rows;
    assert.deepEqual(rows.map((row) => row.cells[header === HEADERS.evidence ? 3 : 0]), ['https://example.invalid/docs/limits', 'https://example.invalid/docs/new'], rel);
  }
});

// Round 7 of the phase-2 review of the locks (2026-11-13), the class behind F1, F3, F7 and F10, and the peer's re-review of
// 5e8af0b (2026-11-13), C64-F7: seven rounds found link, junction and loop forms one file at a time, each judged by the
// code that met it, or by none. The kit has one rule for every file and folder it reads or writes in a project, judged
// before a byte is read or written (`leadsOut`, ADR-0270): the project's own - nothing there yet, or a file, a folder or a
// link whose real path is inside - or a link at the name or on the path that leads out, names nothing, or loops back to
// itself, naming the link. A project that lives under a link, and one spelled with the long-path prefix, are judged by
// their real path. The rule's own cases here; each reader and writer that asks it, in the tests of its own.
test('the kit\'s one rule for a file of the project: inside, out through a link, a link that names nothing, a loop; judged by real path', async () => {
  const core = await import('../lib/core.mjs');
  assert.equal(typeof core.leadsOut, 'function', 'the kit has no one rule for a file of the project');
  const { leadsOut, plainPath } = core;
  const root = makeProject();
  const at = (rel) => resolve(root, rel);
  const judged = (rel, base = root) => {
    const found = leadsOut(base, resolve(base, rel));
    return found && { problem: found.problem, link: found.link && path.relative(root, found.link).split(path.sep).join('/') };
  };
  assert.equal(judged('research/none/x.md'), null, 'nothing there yet, under folders of the project');
  assert.equal(judged(PATHS.evidence), null, 'a file of the project');
  assert.deepEqual(leadsOut(root, path.join(root, '..', 'elsewhere.md')), { problem: 'outside', link: null }, 'a name spelled out of the project');
  // Two dots that only begin a name lead nowhere (Fable's review, 2026-12-24, F-86); a folder beside one of such a name is outside.
  for (const rel of ['..notes/x.md', 'research/..notes.md', '...']) assert.equal(judged(rel), null, rel);
  assert.deepEqual([core.isInside(root, `${root}..notes`), core.isInside(root, path.dirname(root)), core.isInside(root, root)], [false, false, false]);
  fs.mkdirSync(at('research/kept'));
  fs.symlinkSync(at('research/kept'), at('research/alias'), 'junction');
  assert.equal(judged('research/alias/x.md'), null, 'a link to a folder of the project');
  const away = tempDir('fp-rule-away-');
  fs.symlinkSync(away, at('research/away'), 'junction');
  assert.deepEqual(judged('research/away/x.md'), { problem: 'outside', link: 'research/away' });
  assert.deepEqual(judged('research/away'), { problem: 'outside', link: 'research/away' });
  const gone = tempDir('fp-rule-gone-');
  fs.symlinkSync(gone, at('research/gone'), 'junction');
  fs.rmSync(gone, { recursive: true, force: true });
  assert.deepEqual(judged('research/gone/x.md'), { problem: 'dangling', link: 'research/gone' });
  fs.symlinkSync(at('research/self'), at('research/self'), 'junction');
  assert.deepEqual(judged('research/self/x.md'), { problem: 'loop', link: 'research/self' });
  // A project reached through a link of its own is judged by its real path.
  const through = path.join(tempDir('fp-rule-through-'), 'project');
  fs.symlinkSync(root, through, 'junction');
  assert.equal(leadsOut(through, resolve(through, PATHS.evidence)), null, 'a project reached through a link');
  assert.deepEqual(leadsOut(through, resolve(through, 'research/away/x.md'))?.problem, 'outside');
  // The long-path prefix, dropped before a path is resolved.
  const BS = String.fromCharCode(92);
  assert.equal(plainPath(`${BS}${BS}?${BS}C:${BS}work${BS}p`, { platform: 'win32' }), `C:${BS}work${BS}p`);
  assert.equal(plainPath(`${BS}${BS}.${BS}C:${BS}work`, { platform: 'win32' }), `C:${BS}work`);
  assert.equal(plainPath(`${BS}${BS}?${BS}UNC${BS}host${BS}share${BS}p`, { platform: 'win32' }), `${BS}${BS}host${BS}share${BS}p`);
  assert.equal(plainPath(`${BS}${BS}?${BS}C:${BS}work`, { platform: 'linux' }), `${BS}${BS}?${BS}C:${BS}work`);
  if (process.platform === 'win32') {
    const spelled = `${BS}${BS}?${BS}${path.resolve(root)}`;
    assert.equal(leadsOut(spelled, `${spelled}${BS}research${BS}EVIDENCE.md`), null, 'a project spelled with the long-path prefix');
    assert.equal(leadsOut(spelled, `${spelled}${BS}research${BS}away${BS}x.md`)?.problem, 'outside');
  }
});

// Fable's review, 2026-12-24, F-20 and F-45: every file was decoded as UTF-8 whatever its bytes. An evidence table PowerShell had
// saved as UTF-16 was written back by the next collection with a second table, its letters past ASCII gone for good; and a
// contract that is CLOSED as UTF-8 and OPEN as UTF-16, which every editor shows, passed (ADR-0302).
test('a document that is not UTF-8 text fails the gate by name, and every writer refuses it with its bytes left', async () => {
  const [{ applyRequest }, { renderBrief }, { decompose, resolveTopic }, { scaffoldProject }, { runResearch }, { runCheck }] = await Promise.all(
    ['requests', 'brief', 'decompose', 'scaffold', 'research-run', 'checks'].map((name) => import(`../lib/${name}.mjs`)));
  const request = (dir) => applyRequest(dir, 'r-1', { fact: 'The rate limit', blocks: 'The design', urls: ['https://docs.example.com/limits'] }, 1);
  const tables = (dir) => assertTablesWritable(dir);
  // Refused before a search or a page is paid for.
  const paid = () => assert.fail('a provider was asked');
  const run = (dir) => runResearch(dir, { adapter: { name: 'stub', search: paid, runScrape: paid }, sleep: () => {} });
  const writers = {
    [PATHS.discovery]: [request, run],
    [PATHS.plan]: [request, (dir) => { const { error, unreadable } = resolveTopic(dir); if (error) throw Object.assign(new Error(error), { code: unreadable && 'FILE_UNREADABLE' }); }],
    [PATHS.evidence]: [tables, run, (dir) => appendRow(dir, PATHS.evidence, HEADERS.evidence, eCells('E-02'))],
    [PATHS.sources]: [tables, (dir) => upsertRow(dir, PATHS.sources, HEADERS.sources, ['https://a.invalid/', 'P', 'T', '2026-11-08', 'U-1'])],
    [PATHS.map]: [(dir) => decompose(dir, { topic: 'Fixture topic', adapter: {}, dryRun: true })],
    [PATHS.brief]: [(dir) => renderBrief(dir, { force: true, corpus: readCorpus(dir) })],
    '.gitignore': [(dir) => scaffoldProject(dir, { topic: 'Fixture topic' })],
  };
  const utf16 = (text) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
  // The last holds, past its mark, the table as UTF-8: what the old reading judged.
  const damages = [[utf16, 0], [(text) => utf16(text).swap16(), 0], [(text) => Buffer.concat([utf16('<!--'), Buffer.from(text)]), 0],
    [(text) => Buffer.from(`caf\u00e9\n${text}`, 'latin1'), 1], [(text) => Buffer.from(`${text.trimEnd()}\n\u0000`), 'last']];
  const tree = (dir) => fs.readdirSync(dir, { recursive: true }).sort().filter((rel) => fs.statSync(path.join(dir, rel)).isFile())
    .map((rel) => [rel, fs.readFileSync(path.join(dir, rel), 'latin1')]);
  const dir = makePassingProject();
  writeText(resolve(dir, '.gitignore'), 'node_modules/\n');
  if (!readText(resolve(dir, PATHS.brief))) writeText(resolve(dir, PATHS.brief), '# Brief\n');
  for (const [rel, writes] of Object.entries(writers)) {
    const file = resolve(dir, rel);
    const text = readText(file);
    for (const [damage, at] of damages) {
      fs.writeFileSync(file, damage(text));
      const line = at === 'last' ? text.trimEnd().split('\n').length + 1 : at;
      // A NUL is no encoding, and saving the file as UTF-8, the step it had, keeps it (the phase-2 review of the reader, 2026-12-26, F4).
      const nul = at === 'last';
      const what = nul ? `holds a NUL character at line ${line}` : line ? `is not UTF-8 text at line ${line}` : 'is saved as UTF-16';
      const before = tree(dir);
      for (const write of writes) {
        assert.throws(() => write(dir), (err) => err.code === 'FILE_UNREADABLE' && err.message.endsWith(` ${what}, ${nul ? 'which no text has' : 'and the kit reads and writes UTF-8'}. `
          + `Nothing was written to it; ${nul ? 'remove every NUL from it' : 'save it as UTF-8'}, then run again.`), `${rel}, ${what}`);
      }
      assert.deepEqual(tree(dir), before, `${rel}, ${what}: a file was written`);
      if (rel === '.gitignore') continue;
      const shape = runCheck('corpus-shape', readCorpus(dir, { sketches: false }));
      assert.deepEqual(shape.filter((f) => f.severity === 'fail').map((f) => [f.rule, f.detail]),
        [['file-encoding', `${rel}${line ? `:${line}` : ''} ${what}, ${nul ? 'which no text has, so it was not read; remove every NUL from it' : 'and the kit reads UTF-8, so it was not read; save it as UTF-8'}`]]);
      assert.throws(() => readCorpus(dir, { strict: true }), { code: 'FILE_UNREADABLE' });
    }
    writeText(file, text);
  }
  const plan = resolve(dir, PATHS.plan);
  const written = readText(plan);
  fs.writeFileSync(plan, utf16(written));
  const ran = spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', 'research.mjs'), '--dry-run', '--transport', 'http-keyless', '--search-transport', 'http-keyless'],
    { cwd: dir, env: { ...process.env, FETCHPROOF_CONFIG: path.join(dir, 'absent.json') }, encoding: 'utf8', windowsHide: true });
  assert.deepEqual([ran.status, ran.stderr], [2, 'research/plan.json is saved as UTF-16, and the kit reads UTF-8 - nothing was collected. Save it as UTF-8, then run this again.\n']);
  writeText(plan, written);
  // UTF-8 with its mark, and a replacement character somebody wrote, are text: read, and written back as they stand.
  const file = resolve(dir, PATHS.evidence);
  writeText(file, `\uFEFF${readText(file).trimEnd()}\n\ncaf\u00e9 \uFFFD \u{1F600}\n`);
  appendRow(dir, PATHS.evidence, HEADERS.evidence, eCells('E-02'));
  assert.equal(readCorpus(dir).evidence.length, 2);
  assert.ok(readText(file).startsWith('\uFEFF') && readText(file).endsWith('caf\u00e9 \uFFFD \u{1F600}\n'));
});

// The phase-2 review of the reader, 2026-12-26, F4: a NUL in a page's sentence or title, a search result's title or a builder's request was
// written into the tables as it came, and the kit refused its own files from then on.
test('a NUL a page, a search or a request brings is written as U+FFFD, and the project is read, written and passed after it', async () => {
  const [{ applyRequest }, { decompose }, { scaffoldProject }] = await Promise.all(['requests', 'decompose', 'scaffold'].map((name) => import(`../lib/${name}.mjs`)));
  const NUL = '\u0000';
  assert.deepEqual([escapeCell, corpusLib.escapeLine, corpusLib.codeSpan, corpusLib.escapeUrl].map((write) => write(`a${NUL}b`)), ['a\uFFFDb', 'a\uFFFDb', '`a\uFFFDb`', 'a%00b']);
  const dir = makePassingProject();
  const page = (url, title, markdown) => collectOne(dir, url, { corpus: readCorpus(dir), type: 'P', usedFor: 'U-1', transportName: 'stub', sleep: () => {},
    runScrape: (u) => ({ ok: true, url: u, title, markdown, statusCode: 200, transport: 'stub', completeness: 'full', omitted: '', cmd: `stub ${u}` }) });
  const words = 'Other words of the page stand here. '.repeat(20);
  assert.equal(page('https://example.invalid/files', `Files${NUL}s`, `# Files\n\nThe maximum ${NUL}le size is 100 MB per request on every plan.\n\n${words}`).status, 'collected');
  assert.equal(applyRequest(dir, 'r-1', { fact: `The maximum ${NUL}le size`, blocks: 'The form', urls: ['https://example.invalid/more'] }, 1).unknown, 'U-2');
  assert.equal(page('https://example.invalid/more', 'More', `# More\n\nThe limit is 10 uploads per minute for each key.\n\n${words}`).status, 'collected');
  for (const rel of [PATHS.discovery, PATHS.evidence, PATHS.sources]) {
    const text = readText(resolve(dir, rel));
    assert.deepEqual([text.includes(NUL), text.includes('\uFFFD')], [false, true], rel);
  }
  corrupt(dir, PATHS.discovery, (text) => text.replace(/\| OPEN \|\s*\|/, '| CLOSED | E-02 |'));
  assert.deepEqual(runPreflight(dir).failures, []);
  // The map's words from a search and from the topic.
  const fresh = tempDir('fp-nul-map-');
  const topic = `Rate limits of the ${NUL} example service`;
  scaffoldProject(fresh, { topic });
  decompose(fresh, { topic, maxScrapes: 0, force: true, log: () => {}, adapter: { name: 'stub', runScrape: () => ({ ok: false, error: 'not asked' }),
    search: () => ({ ok: true, cmd: 'stub search', results: [{ url: `https://example.invalid/li${NUL}mits`, title: `Rate limits of the example service: ${NUL} quotas`, description: 'Rate limits' }] }) } });
  assert.deepEqual(readCorpus(fresh).problems.filter((p) => p.kind === 'file-encoding'), []);
  assert.ok(readText(resolve(fresh, PATHS.map)).includes('https://example.invalid/li%00mits'), 'the premise: the map names the page');
});

// Round 7 of the phase-2 review of the locks (2026-11-13), F3: a clone's link at the ledger, plan.json, kit.json or a
// table, to a file outside the project, was read by every reader - preflight, the gate, handoff, doctor, research - and a
// file that was no JSON had JSON.parse's reading of its first characters printed. A file of the corpus that is not the
// project's own is read by no reader (ADR-0270): the gate's reading takes it for no file and names it, a blocking
// `file-outside`, none of its text; a writer's reading (`strict`) refuses it, `LINK_OUT`.
test('a file of the corpus that is a link out of the project is never read: the gate names it and fails, and a writer\'s reading refuses it', () => {
  const SECRET = 'fake-secret-beside-the-clone';
  const elsewhere = tempDir('fp-corpus-outside-');
  for (const rel of [PATHS.sources, PATHS.plan, PATHS.kit, PATHS.ledger]) {
    const dir = makePassingProject();
    const outside = path.join(elsewhere, `${path.basename(rel)}.txt`);
    writeText(outside, `${SECRET} {\n| a | b |\n`);
    fs.rmSync(resolve(dir, rel), { force: true });
    requireSymlink(outside, resolve(dir, rel), `a link at ${rel} to a file outside the project`);
    const corpus = readCorpus(dir);
    assert.ok(!JSON.stringify(corpus).includes(SECRET), `${rel}: the corpus read the file the link names`);
    const named = corpus.problems.filter((p) => p.kind === 'file-outside');
    assert.deepEqual(named.map((p) => p.file), [rel], `${rel}: ${JSON.stringify(corpus.problems.map((p) => p.kind))}`);
    assert.ok(named[0].detail.startsWith('is a link that leads out of the project - the kit reads only the project\'s own files, so it was not read; '), named[0].detail);
    const verdict = runPreflight(dir);
    assert.ok(!JSON.stringify(verdict).includes(SECRET), `${rel}: a check quoted the file the link names`);
    assert.ok(verdict.failures.some((f) => f.check === 'corpus-shape' && f.rule === 'file-outside'), `${rel}: ${JSON.stringify(verdict.failures.map((f) => `${f.check}/${f.rule}`))}`);
    assert.throws(() => readCorpus(dir, { strict: true }), (err) => err?.code === 'LINK_OUT' && err.message.startsWith(`${rel} is a link that leads out of the project.`) && !err.message.includes(SECRET), rel);
    assert.equal(fs.readFileSync(outside, 'utf8'), `${SECRET} {\n| a | b |\n`, `${rel}: the file the link names was written`);
  }
});

// The phase-2 review of the locks, round 8 (2026-11-15), F10: a file of the corpus not read because it is a link out of
// the project was named by file-outside, with the step that ends it - and again by the checks that missed its table, as
// "not a readable file (a directory, or a file that could not be read)", to make readable "from git" or restore from it,
// which holds the link. A check whose own loss it is names it in the rule's words; corpus-shape names it once (ADR-0270,
// amended 2026-11-15). requireSymlink names a host that refuses a file link, UNSUP. On the code before, the map, the
// evidence table and the plan were each named so.
test('a file of the corpus that is a link out of the project is named in the rule\'s words alone: never "not a readable file", never "from git"', () => {
  const elsewhere = tempDir('fp-corpus-outside-words-');
  for (const rel of [PATHS.map, PATHS.evidence, PATHS.sources, PATHS.plan]) {
    const dir = makePassingProject();
    const outside = path.join(elsewhere, `${path.basename(rel)}.copy`);
    fs.copyFileSync(resolve(dir, rel), outside);
    fs.rmSync(resolve(dir, rel), { force: true });
    requireSymlink(outside, resolve(dir, rel), `a link at ${rel} to a file outside the project`);
    const about = runPreflight(dir).findings.filter((f) => String(f.detail ?? '').includes(rel));
    const shown = JSON.stringify(about.map((f) => `${f.check}/${f.rule}: ${f.detail}`));
    assert.ok(about.some((f) => f.check === 'corpus-shape' && f.rule === 'file-outside'), `${rel}: ${shown}`);
    assert.equal(about.filter((f) => f.check === 'corpus-shape').length, 1, `${rel}: corpus-shape named it more than once: ${shown}`);
    for (const f of about) assert.ok(!/not a readable file|from git/.test(f.detail), `${rel}: ${f.check}/${f.rule}: ${f.detail}`);
  }
});

// The peer's re-review of 063a9f6 (2026-11-14), C70-F1 (medium), C70-F2 and C70-F3: the rule resolved the root and the
// file with Node's realpath alone. A working folder spelled in the GLOBALROOT or the volume-GUID form, which Node cannot
// resolve (ENOENT, EISDIR), was read as the project's own for every file: a linked-out file was read, and `audit --force`
// wrote its audits through a junction at research/audits into a folder outside. Node reads a junction whose target is so
// spelled as a plain folder of the project, and called a symbolic link with such a target one that names nothing. The
// root and the file are now resolved as the system resolves them, by one engine (ADR-0270, amended 2026-11-15): from such
// a working folder the link is outside, the junction is outside, and the link is a link out. And from a share of this
// machine's own drive, an in-project junction is the project's own. The device forms are Windows's; elsewhere each path
// is spelled as it is, and the same is asked of it.
test('the rule resolves the project and its links as the system does: a working folder in the device form, a junction or a link whose target is so spelled, an in-project junction under a share of the drive', async () => {
  const { leadsOut } = await import('../lib/core.mjs');
  const { writeAudit } = await import('../lib/audit.mjs');
  const BS = String.fromCharCode(92);
  const windows = process.platform === 'win32';
  const root = makePassingProject();
  const away = tempDir('fp-rule-device-away-');
  writeText(path.join(away, 'x.md'), 'outside');
  // The GLOBALROOT form of a path on the scratch folders' drive, found by reading a file through each device.
  let volume = null;
  const device = (p, n = volume) => [`${BS}${BS}?`, 'GLOBALROOT', 'Device', `HarddiskVolume${n}`, path.resolve(p).slice(3)].join(BS);
  if (windows) {
    for (let n = 1; n <= 64 && volume === null; n += 1) {
      try { if (fs.readFileSync(device(path.join(away, 'x.md'), n), 'utf8') === 'outside') volume = n; } catch { /* not this one */ }
    }
    requireCapability(volume, 'DEVICE-PATH-NOT-FOUND', `${away} is reached through no HarddiskVolume device, so no path can be spelled in the device form`);
  }
  const spell = (p) => (windows ? device(p) : path.resolve(p));
  const under = (base, rel) => (windows ? [base, ...rel.split('/')].join(BS) : path.join(base, ...rel.split('/')));
  const made = [];
  const junction = (target, at) => { fs.symlinkSync(target, at, 'junction'); made.push(at); };
  try {
    // From a working folder in the device form: a file of the project is its own, and research/audits a junction out is not.
    const audits = resolve(root, PATHS.audits);
    fs.rmSync(audits, { recursive: true, force: true });
    junction(away, audits);
    const spelled = spell(root);
    assert.equal(leadsOut(spelled, under(spelled, PATHS.evidence)), null, 'a file of the project, from the device form');
    assert.equal(leadsOut(spelled, under(spelled, `${PATHS.audits}/index.json`))?.problem, 'outside', 'research/audits leads out, from the device form');
    const rendered = writeAudit(spelled, { date: '2026-11-15', force: true, env: {} });
    assert.equal(rendered.written, false, 'the render wrote through research/audits, from the device form');
    assert.deepEqual(fs.readdirSync(away), ['x.md'], 'the render wrote into the folder outside the project');
    // A junction whose target is spelled in the device form: out of the project, the link named; into it, its own.
    junction(spell(away), resolve(root, 'research/elsewhere'));
    assert.deepEqual(leadsOut(root, resolve(root, 'research/elsewhere/x.md')), { problem: 'outside', link: resolve(root, 'research/elsewhere') });
    fs.mkdirSync(resolve(root, 'research/kept'));
    junction(spell(resolve(root, 'research/kept')), resolve(root, 'research/kept-again'));
    assert.equal(leadsOut(root, resolve(root, 'research/kept-again/y.md')), null, 'a junction to a folder of the project');
    // Under a share of this machine's own drive, where it answers, an in-project junction is the project's own.
    const share = windows ? [`${BS}${BS}localhost`, `${path.resolve(root)[0]}${String.fromCharCode(36)}`, path.resolve(root).slice(3)].join(BS) : '';
    if (share && fs.existsSync(share)) assert.equal(leadsOut(share, under(share, 'research/kept-again/y.md')), null, 'an in-project junction, from a share of the drive');
    // A symbolic link whose target is spelled in the device form leads out; it does not name nothing.
    requireSymlink(spell(path.join(away, 'x.md')), resolve(root, 'research/linked.md'), 'a link whose target is spelled in the device form');
    made.push(resolve(root, 'research/linked.md'));
    assert.equal(leadsOut(root, resolve(root, 'research/linked.md'))?.problem, 'outside');
  } finally {
    // Removed here: a junction Node reads as a plain folder would be walked into by a recursive removal.
    for (const at of made.reverse()) { try { const s = fs.lstatSync(at); if (s.isDirectory() && !s.isSymbolicLink()) fs.rmdirSync(at); else fs.unlinkSync(at); } catch { /* gone */ } }
  }
});
// The peer's re-review of 4b2f412 (2026-11-15), C75-F6 and C75-F8: no test reached the rule's `unresolved`, nor any branch
// that turns on which engine resolves what, so a port that answered null there - C70-F1 back - passed every test. Each is
// reached here by answering for the system's resolution (`fs.realpathSync.native`) and Node's (`fs.realpathSync`) as the
// case answers, restored after. And where the system resolves the root and fails at the name with any code but a refused
// look - EISDIR, ENOTSUP, EINVAL: a filesystem that gives no final path and serves reads - Node's pair read a junction to
// a volume-GUID target as a folder of the project; such a name is `unresolved` now (ADR-0270, amended 2026-11-15).
test('each way the two engines answer is judged as the rule says: unresolved where neither places a name that is there, Node\'s pair where the system cannot resolve the root, a refused look left to the reading', async () => {
  const { leadsOut, ownPath } = await import('../lib/core.mjs');
  const { zipAudit } = await import('../lib/audit.mjs');
  const root = makePassingProject();
  const file = resolve(root, PATHS.evidence);
  const away = tempDir('fp-engines-away-');
  writeText(path.join(away, 'x.md'), 'outside');
  const js = fs.realpathSync;
  const native = js.native;
  const failing = (code) => Object.assign(new Error(`${code}: as the case answers`), { code });
  const is = (p, which) => path.resolve(String(p)) === path.resolve(which);
  // `system` and `node` answer for a path: an error to throw, a path to give, or undefined for the engine's own answer.
  const answering = ({ system = () => undefined, node = () => undefined }, fn) => {
    const as = (own, says) => (p, ...rest) => {
      const said = says(p);
      if (said === undefined) return own(p, ...rest);
      if (said instanceof Error) throw said;
      return said;
    };
    fs.realpathSync = Object.assign(as(js, node), { native: as(native, system) });
    try { return fn(); } finally { fs.realpathSync = js; }
  };
  const at = (which, answer) => (p) => (is(p, which) ? answer : undefined);
  const judge = (engines) => answering(engines, () => leadsOut(root, file));
  // Both fail at the name, neither a refused look: not known.
  assert.deepEqual(judge({ system: at(file, failing('EINVAL')), node: at(file, failing('EINVAL')) }), { problem: 'unresolved', link: null });
  // The system resolves the root and fails at the name, Node's walk placing it in the project: not known either (C75-F8).
  for (const code of ['EISDIR', 'ENOTSUP', 'EINVAL']) assert.deepEqual(judge({ system: at(file, failing(code)) }), { problem: 'unresolved', link: null }, code);
  // The system cannot resolve the root and Node can: Node's pair - the project's own file is its own, one Node places outside is not.
  assert.equal(judge({ system: at(root, failing('EISDIR')) }), null, 'Node\'s pair, the project\'s own file');
  assert.deepEqual(judge({ system: at(root, failing('EISDIR')), node: at(file, native(path.join(away, 'x.md'))) }), { problem: 'outside', link: null });
  // The system refuses the look at the name, and Node fails there too: left to the reading that follows.
  assert.equal(judge({ system: at(file, failing('EACCES')), node: at(file, failing('EINVAL')) }), null);
  // Neither resolves the root: not known; a writer is refused, LINK_OUT, and the bundle says the manifest cannot be judged.
  const neither = { system: at(root, failing('EINVAL')), node: at(root, failing('EINVAL')) };
  assert.deepEqual(judge(neither), { problem: 'unresolved', link: null });
  const refused = answering(neither, () => { try { ownPath(root, file); return null; } catch (err) { return err; } });
  assert.equal(refused?.code, 'LINK_OUT', refused?.message ?? 'not refused');
  assert.equal(refused.message, `${PATHS.evidence} cannot be judged - the system gives no real path for it or for the project's folder, so where it leads `
    + 'is not known. The kit reads and writes only the project\'s own files, so nothing was read from it or written to it: open the project by '
    + 'its drive path, then run again.');
  const bundle = answering(neither, () => zipAudit(root));
  assert.equal(bundle.ok, false);
  assert.ok(String(bundle.reason).startsWith(`${PATHS.audits}/index.json cannot be judged`), bundle.reason);
});

// The same review, C75-F5: the captures were judged by Node's real path first (`realInside`), so with research/raw a
// junction to the volume-GUID or GLOBALROOT form of a folder outside the project - which Node reads as a plain folder -
// the corpus read the captures there, evidence-context printed an excerpt of one into an agent's context, and the
// package walk took them in. They are asked by the rule's pair now (ADR-0270, amended 2026-11-15): outside, none read.
// The device forms are Windows's; elsewhere the target is spelled as it is, a junction is a directory link, and the same
// is asked of it.
test('captures behind a junction Node reads as a folder are outside: the corpus indexes none, evidence-context reads none, and packaging refuses them', async () => {
  const { evidenceContext } = await import('../lib/evidence-context.mjs');
  const { collectProjectFiles } = await import('../lib/artifact.mjs');
  const BS = String.fromCharCode(92);
  const root = makePassingProject();
  const away = tempDir('fp-captures-device-away-');
  writeText(path.join(away, 'probe.txt'), 'outside');
  let spell = (p) => path.resolve(p);
  if (process.platform === 'win32') {
    const device = (p, n) => [`${BS}${BS}?`, 'GLOBALROOT', 'Device', `HarddiskVolume${n}`, path.resolve(p).slice(3)].join(BS);
    let volume = null;
    for (let n = 1; n <= 64 && volume === null; n += 1) {
      try { if (fs.readFileSync(device(path.join(away, 'probe.txt'), n), 'utf8') === 'outside') volume = n; } catch { /* not this one */ }
    }
    requireCapability(volume, 'DEVICE-PATH-NOT-FOUND', `${away} is reached through no HarddiskVolume device, so no path can be spelled in the device form`);
    spell = (p) => device(p, volume);
  }
  const raw = resolve(root, PATHS.raw);
  const captures = path.join(away, 'raw');
  fs.cpSync(raw, captures, { recursive: true });
  fs.rmSync(raw, { recursive: true, force: true });
  fs.symlinkSync(spell(captures), raw, 'junction');
  try {
    const corpus = readCorpus(root);
    assert.equal(corpus.captures.byUrl.size, 0, 'a capture outside the project was indexed');
    const cited = evidenceContext(corpus, 'U-1').cited ?? [];
    assert.ok(cited.length > 0, 'the premise: U-1 cites no evidence');
    for (const row of cited) {
      assert.equal(row.excerpt ?? '', '', `${row.id}: an excerpt of a capture outside the project was printed`);
      assert.match(String(row.excerptProblem), /is outside the project, so it is not read/, row.id);
    }
    assert.throws(() => collectProjectFiles(root), (err) => err.code === 'OUTSIDE_PROJECT' && err.message.startsWith(`${PATHS.raw} is a link to somewhere outside the project`),
      'packaging took in the captures outside the project');
  } finally {
    // Removed here: a junction Node reads as a plain folder would be walked into by a recursive removal.
    try { const s = fs.lstatSync(raw); if (s.isDirectory() && !s.isSymbolicLink()) fs.rmdirSync(raw); else fs.unlinkSync(raw); } catch { /* gone */ }
  }
});

// The phase-2 review of the locks, round 10, 2026-11-27, F1 (a regression of ba70b9c) and F2: from a working folder
// spelled as the share of its own drive (\localhost\E$\...), the system names a junction whose target is on another
// volume by its own name - SMB gives no normalized name for a path outside the share's folder, and the name is then made
// of the path's own parts - and for some seconds after any such look through the share, every junction there. The
// readers took the system's pair as it came, so with research/raw such a junction the corpus read the captures on the
// other volume, evidence-context printed an excerpt of one into an agent's context, and the package walk packed them;
// and the rule called the name the project's own. Under a root the system names by a share, a link it names by its own
// name is not known now (`blindLink`, ADR-0270, amended 2026-11-27): none of the readers reads behind it, and the rule
// says `unresolved`, naming the link. The system's answer is made here as SMB gives it, each name at the link or under it
// named as it is spelled, since no other volume is the suite's to link to: for a junction `lstat` sees as a link, and for
// one whose target is spelled in the device form - which Node reads as a plain folder, and which, led to another volume,
// `stat` finds on another volume than the folder above it. On Windows where the share answers; elsewhere, and where it
// does not, the project's own spelling, where the link leads out by its real path and the same is asked of it. The share
// is spelled by the system's own name for the folder: Windows CI hands out its temp folder by a short name (`RUNNER~1`),
// and under a root so spelled the link's name as spelled is not the system's, so it is `outside` - refused as well, and
// this test was red there (found beside round 6 of the review of the tests and harness, 2026-12-23).
test('from a working folder spelled as the share of its drive, a link the system names by its own name is not known: the corpus indexes no capture behind it, evidence-context reads none, packaging refuses them, and the rule calls it unresolved', async () => {
  const { leadsOut } = await import('../lib/core.mjs');
  const { evidenceContext } = await import('../lib/evidence-context.mjs');
  const { collectProjectFiles } = await import('../lib/artifact.mjs');
  const BS = String.fromCharCode(92);
  const windows = process.platform === 'win32';
  const native = fs.realpathSync.native;
  const stat = fs.statSync;
  for (const shape of ['a link lstat sees', 'a junction Node reads as a folder, led to another volume']) {
    const dir = makePassingProject();
    const away = tempDir('fp-captures-share-away-');
    writeText(path.join(away, 'probe.txt'), 'outside');
    let spell = (p) => path.resolve(p);
    if (windows && shape !== 'a link lstat sees') {
      const device = (p, n) => [`${BS}${BS}?`, 'GLOBALROOT', 'Device', `HarddiskVolume${n}`, path.resolve(p).slice(3)].join(BS);
      let volume = null;
      for (let n = 1; n <= 64 && volume === null; n += 1) {
        try { if (fs.readFileSync(device(path.join(away, 'probe.txt'), n), 'utf8') === 'outside') volume = n; } catch { /* not this one */ }
      }
      requireCapability(volume, 'DEVICE-PATH-NOT-FOUND', `${away} is reached through no HarddiskVolume device, so no path can be spelled in the device form`);
      spell = (p) => device(p, volume);
    }
    const raw = resolve(dir, PATHS.raw);
    fs.cpSync(raw, path.join(away, 'raw'), { recursive: true });
    fs.rmSync(raw, { recursive: true, force: true });
    fs.symlinkSync(spell(path.join(away, 'raw')), raw, windows ? 'junction' : 'dir');
    const named = native(dir);
    const share = windows ? [`${BS}${BS}localhost`, `${named[0]}${String.fromCharCode(36)}`, named.slice(3)].join(BS) : '';
    const root = share && fs.existsSync(share) ? share : dir;
    const linked = resolve(root, PATHS.raw);
    const atOrUnder = (p) => {
      const rel = path.relative(linked, path.resolve(String(p)));
      return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
    };
    if (root === share) {
      fs.realpathSync.native = (p, ...rest) => (atOrUnder(p) ? path.resolve(String(p)) : native(p, ...rest));
      if (shape !== 'a link lstat sees') {
        fs.statSync = function onAnotherVolume(p, ...rest) {
          const answer = stat.call(this, p, ...rest);
          return answer && atOrUnder(p) ? Object.assign(Object.create(Object.getPrototypeOf(answer)), answer, { dev: answer.dev + 1 }) : answer;
        };
      }
    }
    try {
      const corpus = readCorpus(root);
      assert.equal(corpus.captures.byUrl.size, 0, `${shape}: a capture behind the link was indexed, from ${root}`);
      const cited = evidenceContext(corpus, 'U-1').cited ?? [];
      assert.ok(cited.length > 0, 'the premise: U-1 cites no evidence');
      for (const row of cited) {
        assert.equal(row.excerpt ?? '', '', `${shape}, ${row.id}: an excerpt of a capture behind the link was printed`);
        assert.match(String(row.excerptProblem), /is outside the project, so it is not read/, `${shape}, ${row.id}`);
      }
      assert.throws(() => collectProjectFiles(root), (err) => err.code === 'OUTSIDE_PROJECT' && err.message.startsWith(`${PATHS.raw} is a link to somewhere outside the project`),
        `${shape}: packaging took in the captures behind the link`);
      assert.deepEqual(leadsOut(root, resolve(root, PATHS.ledger)), { problem: root === share ? 'unresolved' : 'outside', link: linked }, shape);
    } finally {
      fs.realpathSync.native = native;
      fs.statSync = stat;
      // Removed here: a junction Node reads as a plain folder would be walked into by a recursive removal.
      try { const s = fs.lstatSync(raw); if (s.isDirectory() && !s.isSymbolicLink()) fs.rmdirSync(raw); else fs.unlinkSync(raw); } catch { /* gone */ }
    }
  }
});


// The phase-2 review of the locks, round 8, 2026-11-15, outside its task, (a) and (b), and their class: export-warc's
// default output and deploy's SKILL.md in a bound project were written through a link, over the file it named outside the
// project. Every call in the kit that writes or removes a file is pinned here - an fs call of that kind, or a call of a
// function that writes or removes the path its caller hands it - by its module, the top-level function it stands in and
// the call, with how many such calls that function makes and what keeps each to the project's own files: the kit's one
// rule (`leadsOut`, ADR-0270), or a function that applies it, called in that function or in the ones named; or, for a
// file that is no project's, whose file it is. A new writer is a name this list does not hold, and fails here until it
// is judged.
test('every call that writes or removes a file is pinned, and each that can reach a file of a project applies the kit\'s one rule', () => {
  const judged = (rule, ...at) => ({ rule, at });
  const HANDS = 'the path its caller hands it: each call of it is pinned here';
  const MACHINE = 'the machine\'s: the kit\'s deployment, the machine config and install state, the daily page meter and the records beside it, the agent\'s settings';
  const TEMPORARY = 'a folder it makes in the temporary folder, and what it writes there';
  const OPERATOR = 'where the operator names it - an --out, --report or out_dir - and by default the working folder or a new temporary one';
  const SUITE = 'the suite\'s own result file';
  const NOTHING = 'opens the file for writing and closes it, and writes nothing';
  // A function whose write is a function handed in - the tests' seam - so no fs call of its own is seen here.
  const SEAMS = { renameRetrying: 'lib/core.mjs', removeRetrying: 'lib/core.mjs' };
  // Each function a writer judges its names by, and the call in it that is the kit's rule or one that applies it.
  const RULES = {
    ownPath: ['lib/core.mjs ownPath', 'leadsOut'],
    auditTarget: ['lib/audit.mjs auditTarget', 'leadsOut'],
    assertCapturePath: ['lib/collect.mjs assertCapturePath', 'leadsOut'],
    assertAppendable: ['lib/provenance.mjs assertAppendable', 'ownPath'],
    refuseLinkedPath: ['lib/requests.mjs refuseLinkedPath', 'ownPath'],
    refuseRequestLinks: ['lib/requests.mjs refuseRequestLinks', 'refuseLinkedPath'],
    projectTreeRefusal: ['lib/installer.mjs projectTreeRefusal', 'leadsOut'],
    treeRefusal: ['lib/installer.mjs treeRefusal', 'leadsOut'],
  };
  // `isSymbolicLink` stands for the stricter rule of a name the kit makes in a folder the operator names: a link at the
  // name is refused outright (the corpus package collect-remote saves).
  const PINNED = {
    'bin/artifact.mjs (top) writeArtifact': [1, judged('leadsOut')],
    'bin/artifact.mjs (top) writePartial': [1, judged('leadsOut')],
    'bin/collect-remote.mjs (top) usableOutDir': [1, OPERATOR],
    'bin/export-warc.mjs (top) writeBytes': [1, judged('leadsOut')],
    'bin/researcher-release.mjs main writeText': [1, OPERATOR],
    'bin/selftest.mjs tempProblem mkdtempSync': [1, TEMPORARY],
    'bin/selftest.mjs tempProblem removeTree': [1, TEMPORARY],
    'bin/selftest.mjs writeResultFile writeFileSync': [1, SUITE],
    'lib/archive.mjs writeZip ensureDir': [1, HANDS],
    'lib/archive.mjs writeZip writeBytes': [1, HANDS],
    'lib/artifact-validator.mjs materializeProject mkdirSync': [1, HANDS],
    'lib/artifact-validator.mjs materializeProject writeFileSync': [1, HANDS],
    'lib/artifact-validator.mjs validateArtifact materializeProject': [1, TEMPORARY],
    'lib/artifact-validator.mjs validateArtifact mkdtempSync': [1, TEMPORARY],
    'lib/artifact-validator.mjs validateArtifact removeTree': [1, TEMPORARY],
    'lib/artifact.mjs writeArtifact writeBytes': [1, HANDS],
    'lib/artifact.mjs writePartial writeBytes': [1, HANDS],
    'lib/audit.mjs writeAudit writeJson': [1, judged('auditTarget')],
    'lib/audit.mjs writeAudit writeText': [1, judged('auditTarget')],
    'lib/audit.mjs zipAudit writeZip': [1, judged('auditTarget')],
    'lib/auto-collect.mjs createAutoCollect mkdtempSync': [1, TEMPORARY],
    'lib/auto-collect.mjs createAutoCollect removeTree': [1, TEMPORARY],
    'lib/auto-collect.mjs createAutoCollect writeJson': [2, judged('refuseRequestLinks', 'lib/auto-collect.mjs createAutoCollect', 'lib/requests.mjs applyRequest')],
    'lib/brief.mjs renderBrief writeText': [1, judged('ownPath')],
    'lib/browser-guard.mjs makeProfile mkdirSync': [1, TEMPORARY],
    'lib/browser-guard.mjs makeProfile writeFileSync': [1, TEMPORARY],
    'lib/browser-guard.mjs makeRenderFolder mkdtempSync': [1, TEMPORARY],
    'lib/browser-guard.mjs renderThroughGuard removeRetrying': [2, TEMPORARY],
    'lib/browser-transport.mjs renderGuarded remove': [1, TEMPORARY],
    'lib/browser-transport.mjs retryLeftBehind remove': [1, TEMPORARY],
    'lib/collect.mjs writeRaw writeText': [1, judged('assertCapturePath')],
    'lib/collect.mjs writeSource removeFile': [1, judged('assertCapturePath')],
    'lib/collect.mjs writeSource writeText': [1, judged('assertCapturePath')],
    'lib/core.mjs appendLine ensureDir': [1, HANDS],
    'lib/core.mjs assertWritable openSync': [1, NOTHING],
    'lib/core.mjs emptyOrLink rmdirSync': [1, HANDS],
    'lib/core.mjs ensureDir mkdirSync': [1, HANDS],
    'lib/core.mjs inGroup chownSync': [1, HANDS],
    'lib/core.mjs keepBackup writeText': [1, judged('ownPath')],
    'lib/core.mjs removeEntry removeEntry': [2, HANDS],
    'lib/core.mjs removeEntry rmdirSync': [2, HANDS],
    'lib/core.mjs removeEntry unlinkSync': [1, HANDS],
    'lib/core.mjs removeFile unlinkSync': [1, HANDS],
    'lib/core.mjs removeTree emptyOrLink': [1, HANDS],
    'lib/core.mjs removeTree removeEntry': [1, HANDS],
    'lib/core.mjs writeBytes chmodSync': [1, HANDS],
    'lib/core.mjs writeBytes ensureDir': [1, HANDS],
    'lib/core.mjs writeBytes inGroup': [1, HANDS],
    'lib/core.mjs writeBytes renameRetrying': [1, HANDS],
    'lib/core.mjs writeBytes removeFile': [1, HANDS],
    'lib/core.mjs writeBytes writeFileSync': [2, HANDS],
    'lib/core.mjs writeJson writeText': [1, HANDS],
    'lib/core.mjs writeText writeBytes': [1, HANDS],
    'lib/corpus.mjs appendChecked writeText': [2, HANDS],
    'lib/corpus.mjs appendJsonLine appendLine': [1, judged('ownPath')],
    'lib/corpus.mjs appendRow appendChecked': [1, judged('ownPath')],
    'lib/corpus.mjs upsertRow appendChecked': [1, judged('ownPath')],
    'lib/corpus.mjs upsertRow writeText': [1, judged('ownPath')],
    'lib/decompose.mjs draftMap writeText': [1, judged('ownPath')],
    'lib/dispatch.mjs fetchCorpus mkdtempSync': [1, TEMPORARY],
    'lib/dispatch.mjs fetchCorpus usableOutDir': [3, OPERATOR],
    'lib/dispatch.mjs fetchCorpus writeBytes': [1, judged('isSymbolicLink')],
    'lib/dispatch.mjs usableOutDir mkdirSync': [1, HANDS],
    'lib/dispatch.mjs usableOutDir removeTree': [1, HANDS],
    'lib/gate.mjs evaluate removeTree': [2, TEMPORARY],
    'lib/gate.mjs materializeIndex mkdtempSync': [1, TEMPORARY],
    'lib/gate.mjs materializeIndex removeScratch': [2, TEMPORARY],
    'lib/gate.mjs removeCommitScratch emptyOrLink': [1, HANDS],
    'lib/gate.mjs removeCommitScratch removeTree': [2, HANDS],
    'lib/gate.mjs removeScratch removeTree': [1, HANDS],
    'lib/gate.mjs runSuiteHere openSync': [1, TEMPORARY],
    'lib/gate.mjs runSuiteHere removeFile': [1, TEMPORARY],
    'lib/gate.mjs runSuiteOnCommit mkdirSync': [1, TEMPORARY],
    'lib/gate.mjs runSuiteOnCommit mkdtempSync': [1, TEMPORARY],
    'lib/gate.mjs runSuiteOnCommit removeCommitScratch': [1, TEMPORARY],
    'lib/gate.mjs runSuiteOnCommit writeFileSync': [2, TEMPORARY],
    'lib/gate.mjs scratchInUse renameSync': [1, 'a scratch of the gate\'s own, renamed to the name it has'],
    'lib/gate.mjs sweepAbandonedScratches removeCommitScratch': [1, TEMPORARY],
    'lib/gate.mjs sweepAbandonedScratches removeFile': [1, TEMPORARY],
    'lib/installer.mjs closeBackups chmodSync': [1, MACHINE],
    'lib/installer.mjs deploy keepChanged': [1, MACHINE],
    'lib/installer.mjs deploy writeRecord': [3, judged('projectTreeRefusal', 'lib/installer.mjs linkedOut')],
    'lib/installer.mjs deploy writeTree': [2, judged('projectTreeRefusal', 'lib/installer.mjs linkedOut')],
    'lib/installer.mjs installCommitGate chmodSync': [1, MACHINE],
    'lib/installer.mjs installEditGate ensureDir': [1, MACHINE],
    'lib/installer.mjs installEditGate writeText': [2, MACHINE],
    'lib/installer.mjs removeEditGate removeFile': [1, MACHINE],
    'lib/installer.mjs removeEditGate writeText': [1, MACHINE],
    'lib/machine.mjs readMachineConfig refreshSnapshot': [1, MACHINE],
    'lib/machine.mjs refreshSnapshot writeSnapshot': [1, HANDS],
    'lib/machine.mjs saveConfig ensureDir': [1, MACHINE],
    'lib/machine.mjs saveConfig writeSnapshot': [1, MACHINE],
    'lib/machine.mjs saveConfig writeText': [1, MACHINE],
    'lib/machine.mjs writeInstallState ensureDir': [1, MACHINE],
    'lib/machine.mjs writeInstallState writeText': [1, MACHINE],
    'lib/machine.mjs writeSnapshot writeText': [1, HANDS],
    'lib/mcp.mjs callTool usableOutDir': [1, OPERATOR],
    'lib/prior.mjs registerPrior removeFile': [1, judged('ownPath')],
    'lib/prior.mjs registerPrior writeText': [1, judged('ownPath')],
    'lib/property-replay.mjs persistPropertyFailure mkdirSync': [1, HANDS],
    'lib/property-replay.mjs persistPropertyFailure writeFileSync': [1, HANDS],
    'lib/provenance.mjs acquire createExclusive': [1, HANDS],
    'lib/provenance.mjs acquire ensureDir': [1, HANDS],
    'lib/provenance.mjs acquire recoverStaleLock': [1, HANDS],
    'lib/provenance.mjs appendFetch appendLine': [1, judged('assertAppendable')],
    'lib/provenance.mjs createExclusive openSync': [1, HANDS],
    'lib/provenance.mjs createExclusive unlinkSync': [1, HANDS],
    'lib/provenance.mjs createExclusive writeSync': [1, HANDS],
    'lib/provenance.mjs exclusive acquire': [1, HANDS],
    'lib/provenance.mjs exclusive release': [1, HANDS],
    'lib/provenance.mjs leave leave': [1, HANDS],
    'lib/provenance.mjs leave removeLeftover': [1, HANDS],
    'lib/provenance.mjs recordOverride appendLine': [1, judged('ownPath')],
    'lib/provenance.mjs recoverStaleLock createExclusive': [1, HANDS],
    'lib/provenance.mjs recoverStaleLock removeQuietly': [2, HANDS],
    'lib/provenance.mjs recoverStaleLock unlinkSync': [1, HANDS],
    'lib/provenance.mjs release leave': [3, HANDS],
    'lib/provenance.mjs release unlinkSync': [1, HANDS],
    'lib/provenance.mjs removeLeftover unlinkSync': [1, HANDS],
    'lib/provenance.mjs removeQuietly unlinkSync': [1, HANDS],
    'lib/provenance.mjs repairLedgerTail writeText': [1, judged('ownPath')],
    'lib/provenance.mjs withLock exclusive': [1, judged('ownPath')],
    'lib/provenance.mjs withLockFile exclusive': [1, HANDS],
    'lib/requests.mjs applyRequest writeJson': [1, judged('refuseRequestLinks')],
    'lib/requests.mjs applyRequest writeText': [1, judged('refuseRequestLinks')],
    'lib/requests.mjs changeMeter removeFile': [1, MACHINE],
    'lib/requests.mjs changeMeter withLockFile': [1, MACHINE],
    'lib/requests.mjs recordTrustedResult writeJson': [1, MACHINE],
    'lib/requests.mjs writeAutoCollect writeJson': [1, MACHINE],
    'lib/requests.mjs writeResult writeText': [1, judged('refuseLinkedPath')],
    'lib/scaffold.mjs createEmptyProject ensureDir': [2, HANDS],
    'lib/scaffold.mjs createEmptyProject writeText': [2, HANDS],
    'lib/scaffold.mjs scaffoldProject ensureDir': [2, judged('ownPath')],
    'lib/scaffold.mjs scaffoldProject writeText': [3, judged('ownPath')],
    'lib/shipped.mjs keepChanged copyFileSync': [1, HANDS],
    'lib/shipped.mjs keepChanged ensureDir': [1, HANDS],
    'lib/shipped.mjs writeRecord removeFile': [1, HANDS],
    'lib/shipped.mjs writeRecord writeJson': [1, HANDS],
    'lib/shipped.mjs writeTree chmodSync': [2, HANDS],
    'lib/shipped.mjs writeTree copyFileSync': [1, HANDS],
    'lib/shipped.mjs writeTree ensureDir': [1, HANDS],
    'lib/shipped.mjs writeTree removeFile': [1, HANDS],
    'lib/shipped.mjs writeTree rmdirSync': [2, HANDS],
    'lib/timeline.mjs recordDiagnostic appendLine': [1, judged('ownPath')],
    'lib/timeline.mjs renderTimeline writeText': [1, judged('ownPath')],
  };
  const handed = new Map(Object.entries(SEAMS));
  for (const [key, [, how]] of Object.entries(PINNED)) if (how === HANDS) handed.set(key.split(' ')[1], key.split(' ')[0]);
  const modules = [];
  for (const sub of ['lib', 'bin', 'hooks']) {
    for (const name of fs.readdirSync(path.join(KIT_ROOT, sub)).filter((n) => n.endsWith('.mjs')).sort()) {
      modules.push({ module: `${sub}/${name}`, text: fs.readFileSync(path.join(KIT_ROOT, sub, name), 'utf8') });
    }
  }
  const { found, texts } = writerScan(modules, handed);
  for (const [key, [, how]] of Object.entries(PINNED)) {
    if (!found.has(key) || typeof how === 'string') continue;
    assert.ok(how.rule === 'leadsOut' || how.rule === 'isSymbolicLink' || how.rule in RULES, `${key}: ${how.rule} is not one of the kit's rules`);
    for (const at of how.at.length ? how.at : [key.split(' ').slice(0, 2).join(' ')]) {
      assert.ok(texts.get(at)?.includes(`${how.rule}(`), `${key}: ${at} does not call ${how.rule}, the rule that keeps it to the project's own files`);
    }
  }
  for (const [rule, [at, call]] of Object.entries(RULES)) assert.ok(texts.get(at)?.includes(`${call}(`), `${rule} (${at}) does not call ${call}`);
  const unpinned = [...found.keys()].filter((key) => !(key in PINNED));
  assert.deepEqual(unpinned, [], 'a call that writes or removes a file that this list does not hold: judge it by the kit\'s one rule (ADR-0270), or say whose file it is, and pin it here');
  assert.deepEqual(Object.keys(PINNED).filter((key) => !found.has(key)), [], 'pinned here and no longer in the kit');
  for (const [key, [count]] of Object.entries(PINNED)) {
    assert.equal(found.get(key), count, `${key}: ${found.get(key)} such calls, where ${count} are pinned - judge the new one, and pin the count`);
  }
});

// The scan the pin above reads the kit with: `modules`, each `{ module, text }` with the module named as the pin names it
// (`lib/core.mjs`), and `handed`, each function that writes the path its caller hands it, by its own name, with its
// module. It answers `{ found, texts }`: how many calls of a writer each function makes, by `<module> <function> <call>`,
// and each function's code, by `<module> <function>`; and it fails where a writer is handed on as a value. It reads each
// module twice: once for every name a writer is bound to anywhere in it, then for the calls - of an fs writer, a writer
// by its own name, or a name it is bound to - in every function of it. Read once, the names a function bound were
// counted only in that function, so a writer bound at the module's top level, or in one function and called in another,
// was counted nowhere; and a writer bound to a property was read as bound to a name, whose calls, after a dot, were
// never counted (the phase-2 review of the locks, round 10, 2026-11-27, F5). A name a writer is bound to and then
// handed on itself is not followed: the calls of the function it is handed to are counted only where that function
// binds the name it calls to the writer too, as browser-transport's `retryLeftBehind`, handed `renderGuarded`'s
// `remove`, binds its own `remove` to `removeRetrying`.
function writerScan(modules, handed) {
  const FS_WRITE = /^(write|append|copy|cp|rename|link|symlink|mkdir|mkdtemp|chmod|lchmod|fchmod|chown|lchown|fchown|rm|unlink|truncate|ftruncate|utimes|lutimes|futimes|open|createWriteStream)/;
  const HEAD = [/^(?:export )?(?:async )?function\s*\*?\s*([A-Za-z0-9_$]+)/, /^(?:export )?const ([A-Za-z0-9_$]+) = (?:async )?(?:\([^)]*\)|[a-z]+) =>/];
  const texts = new Map();
  const found = new Map();
  for (const { module, text } of modules) {
    const sub = module.slice(0, module.indexOf('/'));
    // Seen only as it is spelled: fs imported whole as fs, and a function that writes the path it is handed imported by
    // its own name from its own module - or, in a module that loads the kit by import(), any such call.
    const callable = new Set([...handed].filter(([, home]) => home === module).map(([fn]) => fn));
    for (const [, what, from] of text.matchAll(/^import\s+([^;]*?)\s+from\s+'([^']+)';/gm)) {
      if (/^(node:)?fs(\/promises)?$/.test(from)) assert.equal(what, 'fs', `${module} imports ${from} as ${what}: the writers are seen here as fs.<call>`);
      if (!from.startsWith('.')) continue;
      const home = path.posix.join(sub, from);
      assert.ok(!what.startsWith('*') || ![...handed.values()].includes(home), `${module} imports ${home} whole: call its writers by name`);
      for (const one of what.replace(/^\{|\}$/g, '').split(',').map((s) => s.trim()).filter(Boolean)) {
        const [own, as] = one.split(/\s+as\s+/);
        if (!handed.has(own)) continue;
        assert.ok(!as && handed.get(own) === home, `${module} imports ${one} from ${home}: take it by its own name from ${handed.get(own)}`);
        callable.add(own);
      }
    }
    if (/\bimport\(/.test(text)) for (const fn of handed.keys()) callable.add(fn);
    // Each line of code, with the function it stands in and whether it lists what the module imports or exports.
    const lines = [];
    let fn = '(top)';
    let importing = false;
    for (const line of text.split('\n')) {
      const head = HEAD.map((re) => re.exec(line)).find(Boolean);
      if (head) fn = head[1];
      const at = `${module} ${fn}`;
      if (/^\};?\s*$/.test(line)) fn = '(top)';
      const bare = line.trim();
      if (bare.startsWith('//') || bare.startsWith('*') || bare.startsWith('/*')) continue;
      const imported = importing || /^import\s/.test(line) || /^export\s*\{/.test(line);
      if (/^import\s/.test(line)) importing = !/\sfrom\s+'[^']+';/.test(line);
      else if (importing && /\sfrom\s+'[^']+';/.test(line)) importing = false;
      lines.push({ line, at, fn, imported });
    }
    // Pass one: every name a writer is bound to in the module, wherever it is bound.
    const bound = new Set();
    for (const { line, at, fn, imported } of lines) {
      texts.set(at, `${texts.get(at) ?? ''}${line}\n`);
      for (const [, call] of line.matchAll(/\bfs\.(?:promises\.)?([A-Za-z]+)(?![\w(])/g)) {
        assert.ok(!FS_WRITE.test(call) || handed.has(fn), `${at} hands fs.${call} on as a value: name it in SEAMS, so each call of it is pinned`);
      }
      // A function that writes the path it is handed, named as a value, writes wherever the value is called: bound to a
      // name - a default parameter, a const, an assignment, in a function or at the module's top level - each call of that
      // name in any function of the module is counted and pinned as that function's own; handed on any other way - bound
      // to a property or to an object's key among them - it fails here, as an fs writer does, outside a SEAMS or HANDS
      // function (the phase-2 review of the locks, round 9, 2026-11-15, F7: browser-transport's `remove = removeRetrying`
      // was seen by no count; round 10, 2026-11-27, F5). An import or an export list, which names the function and calls
      // nothing, is no value: a module that takes it from another than its own fails the import check above.
      if (imported) continue;
      // The code of the line: its strings and a comment after it are no value.
      const code = line.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g, "''").replace(/\/\/.*$/, '');
      for (const name of callable) {
        for (const use of code.matchAll(new RegExp(`(?<![.\\w$])${name}(?![\\w$(])`, 'g'))) {
          if (handed.has(fn)) continue;
          const to = /(?<![.\w$])([A-Za-z_$][\w$]*)\s*=\s*$/.exec(code.slice(0, use.index));
          assert.ok(to, `${at} hands ${name} on as a value: bind it to a name, whose calls are pinned, or name the function in SEAMS`);
          bound.add(to[1]);
        }
      }
    }
    // Pass two: the calls, in every function of the module.
    for (const { line, at } of lines) {
      const calls = [...line.matchAll(/\bfs\.(?:promises\.)?([A-Za-z]+)\(/g)].map((m) => m[1]).filter((call) => FS_WRITE.test(call))
        .concat([...line.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\(/g)].map((m) => m[1]).filter((call) => (callable.has(call) || bound.has(call)) && !line.includes(`function ${call}(`)));
      for (const call of calls) found.set(`${at} ${call}`, (found.get(`${at} ${call}`) ?? 0) + 1);
    }
  }
  return { found, texts };
}

// The phase-2 review of the locks, round 10, 2026-11-27, F5 (a regression of ba70b9c, in its new scan and its words): the
// pin counted a writer bound to a name only in the function that bound it, and took a property it was bound to for a name
// whose calls it never counted - so a module that bound `put` to writeText at its top level, or in one function and
// called it in another, or bound `io.write` to it, passed the pin unpinned, though its words said such a writer is
// counted or fails. The pin's scan is run here over a module of each shape: every call of the bound name is counted in
// the function that makes it, and a property or an object's key bound to the writer fails as a writer handed on.
test('the pin\'s scan counts each call of a name a writer is bound to anywhere in its module, and refuses a writer bound to a property', () => {
  const handed = new Map([['writeText', 'lib/core.mjs']]);
  const scan = (...lines) => writerScan([{ module: 'lib/notes.mjs', text: ["import { writeText } from './core.mjs';", ...lines, ''].join('\n') }], handed);
  const write = '  put(`${root}/research/NOTES.md`, text);';
  const save = 'export function saveNotes(root, text) {';
  for (const [where, lines] of [
    ['in the function that calls it', [save, '  const put = writeText;', write, '}']],
    ['at the module\'s top level', ['const put = writeText;', save, write, '}']],
    ['in a function before the one that calls it', ['let put = null;', 'export function init() {', '  put = writeText;', '}', save, write, '}']],
    ['in a function after the one that calls it', ['let put = null;', save, write, '}', 'export function init() {', '  put = writeText;', '}']],
  ]) {
    assert.deepEqual([...scan(...lines).found], [['lib/notes.mjs saveNotes put', 1]], `a writer bound ${where}`);
  }
  for (const [what, lines] of [
    ['a property', [save, '  const io = {};', '  io.write = writeText;', '  io.write(`${root}/research/NOTES.md`, text);', '}']],
    ['an object\'s key', [save, '  const io = { write: writeText };', '  io.write(`${root}/research/NOTES.md`, text);', '}']],
  ]) {
    assert.throws(() => scan(...lines), (err) => String(err.message).startsWith('lib/notes.mjs saveNotes hands writeText on as a value'), `a writer bound to ${what}`);
  }
});
