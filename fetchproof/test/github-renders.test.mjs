// The reader against GitHub's own rendering (ADR-0239).
//
// Every page the kit's writers and reviewers rendered on GitHub while the reader's review rounds ran is frozen
// in fixtures/github-renders/pages.jsonl, once each by the SHA-256 of its Markdown, with what each of the two
// modes of GitHub's Markdown API showed of it: the tables whose header holds an `ID` cell, with their header and
// rows and any row the browser cut short, whether the sentinel paragraph showed, and which of the page's markers
// it hid. A path of the machine a probe ran on, copied into a page from a command's output, is frozen with a
// neutral prefix in its place, and that page was rendered again. provenance.json says how each verdict was
// rendered and how to render it again. No network: the verdicts are the fixture.
//
// Each page is read as appendRow reads it (parseTable and tableHidden with the unknowns header). A FALSE PASS is a
// table the reader judges - it finds it, tableHidden names nothing and no part of it is split off, so appendRow
// writes into it - that a mode does not show with those rows: of the tables that mode shows with its columns,
// exactly one holds rows, with the reader's header, the reader's rows and none cut short (or, for a table with no
// rows, one is shown and none holds rows); the sentinel paragraph shows where the page holds the sentinel line;
// and no marker of the page below the table is hidden. An OVER-REFUSAL is a table the reader finds and refuses
// that both modes show so.
//
// The rounds since 2026-11-08 each found false-pass shapes no round before had named; this replaces sampling
// them by hand. Today's false passes are listed below by the review that found each, and the list only
// shrinks: a page that is no longer a false pass fails until its line is removed, and a page that joins the
// corpus later joins with the fix that makes the reader read it as GitHub shows it. Every over-refusal is named,
// by the ADR that names its shape as read more strictly than GitHub or by the review or sweep that found it; a
// new one fails until it is named.

import crypto from 'node:crypto';
import { test, describe, assert, fs, path, KIT_ROOT } from './harness.mjs';
import { HEADERS } from '../lib/core.mjs';
import { parseTable, tableHidden } from '../lib/corpus.mjs';

describe('github-renders');

const DIR = path.join(KIT_ROOT, 'test', 'fixtures', 'github-renders');
const MODES = ['gfm', 'markdown'];
const SENTINEL = 'Sentinel zq7 after the table.';
const MARKERS = /SENTINEL-[A-Za-z0-9-]+|If this sentence is shown/g;
const PROVENANCE = JSON.parse(fs.readFileSync(path.join(DIR, 'provenance.json'), 'utf8'));
const PAGES = fs.readFileSync(path.join(DIR, 'pages.jsonl'), 'utf8').split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line));

// Today's false passes: the page, the modes that do not show the table the reader judges, and the review that
// found the shape. Only ever shortened.
const KNOWN_FALSE_PASSES = [
  ['1d280fde9e2c901614bf', 'gfm markdown', 're-review of 4de067e, C37d-F2: a text sharing a lone-CR line with a footnote definition'],
  ['20c81e84421705cd79b3', 'gfm markdown', 're-review of 4de067e, C37d-F2: a text sharing a lone-CR line with a footnote definition'],
  ['34d3aeb2ece95e7be8fc', 'gfm markdown', 're-review of 4de067e, C37d-F1: a footnote definition between the HTML block and the item paragraph'],
  ['4e74795619a7d12adde7', 'gfm', 're-review of 4de067e, C37d-F2: a text sharing a lone-CR line with a footnote definition'],
  ['510c5b084932041349ca', 'gfm', 're-review of 4de067e, C37d-F2: a text sharing a lone-CR line with a footnote definition'],
  ['5c7e86ca33fc76f5acf8', 'gfm', 're-review of 4de067e, C37d-F2: a text sharing a lone-CR line with a footnote definition'],
  ['773fd66beda8ba14e46a', 'gfm markdown', 're-review of 4de067e, C37d-F2: a text sharing a lone-CR line with a footnote definition'],
  ['87e3434a7716d3a175c3', 'gfm markdown', 're-review of 4de067e, C37d-F2: a text sharing a lone-CR line with a footnote definition'],
  ['8a3e54b61346c51dac03', 'gfm markdown', 're-review of 4de067e, C37d-F1: a footnote definition between the HTML block and the item paragraph'],
  ['9901bdc952138db60745', 'gfm markdown', 're-review of 4de067e, C37d-F2: a text sharing a lone-CR line with a footnote definition'],
  ['9e5af2ffff3f8f8d29da', 'gfm markdown', 're-review of 4de067e, C37d-F1: a footnote definition between the HTML block and the item paragraph'],
  ['b63367f894c8f4a4339a', 'gfm markdown', 're-review of 4de067e, C37d-F1: a footnote definition between the HTML block and the item paragraph'],
  ['dd708b1c96822f766903', 'gfm', 're-review of 4de067e, C37d-F2: a text sharing a lone-CR line with a footnote definition'],
  ['f701685b87b9cdfbcad8', 'gfm markdown', 're-review of 4de067e, C37d-F2: a text sharing a lone-CR line with a footnote definition'],
];

// Over-refusals: the page, and the ADR that names its shape as read more strictly than GitHub, or the review or
// sweep that found it.
const NAMED_OVER_REFUSALS = [
  ['0664db5f332a1f04ade5', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['0e1b0bf383f4f573cd0f', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): raw text that ends inside its span'],
  ['0f63a7ba960621c7e2fb', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<title` before a vertical tab, raw text to one rendering only'],
  ['11015745109612380235', 'ADR-0203, decision 8 (errs to a refusal): a `-->` GitHub writes escaped, counted as one that may close (CR9, re-review of 4de067e)'],
  ['1bd771c000f716162b68', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['28aff5da1102756f368f', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['28d7de71b1dae024731f', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['2c9ab1172861055eb8d9', 'the frozen-corpus sweep of 2026-11-09 (ADR-0239): below an HTML block of `</svg>` then `<svg>`, GitHub writes the table and the paragraph after it, then nothing; no ADR on the reader names it yet'],
  ['34179d986ef42ac519ab', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['341a753651dde787c9b9', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['37b3d535409866782461', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['3b700382b6e8b926fabc', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['3f5bca4595e61b4a592b', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): raw text that ends inside its span'],
  ['4352353a25f1fb7c3542', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['43ca136fe776f5b33822', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['44f7ed3febc620b065dc', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<textarea` before a vertical tab, raw text to one rendering only'],
  ['482ee02d2437b3abeb72', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['53f876086696601bdcfc', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['5499c8cac53d42cb8a1c', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['625a4867f459b30ed5a5', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['629009a90f47b153a4d1', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['6668344a79b070232dee', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<textarea` before a vertical tab, raw text to one rendering only'],
  ['6f8e597c251386fbdca7', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<title` before a vertical tab, raw text to one rendering only'],
  ['6fda82cbc49cf235e415', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['80fcb44ad1023ba36c49', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['81b858c565e491428bae', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['84a950b91674deec16c3', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['88f08d6f804cc0379b83', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['8e21bcb25101d97b4835', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['950a3a84db3554506e0c', 're-review of 4de067e, C37d-F3: a list made loose by a blank line between two items (no ADR names it yet)'],
  ['a01c6b678acb37a55885', 'ADR-0203, amendment of 2026-11-09 (the two readings): raw HTML in a hidden text whose comment a later block closes'],
  ['a44c6be4ef5dbb439d70', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<title` before a vertical tab, raw text to one rendering only'],
  ['a4bb88c8556f2e3581ff', 'ADR-0203, amendment of 2026-11-09 (the two readings): raw HTML in a hidden text whose comment a later block closes'],
  ['ab7c308cdda9abd0965c', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['b124235816116958d8ce', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<title` before a vertical tab, raw text to one rendering only'],
  ['b85840d97a478d23fbff', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<style>` in a span, `</style/x>` in a block below'],
  ['c3fea741a2a15003234c', 're-review of 4de067e, C37d-F3: a list made loose by a blank line between two items (no ADR names it yet)'],
  ['c5383cdf096f1e8be006', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['c877b063f606033bba65', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<style>` in a span, `</style/x>` in a block below'],
  ['d11efc0df1762814d2a7', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['d138d33f56d2fd26c823', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['e8d861f4d5fc887f2e6e', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['ef83427fb65728131d2a', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<textarea` before a vertical tab, raw text to one rendering only'],
];

const lc = (text) => String(text).trim().toLowerCase();
const verdictOf = (page, mode) => (page[mode] === '=gfm' ? page.gfm : page[mode]);
const headOf = (head) => (typeof head === 'string' ? PROVENANCE.heads[head] : head);
// A stored row is its first, second and fourth cells, then the ID cell where the ID column is none of those.
const rowId = (head, row) => {
  const at = head.findIndex((cell) => lc(cell) === 'id');
  return String(at === 0 ? row[0] : at === 1 ? row[1] : at === 3 ? row[2] : row[3]).trim();
};
const holdsSentinel = (md) => md.split(/\r\n|\n|\r/).some((line) => line.trim() === SENTINEL);
// The page's markers whose last line is below line `end`, counted as the reader counts lines.
function markersAfter(md, end) {
  const lines = md.split(/\r?\n/);
  return [...new Set(md.match(MARKERS) ?? [])].filter((marker) => lines.findLastIndex((line) => line.includes(marker)) + 1 > end);
}

// The table the reader reads, and whether appendRow would write into it.
function readerOf(md) {
  const table = parseTable(md, HEADERS.unknowns);
  const hidden = tableHidden(md, HEADERS.unknowns);
  const split = table.problems.some((problem) => problem.kind === 'table-split');
  if (!table.found) return { found: false, judges: false };
  const at = table.header.findIndex((cell) => lc(cell) === 'id');
  const end = table.rows.length ? table.rows[table.rows.length - 1].line : table.line + 1;
  return {
    found: true,
    head: table.header,
    ids: table.rows.map((row) => String(row.cells[at] ?? '').trim()),
    cells: table.rows.map((row) => [String(row.cells[1] ?? '').trim(), String(row.cells[3] ?? '').trim()]),
    after: markersAfter(md, end),
    judges: !hidden && !split,
  };
}

// A cell whose Markdown GitHub shows as it stands: letters, digits, spaces and punctuation no inline syntax takes.
const PLAIN = /^[A-Za-z0-9 .,;'"?()+=/#@%-]*$/;
// The rows are the reader's: each row's ID, and its second and fourth cells where the reader's are plain text (an
// archived copy of the table, U-01 CLOSED above the live U-01 OPEN, is another table).
const rowsMatch = (stored, head, reader) => stored.length === reader.ids.length && stored.every((row, i) => rowId(head, row) === reader.ids[i]
  && [[1, 0], [2, 1]].every(([at, k]) => !PLAIN.test(reader.cells[i][k]) || String(row[at] ?? '').trim() === reader.cells[i][k]));
const sameCells = (a, b) => a.length === b.length && a.every((cell, i) => lc(cell) === lc(b[i]));
// The same columns in any order and letter case, as ADR-0206 counts a second table.
const sameSet = (a, b) => a.length === b.length && new Set(a.map(lc)).size === a.length && a.every((cell) => b.some((other) => lc(other) === lc(cell)));

// Whether a mode shows the reader's table with its rows, as the head of this file says. A row the browser cut
// short (GitHub writes every row whole) was ended by raw text or a comment that takes in a row written after it.
function shows(verdict, reader, sentinel) {
  if (sentinel && !verdict.sentinel) return false;
  if (reader.after.some((marker) => (verdict.hidden ?? []).includes(marker))) return false;
  const twins = verdict.tables.map((t) => ({ head: headOf(t.head), rows: t.rows, short: t.short }))
    .filter((t) => sameSet(t.head, reader.head) || sameCells(t.head, reader.head));
  const held = twins.filter((t) => t.rows.length > 0);
  if (!reader.ids.length) return twins.some((t) => sameCells(t.head, reader.head)) && held.length === 0;
  if (held.length !== 1 || !sameCells(held[0].head, reader.head) || held[0].short) return false;
  return rowsMatch(held[0].rows, held[0].head, reader);
}

let readings;
// Each page read once, by the first test that asks.
function read() {
  readings ??= PAGES.map((page) => {
    let reader;
    try { reader = readerOf(page.md); } catch (err) { return { id: page.id, threw: err.message, hidden: [], over: false }; }
    const sentinel = holdsSentinel(page.md);
    const hidden = reader.judges ? MODES.filter((mode) => !shows(verdictOf(page, mode), reader, sentinel)) : [];
    const over = !reader.judges && reader.found && MODES.every((mode) => shows(verdictOf(page, mode), reader, sentinel));
    return { id: page.id, hidden, over };
  });
  return readings;
}

// ADR-0239: the frozen pages and their verdicts are what the two tests below judge the reader against.
test('each frozen GitHub render is the Markdown its id names, with a verdict for both modes and when each was rendered', () => {
  const wrong = [];
  for (const page of PAGES) {
    const id = crypto.createHash('sha256').update(page.md, 'utf8').digest('hex').slice(0, 20);
    if (id !== page.id) wrong.push(`${page.id}: its Markdown hashes to ${id}`);
    for (const mode of MODES) {
      const verdict = verdictOf(page, mode);
      if (!Array.isArray(verdict?.tables)) wrong.push(`${page.id}: no ${mode} verdict`);
      else if (verdict.tables.some((t) => !Array.isArray(headOf(t.head)) || !Array.isArray(t.rows))) wrong.push(`${page.id}: a ${mode} table without a header or rows`);
    }
    if (!Array.isArray(page.rendered) || page.rendered.length !== 2 || page.rendered.some((when) => Number.isNaN(Date.parse(when)))) wrong.push(`${page.id}: no render time for each mode`);
  }
  assert.deepEqual(wrong, [], `pages.jsonl does not hold what provenance.json says:\n  ${wrong.slice(0, 20).join('\n  ')}`);
  assert.equal(new Set(PAGES.map((page) => page.id)).size, PAGES.length, 'a page is frozen twice');
  assert.equal(PAGES.length, PROVENANCE.counts.pages, 'pages.jsonl does not hold the number of pages provenance.json counts');
});

// ADR-0239, the gate: the review rounds of the reader (C36b to C36e, C37 to C37d) each found new shapes of a
// table GitHub hides that the reader judged. A false pass not listed fails; so does a listed one that is gone.
test('a table the reader judges on a frozen GitHub render is shown by both modes with its rows, but on the known false passes, which only shrink', () => {
  const known = new Map(KNOWN_FALSE_PASSES.map(([id, modes, by]) => [id, { modes, by }]));
  const threw = read().filter((r) => r.threw);
  assert.deepEqual(threw.map((r) => `${r.id}: ${r.threw}`), [], 'the reader threw on these pages, where appendRow must judge or refuse');
  const found = read().filter((r) => r.hidden.length);
  const hiddenIn = (id) => found.find((r) => r.id === id)?.hidden ?? [];
  // A page is new where a mode hides it that its line does not list; a line is gone where a mode it lists shows it now.
  const fresh = found.filter((r) => r.hidden.some((mode) => !(known.get(r.id)?.modes.split(' ') ?? []).includes(mode)));
  const gone = KNOWN_FALSE_PASSES.filter(([id, modes]) => modes.split(' ').some((mode) => !hiddenIn(id).includes(mode)));
  assert.deepEqual(fresh.map((r) => `${r.id} (${r.hidden.join(' ')})`), [],
    'the reader judges a table these modes of GitHub do not show with its rows, and appendRow would write into it: '
    + 'fix the reader (KNOWN_FALSE_PASSES only shrinks)');
  assert.deepEqual(gone.map(([id, modes, by]) => `${id} (${modes}; ${by})`), [],
    'these listed pages are no longer false passes in every mode listed: remove the line, or drop the mode that shows '
    + 'the table now (KNOWN_FALSE_PASSES only shrinks)');
});

// ADR-0239: an over-refusal is allowed only as named - ADR-0203's shapes read more strictly than GitHub, or one a
// review or the sweep found. A new one fails until it is named; a named one the reader now judges fails until its
// line goes.
test('every table the reader refuses on a frozen GitHub render that both modes show is an over-refusal an ADR or a review names', () => {
  const named = new Map(NAMED_OVER_REFUSALS);
  const over = read().filter((r) => r.over);
  const fresh = over.filter((r) => !named.has(r.id));
  const gone = NAMED_OVER_REFUSALS.filter(([id]) => !over.some((r) => r.id === id));
  assert.deepEqual(fresh.map((r) => r.id), [],
    'the reader refuses a table both modes of GitHub show with its rows: judge it, or name the shape where the reader '
    + 'is read more strictly than GitHub (an ADR) and list the page with it');
  assert.deepEqual(gone.map(([id, by]) => `${id} (${by})`), [],
    'these named over-refusals are no longer refused, or no longer shown by both modes: remove them from NAMED_OVER_REFUSALS');
});
