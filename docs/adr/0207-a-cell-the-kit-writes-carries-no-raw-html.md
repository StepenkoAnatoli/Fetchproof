# ADR-0207 — A cell the kit writes carries no raw HTML: each `<` is escaped, but a URL's

- **Date:** 2026-11-08
- **Status:** accepted
- **Area:** `fetchproof/lib/corpus.mjs` (`escapeRawHtml`; `escapedCells` behind `appendRow` and
  `upsertRow`), `fetchproof/lib/artifact-state.mjs` (`findingsReviewState`),
  `fetchproof/lib/evidence-context.mjs` (the extractor's suggestion)
- **Prompted by:** the fresh-eyes review of #441 and #442 (2026-11-08), M-H1, high, a regression of
  #441: the kit's own collector wrote a page's text into a cell that put the cell's own table in
  doubt, and every later write to that table was refused.
- **Relates to:** ADR-0203 (decision 8: raw HTML in a cell that leaves the browser in a comment or a
  quoted value puts the cell's own table in doubt), ADR-0204 (the writers refuse such a table),
  ADR-0003 (one writer family), ADR-0087 and ADR-0192 (a quote is compared normalized), ADR-0016
  (the extractor's Finding), ADR-0032 (reviewed Findings, one of the approval conditions)
- **Freeze (ADR-0117):** a bug fix: the kit's own writer wrote what its own reader refuses. No check,
  flag, refusal, configuration key or file format is added, and GitHub shows every cell as before.
  Done under the owner's instruction of 2026-11-06 to do every fix the reviews found (the brief
  `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of
  2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4).

## Context

The keyless converter decodes `&lt;` and `&gt;` in a page's prose (`htmlToMarkdown`), so a page
that shows HTML in its text - PHP, XML and HTML documentation - reaches the capture, the title and
`firstFinding` as raw HTML. `collectOne` wrote that text into the Finding cell of
`research/EVIDENCE.md` and the Title cell of `research/SOURCES.md` through `escapeCell`, which
changes only line ends and pipes. GitHub writes the raw HTML of a cell as it stands, and the reader
reads it so: `To open a comment in the output, write <?php if ($a > 1) echo "<!--"; ?> before the
block ...` is a processing instruction to cmark-gfm, which the browser ends at its first `>`, so the
`<!--` after it opens a comment that hides what GitHub writes after it. ADR-0203's decision 8 puts
the table in doubt, and rightly: rendered by GitHub on 2026-11-08, a page holding that row loses
everything after the cell - the rest of its table, the paragraph below it and the next table.

So `parseTable` named a `table-split`, the gate's hygiene failed, and the next page's `collectOne`
was refused with `TABLE_HIDDEN` (ADR-0204), under the lock, before its fetch. In CI the collect step
or the integrity step's `--check hygiene` failed, no package was uploaded and the paid run was lost;
under auto-collect the research child exited before its accounting message, so the whole
reservation was charged; a re-dispatch met the same page. A page's title did the same to the sources
table. The base before #441, 532c696, read no inline HTML and refused nothing. Seen again on the
worktree before this change (the review's probe, 2026-11-08): through the Finding and through the
title, the next page is refused. Firecrawl's Markdown was not checked for the same shape (offline);
the fix does not depend on the transport.

A cell is read back by more than the reader. `findingsReviewState` compares the Finding with the
extractor's sentence, `===`, to find a row nobody rewrote; `evidence-context` shows the extractor's
pick when it differs from the row; the quote checks compare a quote with its capture through
`normalizeForMatch`, which drops backslashes; and the URL cell is compared as a URL (`urlKey`, the
`url-mismatch` check) and as the string fetched - by `collectOne`, which lets a row stand when a
re-fetch came back unchanged, and by `upsertRow`, whose key in the sources table it is.

## Decision

1. **Every cell but a URL is written with a backslash before each `<` that no backslash escapes
   yet** (`escapeRawHtml`, applied by `escapedCells` to the cells `appendRow` and `upsertRow`
   write). Before ASCII punctuation a backslash escapes it, and a run of them escapes in pairs, so
   a `<` after an odd run is escaped already and is left: written again, a cell is unchanged. A `<`
   that opens an autolink (the reader's `AUTOLINK_URI` and `AUTOLINK_EMAIL`) is left too, as GitHub
   makes a link of it; what follows a `<` as a scheme and a colon, or an address, is no tag, so
   where GitHub reads no autolink there it writes the `<` as text. GitHub shows the same text, with
   its `<`: rendered on 2026-11-08, each in a table cell with text after it, the PHP sentence, the
   XML title, a `<b>` and a `</p>`, an even run of backslashes before a `<!--`, a `<` escaped
   already, and two autolinks, which stay links - and everything after them is shown.
   This covers every row the kit writes into a corpus table: the collector's evidence and sources
   rows, and a builder's request written into the contract (`requests.mjs`), whose question is text
   from another machine.
2. **A URL is written as given.** The checks compare it as a URL, and `urlKey` reads a backslash in a
   path as a slash: an escaped `<` would fail `url-mismatch` against the capture's own URL, and the
   collector's and `upsertRow`'s string comparisons would miss the row. A URL is what was asked for
   or fetched; a raw `<` in one comes only from a URL typed into the plan that way.
3. **What a cell is compared with is escaped the same way.** `findingsReviewState` counts a Finding
   as unrewritten when it and the extractor's sentence are equal with the `<` of both escaped, and
   `evidence-context` offers the extractor's pick only when the two differ so. A row written before
   this change, its `<` as the page had it, compares the same, and a Finding whose only change is a
   backslash before a `<` was not rewritten. Without this, every row the collector writes with a `<`
   would read as rewritten, and a corpus nobody reviewed could derive `buildAuthorized`.
4. **A row already written keeps its `<`.** The writers do not rewrite rows; a table such a row put
   in doubt stays so, and its refusal says what to do: write that HTML in a code span or escape its
   `<`. A quote is unaffected either way: the comparison drops backslashes on both sides (ADR-0192),
   so a quote copied from the escaped cell, or from the capture, matches.

## Rejected alternatives

- **The escape in `escapeCell`** (the review's first place). `escapeCell` does not know the column:
  it would escape the URL cell too, and a URL holding a `<` would then fail `url-mismatch` and be
  missed by the collector's and `upsertRow`'s comparisons. `tableRow`, which calls it, also writes
  the headers and the map's checklist rows, which hold no text from a page.
- **The escape in `collectOne`'s Finding and Title alone** (the review's second place). A builder's
  request written into the contract by `appendRow`, and a plan's note in the sources table, would
  put their tables in doubt the same way, and every writer to come would have to remember it. One
  place in the writer family (ADR-0003) covers them all.
- **`&lt;` instead of a backslash.** GitHub shows it as `<` too, but the quote comparison does not
  decode entities, so a quote copied from the cell would not match its capture; and it reads worse
  in the file.
- **Escape only the `<` that opens raw HTML, by the reader's own inline reading** (`footnoteRefs`).
  The writer would carry a second copy of a grammar the reader is still being corrected on (the same
  review's I-F1 and I-F2), and where the two disagreed a `<` would go out raw: the failure itself.
  Every `<` is a total rule; the autolink is the one exception, and a disagreement there is harmless.
- **Leave a `<` in a code span unescaped.** GitHub shows the backslash there. But a writer that judged
  code spans would carry that copy of the grammar too, and a span it read where GitHub reads none
  would send raw HTML out. `firstFinding` takes the backticks off a code span, so the collector's
  Findings hold few.
- **Read the escape back as `<`** (in `splitRow`, as an escaped pipe is). The comparisons would need
  no change. But the cell is Markdown wherever it goes next - the brief's verified table and the
  audit's snapshot copy a Finding into Markdown of their own - and would carry the raw HTML there;
  and a `<` the page itself wrote behind a backslash would read back otherwise than it was written.
- **Refuse to write a cell holding such HTML**, or have the reader trust a cell's HTML. The first
  loses the paid page, the bug itself; the second reverses ADR-0203's decision 8, which is right:
  GitHub's page does lose what follows.
- **Repair the rows already written.** The writers change no row they were not asked to write; the
  refusal names the line and the remedy.

## Consequences

- A collection whose page shows HTML in its prose or title writes its rows and goes on, and the
  gate's hygiene names no table. The review's probe now collects its second page (E-02), and nothing
  is refused.
- A Finding, a title or a request's question holding a `<` reads back with its backslash, and is
  shown so where the kit prints a cell outside a rendered page (`evidence-context`); inside a code
  span GitHub shows it too.
- Rows written before keep their raw `<`; a table one of them put in doubt still fails hygiene until
  it is escaped by hand, as its refusal says.
- Not covered: the map's rows, which `decompose` writes whole through `tableRow` from the checklist
  and the recipe it is given, and a URL typed into the plan with a raw `<`, written as typed.

## Trigger to revisit

- A URL cell is seen to put its table in doubt: write its `<` as `%3C`, which `urlKey` reads as the
  same URL, and compare the collector's and `upsertRow`'s keys the same way.
- A cell with a code span holding a `<` is reported for its backslash: leave a code span unescaped
  where the reader reads one, with one grammar for both.
- A recipe's or a topic's text is seen to put the map in doubt: escape the map's rows as the row
  writers do.
- A third place compares a cell with the text it was written from: escape both sides there too, or
  give the writers one function that says what a written cell reads back as.
