// The reader against GitHub's own rendering (ADR-0239).
//
// Every page the kit's writers and reviewers rendered on GitHub while the reader's review rounds ran is frozen
// in fixtures/github-renders/pages.jsonl, once each by the SHA-256 of its Markdown, with what each of the two
// modes of GitHub's Markdown API showed of it: the tables whose header holds an `ID` cell, with their header and
// rows and any row the browser cut short, whether the sentinel showed - as a paragraph, or as text the browser
// shows as running text, where GitHub wrote the line into an HTML block's raw HTML or into a table's cell, alone or
// as a line of a text that holds no line led by | heading a table led by an `ID` cell over a delimiter row (ADR-0239,
// amended 2026-11-13: batches 4 and 5 of the reader gate; amended 2026-11-27: batch 6, a `<script>` the tagfilter writes
// out with a table's rows in it) -
// and which of the page's markers it hid. A path of the machine a probe ran on, copied into a page from a command's output, is frozen with a
// neutral prefix in its place, and that page was rendered again. provenance.json says how each verdict was
// rendered and how to render it again. No network: the verdicts are the fixture.
//
// Each page is read as appendRow reads it (parseTable and tableHidden with the unknowns header). A FALSE PASS is a
// table the reader judges - it finds it, tableHidden names nothing and no part of it is split off, so appendRow
// writes into it - that a mode does not show with those rows: of the tables that mode shows with its columns,
// exactly one holds rows, with the reader's header, the reader's rows and none cut short (or, for a table with no
// rows, one is shown and none holds rows); the sentinel shows where the page holds the sentinel line,
// unless that mode shows, after the table read, another table led by an `ID` cell whose header line stands between
// the table read and that line, whose sentinel it is; and no marker of the page below the table is hidden. A header
// cell, as a row's, is compared as text where the reader's is plain text. An OVER-REFUSAL is a table the reader finds
// and refuses that both modes show so.
//
// The rounds since 2026-11-08 each found false-pass shapes no round before had named; this replaces sampling
// them by hand. Six batches of random pages were then drawn, rendered and judged against it, and the loop ended
// with the sixth by the owner's decision (ADR-0239, amended 2026-11-13: the end of the gate loop, and the note of
// 2026-11-27 under it): the frozen pages
// stay the regression net, run by every change to the reader, and the pages a review composes join with its fix
// (the re-review of 4b51608: the note under that amendment). Today's false passes are listed below by the review
// that found each, and the list only shrinks: a page that is no longer a false pass fails until its line is removed,
// and a page that joins the corpus later joins with the fix that makes the reader read it as GitHub shows it. Every
// over-refusal is named, by the ADR that names its shape as read more strictly than GitHub or by the review or sweep
// that found it; a new one fails until it is named.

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
  ['0089aefc3aca66347fb5', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a table in a footnote definition, read in file order, above a block the body never closes, which takes in the rest of the body while GitHub shows the footnotes after it (the page holds no sentinel and no marker)'],
  ['00a0f196b1b5b3a07d2d', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['00cb17063add2240ba49', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides), read more strictly: an HTML block never closed, or a `<select>` left open, past the table read, whose `ID`-led table GitHub shows all the same (the rest of the file holds no table the block takes in)'],
  ['01f6d891a1ca9142f223', 'ADR-0203, amendment of 2026-11-13 (the re-review of 4b51608), read more strictly: a void element an HTML block holds past an `<svg>` or a `<math>` start tag, and after it an end tag that closes an element holding the void element - one the block opened before the svg, or inside it - which the reader no longer reads as ending what GitHub hides, so GitHub shows what follows'],
  ['021318f947086cc1c60b', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['0237d0bdd62433ede75d', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<textarea` before a vertical tab, raw text to one rendering only'],
  ['02cfa66b142580dcedd6', 'ADR-0203, amendment of 2026-11-09 (the two readings): past a quoted value, which a quote mark GitHub writes may end anywhere, a text holding raw HTML is refused'],
  ['03462f90f18d84d110a4', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['036895b46e49e6e9b4db', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['0394c7603613b13c681c', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['03dfa5ded1c09f4347ca', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['03fd1f5b4da05abc0a42', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['040def372871c7cb14bc', 'ADR-0239, amendment of 2026-11-27 (batch 6 of the reader gate, form (b)): a page the reader refuses for a block that takes in the text after the table read - a block never closed, a `<select>` left open, a later table in a block that holds other text - where GitHub shows the sentinel in a text with rows of a table, which the rule now reads as shown'],
  ['046c634890fb24403853', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['0664db5f332a1f04ade5', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['071cf6c0277bd684b0d5', 'ADR-0203, amendment of 2026-11-10 (a tag that ends a table in a cell): in the last row, a `</table>` past the tables the cell opened, or a `<table>` past the end of the cell, ends the table after its rows, so GitHub shows it whole, while a row a writer adds below stands outside it (rendered with appendRow, 2026-11-10)'],
  ['07ad5d5bc76921a5fc51', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a fence or an HTML block of type 1 (`<pre>`, `<script>`, `<style>`) the body never closes below the table read, which GitHub writes out as code or as text with no paragraph in it, is refused as never closed (here the marker after it shows)'],
  ['07c2b2fee4d884c0dd1a', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['0831e23f82e2d374e85c', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['092d363de058cd287f38', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['09749477ab57b890ce07', 'ADR-0203, amendment of 2026-11-27 (the re-review of c641676, C79-F5): an HTML block read two ways, from the markup left open before it and from text, whose stacks differ, past which no end tag closes the `<svg>`, where GitHub follows the reading that closes it (X2)'],
  ['099f8ee118c8f107cfbc', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['09b099797a7a3bb7eb86', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate): an `ID`-led table below the one read, in a closed comment, fence or HTML block that holds other text as well, which GitHub does not show as a table, so the block may hold the table the file means (both modes show the table read)'],
  ['0a1c7a92d6c243075b06', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate), read more strictly: a `<title>` in the text of a processing instruction or of an attribute value in a cell, which GitHub drops, read as raw text to the end'],
  ['0a451b13d8b866c1819e', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['0c0b4e94dab13071956f', 'ADR-0244, amendment of 2026-12-24: a row with more cells than its header, whose Evidence GitHub shows without what a check takes from it as the kit folds the row (both modes show the table, the extra cell dropped)'],
  ['0c1fbb7c7012abc4dfc9', 'ADR-0203, amendment of 2026-11-27 (the re-review of c641676, C79-F1), read more strictly: a list item paragraph whose own `<svg>` holds a raw `<li>`, which the end tag GitHub writes for the list closes with the svg, so both modes show what follows (the reader cannot tell a tight list from a loose one)'],
  ['0d92c001ddaa4c09b325', 'ADR-0203, amendment of 2026-11-13 (the re-review of 4b51608), read more strictly: a void element an HTML block holds past an `<svg>` or a `<math>` start tag, and after it an end tag that closes an element holding the void element - one the block opened before the svg, or inside it - which the reader no longer reads as ending what GitHub hides, so GitHub shows what follows'],
  ['0e0bc74e3292f9613a72', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['0e183b36e751f7ff21fa', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['0e1a4726c1a08fa07c80', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['0e1b0bf383f4f573cd0f', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): raw text that ends inside its span'],
  ['0ed228477001b411e909', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['0efe24b8308ac4dd298e', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['0f38e09fea6b60542a2e', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['0f63a7ba960621c7e2fb', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<title` before a vertical tab, raw text to one rendering only'],
  ['102325fb1dc35500b506', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate): an `ID`-led table below the one read, in a closed comment, fence or HTML block that holds other text as well, which GitHub does not show as a table, so the block may hold the table the file means (both modes show the table read)'],
  ['1099ba015de0f1cf54a6', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['10e042a1bf7d3fc59780', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate): an `ID`-led table below the one read, in a closed comment, fence or HTML block that holds other text as well, which GitHub does not show as a table, so the block may hold the table the file means (both modes show the table read)'],
  ['11015745109612380235', 'ADR-0203, decision 8 (errs to a refusal): a `-->` GitHub writes escaped, counted as one that may close (CR9, re-review of 4de067e)'],
  ['117ba747b0acb8568252', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a table in a footnote definition, read in file order, above a block the body never closes, which takes in the rest of the body while GitHub shows the footnotes after it (the page holds no sentinel and no marker)'],
  ['119e9e93cb4f6eeb891c', 'ADR-0203, amendment of 2026-11-15 (the re-review of 287c45e), read more strictly: a void element past an `<svg>` an HTML block opens, which a `</div>` closes before it, in its block or a block between, or a `</div>` or the `</svg>` in a later block closes after it, so GitHub shows what follows the void element (C68-F5)'],
  ['12fc71320669d93f9012', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['130dcde03bff4b0fd0d5', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['138ccda2327e3e59eadf', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<xmp` before a vertical tab, raw text to one rendering only'],
  ['13b08b650eeba75b405a', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate), read more strictly: an `<svg>` or a `<math>` start tag and a void element in one HTML block, which closes the element with its own end tag after the void element, so GitHub shows what follows'],
  ['14c8c3cd691e0f00ec43', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['1607bf51f2ab6c7ddbc4', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['16257ee2e6b6e766b636', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate), read more strictly: an `<svg>` or a `<math>` start tag and a void element in one HTML block, which closes the element with its own end tag after the void element, so GitHub shows what follows'],
  ['16ec178539bb95a4fc06', 'ADR-0203, amendment of 2026-11-15 (the re-review of 287c45e): a header GitHub makes no table of (an edge character before its first pipe, or a delimiter row of another width) in a page whose other table GitHub shows with the same columns and rows, so both modes show the table the gate compares'],
  ['17d478f51a990a74ba1e', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['18a40fe9d21930115e7e', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['18bf90303189ed987b7b', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a table in a footnote definition, read in file order, above a block the body never closes, which takes in the rest of the body while GitHub shows the footnotes after it (the page holds no sentinel and no marker)'],
  ['18ef704461b85a2611b3', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['18fac13ff8e9cbcf85d3', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['1969e1f53523f9942ba7', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate): an `ID`-led table below the one read, in a closed comment, fence or HTML block that holds other text as well, which GitHub does not show as a table, so the block may hold the table the file means (both modes show the table read)'],
  ['1abdbc0a667eae2df096', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['1b1efb3daed6dcac8cb1', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a comment or a tag a footnote definition GitHub shows leaves open, past the table read in the order GitHub shows them, hides what GitHub shows after it there, which holds no marker (both modes show the table read)'],
  ['1b5107becd4860d09e88', 'ADR-0203, amendment of 2026-11-09 (the two readings): past a quoted value, which a quote mark GitHub writes may end anywhere, a text holding raw HTML is refused'],
  ['1bd771c000f716162b68', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['1d8b353d49a1464795b4', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate), read more strictly: an `<svg>` or `<math>` an HTML block opens and a void element in the same block, where GitHub shows the table and the sentinel (the element is closed, or the block ends, before what the page owes)'],
  ['1da662581d27846eeb2b', 'ADR-0203, amendment of 2026-11-10 (a tag that ends a table in a cell): in the last row, a `</table>` past the tables the cell opened, or a `<table>` past the end of the cell, ends the table after its rows, so GitHub shows it whole, while a row a writer adds below stands outside it (rendered with appendRow, 2026-11-10)'],
  ['1dc69197af66204d00b2', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['1dd2ae73aecd20af15bf', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a fence or an HTML block of type 1 (`<pre>`, `<script>`, `<style>`, `<textarea>`) the body never closes below the table read, which GitHub writes out as code or as text with no paragraph in it, is refused as never closed (here the sentinel or the marker after it shows as text)'],
  ['1dfbf277a9da4ddfe609', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a footnote definition GitHub drops - nothing refers to it, or it repeats a label - past the table read is text of the file GitHub never shows, which holds no marker (both modes show the table read)'],
  ['1e101f6fdb86a22f6217', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read), read more strictly: a tag left open below the table read, which the browser ends at the next `>` or quote mark GitHub writes (here the marker after it shows)'],
  ['1f20919ea601af5bb871', 'ADR-0206, amendment of 2026-12-24: a later table led by `ID`, whatever its other columns, which may hold a row no check reads (both modes show both tables)'],
  ['200dbb19cf563185a3f6', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): in the last row, a `<table>` the last cell leaves open, which GitHub shows inside that cell, the table whole, while a row a writer adds below goes into the inner table'],
  ['21618af36c567c583a0d', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['221f4be25aeb91221078', 'ADR-0203, amendment of 2026-11-15 (the re-review of 287c45e): a header GitHub makes no table of (an edge character before its first pipe, or a delimiter row of another width) in a page whose other table GitHub shows with the same columns and rows, so both modes show the table the gate compares'],
  ['22b2b31da95fe50a4d19', 'ADR-0203, amendment of 2026-11-09 (the two readings): past a quoted value, which a quote mark GitHub writes may end anywhere, a text holding raw HTML is refused'],
  ['2577df52fbbad37bbb84', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate), and decision 8 (errs to a refusal): raw HTML in a footnote definition GitHub shows, past the table read in the order GitHub shows them, leaves what GitHub shows after it in doubt, which holds no marker (both modes show the table read)'],
  ['26684291e9397fbb5fd0', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['266f894db37ffdab25cb', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a footnote definition GitHub drops - nothing refers to it, or it repeats a label - past the table read is text of the file GitHub never shows, which holds no marker (both modes show the table read)'],
  ['26775dc3643efe64a028', "ADR-0203, amendment of 2026-11-15 (the re-review of 287c45e), read more strictly: a paragraph in a block quote that leaves its own `<svg>` open past a raw `</p>`, which GitHub's end of the quote closes, so GitHub shows what follows the void element (C68-F4)"],
  ['283e37dd413aa0a5cbf7', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<iframe` before a vertical tab, raw text to one rendering only'],
  ['284a66600cf61a6c1f1c', 'ADR-0203, amendment of 2026-11-27 (the re-review of c641676, C79-F1), read more strictly: a paragraph whose own `<svg>` holds a raw `<p>`, kept open past the paragraph, then an HTML block holding a void element, which GitHub writes inside the svg and shows what follows all the same (FP4, the shape of D1 to D3)'],
  ['28aff5da1102756f368f', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['28d7de71b1dae024731f', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['28dab3c2fc6be2a85495', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a table in a footnote definition, read in file order, above a block the body never closes, which takes in the rest of the body while GitHub shows the footnotes after it (the page holds no sentinel and no marker)'],
  ['291b23b448377e99e3fe', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['292d0eaecda753398fa4', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['29dd0da8ed1841ef24e6', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read), read more strictly: a type-1 block or a fence the body never closes below the table read, where the rest of the file holds the sentinel line or a marker and both modes show them'],
  ['2a80780bff134fe043db', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides), read more strictly: an HTML block never closed, or a `<select>` left open, past the table read, whose `ID`-led table GitHub shows all the same (the rest of the file holds no table the block takes in)'],
  ['2b1532a891decf1d6a8b', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['2bb72d87e5c206a2ea62', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['2c9ab1172861055eb8d9', 'ADR-0203, amendment of 2026-11-10 (an `<svg>` or a `<math>` left open), and ADR-0206, decision 2: below an HTML block of `</svg>` then `<svg>`, GitHub writes nothing after the next `<img>` block, which hides the second table (the frozen-corpus sweep of 2026-11-09)'],
  ['2d6bc9bd862cff29e03a', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate), read more strictly: an `<svg>` start tag and a void element in one HTML block, the `<svg` taken into a quoted attribute value an earlier block left open, so the browser opens no `<svg>` and GitHub shows what follows'],
  ['2d934ecf70622a6cfe1b', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['2e2804deaaaecdf67c5b', 'ADR-0203, amendment of 2026-11-10 (a tag that ends a table in a cell), read more strictly: a tag of a part of a table in the last cell of the header, which GitHub shows whole'],
  ['2ee9babb9b70c10a2440', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['2f177643959bba0858e2', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate), and decision 8 (errs to a refusal): raw HTML in a footnote definition GitHub shows, past the table read in the order GitHub shows them, leaves what GitHub shows after it in doubt, which holds no marker (both modes show the table read)'],
  ['2f50f66bffc344f2fd4c', 'ADR-0206, amendment of 2026-12-24: a later table led by `ID`, whatever its other columns, which may hold a row no check reads (both modes show both tables)'],
  ['2fdbd9f6b355d5bd23cb', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides), and decision 8 (errs to a refusal): an `ID`-led table below the one read that the reader cannot judge (a tag of a part of a table in a cell), which GitHub shows whole, the sentinel waived (ADR-0239, amended 2026-11-10)'],
  ['30020fbc0ff0078adcc5', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['31817b96c7322c2846c4', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['324bf1fd56b3baeb39ad', 'ADR-0203, amendment of 2026-11-15 (the re-review of 287c45e): a header GitHub makes no table of (an edge character before its first pipe, or a delimiter row of another width) in a page whose other table GitHub shows with the same columns and rows, so both modes show the table the gate compares'],
  ['32c93f6582e1ee84972c', 'ADR-0239, amendment of 2026-11-27 (batch 6 of the reader gate, form (b)): a page the reader refuses for a block that takes in the text after the table read - a block never closed, a `<select>` left open, a later table in a block that holds other text - where GitHub shows the sentinel in a text with rows of a table, which the rule now reads as shown'],
  ['32dfe506315429f253f5', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['339eff0ffc69b7e7bbd4', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['33f4d57c79412dbc1e9b', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a footnote definition GitHub drops - nothing refers to it, or it repeats a label - past the table read is text of the file GitHub never shows, which holds no marker (both modes show the table read)'],
  ['340424f3327cd9add8cf', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['34179d986ef42ac519ab', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['341a753651dde787c9b9', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['34bbe275f15dcd4ab142', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a comment or a tag a footnote definition GitHub shows leaves open, past the table read in the order GitHub shows them, hides what GitHub shows after it there, which holds no marker (both modes show the table read)'],
  ['34c63f144c0afb1691cf', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['34cb5497e6eab3a3f0df', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['355bbe2bd72eb61a1238', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['35e629a2e0766a7cf124', 'ADR-0203, amendment of 2026-11-10 (an `<svg>` or a `<math>` left open), read more strictly: an `<svg>` the reader reads as an HTML block left open, which GitHub reads in the paragraph of the footnote definition above it and writes below the body, after the void element'],
  ['36456d61521eebfd78b8', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a table in a footnote definition, read in file order, above a block the body never closes, which takes in the rest of the body while GitHub shows the footnotes after it (the page holds no sentinel and no marker)'],
  ['37257e28c1f910f7f409', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): past a footnote definition, a paragraph whose text leaves the tag or the bogus comment at the item end, or whose value a later quote mark closes'],
  ['3762d0e215ead259e9e0', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['378a43a575654d3dfdbb', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate): an `ID`-led table below the one read, in a closed comment, fence or HTML block that holds other text as well, which GitHub does not show as a table, so the block may hold the table the file means (both modes show the table read)'],
  ['37b3d535409866782461', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['3816a562e0a42888029e', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): past a footnote definition, a paragraph whose text leaves the tag or the bogus comment at the item end, or whose value a later quote mark closes'],
  ['385f19b66819e2494c28', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): past a footnote definition, a paragraph whose text leaves the tag or the bogus comment at the item end, or whose value a later quote mark closes'],
  ['38b5d5a33360942ca6a6', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['38c71cafe58b13ec1969', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['38dcc382477f5aa9b7c0', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['396e0029b1efe09addf8', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['39b5d11f523971d86a49', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['3aaf9ecd1fd00b1e54a7', 'ADR-0203, amendment of 2026-11-10 (a tag that ends a table in a cell): in the last row, a `</table>` past the tables the cell opened, or a `<table>` past the end of the cell, ends the table after its rows, so GitHub shows it whole, while a row a writer adds below stands outside it (rendered with appendRow, 2026-11-10)'],
  ['3acd7d280e0c9fd30125', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): past a footnote definition, a paragraph whose text leaves the tag or the bogus comment at the item end, or whose value a later quote mark closes'],
  ['3b2b9402f8fb776c2a18', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['3b700382b6e8b926fabc', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['3bc6d9897ae7538b9f5d', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['3bee1aaf259107a3d9fb', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['3c48033c1e0cbc1bc211', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate): an `ID`-led table below the one read, in a closed comment, fence or HTML block that holds other text as well, which GitHub does not show as a table, so the block may hold the table the file means (both modes show the table read)'],
  ['3c69ec9e7c4ae588ca15', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate), and decision 8 (errs to a refusal): raw HTML in a footnote definition GitHub shows, past the table read in the order GitHub shows them, leaves what GitHub shows after it in doubt, which holds no marker (both modes show the table read)'],
  ['3ce014797aa17b49f557', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['3d6ff112513f57b74321', 'ADR-0203, amendment of 2026-11-10 (a tag of a part of a table in a cell), and decision 8 (errs to a refusal): a `<td>` or a `<th>` in a cell before the last, which moves the cells after it one place on, so GitHub shows the row with other cells than the checks read; the verdict of the gate keeps no cell past the fourth and compares none that is not plain text, so both modes seem to show the table'],
  ['3daf97969bf4b58c0280', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['3dfc554fc666eba7b355', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['3e020b7447ff28d2cc1b', 'ADR-0203, amendment of 2026-11-15 (the re-review of 287c45e), read more strictly: a paragraph or heading that leaves an `<svg>` or `<math>` open past its end, then a thematic break or void element, where GitHub closes it at the end of the paragraph and both modes show the table and the sentinel'],
  ['3f0d0c07f56d59daac0c', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<textarea` before a vertical tab, raw text to one rendering only'],
  ['3f5bca4595e61b4a592b', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): raw text that ends inside its span'],
  ['3faafe4fac9d8a1cb8dd', 'ADR-0239, amendment of 2026-11-27 (batch 6 of the reader gate, form (b)): a page the reader refuses for a block that takes in the text after the table read - a block never closed, a `<select>` left open, a later table in a block that holds other text - where GitHub shows the sentinel in a text with rows of a table, which the rule now reads as shown'],
  ['400e907cd38e611ac378', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['402b47f75d64d56496f0', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['4097cd52baf2d35a31ce', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a table in a footnote definition, read in file order, above a block the body never closes, which takes in the rest of the body while GitHub shows the footnotes after it (the page holds no sentinel and no marker)'],
  ['40dfa59d0ae41e3cc358', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides), and amendment of 2026-11-13 (batch 5 of the reader gate): an `ID`-led table below the one read, its header past a carriage return alone, which a block never closed hides with the rest of the file, whose sentinel the gate waives in both modes (GitHub shows an `ID`-led table between: ADR-0239, amended 2026-11-10), so both modes show the table read'],
  ['4204911567365644b4f9', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['42fc062291db218ffbfe', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['4352353a25f1fb7c3542', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['43ca136fe776f5b33822', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['44a813f31f3a0e5250be', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['44f7ed3febc620b065dc', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<textarea` before a vertical tab, raw text to one rendering only'],
  ['45c812bb6f4c48a4c9fb', 'ADR-0203, decision 5 (F-1), and ADR-0204: a table whose lines a carriage return alone ends cannot be judged wherever it stands (here an ID-led table above the one read)'],
  ['45eeb9ae00f5621ac5f1', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['4600a3e9367da28f06dd', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): past a footnote definition, a paragraph whose text leaves the tag or the bogus comment at the item end, or whose value a later quote mark closes'],
  ['46a3c3bc77c640968b0f', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['46edbed9ec36b98a168e', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['471ac8daddcee1a0d6fa', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['472bf18630ddf4181ece', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<title` before a vertical tab, raw text to one rendering only'],
  ['47e6dd54c7e220b764b0', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['482ee02d2437b3abeb72', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['49ac74f90338b657994e', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['4a487633cf61b4086170', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a comment or a tag a footnote definition GitHub shows leaves open, past the table read in the order GitHub shows them, hides what GitHub shows after it there, which holds no marker (both modes show the table read)'],
  ['4a7216a39e2e7b2a6a0b', 'ADR-0244, amendment of 2026-12-24: a row with more cells than its header, whose Evidence GitHub shows without what a check takes from it as the kit folds the row (both modes show the table, the extra cell dropped)'],
  ['4a74fdf24ec9627ece5c', 'ADR-0203, amendment of 2026-11-15 (the re-review of 287c45e), read more strictly: an `<svg>` or `<math>` a block, a paragraph or a heading leaves open, whose end tag the gfm rendering does not close at because its `>` does not follow its name, where the markdown rendering closes it and both modes show the table and the sentinel'],
  ['4c84aa78e0be82834d6c', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['4cd7dd6cdd115c7fb82a', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['4d3c657db4cd1b40035c', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['4d4903e132d86b0062c3', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate): an `ID`-led table below the one read, in a closed comment, fence or HTML block that holds other text as well, which GitHub does not show as a table, so the block may hold the table the file means (both modes show the table read)'],
  ['4dc6559a1987e8dcd26d', 'ADR-0203, decision 8 (errs to a refusal): a comment left open where its HTML block ends, which GitHub may close before a later HTML block (as CR9, re-review of 4de067e)'],
  ['4dd83c728dd57aec01c2', 'ADR-0203, decision 8 (errs to a refusal): a quoted attribute value inline HTML leaves open, which a later quote mark GitHub writes may close'],
  ['5174c6d1826f122e6f34', 'ADR-0244, amendment of 2026-12-24: a row with more cells than its header, whose Evidence GitHub shows without what a check takes from it as the kit folds the row (both modes show the table, the extra cell dropped)'],
  ['517cdcd2ef80fda94c21', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['51da7b532016a2dd425b', 'ADR-0244, amendment of 2026-12-24: a row with more cells than its header, whose Evidence GitHub shows without what a check takes from it as the kit folds the row (both modes show the table, the extra cell dropped)'],
  ['53f876086696601bdcfc', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['5499c8cac53d42cb8a1c', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['54d7943391b54708a2f4', 'ADR-0203, amendment of 2026-11-15 (the re-review of 287c45e): a header GitHub makes no table of (an edge character before its first pipe, or a delimiter row of another width) in a page whose other table GitHub shows with the same columns and rows, so both modes show the table the gate compares'],
  ['5531114f696b2cb981f2', 'ADR-0203, amendment of 2026-11-09 (the two readings): past a quoted value, which a quote mark GitHub writes may end anywhere, a text holding raw HTML is refused'],
  ['5540d9b64883d64ecb33', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['55c74c857b03deb1dae6', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read), and decision 8 (errs to a refusal): raw HTML below the table read may hide the rest of the file, which holds no sentinel and no marker, so both modes show the table'],
  ['56580a5acf6bcf940581', 'ADR-0203, amendment of 2026-11-15 (the re-review of 287c45e), read more strictly: an `<svg>` or `<math>` a block, a paragraph or a heading leaves open, whose end tag the gfm rendering does not close at because its `>` does not follow its name, where the markdown rendering closes it and both modes show the table and the sentinel'],
  ['56aaa551ca9fb2a498f5', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['56b3efabce532289a0f1', 'ADR-0203, amendment of 2026-11-10 (a tag of a part of a table in a cell), and decision 8 (errs to a refusal): a `<td>` or a `<th>` in a cell before the last, which moves the cells after it one place on, so GitHub shows the row with other cells than the checks read; the verdict of the gate keeps no cell past the fourth and compares none that is not plain text, so both modes seem to show the table'],
  ['581055c83cd744e056ba', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['5898282786d3732c11cc', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['58b105df104acd7770bb', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['59019db1c4794398f9df', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['59bbeef7b1617b415bd1', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<textarea` before a vertical tab, raw text to one rendering only'],
  ['59e1840e96ffd67f0e50', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['5a2e8ee9f9740a28e25f', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['5b210c5056fba5a74a60', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read), read more strictly: a type-1 block or a fence the body never closes below the table read, where the rest of the file holds the sentinel line or a marker and both modes show them'],
  ['5b3366f02402fdf7ffa1', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['5b87d8ca673d304fec1d', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a fence or an HTML block of type 1 (`<pre>`, `<script>`, `<style>`) the body never closes below the table read, which GitHub writes out as code or as text with no paragraph in it, is refused as never closed (here the marker after it shows)'],
  ['5baaf46f6f6a724ab4ed', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['5c0c168cc17e0aacfc93', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['5d119879c37b7117f79e', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): past a footnote definition, a paragraph whose text leaves the tag or the bogus comment at the item end, or whose value a later quote mark closes'],
  ['5d93cd5b10f94fe55d5c', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['5da9ce82e8fe0d8f5153', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a table in a footnote definition, read in file order, above a block the body never closes, which takes in the rest of the body while GitHub shows the footnotes after it (the page holds no sentinel and no marker)'],
  ['5e33c7b00c7761b84afa', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['5ee0b150ed70c94c7ffd', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['5f637aa446124d5da8d6', 'ADR-0203, decision 8 (errs to a refusal): a quoted attribute value inline HTML leaves open, which a later quote mark GitHub writes may close'],
  ['5ffc5ce744b8abe99e14', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['6019edbf3411b9ebade2', 'ADR-0203, amendment of 2026-11-15 (the re-review of 287c45e), read more strictly: a void element past an `<svg>` an HTML block opens, which a `</div>` closes before it, in its block or a block between, or a `</div>` or the `</svg>` in a later block closes after it, so GitHub shows what follows the void element (C68-F5)'],
  ['6083c36a8743d6f4636a', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate), read more strictly: an `<svg>` or `<math>` an HTML block opens and a void element in the same block, where GitHub shows the table and the sentinel (the element is closed, or the block ends, before what the page owes)'],
  ['61ff82fd21e24f48fbc1', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['625a4867f459b30ed5a5', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['62618ca4b80063b516de', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['629009a90f47b153a4d1', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['63f63495d8ff75b3f38f', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['63f6fdfef58d06cc14ae', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate), and decision 8 (errs to a refusal): raw HTML in a footnote definition GitHub shows, past the table read in the order GitHub shows them, leaves what GitHub shows after it in doubt, which holds no marker (both modes show the table read)'],
  ['64501900df8a7afc5e47', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['646c7dd42ceb9831e3ee', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides), read more strictly: an HTML block never closed, or a `<select>` left open, past the table read, whose `ID`-led table GitHub shows all the same (the rest of the file holds no table the block takes in)'],
  ['651b2e524e5094470bdb', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['6585467b242fd483f3a9', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['65a224b8ca3e5b315b91', 'ADR-0203, decision 8 (errs to a refusal): a comment left open where its HTML block ends, which GitHub may close before a later HTML block (as CR9, re-review of 4de067e)'],
  ['65c57d9fe0303b4c3c12', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['6604dfbb1f8ddf4465d3', 'ADR-0244, amendment of 2026-12-24: a row with more cells than its header, whose Evidence GitHub shows without what a check takes from it as the kit folds the row (both modes show the table, the extra cell dropped)'],
  ['660e83e981a5b8842529', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['6616bf231070e2e41b53', 'ADR-0203, amendment of 2026-11-09 (the two readings): past a quoted value, which a quote mark GitHub writes may end anywhere, a text holding raw HTML is refused'],
  ['6648fdaf059fc171f0ad', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate), read more strictly: an `<svg>` or `<math>` an HTML block opens and a void element in the same block, where GitHub shows the table and the sentinel (the element is closed, or the block ends, before what the page owes)'],
  ['6668344a79b070232dee', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<textarea` before a vertical tab, raw text to one rendering only'],
  ['67897c2aea3561d75676', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate), read more strictly: an `<svg>` or `<math>` an HTML block opens and a void element in the same block, where GitHub shows the table and the sentinel (the element is closed, or the block ends, before what the page owes)'],
  ['68474f91845ba6c6c7cc', 'ADR-0203, amendment of 2026-11-13 (the re-review of 4b51608), read more strictly: a void element an HTML block holds past an `<svg>` or a `<math>` start tag, and after it an end tag that closes an element holding the void element - one the block opened before the svg, or inside it - which the reader no longer reads as ending what GitHub hides, so GitHub shows what follows'],
  ['68d80036ee849e919cc6', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['6a38c97f8f2e369e75cc', 'ADR-0203, amendment of 2026-11-27 (the re-review of c641676, C79-F1), read more strictly: a list item or block quote paragraph whose own `<svg>` holds a raw `<p>`, which the end tag GitHub writes for the item or the quote closes with the svg, so both modes show what follows'],
  ['6c1df765c1efd0b19388', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['6c5875178a003491aede', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides), and decision 8 (errs to a refusal): an `ID`-led table below the one read that the reader cannot judge, which GitHub shows cut short (its header shown, the sentinel is waived: ADR-0239, amended 2026-11-10)'],
  ['6d53d57de5a9cc875632', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['6def34a15aa5772bc0ea', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['6e1c2e739cf4de13a0d6', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['6f3a692c16f1556c44a2', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['6f8e597c251386fbdca7', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<title` before a vertical tab, raw text to one rendering only'],
  ['6fc6a0d970dea3858e7e', 'ADR-0203, amendment of 2026-11-13 (the re-review of 4b51608), read more strictly: a void element an HTML block holds past an `<svg>` or a `<math>` start tag, and after it an end tag that closes an element holding the void element - one the block opened before the svg, or inside it - which the reader no longer reads as ending what GitHub hides, so GitHub shows what follows'],
  ['6fda82cbc49cf235e415', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['6ff376e46c83f2b1a4c6', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['70accd72b81998163d63', 'ADR-0203, decision 5 (F-1), and ADR-0204: a table whose lines a carriage return alone ends cannot be judged wherever it stands (here an ID-led table above the one read)'],
  ['7444dc6999e010964d58', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate): an `ID`-led table below the one read, in a closed comment, fence or HTML block that holds other text as well, which GitHub does not show as a table, so the block may hold the table the file means (both modes show the table read)'],
  ['747bc1206215bf9f2e38', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['7502ed753e8636682760', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a footnote definition GitHub drops - nothing refers to it, or it repeats a label - past the table read is text of the file GitHub never shows, which holds no marker (both modes show the table read)'],
  ['756d785a8b49292c2340', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['75a3a563719ef972dde6', 'ADR-0203, amendment of 2026-11-15 (the re-review of 287c45e): a later header GitHub makes no table of - led by a no-break space, or over a delimiter row of another width - named with the rows below it, which GitHub shows as text and no check reads; the gate reads tables, so both modes show the table read (C68-F9)'],
  ['75bd079559357686f9e9', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides), read more strictly: an HTML block never closed, or a `<select>` left open, past the table read, whose `ID`-led table GitHub shows all the same (the rest of the file holds no table the block takes in)'],
  ['7641f26f0854fd25ed5f', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate): an `ID`-led table below the one read, in a closed comment, fence or HTML block that holds other text as well, which GitHub does not show as a table, so the block may hold the table the file means (both modes show the table read)'],
  ['76c34ae929f17f348f7a', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['77864a3f0f14f3210583', 'ADR-0203, decision 8 (errs to a refusal), read more strictly: a `<select>` left open where its block ends (in a row past an ended table, or a block of its own after one), which GitHub shows with the table read whole'],
  ['778fb2681d3b75b52e50', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate: an `<svg>` end tag the gfm rendering does not close at), read more strictly: an `<svg>` an HTML block leaves open, its end tag written with a vertical tab before the `>`, which the markdown rendering drops and so closes the svg there, so both modes show what follows the thematic break'],
  ['779d905c727194cdd60a', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read stands inside an HTML block, which GitHub writes out as text and not as a table'],
  ['77e9b0053cce6527f3a3', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['7814098461236fda6cc9', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['785a576bd05000391eab', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate), and decision 8 (errs to a refusal): raw HTML in a footnote definition GitHub shows, past the table read in the order GitHub shows them, leaves what GitHub shows after it in doubt, which holds no marker (both modes show the table read)'],
  ['790964ce6f066531866d', 'ADR-0203, amendment of 2026-11-13 (the re-review of 4b51608), read more strictly: a void element an HTML block holds past an `<svg>` or a `<math>` start tag, and after it an end tag that closes an element holding the void element - one the block opened before the svg, or inside it - which the reader no longer reads as ending what GitHub hides, so GitHub shows what follows'],
  ['79bbb7155ca86b8cebac', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a table in a footnote definition, read in file order, above a block the body never closes, which takes in the rest of the body while GitHub shows the footnotes after it (the page holds no sentinel and no marker)'],
  ['7a110e96e0bb1be22dbd', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a footnote definition GitHub drops - nothing refers to it, or it repeats a label - past the table read is text of the file GitHub never shows, which holds no marker (both modes show the table read)'],
  ['7a12cd1d2a45dc6fdef3', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['7a1d8f901811b1aedb0a', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['7a3e90456dd444a7287a', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['7c6d5f0325e0b81b28c9', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['7cbf52663267950456e5', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<iframe` before a vertical tab, raw text to one rendering only'],
  ['7d046dfe216ec8b38de8', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a table in a footnote definition, read in file order, above a block the body never closes, which takes in the rest of the body while GitHub shows the footnotes after it (the page holds no sentinel and no marker)'],
  ['7d7bdec200d9b5846eff', 'ADR-0203, amendment of 2026-11-09 (the two readings): past a quoted value, which a quote mark GitHub writes may end anywhere, a text holding raw HTML is refused'],
  ['7d817d8e5127e2b6da83', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides), and decision 8 (errs to a refusal): an `ID`-led table below the one read that the reader cannot judge, which GitHub shows cut short (its header shown, the sentinel is waived: ADR-0239, amended 2026-11-10)'],
  ['7ddfe5cf10a715d2f470', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a footnote definition GitHub drops - nothing refers to it, or it repeats a label - past the table read is text of the file GitHub never shows, which holds no marker (both modes show the table read)'],
  ['8051302d92121a14af7a', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate): an `ID`-led table below the one read, in a closed comment, fence or HTML block that holds other text as well, which GitHub does not show as a table, so the block may hold the table the file means (both modes show the table read)'],
  ['80fcb44ad1023ba36c49', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['814301a2c77b835bde70', 'ADR-0239, amendment of 2026-11-27 (batch 6 of the reader gate, form (b)): a page the reader refuses for a block that takes in the text after the table read - a block never closed, a `<select>` left open, a later table in a block that holds other text - where GitHub shows the sentinel in a text with rows of a table, which the rule now reads as shown'],
  ['81b858c565e491428bae', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['81c47c96eb4c9f4ab274', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['81f23e61b9ea76289739', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate), read more strictly: an `<svg>` or `<math>` an HTML block opens and a void element in the same block, where GitHub shows the table and the sentinel (the element is closed, or the block ends, before what the page owes)'],
  ['82091e961fca885a5ba4', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['8291a74ba30937838337', 'ADR-0203, amendment of 2026-11-10 (a tag that ends a table in a cell), read more strictly: a tag of a part of a table in the last cell of the header, which GitHub shows whole'],
  ['83a5de9243d6c19ffb0e', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['84344ca6fc5af22a2029', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate): an `ID`-led table below the one read, in a closed comment, fence or HTML block that holds other text as well, which GitHub does not show as a table, so the block may hold the table the file means (both modes show the table read)'],
  ['848bf147ae5bce4e4f84', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a comment or a tag a footnote definition GitHub shows leaves open, past the table read in the order GitHub shows them, hides what GitHub shows after it there, which holds no marker (both modes show the table read)'],
  ['84993cf9188d56400e7f', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a fence or an HTML block of type 1 (`<pre>`, `<script>`, `<style>`, `<textarea>`) the body never closes below the table read, which GitHub writes out as code or as text with no paragraph in it, is refused as never closed (here the sentinel or the marker after it shows as text)'],
  ['84a950b91674deec16c3', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['84d00553e504f0e93cae', 'ADR-0203, decision 8 (errs to a refusal): a tag left open where its HTML block ends, which the browser ends at a `>` or a quote mark GitHub may write before the table (its `first`; as `<div title="x` and a paragraph)'],
  ['84e97785dad2bf934084', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['8550d1ed7942797a4830', 'ADR-0244, amendment of 2026-12-24: a row with more cells than its header, whose Evidence GitHub shows without what a check takes from it as the kit folds the row (both modes show the table, the extra cell dropped)'],
  ['8672ed5743ece64461c8', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['87caf4ab5510e218711e', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['88a4967d1492bc8d8684', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['88a7fca5a8e96f396d26', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['88f08d6f804cc0379b83', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['89a4d0b386fa801055cd', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a fence a block quote leaves open at the end of the file past the table read, which GitHub shows as code with the sentinel line (the gate reads no line led by `>` as the sentinel)'],
  ['89c9b3de468434fb6577', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['8a66b60de5bb5e1d3953', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['8b692b4cb7b00ebdc923', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['8bd50ff8a64c6edefd31', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['8c634c38d0a514a9b061', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['8d46bca82d1eb21d53ff', 'ADR-0203, amendment of 2026-11-09 (the two readings): past a quoted value, which a quote mark GitHub writes may end anywhere, a text holding raw HTML is refused'],
  ['8d549903311e327140a9', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['8da701d5747c7dd46832', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate), read more strictly: an `<svg>` or a `<math>` start tag and a void element in one HTML block, which closes the element with its own end tag after the void element, so GitHub shows what follows'],
  ['8dfdf7bb5692e3e9e1e8', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['8e21bcb25101d97b4835', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['8f3d9c121c6e74823b4b', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides), read more strictly: a tag the reader reads as never closed, in a list item past a footnote definition, which GitHub ends, so GitHub shows the later table'],
  ['8f4bed8d16b812801151', 'ADR-0244, amendment of 2026-12-24: a row with more cells than its header, whose Evidence GitHub shows without what a check takes from it as the kit folds the row (both modes show the table, the extra cell dropped)'],
  ['8feb80e8b329b1a1b669', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): past a footnote definition, a paragraph whose text leaves the tag or the bogus comment at the item end, or whose value a later quote mark closes'],
  ['90429782bfb7af02d4a3', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['90922c816ff6164fcffb', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read stands inside an HTML block, which GitHub writes out as text and not as a table'],
  ['90ea581a8c32ce5f448e', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a fence or an HTML block of type 1 (`<pre>`, `<script>`, `<style>`) the body never closes below the table read, which GitHub writes out as code or as text with no paragraph in it, is refused as never closed (here the marker after it shows)'],
  ['918c40f6e065b2980970', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['924deb51185a6e08bcb2', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['93221a461a2b2728bcfd', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): in the last row, a `<table>` the last cell leaves open, which GitHub shows inside that cell, the table whole, while a row a writer adds below goes into the inner table'],
  ['938568147cb891da4960', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['94a010d28d756341e87c', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['950a3a84db3554506e0c', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['952ea8f8bbe55e1d529c', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['9545f4083f87c122be52', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['97a35a16dcbd9757b54a', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['97a880a571e249904354', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['97c8846a80e4f7cd20d2', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<noembed` before a vertical tab, raw text to one rendering only'],
  ['987bb4fbaa59ed16651a', 'ADR-0203, amendment of 2026-11-13 (the re-review of 4b51608), read more strictly: a void element an HTML block holds past an `<svg>` or a `<math>` start tag, and after it an end tag that closes an element holding the void element - one the block opened before the svg, or inside it - which the reader no longer reads as ending what GitHub hides, so GitHub shows what follows'],
  ['99199726e1c9806772db', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['9a34eb7f04eecf707c9c', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['9a659f67f8c734a12997', 'ADR-0203, amendment of 2026-11-10 (an `<svg>` or a `<math>` left open), read more strictly: an `<svg>` an HTML block leaves open, which a `<p>` start tag before the void element ends (the browser leaves foreign content at it), so GitHub shows what follows'],
  ['9a765147690484f0bc80', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['9ab147fa82b205af1251', 'ADR-0244, amendment of 2026-12-24: a row with more cells than its header, whose Evidence GitHub shows without what a check takes from it as the kit folds the row (both modes show the table, the extra cell dropped)'],
  ['9bab1554cdfb019015f0', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<textarea` before a vertical tab, raw text to one rendering only'],
  ['9c0c94aefe866bdebff7', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): past a footnote definition, a paragraph whose text leaves the tag or the bogus comment at the item end, or whose value a later quote mark closes'],
  ['9c1b365dbced63bf3120', 'ADR-0203, amendment of 2026-11-10 (an `<svg>` or a `<math>` left open), read more strictly: a `<math` or an `<svg` with no `>` in an HTML block, whose attributes take in the thematic break after it, so the markdown rendering of GitHub shows what follows'],
  ['9c567a4971495c12b8dc', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['9e89c4d681ecd9ae47a0', 'ADR-0203, decision 8 (errs to a refusal): a comment left open where its HTML block ends, which GitHub may close before a later HTML block (as CR9, re-review of 4de067e)'],
  ['9fd2f103d844d33382a4', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['9fff464c1218bf51d21c', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a footnote definition GitHub drops - nothing refers to it, or it repeats a label - past the table read is text of the file GitHub never shows, which holds no marker (both modes show the table read)'],
  ['a01c6b678acb37a55885', 'ADR-0203, amendment of 2026-11-09 (the two readings): raw HTML in a hidden text whose comment a later block closes'],
  ['a0de9ea13d1186150058', 'ADR-0203, decision 8 (errs to a refusal): a comment left open where its HTML block ends, which GitHub may close before a later HTML block (as CR9, re-review of 4de067e)'],
  ['a2e2ad39fed728424f02', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['a352382b7580363196c7', 'ADR-0239, amendment of 2026-11-27 (batch 6 of the reader gate, form (b)): a page the reader refuses for a block that takes in the text after the table read - a block never closed, a `<select>` left open, a later table in a block that holds other text - where GitHub shows the sentinel in a text with rows of a table, which the rule now reads as shown'],
  ['a44c6be4ef5dbb439d70', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<title` before a vertical tab, raw text to one rendering only'],
  ['a4636420b39b83ef10bc', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['a489c56e7812e4c821b2', 'ADR-0239, amendment of 2026-11-27 (batch 6 of the reader gate, form (b)): a page the reader refuses for a block that takes in the text after the table read - a block never closed, a `<select>` left open, a later table in a block that holds other text - where GitHub shows the sentinel in a text with rows of a table, which the rule now reads as shown'],
  ['a4bb88c8556f2e3581ff', 'ADR-0203, amendment of 2026-11-09 (the two readings): raw HTML in a hidden text whose comment a later block closes'],
  ['a4d44744c086884435fd', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a comment or a tag a footnote definition GitHub shows leaves open, past the table read in the order GitHub shows them, hides what GitHub shows after it there, which holds no marker (both modes show the table read)'],
  ['a527d1446675a59b6c8a', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<noframes` before a vertical tab, raw text to one rendering only'],
  ['a552ed2f1fcd52ae4c3f', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a table in a footnote definition, read in file order, above a block the body never closes, which takes in the rest of the body while GitHub shows the footnotes after it (the page holds no sentinel and no marker)'],
  ['a57e182b28caf5f8220c', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['a5c9b43d984f2adc4e4f', 'ADR-0203, amendment of 2026-11-13 (the re-review of 4b51608), read more strictly: a void element an HTML block holds past an `<svg>` or a `<math>` start tag, and after it an end tag that closes an element holding the void element - one the block opened before the svg, or inside it - which the reader no longer reads as ending what GitHub hides, so GitHub shows what follows'],
  ['a688d1837e285d922022', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['a69f1545e24d6ad3a059', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a fence or an HTML block of type 1 (`<pre>`, `<script>`, `<style>`) the body never closes below the table read, which GitHub writes out as code or as text with no paragraph in it, is refused as never closed (here the marker after it shows)'],
  ['a70eedaa6ccefad7412f', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['a7c9f48b071ae99344cb', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['a83ea4b9439ce07f0aff', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['a92be749fd651d9e1dd7', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a comment or a tag a footnote definition GitHub shows leaves open, past the table read in the order GitHub shows them, hides what GitHub shows after it there, which holds no marker (both modes show the table read)'],
  ['a9989b3ba5c9e8b84686', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['a9efc963622bea2e523b', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a table in a footnote definition, read in file order, above a block the body never closes, which takes in the rest of the body while GitHub shows the footnotes after it (the page holds no sentinel and no marker)'],
  ['aa0b67e758513c4da95e', 'ADR-0239, amendment of 2026-11-27 (batch 6 of the reader gate, form (b)): a page the reader refuses for a block that takes in the text after the table read - a block never closed, a `<select>` left open, a later table in a block that holds other text - where GitHub shows the sentinel in a text with rows of a table, which the rule now reads as shown'],
  ['aa4585fc4ca02379f9f5', 'ADR-0203, amendment of 2026-11-09 (the two readings): past a quoted value, which a quote mark GitHub writes may end anywhere, a text holding raw HTML is refused'],
  ['aa62797ec660f4254b98', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['aaeeeca3dbb1ca17723d', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a comment or a tag a footnote definition GitHub shows leaves open, past the table read in the order GitHub shows them, hides what GitHub shows after it there, which holds no marker (both modes show the table read)'],
  ['ab416bec6e4282b6fc2a', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['ab7c308cdda9abd0965c', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['abed60bfbd57f250f0be', 'ADR-0203, amendment of 2026-11-15 (the re-review of 287c45e), read more strictly: an `<svg>` or `<math>` a block, a paragraph or a heading leaves open, whose end tag the gfm rendering does not close at because its `>` does not follow its name, where the markdown rendering closes it and both modes show the table and the sentinel'],
  ['abf7bc8b31ed8b090776', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['ac87e122850825313dbe', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['ad0518dc6d1ff7256c9e', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['ae6cd289c24e769619bb', 'ADR-0203, decision 5 (F-1), and ADR-0204: a table whose lines a carriage return alone ends cannot be judged wherever it stands (here the unknowns table below the ID-led one read)'],
  ['af6ab38f3c97eeeebac9', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a comment or a tag a footnote definition GitHub shows leaves open, past the table read in the order GitHub shows them, hides what GitHub shows after it there, which holds no marker (both modes show the table read)'],
  ['af9a4891d258ea7e7616', 'ADR-0203, decision 8 (errs to a refusal): a comment left open where its HTML block ends, which GitHub may close before a later HTML block (as CR9, re-review of 4de067e)'],
  ['b09719df0b23cf201d98', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['b102715ac0f54daba70b', 'ADR-0203, amendment of 2026-11-09 (the two readings): raw HTML in a hidden text whose comment a later block closes'],
  ['b124235816116958d8ce', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<title` before a vertical tab, raw text to one rendering only'],
  ['b1d09299ed4be880e4d8', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate): an `ID`-led table below the one read, in a closed comment, fence or HTML block that holds other text as well, which GitHub does not show as a table, so the block may hold the table the file means (both modes show the table read)'],
  ['b20f6eba88cd225bffe6', 'ADR-0203, amendment of 2026-11-10 (an `<svg>` or a `<math>` left open), read more strictly: an `<svg>` an HTML block leaves open, which a `<p>` start tag before the void element ends (the browser leaves foreign content at it), so GitHub shows what follows'],
  ['b217873e54cc9633951d', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['b30ba5a4ed8e46dd8289', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate), read more strictly: a `<table>` with a row that a cell opens and closes, which GitHub shows inside that cell, the table whole (the verdicts of the gate no longer count the rows of an inner table as rows of the outer one: ADR-0239, amended 2026-11-10)'],
  ['b37adc1cffb0c1652ba1', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<textarea>` in a span, `</textarea/x>` in a block below'],
  ['b3dcef0b683fa63e5f97', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['b3e97a5ca6d8deb01573', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['b438b687c9e76435bd46', 'ADR-0203, amendment of 2026-11-15 (the re-review of 287c45e): a later header GitHub makes no table of - led by a no-break space, or over a delimiter row of another width - named with the rows below it, which GitHub shows as text and no check reads; the gate reads tables, so both modes show the table read (C68-F9)'],
  ['b4b23ab540c1e43c4a0d', 'ADR-0203, amendment of 2026-11-13 (the re-review of 4b51608), read more strictly: a void element an HTML block holds past an `<svg>` or a `<math>` start tag, and after it an end tag that closes an element holding the void element - one the block opened before the svg, or inside it - which the reader no longer reads as ending what GitHub hides, so GitHub shows what follows'],
  ['b51bbf7f5714f1c228a8', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['b59969a25e5dd4486fa8', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides), and decision 8 (errs to a refusal): an `ID`-led table below the one read that the reader cannot judge, which a `<template>` start tag in a cell of a table between takes in (GitHub hides it here), while GitHub shows the sentinel written after it, so both modes show the table read'],
  ['b5ae63027dcc0c216444', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read), read more strictly: a type-1 block or a fence the body never closes below the table read, where the rest of the file holds the sentinel line or a marker and both modes show them'],
  ['b5b8d45440b07fd07079', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['b6981e063a95da167ea9', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['b70bde2c32326bd49f91', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['b7f9de9710ca85d39fdd', 'ADR-0203, amendment of 2026-11-13 (the re-review of 4b51608), read more strictly: a void element an HTML block holds past an `<svg>` or a `<math>` start tag, and after it an end tag that closes an element holding the void element - one the block opened before the svg, or inside it - which the reader no longer reads as ending what GitHub hides, so GitHub shows what follows'],
  ['b810144519c09ee13a64', 'ADR-0203, amendment of 2026-11-27 (the re-review of c641676, C79-F1), read more strictly: a list item or block quote paragraph whose own `<svg>` holds a raw `<p>`, which the end tag GitHub writes for the item or the quote closes with the svg, so both modes show what follows'],
  ['b85840d97a478d23fbff', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<style>` in a span, `</style/x>` in a block below'],
  ['b97ff1a49ad3e166155f', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['b9889b0d5e807ebfec16', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['b9be5bf266c4adcc355c', 'ADR-0203, decision 5, read more strictly: an `ID`-led header with no outer pipes shown before the table read, which GitHub shows with its rows'],
  ['ba1c89c2723209fa617c', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate), read more strictly: a `<template>` a cell leaves open with nothing after it in the table, which GitHub shows whole'],
  ['ba6402536484deccc13e', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['ba7d37d801598fc815fe', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate: a `</table>` past a part), read more strictly: a `<select>` in a row below the one whose cell ends its table (`</table>`, `</tr></table>`, `<table>` past `</tr>`), which GitHub shows with the tables after it whole'],
  ['bb233add5ffddd00b255', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['bbae43eb3a9341450a13', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides), and decision 8 (errs to a refusal): an `ID`-led table below the one read, which a tag left open where its HTML block ends may hide (GitHub hides it here, and the page holds no sentinel)'],
  ['bc187f1fce5f9d1bad19', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['bc4c41bdb6f2462b6855', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['bcae139c2a7a878b6245', 'ADR-0206, amendment of 2026-12-24: a later table led by `ID`, whatever its other columns, which may hold a row no check reads (both modes show both tables)'],
  ['bcb6aa4f59fb15a692f1', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['bcf41482d9fd6e6a45a5', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['bcfda920cee5e4fa2fc8', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): past a footnote definition, a paragraph whose text leaves the tag or the bogus comment at the item end, or whose value a later quote mark closes'],
  ['bd499762a19c4887c40f', 'ADR-0203, amendment of 2026-11-15 (the re-review of 287c45e), read more strictly: a void element an HTML block holds past an `<svg>` it opens, which an end tag closes in the same block, so GitHub shows what follows (R4, the shape of D1 to D3)'],
  ['bd94128bbca81ff69e5b', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['bef8b0c5c618127f2247', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['bf878570151c746283d3', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['bfbe6d11936b631211c5', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a footnote definition GitHub drops - nothing refers to it, or it repeats a label - past the table read is text of the file GitHub never shows, which holds no marker (both modes show the table read)'],
  ['bff1bf53ad40754781fd', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<textarea` before a vertical tab, raw text to one rendering only'],
  ['c0c70f66c7329e75572b', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate), read more strictly: an `<svg>` or `<math>` an HTML block opens and a void element in the same block, where GitHub shows the table and the sentinel (the element is closed, or the block ends, before what the page owes)'],
  ['c1135b4252566d5f7589', 'ADR-0203, amendment of 2026-11-15 (the re-review of 287c45e), read more strictly: a vertical tab at the edge of the text of a cell, which the gfm rendering shows as a replacement character and the markdown rendering drops; both modes show the table with its rows'],
  ['c1280a4c161fe023237e', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['c170b669f4e8a3cc1cf8', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate): an `ID`-led table below the one read, in a closed comment, fence or HTML block that holds other text as well, which GitHub does not show as a table, so the block may hold the table the file means (both modes show the table read)'],
  ['c18e9ce3cb67db4f6c14', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['c1ad7ca1c7b7ae1fd31d', 'ADR-0203, amendment of 2026-11-10 (an `<svg>` or a `<math>` left open), read more strictly: an `<svg>` an HTML block leaves open, which a `<p>` start tag before the void element ends (the browser leaves foreign content at it), so GitHub shows what follows'],
  ['c3e18040516edd393932', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): past a footnote definition, a paragraph whose text leaves the tag or the bogus comment at the item end, or whose value a later quote mark closes'],
  ['c3e7e04f232d48c8f920', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<title` before a vertical tab, raw text to one rendering only'],
  ['c3fea741a2a15003234c', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['c4a2501d6fa180a777b1', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a fence or an HTML block of type 1 (`<pre>`, `<script>`, `<style>`) the body never closes below the table read, which GitHub writes out as code or as text with no paragraph in it, is refused as never closed (here the marker after it shows)'],
  ['c5124f8be0382d4eae3c', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['c52291b9b59b93b3200e', 'ADR-0203, amendment of 2026-11-15 (the re-review of 287c45e), read more strictly: an `<svg>` or `<math>` a block, a paragraph or a heading leaves open, whose end tag the gfm rendering does not close at because its `>` does not follow its name, where the markdown rendering closes it and both modes show the table and the sentinel'],
  ['c5383cdf096f1e8be006', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['c5f850927247dcb915fa', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a table in a footnote definition, read in file order, above a block the body never closes, which takes in the rest of the body while GitHub shows the footnotes after it (the page holds no sentinel and no marker)'],
  ['c6114f7e3c13313dc20a', 'ADR-0206, amendment of 2026-12-24: a later table led by `ID`, whatever its other columns, which may hold a row no check reads (both modes show both tables)'],
  ['c6422588f1b2fb0dbf90', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['c670d356e907fb3f48fa', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['c6e6d04a079b8f5bd84d', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['c77eb4301bd13549ab65', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['c80d593ef5e07600c8d5', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['c86e4452d31c7c0a62ea', 'ADR-0203, amendment of 2026-11-27 (batch 6 of the reader gate, form (a)): a closed fence or HTML block of type 1 to 5 that opens next below the table read and holds a line of text past its first, which the reader refuses as text the file may mean to follow the table, while GitHub shows the table and the sentinel (a `<script>` the tagfilter writes out, or text the sentinel stands outside of)'],
  ['c877b063f606033bba65', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<style>` in a span, `</style/x>` in a block below'],
  ['c8865945cfb37d59d4fe', 'ADR-0203, decision 8 (errs to a refusal), read more strictly: a `<select>` left open where its block ends (in a row past an ended table, or a block of its own after one), which GitHub shows with the table read whole'],
  ['c8d5be524a9f63092551', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a comment or a tag a footnote definition GitHub shows leaves open, past the table read in the order GitHub shows them, hides what GitHub shows after it there, which holds no marker (both modes show the table read)'],
  ['c8dc20e8d130e9c4a2e3', 'ADR-0203, amendment of 2026-11-13 (the re-review of 4b51608), read more strictly: a void element an HTML block holds past an `<svg>` or a `<math>` start tag, and after it an end tag that closes an element holding the void element - one the block opened before the svg, or inside it - which the reader no longer reads as ending what GitHub hides, so GitHub shows what follows'],
  ['c92aaad25b481b51f462', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['ca1a9c22791475514774', 'ADR-0203, amendment of 2026-11-10 (an `<svg>` or a `<math>` left open), read more strictly: an `<svg>` or a `<math>` an HTML block leaves open, which a `<p>` start tag before the thematic break ends (the browser leaves foreign content at it), so GitHub shows what follows the break'],
  ['cab36fd8c61d83f71ed7', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['cab85b168998654c4667', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['cb37f9742be59856e6fd', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['cca5194b3cb32b9dde04', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['ccb71b8cfdb3567a953f', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a table in a footnote definition, read in file order, above a block the body never closes, which takes in the rest of the body while GitHub shows the footnotes after it (the page holds no sentinel and no marker)'],
  ['ccc3f261cf6138371303', 'ADR-0203, amendment of 2026-11-13 (the re-review of 4b51608), read more strictly: a void element an HTML block holds past an `<svg>` or a `<math>` start tag, and after it an end tag that closes an element holding the void element - one the block opened before the svg, or inside it - which the reader no longer reads as ending what GitHub hides, so GitHub shows what follows'],
  ['cdf7ff9227eba49ceb19', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['ce3cb819c6e22af2db7f', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['ce3d5849e4d9b5c535bc', 'ADR-0203, amendment of 2026-11-27 (batch 6 of the reader gate, form (a)): a closed fence or HTML block of type 1 to 5 that opens next below the table read and holds a line of text past its first, which the reader refuses as text the file may mean to follow the table, while GitHub shows the table and the sentinel (a `<script>` the tagfilter writes out, or text the sentinel stands outside of)'],
  ['ceaea4f64b39fdf8eacb', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<iframe` before a vertical tab, raw text to one rendering only'],
  ['cfe3c34941bf0d1bb579', 'ADR-0244, amendment of 2026-12-24: a row with more cells than its header, whose Evidence GitHub shows without what a check takes from it as the kit folds the row (both modes show the table, the extra cell dropped)'],
  ['d0eb8e427280709769df', 'ADR-0203, amendment of 2026-11-13 (the re-review of 4b51608), read more strictly: a void element an HTML block holds past an `<svg>` or a `<math>` start tag, and after it an end tag that closes an element holding the void element - one the block opened before the svg, or inside it - which the reader no longer reads as ending what GitHub hides, so GitHub shows what follows'],
  ['d11efc0df1762814d2a7', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['d138d33f56d2fd26c823', 'ADR-0203, decision 8 (errs to a refusal), and ADR-0206, decision 2: a second table that a comment, a tag or a select left open may hide'],
  ['d2af9a3eb864f365ccfb', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a footnote definition GitHub drops - nothing refers to it, or it repeats a label - past the table read is text of the file GitHub never shows, which holds no marker (both modes show the table read)'],
  ['d356014ec7d0e06eda42', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a block the body never closes below the table read takes in the rest of the file, which holds no sentinel and no marker, so both modes show the table'],
  ['d39da319e1f7db0fdfd0', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a table in a footnote definition, read in file order, above a block the body never closes, which takes in the rest of the body while GitHub shows the footnotes after it (the page holds no sentinel and no marker)'],
  ['d3f432f21788d00cad88', 'ADR-0203, amendment of 2026-11-27 (batch 6 of the reader gate, form (a)): a closed fence or HTML block of type 1 to 5 that opens next below the table read and holds a line of text past its first, which the reader refuses as text the file may mean to follow the table, while GitHub shows the table and the sentinel (a `<script>` the tagfilter writes out, or text the sentinel stands outside of)'],
  ['d40c08a1e17c8d0092ea', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read), and decision 8 (errs to a refusal): raw HTML below the table read may hide the rest of the file, which holds no sentinel and no marker, so both modes show the table'],
  ['d5086cdd3256331f21e4', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['d50f556adcd5e009b817', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides), read more strictly: an HTML block never closed, or a `<select>` left open, past the table read, whose `ID`-led table GitHub shows all the same (the rest of the file holds no table the block takes in)'],
  ['d5e77a311c09217846d4', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['d60ce267bcf5f0ad108c', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['d7a1e775f2a2c117ef85', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['d7db09c21bf0ae6bf8e3', 'ADR-0206, amendment of 2026-12-24: a later table led by `ID`, whatever its other columns, which may hold a row no check reads (both modes show both tables)'],
  ['d83acc16ba3442ffb351', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['d83b1fa9f1033419b3dc', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['d88f394e6b5722f3bd5b', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['d9357a19450d5e040584', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['d9422f0d5ae0897bc7c8', 'ADR-0203, amendment of 2026-11-15 (the re-review of 287c45e), read more strictly: a void element past an `<svg>` an HTML block opens, which a `</div>` closes before it, in its block or a block between, or a `</div>` or the `</svg>` in a later block closes after it, so GitHub shows what follows the void element (C68-F5)'],
  ['d98ce54c3cd0e17741f7', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a comment or a tag a footnote definition GitHub shows leaves open, past the table read in the order GitHub shows them, hides what GitHub shows after it there, which holds no marker (both modes show the table read)'],
  ['da03cf6cb15f7b03685a', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): in the last row, a `<table>` the last cell leaves open, which GitHub shows inside that cell, the table whole, while a row a writer adds below goes into the inner table'],
  ['da0478c2123351358226', 'ADR-0203, decision 5, read more strictly: an `ID`-led header with no outer pipes shown before the table read, which GitHub shows with its rows'],
  ['da7c81f58dac894f940f', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['dbbeb019a4350ddc83ef', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['dbcfeb15ffa893e118c4', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides), read more strictly: a processing instruction a list item opens, which the reader reads as never closed and GitHub ends at the end of the item, so GitHub shows the later table'],
  ['dbf1863d3fcbd5d3ea1d', 'ADR-0203, amendment of 2026-11-13 (the re-review of 4b51608), read more strictly: a void element an HTML block holds past an `<svg>` or a `<math>` start tag, and after it an end tag that closes an element holding the void element - one the block opened before the svg, or inside it - which the reader no longer reads as ending what GitHub hides, so GitHub shows what follows'],
  ['dd1b926286aa25406673', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate), and decision 8 (errs to a refusal): raw HTML in a footnote definition GitHub shows, past the table read in the order GitHub shows them, leaves what GitHub shows after it in doubt, which holds no marker (both modes show the table read)'],
  ['dd7baca26bc6b3183ece', 'ADR-0239, amendment of 2026-11-27 (batch 6 of the reader gate, form (b)): a page the reader refuses for a block that takes in the text after the table read - a block never closed, a `<select>` left open, a later table in a block that holds other text - where GitHub shows the sentinel in a text with rows of a table, which the rule now reads as shown'],
  ['dd7d6820d1c483d6ff4d', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['dd99a10003168252930e', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['de246fdf717210ca3a5f', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['df1c31b37c1490964472', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['dfbe8e436fd4cec5df62', 'ADR-0203, decision 5 (F-1), and ADR-0204: a table whose lines a carriage return alone ends cannot be judged wherever it stands (here the unknowns table below the ID-led one read)'],
  ['e0018a6fbce18970fe50', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate): an `ID`-led table below the one read, in a closed comment, fence or HTML block that holds other text as well, which GitHub does not show as a table, so the block may hold the table the file means (both modes show the table read)'],
  ['e014acfa3b995c2aca2b', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<xmp` before a vertical tab, raw text to one rendering only'],
  ['e03b832a20bcf62a3d28', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['e09453ec53a40849652e', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): past a footnote definition, a paragraph whose text leaves the tag or the bogus comment at the item end, or whose value a later quote mark closes'],
  ['e138a9528ce16717cf52', 'ADR-0244, amendment of 2026-12-24: a row with more cells than its header, whose Evidence GitHub shows without what a check takes from it as the kit folds the row (both modes show the table, the extra cell dropped)'],
  ['e3202b03ff0eeb854d23', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['e332cdc8dc340776f53c', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['e370d8f9cc5791878626', 'ADR-0203, decision 5 (F-1), and ADR-0204: a table whose lines a carriage return alone ends cannot be judged wherever it stands (here an ID-led table above the one read)'],
  ['e3db7b17768c8ead0c87', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['e41b36b4c71988b74f90', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate): an `ID`-led table below the one read, in a closed comment, fence or HTML block that holds other text as well, which GitHub does not show as a table, so the block may hold the table the file means (both modes show the table read)'],
  ['e461965c64a1590e2cf6', 'ADR-0203, decision 8 (errs to a refusal), read more strictly: a `<select>` left open where its block ends (in a row past an ended table, or a block of its own after one), which GitHub shows with the table read whole'],
  ['e46f68169703ac77b17b', 'ADR-0244, amendment of 2026-12-24: a row with more cells than its header, whose Evidence GitHub shows without what a check takes from it as the kit folds the row (both modes show the table, the extra cell dropped)'],
  ['e47029fb328ba0b99a16', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['e4aa4a20a25f608847ff', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['e4dd00f6fa0a13a68421', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['e4e5690d2bd208780c41', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<noembed` before a vertical tab, raw text to one rendering only'],
  ['e4e7ba32571bd4235719', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['e51e56eaa1faa993146c', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['e5c66902ece5c16c2782', 'ADR-0203, amendment of 2026-11-10 (a tag that ends a table in a cell): in the last row, a `</table>` past the tables the cell opened, or a `<table>` past the end of the cell, ends the table after its rows, so GitHub shows it whole, while a row a writer adds below stands outside it (rendered with appendRow, 2026-11-10)'],
  ['e6106f903a1b3f88040a', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate): an `ID`-led table below the one read, in a closed comment, fence or HTML block that holds other text as well, which GitHub does not show as a table, so the block may hold the table the file means (both modes show the table read)'],
  ['e678f88debfed107a2dc', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['e6f5505fdac78f60d19b', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate: a `</table>` past a part), read more strictly: a `<select>` in a row below the one whose cell ends its table (`</table>`, `</tr></table>`, `<table>` past `</tr>`), which GitHub shows with the tables after it whole'],
  ['e705e1f415fe44e1cff7', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a table in a footnote definition, read in file order, above a block the body never closes, which takes in the rest of the body while GitHub shows the footnotes after it (the page holds no sentinel and no marker)'],
  ['e8478dd69f21eeab2292', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['e87cd9a4c576337b4fe8', 'ADR-0203, decision 5, and ADR-0204: a row-shaped line GitHub shows apart from the table is named'],
  ['e8d861f4d5fc887f2e6e', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['e9d118d9b8a1f9b6c6a9', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['eb6d76edc629f096ed03', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['ec559540b1644eaa2cc3', 'ADR-0203, decision 5, and ADR-0204, read more strictly: a row stands after a blank line ended the table above it, which GitHub shows as the paragraph or table it makes while both modes show the table read'],
  ['edabdf86b0b87fc16d4c', 'ADR-0203, amendment of 2026-11-10 (an `<svg>` or a `<math>` left open), read more strictly: an `<svg>` an HTML block leaves open, which a `<p>` start tag before the void element ends (the browser leaves foreign content at it), so GitHub shows what follows'],
  ['edd628d156d78eb3cd0d', 'ADR-0203, decision 8 (errs to a refusal): a tag left open that GitHub may close before a later HTML block'],
  ['ee672b6a595460f5e9db', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['eec3eb8c7958750fd2ae', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['ef3b747361ebfa70c531', 'ADR-0203, amendment of 2026-11-09 (the tight list item): a paragraph whose text leaves the tag at the item end'],
  ['ef83427fb65728131d2a', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<textarea` before a vertical tab, raw text to one rendering only'],
  ['f051c17f94d47eaffb1d', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<title>` inside an element a later end tag closes'],
  ['f17f09d4f9a802fb70d2', 'ADR-0203, decision 5 (F-1), and ADR-0204: a table whose lines a carriage return alone ends cannot be judged wherever it stands (here the unknowns table below the ID-led one read)'],
  ['f239b565d432f1b93650', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['f2932274738163aae72a', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['f2cccce5b17231bdb933', 'ADR-0203, decision 8 (errs to a refusal): a table below inline HTML that leaves a comment open, which a later `-->` GitHub may write as it stands closes (G-1, G-5; its `closer`)'],
  ['f2dfb7baedf75ca3c524', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['f3ac6d773c32edd86912', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['f42b8f5ec502e9129603', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read): a block the body never closes below the table read takes in the rest of the file, which holds no sentinel and no marker, so both modes show the table'],
  ['f4447ed8c7d77805f242', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['f45a474f4b8cd5c2f019', 'ADR-0203, amendment of 2026-11-13 (batch 4 of the reader gate), read more strictly: an `<svg>` or `<math>` an HTML block opens and a void element in the same block, where GitHub shows the table and the sentinel (the element is closed, or the block ends, before what the page owes)'],
  ['f4bac4718ec9acf50aec', 'ADR-0203, amendment of 2026-11-27 (the re-review of c641676, C79-F1), read more strictly: a paragraph whose own `<svg>` holds a raw `<p>` and then an end tag of an element the raw HTML before it opened, which closes them all on GitHub, while the reader keeps the svg open (OD1P)'],
  ['f4ced39a4c2bd9ed7356', 'ADR-0206, amendment of 2026-12-24: a later table led by `ID`, whatever its other columns, which may hold a row no check reads (both modes show both tables)'],
  ['f4e74ffae2149da73cc1', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['f53bb5228e8893a6981b', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): `<xmp` before a vertical tab, raw text to one rendering only'],
  ['f54dafd6504cb50f81f6', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read), read more strictly: a type-1 block or a fence the body never closes below the table read, where the rest of the file holds the sentinel line or a marker and both modes show them'],
  ['f60c10b1603447228137', 'ADR-0244, amendment of 2026-12-24: a row with more cells than its header, whose Evidence GitHub shows without what a check takes from it as the kit folds the row (both modes show the table, the extra cell dropped)'],
  ['f650ec56cc488369a233', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['f6c7cc2cbca8ba074955', 'ADR-0203, decision 8 (errs to a refusal): a quoted attribute value inline HTML leaves open, which a later quote mark GitHub writes may close'],
  ['f7b38dfc471fd9b04ed6', 'ADR-0203, amendment of 2026-11-08 (the tagfilter): raw text that ends inside its span'],
  ['f7b91304251bf000ed61', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['f8887a5d51ef44ba7af3', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate: a `</table>` past a part), read more strictly: a `<select>` in a row below the one whose cell ends its table (`</table>`, `</tr></table>`, `<table>` past `</tr>`), which GitHub shows with the tables after it whole'],
  ['f9f2757d99d16eb5b704', 'ADR-0203, amendment of 2026-11-10 (batch 3 of the reader gate): a footnote definition GitHub drops - nothing refers to it, or it repeats a label - past the table read is text of the file GitHub never shows, which holds no marker (both modes show the table read)'],
  ['fad1ff7c57c11a12fc70', 'ADR-0203, amendment of 2026-11-13 (the re-review of 4b51608), read more strictly: a void element an HTML block holds past an `<svg>` or a `<math>` start tag, and after it an end tag that closes an element holding the void element - one the block opened before the svg, or inside it - which the reader no longer reads as ending what GitHub hides, so GitHub shows what follows'],
  ['fb4524fb4d41426a5900', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['fc94850c334dee5837fd', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): a list made loose by a blank line between two items (C37d-F3)'],
  ['fcbfd20c18b100f2715f', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['fcd3f6c58252d1035960', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['fd1b0b0e7ae079aefc22', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
  ['fd2bec8403610c1fb539', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['fd30333c825be5de8f54', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): past a footnote definition, a paragraph whose text leaves the tag or the bogus comment at the item end, or whose value a later quote mark closes'],
  ['fd673aa64b7fbe583e89', 'ADR-0203, amendment of 2026-11-09 (the paragraph a tag reads, past what GitHub writes as nothing): past a footnote definition, a paragraph whose text leaves the tag or the bogus comment at the item end, or whose value a later quote mark closes'],
  ['fde322eb890ffae36194', 'ADR-0203, amendment of 2026-11-10 (the end of the file past the table read), read more strictly: a type-1 block or a fence the body never closes below the table read, where the rest of the file holds the sentinel line or a marker and both modes show them'],
  ['fdf7f069808159241e82', 'ADR-0203, amendment of 2026-11-09 (the two readings): a block that leaves them apart, which the next block brings together'],
  ['fdfd3bb60daf412bbab3', 'ADR-0203, amendment of 2026-11-10 (a later table GitHub hides): an `ID`-led table below the one read, which a block never closed hides with the rest of the file (the page holds no sentinel, so both modes show the table read)'],
  ['fed4dc0e9ee283715c77', 'ADR-0203, amendment of 2026-11-08 (markdown rendering): a `<?` before a letter past ASCII with a `<` before its `>`'],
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
// The header cells of each line whose first cell is `ID`, over a delimiter row, between the table read (below line
// `end`) and the sentinel line - none where the page holds no sentinel line. The sentinel follows the table it was
// written after: where a mode shows such a table after the table read, the sentinel is that table's, and the reader
// that judges the earlier table, which GitHub shows with its rows, is not judged by a block below the later one that
// hides the sentinel (ADR-0239, amended 2026-11-10: G2's case). Where the mode shows no table there, the block that
// hides the sentinel may be the table read's own, and the sentinel is owed: a text line led by `| ID` alone excused
// it wherever it stood (the re-review of b228080, C37f-F5; ADR-0239, amended 2026-11-10: the reader gate's batch 2).
const BACKSLASH = String.fromCharCode(92);
const DELIMITER = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const idLed = (line, next) => line.trim().startsWith('|') && lc(line.trim().slice(1).split('|')[0]) === 'id' && next.includes('|') && DELIMITER.test(next);
// A header line's cells as GitHub reads them: split at each `|` no backslash escapes, the outer pipes dropped.
function cellsOf(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith(`${BACKSLASH}|`)) s = s.slice(0, -1);
  const cells = [''];
  for (let i = 0; i < s.length; i += 1) {
    if (s[i] === BACKSLASH && s[i + 1] === '|') { cells[cells.length - 1] += '|'; i += 1; } else if (s[i] === '|') cells.push(''); else cells[cells.length - 1] += s[i];
  }
  return cells.map((cell) => cell.trim());
}
function idLedBetween(md, end) {
  const parts = md.split(/\r?\n/).slice(end).flatMap((line) => line.split('\r'));
  const at = parts.findIndex((part) => part.trim() === SENTINEL);
  return at < 0 ? [] : parts.slice(0, at).filter((part, k) => idLed(part, parts[k + 1] ?? '')).map(cellsOf);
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
    between: idLedBetween(md, end),
    judges: !hidden && !split,
  };
}

// A cell the reader reads as GitHub shows it typed: ASCII letters, digits, spaces and the punctuation no inline syntax
// takes, as the reader's `PLAIN_TEXT` (GitHub shows more as typed: the re-review of 4b51608, C60-F5).
const PLAIN = /^[A-Za-z0-9 .,;'"?()+=/#@%-]*$/;
// The rows are the reader's: each row's ID, and its second and fourth cells where the reader's are plain text (an
// archived copy of the table, U-01 CLOSED above the live U-01 OPEN, is another table).
const rowsMatch = (stored, head, reader) => stored.length === reader.ids.length && stored.every((row, i) => rowId(head, row) === reader.ids[i]
  && [[1, 0], [2, 1]].every(([at, k]) => !PLAIN.test(reader.cells[i][k]) || String(row[at] ?? '').trim() === reader.cells[i][k]));
// A header GitHub shows is the one read: each cell, as a row's, compared as text where the reader's is plain text,
// and one holding Markdown or raw HTML GitHub renders matched by its place (the re-review of b228080's P8: a header
// cell holding a `</td>` GitHub drops and a table it closes, shown whole, failed as a false pass on its raw HTML).
const sameHead = (shown, read) => shown.length === read.length && shown.every((cell, i) => !PLAIN.test(read[i]) || lc(cell) === lc(read[i]));
// The same columns in any order and letter case, as ADR-0206 counts a second table.
const sameSet = (a, b) => a.length === b.length && new Set(a.map(lc)).size === a.length && a.every((cell) => b.some((other) => lc(other) === lc(cell)));

// Whether a mode shows the reader's table with its rows, as the head of this file says. A row the browser cut
// short (GitHub writes every row whole) was ended by raw text or a comment that takes in a row written after it.
function shows(verdict, reader, sentinel) {
  if (sentinel && !verdict.sentinel) return false;
  if (reader.after.some((marker) => (verdict.hidden ?? []).includes(marker))) return false;
  const twins = verdict.tables.map((t) => ({ head: headOf(t.head), rows: t.rows, short: t.short }))
    .filter((t) => sameSet(t.head, reader.head) || sameHead(t.head, reader.head));
  const held = twins.filter((t) => t.rows.length > 0);
  if (!reader.ids.length) return twins.some((t) => sameHead(t.head, reader.head)) && held.length === 0;
  if (held.length !== 1 || !sameHead(held[0].head, reader.head) || held[0].short) return false;
  return rowsMatch(held[0].rows, held[0].head, reader);
}

// Whether a mode shows, after the table read, a table one of the lines between it and the sentinel line heads: the
// sentinel is that table's then (`idLedBetween`).
function shownBetween(verdict, reader) {
  if (!reader.between.length) return false;
  const tables = verdict.tables.map((t) => ({ head: headOf(t.head), rows: t.rows }));
  const twin = tables.findIndex((t) => sameHead(t.head, reader.head) && (reader.ids.length ? t.rows.length > 0 : t.rows.length === 0));
  return twin >= 0 && reader.between.some((cells) => tables.slice(twin + 1).some((t) => sameHead(t.head, cells)));
}

let readings;
// Each page read once, by the first test that asks.
function read() {
  readings ??= PAGES.map((page) => {
    let reader;
    try { reader = readerOf(page.md); } catch (err) { return { id: page.id, threw: err.message, hidden: [], over: false }; }
    const owed = (mode) => holdsSentinel(page.md) && !shownBetween(verdictOf(page, mode), reader);
    const hidden = reader.judges ? MODES.filter((mode) => !shows(verdictOf(page, mode), reader, owed(mode))) : [];
    const over = !reader.judges && reader.found && MODES.every((mode) => shows(verdictOf(page, mode), reader, owed(mode)));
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
