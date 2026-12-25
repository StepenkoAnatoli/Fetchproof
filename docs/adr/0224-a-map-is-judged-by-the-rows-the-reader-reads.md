# ADR-0224 — A map is judged by the rows the reader reads; the text still decides where the reader stops, and for the backup

- **Date:** 2026-11-09
- **Status:** accepted; amended 2026-12-25, below (which rows need `--force`, what is kept, and which row holds a dimension)
- **Area:** `fetchproof/lib/decompose.mjs` (`judgedRows`, and `decompose`'s refusal and backup)
- **Prompted by:** the review of #441 (2026-11-06), "F01: other readers of the tables": decompose
  judged whether `MAP.md` "already holds judged rows" from the whole text; and, found while fixing it,
  a status written in another case
- **Extends:** #301 (a forced redraft keeps the judged map as `MAP.md.bak-<date>`), ADR-0203 (which
  lines GitHub shows as code or hides) and ADR-0204, decision 6 (a dry run counts a map whose table
  the reader does not read whole as drafted)
- **Freeze (ADR-0117):** a bug fix: no command, flag, configuration key, file format or check is
  added, and the refusal and the backup are the ones `decompose` had. Read either way, the freeze is
  lifted for this item by the owner's instruction of 2026-11-06 to do every fix the audits found (the
  brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions
  of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per
  item).

## Context

`decompose` refuses to redraft `research/MAP.md` over judged rows without `--force`, and with it keeps
the map it replaces as `MAP.md.bak-<date>` (#301): the redraft writes the seeded checklist, every
status blank. "Judged" was the whole text: `| ID |` and a COVERED, DISMISSED or GAP cell anywhere,
in capitals. The gate reads the subtopic table through `parseTable`, as `readCorpus` does - not a
table in a fenced code block or an HTML comment - and reads a status in any case: `Covered` is
COVERED to `subtopic-coverage`. Measured on 2fe548f with a probe:

- a judged row in a fence or a comment - an example of the format, or the map as judged before,
  kept for the record - refused the redraft, though no check reads it;
- a row of the live table whose status was written `Covered` was not judged: the redraft wrote blank
  statuses over it and kept nothing.

## Decision

1. **Judged is a row the reader reads** - the subtopic table, parsed as `readCorpus` parses it -
   whose Status cell, trimmed, is COVERED, DISMISSED or GAP in any case. The Status column is found
   by its name in any case, and a row counts whatever its ID: one the gate skips for a malformed ID
   was still judged by someone.
2. **Where the reader does not read the table whole** - it names a `table-split` in it: a line that
   ended the table above rows GitHub still shows, a second table with its columns, a table it cannot
   judge - the rows it leaves unread may be judged, so the text test decides there, as before.
3. **The backup is kept when either test says judged.** A map whose only judged rows stand in a fence
   or a comment is redrafted without `--force`, and kept beside the new draft as a judged one is.

## Rejected alternatives

- **The reader alone,** the review's remedy as written. Where the reader stops in the table, the
  rows below the stop are rows GitHub shows, which a reviewer may have judged: the redraft would
  write over them without `--force` and keep nothing, the loss #301 was fixed for.
- **The backup by the reader alone.** A judged table someone commented out refused the redraft until
  now, so it was never lost; with the refusal gone, the redraft would delete it from the working
  tree and keep nothing. A backup costs a file; a judgement written over costs the review.
- **The text test, made case-blind.** A fenced or commented row would still refuse, and the test
  would still disagree with the gate about which rows are the map's.

## Consequences

- A map whose judged rows were all in a fence or a comment is redrafted without `--force`, and the
  CLI prints that the map it replaced is kept as `MAP.md.bak-<date>`.
- A map with a judged status in another case needs `--force`, as one in capitals did, and is kept.
- A map with no judged-looking row is redrafted with no backup, as before; a dry run is unchanged.

## Trigger to revisit

- A redraft that keeps a backup nobody wanted, often enough to be noise - a map holding example rows
  in a fence that is redrafted again and again: keep the backup by the reader alone there, and name
  the fenced rows in the CLI's output instead.
- The reader learns to read whole a table it now names a `table-split` in: decision 2 narrows with
  it, by construction, and needs no change.

## Amendment, 2026-12-25 - any row that is not as the kit seeds it needs `--force`, and whatever is written over is kept

Judged was a Status of exactly COVERED, DISMISSED or GAP. A row added by hand, which the map asks for, was not, nor was a
status with its citation in the cell, `COVERED (U-1)`, which the map's words invite. The second run the map suggests
wrote over both and kept no copy (Fable's review, 2026-12-24, F-15).

1. **A redraft needs `--force` over any row the reader reads that is not, whole, one a seed writes**: the checklist's, or
   one of a recipe, the kit's or the run's, with Status and Covered by blank. So do rows below a place where the reader
   stops. The refusal names them and comes before the first search. This takes the place of decisions 1 and 2.
2. **Whatever a redraft writes over is kept** as `MAP.md.bak-<date>`: notes, the pages a run found, a judged table in a
   fence. Only the scaffold's own map, as it was written, is not. This takes the place of decision 3. A draft nobody
   touched is still redrawn without `--force`, whichever of the kit's recipes seeded it.
3. **A universal dimension is held by the row with its ID, else by a row that names it in whole words of its own**
   (F-69 of that review). `tos` was found in "photos" and `auth` in "author", and once D-4 was deleted a recipe's
   "License and its obligations" held it. `access`, `cost`, `pricing`, `legal`, `stability`, `runtime` and `output` are any
   topic's words, and hold none.

The 45 corpora hold every dimension by its ID. A map written by hand, with no such ID, that named a dimension by one of
those words alone now fails `dimension-omitted`; a row with the ID ends that.

The freeze (ADR-0117) is lifted for the wider refusal by the owner's decision of 2026-12-24: everything the review found is
fixed (`fetchproof-audit-rest-owner-decisions.md`).

Rejected:

- **More spellings of a status.** The next one would be written over again, and so would a row.
- **A copy of a judged map alone.** What a run found, and paid for, stands in the others.
- **Word limits round the old words.** "Cost" in a topic's own row would still hold a dimension.
