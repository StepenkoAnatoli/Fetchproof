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
// rows, one is shown and none holds rows); the sentinel paragraph shows where the page holds the sentinel line,
// unless another table led by an `ID` cell stands between the table read and that line, whose sentinel it is;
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
];

// Over-refusals: the page, and the ADR that names its shape as read more strictly than GitHub, or the review or
// sweep that found it.
const NAMED_OVER_REFUSALS = [
  ['00a0f196b1b5b3a07d2d', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['0237d0bdd62433ede75d', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<textarea` before a vertical tab, raw text to one rendering only'],
  ['03462f90f18d84d110a4', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['03dfa5ded1c09f4347ca', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['046c634890fb24403853', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['0664db5f332a1f04ade5', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['0a451b13d8b866c1819e', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['0e0bc74e3292f9613a72', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['0e1b0bf383f4f573cd0f', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): raw text that ends inside its span'],
  ['0f63a7ba960621c7e2fb', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<title` before a vertical tab, raw text to one rendering only'],
  ['11015745109612380235', 'ADR-0203, decision 8 (errs to a refusal): a `-->` GitHub writes escaped, counted as one that may close (CR9, re-review of 4de067e)'],
  ['12fc71320669d93f9012', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['138ccda2327e3e59eadf', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<xmp` before a vertical tab, raw text to one rendering only'],
  ['14c8c3cd691e0f00ec43', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['17d478f51a990a74ba1e', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['18ef704461b85a2611b3', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['1b5107becd4860d09e88', 'ADR-0203, amendment of 2026-11-09 (the two readings): past a quoted value, which a quote mark GitHub writes may end anywhere, a text holding raw HTML is refused'],
  ['1bd771c000f716162b68', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['26684291e9397fbb5fd0', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['28aff5da1102756f368f', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['28d7de71b1dae024731f', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['292d0eaecda753398fa4', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['2c9ab1172861055eb8d9', 'the frozen-corpus sweep of 2026-11-09 (ADR-0239): below an HTML block of `</svg>` then `<svg>`, GitHub writes the table and the paragraph after it, then nothing; no ADR on the reader names it yet'],
  ['2d934ecf70622a6cfe1b', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['2ee9babb9b70c10a2440', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['30020fbc0ff0078adcc5', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['31817b96c7322c2846c4', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['32dfe506315429f253f5', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['34179d986ef42ac519ab', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['341a753651dde787c9b9', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['3762d0e215ead259e9e0', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['37b3d535409866782461', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['3b2b9402f8fb776c2a18', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['3b700382b6e8b926fabc', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['3bc6d9897ae7538b9f5d', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['3f5bca4595e61b4a592b', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): raw text that ends inside its span'],
  ['4352353a25f1fb7c3542', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['43ca136fe776f5b33822', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['44a813f31f3a0e5250be', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['44f7ed3febc620b065dc', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<textarea` before a vertical tab, raw text to one rendering only'],
  ['45c812bb6f4c48a4c9fb', 'ADR-0203, decision 5 (F-1), and ADR-0204: a table whose lines a carriage return alone ends cannot be judged wherever it stands (here an ID-led table above the one read)'],
  ['46a3c3bc77c640968b0f', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['471ac8daddcee1a0d6fa', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['47e6dd54c7e220b764b0', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['482ee02d2437b3abeb72', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['483d41be812926fdf696', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['49ac74f90338b657994e', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['4c84aa78e0be82834d6c', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['4dc6559a1987e8dcd26d', 'ADR-0203, decision 8 (errs to a refusal): a comment left open where its HTML block ends, which GitHub may close before a later HTML block (as CR9, re-review of 4de067e)'],
  ['53f876086696601bdcfc', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['5499c8cac53d42cb8a1c', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['59019db1c4794398f9df', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['59bbeef7b1617b415bd1', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<textarea` before a vertical tab, raw text to one rendering only'],
  ['59e1840e96ffd67f0e50', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['5a2e8ee9f9740a28e25f', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['5baaf46f6f6a724ab4ed', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['5e33c7b00c7761b84afa', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['61ff82fd21e24f48fbc1', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['625a4867f459b30ed5a5', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['62618ca4b80063b516de', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['629009a90f47b153a4d1', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['63f63495d8ff75b3f38f', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['65a224b8ca3e5b315b91', 'ADR-0203, decision 8 (errs to a refusal): a comment left open where its HTML block ends, which GitHub may close before a later HTML block (as CR9, re-review of 4de067e)'],
  ['6668344a79b070232dee', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<textarea` before a vertical tab, raw text to one rendering only'],
  ['6d53d57de5a9cc875632', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['6e1c2e739cf4de13a0d6', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['6e49d9a1dc546e49eb3e', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['6f8e597c251386fbdca7', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<title` before a vertical tab, raw text to one rendering only'],
  ['6fda82cbc49cf235e415', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['756d785a8b49292c2340', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['7a1d8f901811b1aedb0a', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['7c6d5f0325e0b81b28c9', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['7cbf52663267950456e5', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<iframe` before a vertical tab, raw text to one rendering only'],
  ['7f33737fd89b015d0158', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['80fcb44ad1023ba36c49', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['81b858c565e491428bae', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['84a950b91674deec16c3', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['84d00553e504f0e93cae', 'ADR-0203, decision 8 (errs to a refusal): a tag left open where its HTML block ends, which the browser ends at a `>` or a quote mark GitHub may write before the table (its `first`; as `<div title="x` and a paragraph)'],
  ['8672ed5743ece64461c8', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['87caf4ab5510e218711e', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['88f08d6f804cc0379b83', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['8a66b60de5bb5e1d3953', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['8d549903311e327140a9', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['8dcc43c557d855ddaf4c', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['8e21bcb25101d97b4835', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['8feb80e8b329b1a1b669', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): past a footnote definition, a paragraph whose text leaves the tag or the bogus comment at the item end, or whose value a later quote mark closes'],
  ['90429782bfb7af02d4a3', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['918c40f6e065b2980970', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['950a3a84db3554506e0c', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['952ea8f8bbe55e1d529c', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['97a35a16dcbd9757b54a', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['97a880a571e249904354', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['97c8846a80e4f7cd20d2', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<noembed` before a vertical tab, raw text to one rendering only'],
  ['9bab1554cdfb019015f0', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<textarea` before a vertical tab, raw text to one rendering only'],
  ['9e89c4d681ecd9ae47a0', 'ADR-0203, decision 8 (errs to a refusal): a comment left open where its HTML block ends, which GitHub may close before a later HTML block (as CR9, re-review of 4de067e)'],
  ['a01c6b678acb37a55885', 'ADR-0203, amendment of 2026-11-09 (the two readings): raw HTML in a hidden text whose comment a later block closes'],
  ['a0de9ea13d1186150058', 'ADR-0203, decision 8 (errs to a refusal): a comment left open where its HTML block ends, which GitHub may close before a later HTML block (as CR9, re-review of 4de067e)'],
  ['a44c6be4ef5dbb439d70', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<title` before a vertical tab, raw text to one rendering only'],
  ['a4636420b39b83ef10bc', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['a4bb88c8556f2e3581ff', 'ADR-0203, amendment of 2026-11-09 (the two readings): raw HTML in a hidden text whose comment a later block closes'],
  ['a7c9f48b071ae99344cb', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['a9989b3ba5c9e8b84686', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['ab416bec6e4282b6fc2a', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['ab7c308cdda9abd0965c', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['ad0518dc6d1ff7256c9e', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['af9a4891d258ea7e7616', 'ADR-0203, decision 8 (errs to a refusal): a comment left open where its HTML block ends, which GitHub may close before a later HTML block (as CR9, re-review of 4de067e)'],
  ['b09719df0b23cf201d98', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['b124235816116958d8ce', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<title` before a vertical tab, raw text to one rendering only'],
  ['b3dcef0b683fa63e5f97', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['b51bbf7f5714f1c228a8', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['b5b8d45440b07fd07079', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['b6981e063a95da167ea9', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['b85840d97a478d23fbff', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<style>` in a span, `</style/x>` in a block below'],
  ['ba6402536484deccc13e', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['bc187f1fce5f9d1bad19', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['bc4c41bdb6f2462b6855', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['bcf41482d9fd6e6a45a5', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['bcfda920cee5e4fa2fc8', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): past a footnote definition, a paragraph whose text leaves the tag or the bogus comment at the item end, or whose value a later quote mark closes'],
  ['c3fea741a2a15003234c', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['c5383cdf096f1e8be006', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['c6422588f1b2fb0dbf90', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['c6e6d04a079b8f5bd84d', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['c80d593ef5e07600c8d5', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['c877b063f606033bba65', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<style>` in a span, `</style/x>` in a block below'],
  ['cab36fd8c61d83f71ed7', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['cab85b168998654c4667', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['cca5194b3cb32b9dde04', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['d11efc0df1762814d2a7', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['d138d33f56d2fd26c823', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['d5086cdd3256331f21e4', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['d5e77a311c09217846d4', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['d7a1e775f2a2c117ef85', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['d83acc16ba3442ffb351', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['d83b1fa9f1033419b3dc', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['da7c81f58dac894f940f', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['dbbeb019a4350ddc83ef', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['de343ba60ef986ea055c', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['e014acfa3b995c2aca2b', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<xmp` before a vertical tab, raw text to one rendering only'],
  ['e09453ec53a40849652e', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): past a footnote definition, a paragraph whose text leaves the tag or the bogus comment at the item end, or whose value a later quote mark closes'],
  ['e370d8f9cc5791878626', 'ADR-0203, decision 5 (F-1), and ADR-0204: a table whose lines a carriage return alone ends cannot be judged wherever it stands (here an ID-led table above the one read)'],
  ['e3db7b17768c8ead0c87', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['e678f88debfed107a2dc', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['e8d861f4d5fc887f2e6e', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['e8f462c50355ef8088b7', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['ee672b6a595460f5e9db', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['ef83427fb65728131d2a', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<textarea` before a vertical tab, raw text to one rendering only'],
  ['f051c17f94d47eaffb1d', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['f17f09d4f9a802fb70d2', 'ADR-0203, decision 5 (F-1), and ADR-0204: a table whose lines a carriage return alone ends cannot be judged wherever it stands (here the unknowns table below the ID-led one read)'],
  ['f2932274738163aae72a', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['f2dfb7baedf75ca3c524', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['f3ac6d773c32edd86912', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['f4e74ffae2149da73cc1', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['f53bb5228e8893a6981b', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<xmp` before a vertical tab, raw text to one rendering only'],
  ['fb4524fb4d41426a5900', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['fc94850c334dee5837fd', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['fcbfd20c18b100f2715f', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['fd1b0b0e7ae079aefc22', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['fd2bec8403610c1fb539', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['fd30333c825be5de8f54', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): past a footnote definition, a paragraph whose text leaves the tag or the bogus comment at the item end, or whose value a later quote mark closes'],
  ['fd673aa64b7fbe583e89', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): past a footnote definition, a paragraph whose text leaves the tag or the bogus comment at the item end, or whose value a later quote mark closes'],
  ['fdf7f069808159241e82', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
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
// Whether the sentinel line below line `end` is the table's: no header whose first cell is `ID`, over a delimiter
// row, stands between them. The sentinel follows the table it was written after; the reader that judges an
// earlier table, which GitHub shows with its rows, is not judged by a block below the later one that hides the
// later table and the sentinel (ADR-0239, amended 2026-11-10: the reader gate's batch 1).
const DELIMITER = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const idLed = (line, next) => line.trim().startsWith('|') && lc(line.trim().slice(1).split('|')[0]) === 'id' && next.includes('|') && DELIMITER.test(next);
function sentinelFollows(md, end) {
  const parts = md.split(/\r?\n/).slice(end).flatMap((line) => line.split('\r'));
  const at = parts.findIndex((part) => part.trim() === SENTINEL);
  return at < 0 || !parts.slice(0, at).some((part, k) => idLed(part, parts[k + 1] ?? ''));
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
    follows: sentinelFollows(md, end),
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
    const sentinel = holdsSentinel(page.md) && reader.follows;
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
