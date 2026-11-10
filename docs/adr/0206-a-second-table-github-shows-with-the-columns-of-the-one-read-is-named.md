# ADR-0206 — A second table GitHub shows with the columns of the one read is named, and no row is written beside it

- **Date:** 2026-11-08 (amended 2026-11-10, below)
- **Status:** accepted
- **Area:** `fetchproof/lib/corpus.mjs` (`readTable` behind `parseTable`, the `rows` of `hiddenLines`'
  `tables`, `writeCheck` behind `tableHidden`, `tableHiddenError`, the stray-row scan)
- **Prompted by:** the independent audit of 2026-11-04, F01's residual - a second visible table with
  the same header is not read - carried by the progress files of #441 and #442 and recorded as not
  modelled in ADR-0203 (decision 6) and ADR-0204 (Consequences); the audit-rest ledger's F01's second-table residual. And
  the reader's known residuals in the brief of 2026-11-06, the stray-scan residual of #441's reader: the stray-row scan asked the
  lines of an HTML block whether they were headings.
- **Amends:** ADR-0203 (decision 6 no longer lists a second table as not modelled; decision 4 covers
  an HTML block's lines) and ADR-0204 (its refusals gain `second`)
- **Freeze (ADR-0117):** F01's second-table residual is a new refusal in the reader and the writers, a check. The freeze is
  lifted for this one item by the owner's instruction of 2026-11-06 to do every fix the audits found
  (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's
  decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the
  lift per item). the stray-scan residual of #441's reader is a bug fix: a line GitHub writes as text was read as a heading.
  Unrelated work stays frozen.

## Context

The reader takes the first table GitHub shows with the table's header (ADR-0203, decision 5) and
reads it to its end. A second one below it was neither read nor named. Probed on `3d91d39`
(2026-11-08): a contract whose unknowns table holds `U-1 CLOSED`, with a second table of the same
header below it holding `U-2 OPEN`, read as `U-1` alone, with no problem, and the writers wrote
beside it. GitHub shows both tables, whatever the second one's shape (each rendered 2026-11-08):
below a heading or only a blank line, in a footnote definition something refers to, in a list
item or a block quote, without outer pipes, its header lower-cased, its columns reordered. So the
gate passed an OPEN unknown the page shows, and a writer numbered its row from the first table's
ids, which could repeat one the second holds - a citation of that id then resolving to the first
table's page. The same holds in each table the reader reads: a second evidence table, a second
sources table, a second map with a GAP row.

The header search takes any table led by the table's first column (`namesHeader`: `ID`, or `URL`
for the sources), so that a table whose columns were reordered or extended is still found. A
second-table refusal keyed on that test would take every other table led by `ID`. In the 1047
distinct Markdown files the re-reviews of #441 read (`E:/Temp/review-followups`), 28 tables led by
the first column of the table read stand after it, in 6 documents, 15 of them with exactly its
columns; none is in one of the 179 corpus files there, and none of the 730 Markdown files of the
root corpus, the 45 projects under `docs/decisions/` and the scaffold holds either.

the stray-scan residual of #441's reader: the stray-row scan below a table reads the lines of an HTML block of type 6 or 7 - the
browser shows their text, a row's with it - and asked each whether it was a heading of the table's
section. A `# ` line in a `<div>` ended the scan, so an OPEN row below the block, which GitHub
shows as text, was dropped with no problem named, where below a fence holding the same line it was
named. GitHub writes an HTML block out as it stands, and the browser shows `# not a heading` as
text (rendered: `<div>`, a custom element, `<details>` holding `##`).

## Decision

1. **A second table with the columns of the one read is named.** Where the reader reads a table,
   the first table GitHub shows after it in GitHub's order - the body by line, then the footnotes
   in theirs - whose header as GitHub read it, past the markers of the blocks holding it, has
   exactly the read table's columns, in any order and letter case, and below which GitHub reads a
   row, is a `table-split` problem at its header's line: it "heads a second table with the columns
   of the table at line N that the checks read, and GitHub shows both, but no check reads this
   one - move its rows into the table at line N and remove this header, or put the table in an
   HTML comment if it is a copy kept for the record". It is named once, and its rows are not read:
   the remedy puts the file back in the one shape every reader and writer handles.
2. **One GitHub may show cannot be judged.** Such a table that a tag or a comment hides which
   GitHub may close earlier, or that stands past an HTML block the browser may read otherwise
   (`doubtOf`, ADR-0203 decision 8), is named as one that cannot be judged, with that decision's
   reason and remedy - unless the table read, or one before it, is in doubt already: decision 8
   names the first table in doubt in GitHub's order, and its remedy settles those after it.
3. **Not named:** a second header with no row below it (an example of the format holds nothing no
   check reads, and GitHub shows an empty table); a table led by the same first column with other
   columns (a table of decisions in a contract, one of its own in an evidence file); one GitHub
   hides (in a closed comment, a fence, a footnote definition nothing refers to); a header straight
   below the rows, which GitHub reads as one more row of the first table; and a table whose header
   or delimiter row a carriage return alone ends, which ADR-0204 (decision 8) names wherever it
   stands.
4. **The writers refuse beside it:** `appendRow` and `upsertRow`, and `assertTablesWritable` where
   a collection, phase 0, auto-collect or a request asks it before anything is spent or written, and
   `collectOne` under the lock - `TABLE_HIDDEN` with `kind` 'second', the second table's `line`,
   the `table` read and, for decision 2, its `reason` and `remedy`; after the refusals of
   `uncertain`, `unread` and `doubt`, before `split`. A row written to the first table could repeat
   an id the second holds.
5. **One pass still.** `hiddenLines` counts the rows of each table as it reads them (`tables[].rows`),
   and the search is one loop over `tables` that passes over a table later in GitHub's order than
   the one it holds. A file of 20,000 tables of the header reads in 512 ms, against 541 ms before
   (best of three on this machine); two tables of 50,000 columns in 334 ms, against 266 ms.
6. **No line of an HTML block is a heading for the stray scan** (a residual of #441's reader). The lines of a block of
   type 6 or 7 are still read for rows; a heading GitHub does make - below a blank line, where the
   block has ended - still ends the section.

## Rejected alternatives

- **Key the refusal on the header search's test** (`namesHeader`: the same first column, or the
  same set of columns). It takes every table led by `ID`, so a contract holding a table of
  decisions, or an evidence file one of its own, would be refused: the 28 tables above, against the
  15 with the same columns. The search keeps the wider test, to find a table whose columns were
  reordered or extended; the refusal needs the narrower one.
- **Compare the columns in their order.** A copy with its columns reordered is shown by GitHub with
  its OPEN unknown (rendered), and would pass.
- **Read the second table's rows as the first one's** (merge them in the reader). The format would
  then say that two tables are one, which the freeze reads as a feature; the writers would still
  have to choose one to write into; and a copy holding the same ids would be read as duplicates of
  the live rows.
- **Name every second table, rows or none.** An empty header below the table, an example of the
  format, holds nothing no check reads, and a correct file would be blocked.
- **Leave a copy kept in a footnote for the record alone.** GitHub shows it below the body as a
  table with the contract's columns (rendered: the footnote shapes of F2, of the re-review of
  116a2a3 and of G-2 in `test/corpus.test.mjs`), and an OPEN unknown kept there is shown and
  judged by nothing. The remedy names the way to keep one: an HTML comment.
- **Name only a second table that holds an OPEN row, or an id the first lacks.** The reader serves
  four tables whose rows mean different things - an unknown's status, a subtopic's GAP, an evidence
  row's page - and a person reading the page takes a CLOSED copy with the contract's ids for the
  contract as readily as the live table. Which one is meant is the operator's call, with the line
  to fix.
- **Refuse in the writers only.** The gate would still pass an OPEN unknown the page shows.
- **A problem kind of its own.** `table-split` is the kind of every table GitHub shows that no
  check reads (`unread`, `doubt`, `uncertain`): `hygiene` fails it, and a dry run of phase 0 counts
  a map holding one as drafted. A new kind would have to be taught to each.
- **Name every table in doubt after the one read** (this decision's first draft). Below raw HTML
  that leaves a comment open, every later table is in doubt and the table read is named already;
  a second problem would carry the same remedy, where decision 8 names the first.

## Consequences

- A corpus file holding a second table with the columns of its table, and a row, fails `hygiene`
  by name, and its writers refuse, until the rows are moved or the copy is hidden. No real corpus
  reads differently: the 730 Markdown files of this repository's corpora and scaffold read as
  before, and of the reviewers' 1047, the 3 that do are documents that are not corpus files, each
  repeating a table of its own.
- Three tests of ADR-0203 kept an archived copy, with its row, in a footnote definition shown below
  the body's table. GitHub shows that copy, so it is now named and refused: F2's writer case writes
  beside an empty copy instead, and is refused beside the one with its row.
- ADR-0203's "not modelled" list keeps one shape, the rows of an HTML block of type 1.

## Trigger to revisit

- A legitimate document must show two tables with the same columns - an archive kept visible on
  purpose - and neither a comment nor other columns will do: a marker for a table kept for the
  record, which every reader honours, would then be needed.
- A table with other columns than the one read is found holding a row GitHub shows that the
  contract needs read: widen the match, keeping the tables of other columns that corpora hold out.

## Amendment, 2026-11-10 - a later table GitHub hides behind a block never closed is named

- **Context.** Decision 3 left alone a table GitHub hides. The reader gate's second batch of random pages (ADR-0239,
  amended 2026-11-10) and three of its first batch's held the case that costs: the reader judges an earlier table led
  by an `ID` cell - an archived copy, or a table of another kind - which GitHub shows with the reader's rows, while a
  block the file never closes, or an HTML block, hides the live table below it, and every check stays off that table.
- **Decision.** ADR-0203's amendment of the same day names it (`later`): the first table after the one read, in
  GitHub's order, that the header search would take as well - led by `ID`, or with the header's columns, with rows or
  none - and that a block the file never closes holds, or an HTML block, or that GitHub may hide (decision 2's case,
  unless a table before it is in doubt already), puts the page in doubt, and the writers refuse beside it
  (`TABLE_HIDDEN`, `later`). Decision 3 keeps the rest: a table in a closed comment - this ADR's remedy for a copy kept
  for the record - or in a closed fence, and one in a footnote definition nothing refers to, are not named.
- **Rejected:** keeping decision 3 whole (the gate's false passes above); naming only a later table with the read
  one's columns (the header search takes any table led by `ID`).

Trigger to revisit: as above, and ADR-0203's amendment of 2026-11-10.
