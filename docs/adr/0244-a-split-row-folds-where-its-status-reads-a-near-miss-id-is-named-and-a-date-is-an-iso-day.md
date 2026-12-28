# ADR-0244 — A split row folds where its Status reads and is refused where GitHub shows another ID or Status, a near-miss ID is named and not read, and a retrieval date is an ISO day

- **Date:** 2026-11-09 (amended 2026-12-24, 2026-12-26 and 2026-12-28, below); decision 1 reworked 2026-11-10, before it merged, on the reader gate's first
  batch of random pages
- **Status:** accepted
- **Area:** `fetchproof/lib/corpus.mjs` (`foldColumn`, `STATUS_WORDS` and `unshownCell`, asked by the
  table reader for each over-wide row, and the writers' refusal of a table holding a row the reader
  refuses; `nearMissIds`, beside `citedIds`), `fetchproof/lib/checks.mjs`
  (`unknown-closure/no-evidence`, `subtopic-coverage/covered-without-citation` and
  `covered-by-unknown-that-does-not-exist`, `hygiene/unparseable-date`, `retrievedDay`),
  `fetchproof/lib/core.mjs` (`isoDay`, `ageInDays`)
- **Prompted by:** the independent audit of `532c696` (Claude, 2026-11-04): FP-038 (alias B-9), a
  bare pipe in a contract's Evidence cell diagnosed as a bad status; FP-037 (B-7), near-miss
  citations reported as citing nothing, and a malformed row ID repeated as a coverage failure for
  every subtopic citing it (its cases T10 and T13); FP-012 (B-3), `date-mismatch` and the age
  arithmetic depending on the machine's time zone for a Retrieved cell that is not an ISO day, and
  its open question 10, whether `stale-evidence` can flip at `maxAgeDays` by the format alone. And
  the gap audit of 2026-10-03, rank 13, its date half: `Date.parse` rolls `2026-02-30` over and
  parses `foo 12`, so `unparseable-date` missed them (recorded, not implemented until now). And the
  reader gate's first batch of 2,000 random pages (ADR-0239, decision 6), rendered by GitHub in both
  modes on 2026-11-09: six of its false passes were a row with more cells than its header, judged
  with a Status GitHub does not show
- **Extends:** ADR-0003 (the corpus reports a malformed row and keeps reading it; the fold is its
  repair), ADR-0015 (the citation join lives with the format, in `lib/corpus.mjs`), ADR-0204 (no row
  is written into a table the reader does not read as GitHub shows it), ADR-0239 (the reader is
  judged against GitHub's own rendering)
- **Freeze (ADR-0117):** decisions 2 and 3 are bug fixes: no command, flag, configuration key or
  check is added, and no finding a check did not already raise. Two items can be read as more, and
  the freeze is lifted for each by the owner's instruction of 2026-11-06 to do every fix the audits
  found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's
  decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze and
  record the lift per item): the refusal of decision 1, a blocking finding (hygiene's `table-split`,
  an existing rule) for a row the gate passed with a warning; and the Retrieved grammar of decision
  4, which narrows what an existing rule (`unparseable-date`) accepts and states the form the
  collector has always written, read as a change of the evidence table's format. Unrelated work
  stays frozen.

## Context

Measured on `2a6f1fc` with probes (2026-11-09), the time zone set inside the node process, since a
`TZ=` prefix in Git Bash did not reach node on this machine:

- **A split row.** A row with more cells than its header folds its extra cells into one column and
  is reported as `table-arity`, a warning. Until 2026-09-27 that was the last column, and in the
  evidence table the last is Raw: a Finding quoting `a || b` turned the capture path into half a
  sentence. The same day, a contract unknown reading "Node 22 | 24" moved its prose into Status. So
  each table got a prose column to fold into (`FREE_TEXT_COLUMNS`: Finding, Unknown, Why it matters,
  Title). In the contract and the map that column stands left of Status, so a pipe to the right of
  Status still shifts it: `| U-1 | q | why | CLOSED | E-19 (pricing page | the free tier) |` read
  Status as `E-19 (pricing page`. On the passing fixture, the same pipe in its Evidence cell failed
  `discovery-contract/status` with `U-1 has status "E-01 (PRICING PAGE"`, the arity warning saying
  the extra cells were read as part of Unknown, and the row's citations were never judged. A pipe in
  a DISMISSED row's Covered by failed the map the same way (`D-4 has status "PUBLIC DOCS"`), and an
  empty cell typed after Status (`| CLOSED | | E-01 |`) read the status as blank.
- **What GitHub shows of a split row** (the reader gate's first batch, rendered 2026-11-09; measured
  on `c8ff62d` with this ADR's first form, 2026-11-10). Six of the batch's pages held an Unknowns
  row with more cells than its header: a | in a code span - GitHub splits a row at every pipe no
  backslash escapes, in a code span too - or a bare | in the Why cell. Both modes of GitHub's
  Markdown API keep the header's number of cells, from the left, and drop the rest:
  `| U-01 | a | b | w | OPEN |  |` shows `w` as the row's Status. The reader folded the extra cells
  into Unknown and judged OPEN, with only the arity warning, so the gate judged a Status GitHub does
  not show; the first form of decision 1, which keeps the prose column wherever its fold reads a
  status word, judged OPEN as well. The prose-column fold of 2026-09-27 (commits `950ba38` and
  `0230736`, which no ADR recorded) did the same on the passing fixture: a | in U-1's Unknown passed
  the gate, with a warning, while GitHub shows a fragment of the Why cell, `Sets the collector's
  budget`, as U-1's Status, and a | in a COVERED row's Why it matters passed the map while GitHub
  shows `collection design` as its Status. An ID moves the same way where a prose column stands left
  of it, in a table whose columns are reordered.
- **A near-miss citation.** Citations are read with `/\b([A-Z]+-\d+)\b/g`. A CLOSED unknown whose
  Evidence cell holds `e-01`, or `E-01` written with an en dash, cites nothing, and
  `unknown-closure/no-evidence` said "U-1 is CLOSED but cites no E-## row" of a cell that showed one:
  the agent was sent to collect evidence it held, over one character.
- **A near-miss row ID.** U-1's ID written with a non-breaking hyphen is not of the form U-number, so
  hygiene failed it as `malformed-id` - and each of the fixture's five COVERED subtopics citing U-1
  failed again as `covered-by-unknown-that-does-not-exist`: six failures, and `no-unknowns`, for one
  character.
- **A Retrieved cell that is not an ISO day.** `retrievedDay` and `ageInDays` handed every value to
  `Date.parse`, which reads `2026-09-20` as UTC midnight and `2026/09/20`, `Sep 20, 2026` or
  `2026-9-20` as this machine's midnight. `retrievedDay` then took the day in UTC: in
  Pacific/Auckland `2026/09/20` against a capture of 2026-09-20 drew `date-mismatch` (a failure under
  `--strict`), in UTC and America/Los_Angeles nothing. `ageInDays` counted from that midnight: at
  2026-11-08 05:00 UTC in Los Angeles `Aug 10, 2026` was 89 days old and `2026-08-10` 90, so at
  `maxAgeDays` 89 the ISO row was stale and the other not - open question 10, answered yes. A time
  without an offset (`2026-08-10T00:00:00`) was the machine's time too, `2026-02-30` was March 2, and
  `foo 12` was 1 December 2001.
- **What the corpora hold.** The repository's 44 corpora (the root and those under
  `docs/decisions/`) hold 431 Retrieved cells, every one `YYYY-MM-DD`; their 431 captures carry
  `YYYY-MM-DD`, or for six written before 2026-09-19 a full UTC timestamp
  (`2026-09-13T17:38:25.146Z`); their 475 ledger entries are stamped the same way. Their four tables
  hold 1,487 rows, none with more cells than its header (at `c8ff62d`).

## Decision

1. **An over-wide row folds where its Status reads, and is judged only by the ID and Status GitHub
   shows - or refused.** The gate never passes on an ID or a Status GitHub does not show.
   - The table reader asks `foldColumn` which column takes the extra cells: of the table's prose
     column, as before, and then each other column but the ID and Status, in the header's order, the
     first that leaves the Status cell holding a status word of the contract or the map (OPEN,
     CLOSED, KNOWN-UNKNOWN, COVERED, DISMISSED, GAP, in any case: `STATUS_WORDS`); failing that, the
     first that leaves it blank; failing both, the prose column. A table without a Status column -
     the evidence table, the source list - folds into its prose column as before.
   - `unshownCell` then compares the fold's cells in the columns the header names ID and Status with
     the cells GitHub shows there: the row's first cells, as many as the header has. Where both
     agree, the row is read as folded, with the arity warning, which names the column the extra
     cells were read into and says that GitHub shows only the header's number of cells.
   - Where either differs, the row is refused: in place of the warning the reader reports a
     `table-split`, which hygiene fails, naming the row, its cells and the header's, the cell GitHub
     shows and the one the kit reads, and the remedy, to write the | as `\|`. The corpus names the
     kind and hygiene decides that it blocks, as for every `table-split` (ADR-0003: the corpus does
     not decide severity). The row's cells are still read as folded, so the rest of the corpus is
     judged as before. A writer refuses a table holding such a row (`tableHidden`'s `split`, naming
     the column): a builder request reads an unknown's Status there, and appends to that table.
   - So a | right of Status - in Evidence, in Covered by, an empty cell typed after the last -
     leaves the Status GitHub shows, and the row passes with its warning; a | left of it - in
     Unknown or a Why cell, bare or in a code span - fails as hygiene's `table-split` until it is
     escaped. A | in a Finding keeps its Raw cell, as since 2026-09-27: the evidence table has no
     Status, and its ID stands left of the fold. This reverses the outcome of 2026-09-27 for a
     contract or map row with a | left of Status, which passed with the warning: GitHub shows it
     with another Status.
2. **A near miss of an ID is named and not read.** `nearMissIds(text)` returns the words of a cell
   written as letters in any case, then one character Unicode classes as dash punctuation (a hyphen,
   a non-breaking hyphen, an en or em dash), then digits, standing alone, that `citedIds` does not
   read, each with the ID it reads as. None is a citation. Where a cell cites no row,
   `unknown-closure/no-evidence` names those of the evidence table's form, and
   `subtopic-coverage/covered-without-citation` those of the contract's, with the ID to write: "`e-01`
   in its Evidence cell is not read as a citation: write E-01, a capital E and a plain hyphen".
3. **A near-miss row ID is one finding.** `subtopic-coverage` does not fail a COVERED row for citing
   an unknown whose contract row hygiene fails as `malformed-id` and whose ID is a near miss of the
   cited one. Hygiene's failure keeps the verdict failing, and the rows citing it are judged once the
   ID is written in the table's form. A citation of an unknown that is not there still fails.
4. **A retrieval date is an ISO day.** `isoDay(value)` reads `YYYY-MM-DD`, a day the calendar has,
   alone or followed by `T`, a time and an offset (`Z` or plus or minus `hh:mm`), and answers the
   day, or null. `ageInDays` reads only that grammar - a day counts from its UTC midnight, a
   timestamp from its instant, as `Date.parse` already read both - and answers null for anything
   else. `retrievedDay` in the checks is `isoDay`, so the day compared and the age judged come from
   one reading. A Retrieved cell outside the grammar is `hygiene/unparseable-date`, which now says
   the form: "a retrieval date is the day the page was fetched, written YYYY-MM-DD".

## Rejected alternatives

Each alternative to decision 1 was measured on `c8ff62d` (2026-11-10): the 44 corpora, which no
alternative reads or judges otherwise, as they hold no over-wide row; the gate's batch of 2,000 pages
and its frozen corpus of 2,495 (ADR-0239), judged by the gate's own rule; and the passing fixture
with one row edited, through `runPreflight`.

- **Read every row as GitHub shows it**, its first cells and the rest dropped - or, the same for ID
  and Status, fold into the last column (the audit's "fold from the right"). It judges no ID or
  Status GitHub does not show, and it removes the batch's six false passes as the decision does. But
  it reads every other cell as GitHub does too, and those are where a | lands: on the fixture one |
  in a Finding read half a sentence as the Raw cell, and the gate failed `raw-missing` and
  `raw-dangling` naming the sentence and warned that the real capture was uncited - the 2026-09-27
  defect; a | in Unknown failed `discovery-contract/status` naming a fragment of the Why cell as
  U-1's status, the cause one warning further down; a source list's Retrieved read a title. It also
  added two over-refusals to the batch: pages refused for raw HTML that may hide the table, whose
  rows then read as GitHub shows them.
- **GitHub's reading for the Unknowns table only.** The map is read by the same fold: a | in a
  COVERED row's Why it matters passed the gate while GitHub shows `collection design` as its Status,
  and the gate's batch, which reads only the Unknowns table, cannot see it. The contract keeps the
  costs of the reading above.
- **Refuse wherever GitHub's cells differ from the prose-column fold's** (the 2026-09-27 fold, without
  the choice of column). It refuses rows GitHub shows with the Status the decision's fold reads:
  FP-038's own case (a | in Evidence), a | in Covered by and an empty cell typed after Evidence each
  failed the fixture twice, as the status check also named the fragment the prose column's fold
  reads as the status.
- **Take, where no fold reads a status word, the fold whose Status GitHub shows**, rather than a
  blank or the prose column. The row is then read as GitHub shows it and not refused: the status
  check names the cell GitHub shows (`DONE`, or `w` where a | in Unknown pushed a fragment into
  Status) while the warning says the extra cells went into Evidence; the refusal names instead the
  cell GitHub shows, the one the kit reads, and the |. The verdict fails either way and the gate's
  counts are the same, so the shorter rule is kept.
- **Compare every cell the checks read** - the Raw path, the citations, the dates - not only the ID
  and the Status. GitHub drops the Raw cell past a | in a Finding, and the 2026-09-27 repair reads it
  where the writer put it: the capture it names is checked against the ledger either way. A citation
  past a | right of Status is the open case (Trigger to revisit).
- **Make Evidence the contract's fold column**, or add it to the prose columns (the audit's other
  remedy). Added after Unknown it changes nothing, since the header's first prose column is taken;
  ranked first, a pipe in Unknown moves the Why cell into Status. Either fixed column is right for
  one side of Status only.
- **Fold by the form of every structured cell** - a date in Retrieved, P, S or L in Type, a URL, a
  capture path - in the evidence table and the source list too. No defect is reported there: their
  prose column is where a pipe lands, and a URL or a capture path rarely holds one.
- **Count only the words that pass the gate** (CLOSED, KNOWN-UNKNOWN). An OPEN row with a pipe in
  Evidence would still read an Evidence fragment as its status. The reader reads the row; the checks
  judge its status.
- **A blank Status as good as a word.** The prose-column fold of `| CLOSED | | E-01 |` leaves Status
  blank, and would be kept over the fold that reads CLOSED, the word GitHub shows in that column. A
  blank is taken only where no fold reads a word: a map row with no status and a pipe in Covered by.
- **Spread the extra cells over two columns** when two cells hold a pipe. No reading is sure; Status
  fails and the arity warning names the line, whose fix is to escape the pipe.
- **Refuse every over-wide row, or fail the arity warning.** A row whose ID and Status GitHub shows as
  the kit reads them is judged by what GitHub shows - FP-038's case is one - and ADR-0003 keeps
  reading a malformed row, so that one bad line does not lose the corpus. The warning fails under
  `--strict`.
- **A refusal of its own kind**, beside `table-split`. Hygiene fails `table-split`, the writers
  refuse a table holding one, decompose reads the map's text where one is reported, and the gate
  counts a table holding one as refused: a new kind would need each of them taught, and would be a
  new rule.
- **Read a near miss as the citation it looks like.** Failing closed is right, as the audit itself
  judged: an ID the table's form does not hold is a guess, and `covid-19` would read as an ID of its
  own. The finding names the character to fix.
- **Name every near miss, as a finding of its own.** A new rule, for cells whose citations already
  read; only the cell that cites nothing is wrong by the gate, and that finding now names them.
- **Read a near-miss row ID as the row it was meant to be.** The gate would match an ID by a guess;
  hygiene's failure asks the operator to rename it.
- **Pass over the coverage of any malformed ID** (an underscore, markup around it). Only a near miss
  says which ID the row was meant to have; for any other, which subtopic cites it cannot be told.
- **Read a non-ISO day with the machine's local calendar** (the audit's first remedy for the day).
  The day then agrees across zones, but the age still counts from local midnight, and what parses is
  whatever the engine's fallback accepts - ECMAScript leaves a string outside its format to the
  implementation, and V8 takes `foo 12` for a date. One grammar can be stated; that cannot.
- **Take a time without an offset as UTC.** ISO 8601 makes such a time local, so UTC would state a
  zone its writer did not; the kit never writes one, and `unparseable-date` names it.
- **Accept any value that starts with an ISO day**, as `retrievedDay` did. `2026-08-10 garbage`
  would be a date, and a time without an offset after the day would still be local to the age. The
  prefix was there for the old captures' timestamps, which carry `Z`, and the grammar keeps them.
- **Count a timestamp's age from its day.** It would move the age of the six old captures and of
  every ledger entry (the collector's refresh window reads `at`) by up to a day, with no defect to
  fix: `Date.parse` reads those forms the same in every zone.
- **Make `unparseable-date` a failure.** A severity change, not this fix; a row with a capture is aged
  by the capture's date, and the warning fails under `--strict`.

## Consequences

- None of the repository's 44 corpora is read or judged differently, in UTC, Pacific/Auckland or
  America/Los_Angeles: each verdict, each set of failing and warning rules, each finding's words and
  each row the reader returns are the same before and after. They hold no over-wide row, no Retrieved
  cell outside the grammar, and no near-miss ID in an Evidence or Covered by cell.
- A contract or map row whose stray | stands right of Status passes its status, with the arity
  warning; the cells past the | are read into the fold, though GitHub does not show them. A row whose
  stray | stands left of Status, which passed with the warning since 2026-09-27, fails
  `hygiene/table-split` until the | is escaped; meanwhile no row is written to its table (a
  builder request into the contract is refused), and decompose reads a map holding one by its text,
  as for any `table-split`. An evidence row with a | in its Finding keeps its Raw cell and passes
  with the warning.
- On the reader gate, the batch's six false passes of this shape are refused; its other 1,994 pages
  and the frozen corpus's 2,495 are judged, refused or found to hold no table as before - no new false
  pass, no new over-refusal - and the gate's own test passes on the frozen corpus.
- A hand-edited Retrieved cell outside the grammar is `unparseable-date` in every zone, where it
  parsed by luck. A row with a capture of its own is still aged by the capture's date. A row judged
  by such a cell is not aged until the cell is an ISO day, and a non-ISO date in the future is
  `unparseable-date`, a warning, not `future-date`'s failure; a capture's own date is still judged by
  `future-date`, and freshness reads it first.
- A near-miss ID in the contract fails once, plus `no-unknowns` when it was the contract's only
  unknown. An evidence row whose ID is a near miss still draws one `dangling-citation` for each
  unknown citing it, beside hygiene's `malformed-id`.
- Captures written before 2026-09-19 and every ledger entry keep their dates and their ages.

## Trigger to revisit

- A table gains a Status column, or a status word changes: `STATUS_WORDS` changes with it.
- A citation GitHub drops past a | right of Status is found to matter: the row
  `| U-1 | q | why | CLOSED | the pricing page | E-01 |` passes citing E-01, and GitHub shows no ID
  in its Evidence cell, as for `| CLOSED | | E-01 |`. The fold's citations would then be compared
  with those of the cell GitHub shows, as its ID and Status are.
- A page rendered again shows GitHub reading a row with more cells than its header otherwise than by
  its first cells: `unshownCell` reads GitHub's cells so.
- A collector, an import or a template is found writing retrieval dates in another form - a time
  without an offset, a local format: the grammar then needs a stated zone.
- A near-miss evidence row ID is found repeated as `dangling-citation` across many unknowns.

## Amendment, 2026-12-24 - a cell too many is refused where a check would take something else from Evidence

The second trigger fired: `| U-1 | q | why | CLOSED | | E-01 |` passed as cited, over an Evidence cell that GitHub shows empty
(Fable's review, 2026-12-24, F-103). `unshownCell` now compares two more cells with the ones GitHub shows, the contract's
Evidence and the map's Covered by, by what a check takes from them: whether the cell holds a word, the ids it cites, and
the reviewer's notes in it. Where they differ the row is refused, as for another ID or Status, and the words add that the
`|` may be one too many.

So the last part of decision 1 is narrower: a `|` right of Status passes with its warning where the ids stand before it, as
in `E-01 and a | b`, and fails where one stands after it. An empty cell typed after the last still passes. The rejected
alternative "compare every cell the checks read" stays rejected: a `|` in a Finding keeps its Raw cell.

None of the 45 corpora holds such a row. Of the 1,961 frozen renders the reader judged, 12 are refused for it.

The freeze (ADR-0117) is lifted for it by the owner's decision of 2026-12-24: everything the review found is fixed
(`fetchproof-audit-rest-owner-decisions.md`).

Rejected: refusing every row with a cell too many. FP-038's own row, a `|` in the prose of Evidence, would fail again.

## Amendment, 2026-12-26 - an id nobody sees in its cell cites nothing

The phase-2 review of the reader, 2026-12-26, finding 18. `~~E-01~~ nothing found yet` and `<!-- E-01 -->` closed an unknown, and
a KNOWN-UNKNOWN passed with its step in a comment. The other way round, `~~E-01~~ E-02` went on failing over the row that was
struck out.

The contract's Evidence and the map's Covered by are read as GitHub shows them (`seenText` in `lib/corpus.mjs`): the ids, the step
and the reason stand outside comments, tags, link targets and struck text. The finding names an id it passed over, and says why it
cites nothing.

None of the 204 unknowns and 470 map rows of the 45 corpora moves. The freeze (ADR-0117) is lifted for the cells that fail
now by the owner's decision of 2026-12-24 that everything the review found is fixed
(`fetchproof-audit-rest-owner-decisions.md`).

## Amendment, 2026-12-28 - where no unknown is read, the map's citations are one finding

The independent audit, 2026-11-04, sections 4 and 7. This record holds that one typing error is one finding. A contract that is
gone was not: with `research/DISCOVERY.md` away, the kit's own map failed 18 times as `covered-by-unknown-that-does-not-exist`,
once for each citation, beside the one finding that says why (run 2026-12-28).

Where no unknown is read from the contract - it is missing, or its table is lost or empty - `subtopic-coverage` gives one such
finding: how many COVERED rows cite unknowns, and that `discovery-contract` names what is wrong. It still fails, since a pass
would vouch for rows that nobody looked up. Where hygiene names a near miss of an unknown's ID there, each citation stands alone
as before. A map that cites one unknown too many beside a contract that is read is judged as before.

**Freeze (ADR-0117).** Words and number of findings; no rule, check or verdict is new.

Rejected: **no finding at all from `subtopic-coverage`.** `preflight --check subtopic-coverage` would then say `PARTIAL` with
nothing failed, of a map it could not judge.

Trigger to revisit: as above. The rest of this record stands.
