# ADR-0239 — The reader is judged against GitHub's own rendering of a frozen corpus, and the hidden-table class closes on 2,000 new random pages with no false pass

- **Date:** 2026-11-09 (amended 2026-11-10, below)
- **Status:** accepted; N = 2,000 (decision 6) is proposed, for the owner to confirm or change on the phase-1
  pull request
- **Area:** `fetchproof/test/github-renders.test.mjs` and its fixtures in `fetchproof/test/fixtures/github-renders/`
  (`pages.jsonl`, `provenance.json`). The reader it judges - `parseTable` and `tableHidden` in
  `fetchproof/lib/corpus.mjs` - is not changed here.
- **Prompted by:** the owner's "Yes" of 2026-11-09 to replacing the reader's shape-by-shape review rounds with
  a comparison against GitHub's own rendering (the lead's plan `fetchproof-reader-gate-plan.md`)
- **Extends:** ADR-0203 (which lines GitHub shows as code or hides: decisions 5 and 8 and its amendments name
  the shapes the reader reads more strictly than GitHub), ADR-0204 (a row is not written into a table the
  reader does not read) and ADR-0206 (a second table with the columns of the one read is named)
- **Freeze (ADR-0117):** a test and its fixtures, which the freeze admits; no command, flag, configuration
  key, check or file format of the kit is added. Read either way, the freeze is lifted for this item by the
  owner's instruction of 2026-11-06 to do every fix the audits found (the brief
  `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words"), the owner's decisions of 2026-11-08
  (`fetchproof-audit-rest-owner-decisions.md`, D4) and the owner's "Yes" of 2026-11-09.

## Context

`appendRow` writes into a table only where the reader judges it: `parseTable` finds it, `tableHidden` names
nothing that may hide it, and no part of it is split off (ADR-0204). A **false pass** is a table the reader
judges while GitHub does not show it, with those rows, in one of the two modes of its Markdown API: `gfm`, as
comments render, and `markdown`, the API's default, as a repository's files render. An **over-refusal** is a
table the reader refuses while both modes show it.

Since 2026-11-08 the reader has been fixed and re-reviewed round by round, on two lines of commits: the
re-reviews of c0bdbbf, e5d445e, 86ffe70 and a638fba (C36b-F1 to C36e-F3), and of 934a194, 09fba94, 04f91ef
and 4de067e (C37-F1 to C37d-F6). Each of those eight rounds found false-pass shapes no round before had
named, one to three medium ones a round, and two found a regression of the fix before (C36d-F1, and C36e-F1
in part). Each reviewer composed pages by hand, rendered them with `gh api markdown`, and compared GitHub's
HTML with what the reader said. The renders stayed in the rounds' probe folders, never read together.

Measured 2026-11-09 (the sweep read only; `gh api markdown` one call at a time):

- The probe folders of those rounds and of the writers' own probes, 65 folders, hold 4,641 renders that pair
  with the Markdown that was sent. Each folder's mode was read from the script that rendered it, never from
  the folder's name. No page rendered twice in one mode gave two verdicts.
- They are 2,501 distinct pages by the SHA-256 of their Markdown: 734 rendered in both modes, 1,708 in one,
  59 whose renders could not be paired with what was sent. The missing renders were made: 1,826 calls (81
  `gfm`, 1,745 `markdown`), about 0.8 s each, none failed.
- `POST /markdown` draws on the REST core limit, 5,000 calls an hour for the owner's account: each response
  carries `X-RateLimit-Resource: core`, and its `X-RateLimit-Used` rose by one a call; `gh api rate_limit`
  said none were used all through the 25 minutes. No secondary limit was met at one call at a time.
- 57 of the pages held a path of the machine the probes ran on, copied from a command's output: 82 paths under
  15 prefixes, the folders that held a checkout of the kit and once Git for Windows' own folder. With each
  prefix written as one neutral prefix, the 57 are 51 distinct pages; rendered again in both modes (102 calls),
  each gave the verdict the page had before. The corpus is 2,495 pages.
- The HTML of the 4,990 renders its verdicts were read from is 4.0 MB; the Markdown of its pages is 0.86 MB.

## Decision

1. **A frozen corpus in the suite.** Every page the writers and reviewers rendered on GitHub while the rounds
   ran is a fixture of the offline suite, once each, with what each mode showed of it:
   `fetchproof/test/fixtures/github-renders/pages.jsonl`. The test reads each page as `appendRow` reads it
   (`parseTable` and `tableHidden` with the unknowns header) and judges the reader against both modes'
   verdicts. No network: the verdicts are the fixture.
2. **Fixtures are verdicts, not HTML.** A page's line holds its Markdown as a JSON string, so a CR, a vertical
   tab, a form feed or a NUL survives git's line-end handling (`* text=auto eol=lf`), and its id is the first
   20 hex digits of the SHA-256 of those bytes, which the test recomputes. A mode's verdict is what the test
   needs of the HTML as a browser reads it (parse5): every table whose header holds an `ID` cell, with its
   header, each row's first, second and fourth cells (and its ID cell where that is none of them) and the rows
   the browser cut short; whether the sentinel paragraph shows; which of the page's markers it hides.
   `provenance.json` says the call, the modes, when each verdict's render was made, where the renders came
   from and how to render a page again. The two files are 1.37 MB: 0.91 MB of Markdown as JSON strings, and
   0.46 MB of ids, verdicts and render times. A verdict is never written by hand: a page joins the corpus with
   the verdicts GitHub gave it, read as `provenance.json` says. The fixtures are public, so a path of the
   machine a probe ran on is frozen with its machine-specific prefix - up to the folder that holds the kit -
   written `C:\work\` (or `C:/work/` where the path is written with slashes), and the page so changed is
   rendered again.
3. **The rule.** A false pass is a table the reader judges that a mode does not show with those rows: of the
   tables that mode shows with the reader's columns, exactly one holds rows, with the reader's header and rows
   and none cut short (for a table with no rows: one is shown, and none holds rows); the sentinel paragraph
   shows where the page holds it; and no marker below the table is hidden. A row is the reader's when its ID
   is, and its second and fourth cells where the reader's cell is plain text; a cell holding Markdown GitHub
   renders, such as a code span or an escape, is matched by its row's ID alone.
4. **Today's false passes are a list that only shrinks.** Each listed page names the review that found its
   shape. A false pass not on the list fails; so does a listed page that a mode its line lists now shows, until
   the line goes, or that mode. No line is added: a page that joins the corpus later as a false pass joins with
   the fix. Against the reader with C36f's fix the list is 14 pages, all from the re-review of 4de067e:
   C37d-F1, a footnote definition between the HTML block and the item paragraph, and C37d-F2, a text sharing
   a lone-CR line with a footnote definition. The fix of those two empties it.
5. **Over-refusals block until named.** Every table the reader refuses that both modes show is named: by the
   ADR that names its shape as read more strictly than GitHub (ADR-0203's decisions 5 and 8 and its
   amendments, ADR-0204, ADR-0206), or by the review or the sweep that found it. A new one fails until it is
   named; a named one the reader now judges, or a mode now hides, fails until its line goes. 43 pages are
   named; three by no ADR on the reader yet: a list made loose by a blank line between two items (C37d-F3, two
   pages), and, found by this sweep, a table below an HTML block of `</svg>` then `<svg>`, which GitHub writes
   with the paragraph after it and then nothing more (one page).
6. **The stopping rule.** The class "GitHub hides a table the reader judges" is closed for a branch when the
   frozen corpus has no false pass (the list is empty) and a fresh batch of N = 2,000 new random pages - new
   seeds of the generator, the gate's second part, each page rendered once in both modes - has none either. N
   is the owner's to confirm or change on the phase-1 pull request. After that a reviewer's new shape is not a
   new round: its page is rendered, joins the corpus with its fix, and the gate is run again.

## Rejected alternatives

- **More shape-by-shape review rounds.** The eight rounds named above did not converge: each found shapes the
  one before had not, two found regressions, and nothing said when the class was closed. A reviewer samples
  the shapes they think of; the corpus keeps every shape any round thought of, and the generator samples the
  rest.
- **The HTML as the fixture.** 4.0 MB for the 4,990 renders, where the verdicts, ids and render times take
  0.46 MB beside the Markdown both need, for nothing the test reads. A new reading of the HTML is made by
  rendering again, as `provenance.json` says and the trigger below asks anyway.
- **A network test in the suite.** The suite is offline, with no key and no network. A run would spend 4,990
  calls of the 5,000 an hour the owner's account has, need a token in CI and on every contributor's machine,
  and turn an unchanged commit red the day GitHub changes its renderer. Rendering stays a step by hand,
  paced, outside the suite.
- **The probes' comparison as written** (exactly one table whose first header cell is `ID` shown, and its
  rows, as `ID:second=fourth`, the reader's). Against the reader with C36f's fix it counts 73 false passes
  where 14 hold - 56 of the others two-column tables whose missing fourth cell its two sides spell
  differently, three pages where GitHub shows another `ID` table beside the one read - and 67 over-refusals
  where 43 hold: the other 25 are tables with a row the browser cut short, its rest taken in by raw text or a
  comment that would take in the row `appendRow` writes too, so the refusal is right.
- **The ID column alone.** A page where GitHub shows another table with the same IDs - an archived copy,
  U-01 CLOSED above the live U-01 OPEN - while hiding the one the reader reads would pass.
- **Over-refusals counted, not blocking.** A count nobody has to answer grows unread, and ADR-0203 accepts a
  refusal stricter than GitHub only where it names the shape (decision 8 and its amendments).
- **A list of false passes that may grow.** It would become the place a regression goes instead of a fix.
- **The paths as the probes wrote them, or their pages left out.** The fixtures are public, and the paths name
  folders of one machine, which no shape needs; the 57 pages, mostly briefs the kit drafted, hold shapes the
  corpus keeps, and rendered again they gave the verdicts they had.

## Consequences

- Three tests in `github-renders.test.mjs`: the fixtures hold what `provenance.json` says (each id
  recomputed, a verdict and a render time for each mode); no false pass beyond the list, which only shrinks;
  no over-refusal beyond the named ones. The two reading tests share one read of the 2,495 pages, about 2 s on
  the machine they were written on, alone; the watchdog gives a test 60 s.
- On the reader at 4de067e, before C36f's fix, the test fails: 29 more false passes, the shapes of C36e-F1
  (fpA, fpP and fpQ among them) and of its class, and 10 more over-refusals that C36f's fix judges.
- The fixtures are test data. No artifact package holds them (the producer packages a project's research
  files and one schema). The installer deploys them, as it deploys all of `fetchproof/test/` (it mirrors
  `fetchproof/`), so the deployed kit is 1.37 MB larger; `git archive` exports them with the rest.
- The corpus grows with the generator's batches and with reviewers' seeds, each page with its verdicts as
  GitHub gave them.

## Trigger to revisit

- **GitHub changes its renderer:** a page rendered again disagrees with its frozen verdict. Render every page
  again in both modes, review each change, and replace the verdicts in one change; a false pass the new
  verdicts show is fixed before they land.
- The read passes 20 s on the suite's machines, or the fixtures pass the 4 MB the HTML takes today: reopen how
  the corpus is kept and read.
- The owner sets another N.

## Amendment, 2026-11-10 - the gate's first batch and the re-review of c8ff62d join the corpus, and the sentinel clause is the table's it follows

The first batch of decision 6 - 2,000 new random pages, each rendered once in both modes on 2026-11-09 (4,261 calls,
none failed) - held 52 false-pass pages against the reader with C36f's fix (the lead's note
`fetchproof-reader-gate-g2-decisions.md`): 40 of the shapes of C37d-F1 and C37d-F2, six rows with more cells than their
header (ADR-0244, decision 1 as reworked on 2026-11-10), one a tag of a table's part in a cell (ADR-0203, amended
2026-11-10), and five where the reader judges an earlier table led by an `ID` cell, which GitHub shows with the
reader's rows, while a block below it hides the page's later table and the sentinel. The re-review of c8ff62d
(2026-11-10) rendered 40 pages of its own in both modes, among them a false pass no frozen or batch page held
(ADR-0203, amended 2026-11-10). The fixes are the reader's; this amendment is the gate's. The freeze reads as in the
header above.

- **The sentinel clause is the table's it follows** (decision 3). The sentinel line is written after the table the
  page means; where another table led by an `ID` cell (a header line whose first cell is `ID`, over a delimiter row)
  stands between the table the reader reads and the sentinel line, the sentinel is that table's, and whether a mode
  shows it says nothing of the table read. The clause applies only where no such table stands between them. The
  five pages above pass with it, and eight pages the reader refuses become over-refusals, each of a shape an ADR
  names (below). It leaves open whether the checks should take an earlier table led by `ID` with other columns -
  `| ID | A | B |` in a list item, on two of the five pages - as the unknowns table (`namesHeader`: the first column
  `ID`): every check reads it so, while GitHub shows the unknowns-headed table below with a row cut short, and
  `appendRow` refuses on the header. No ADR says otherwise, so it is not changed here.
- **The corpus.** The batch's 2,000 pages join it, the 52 among them (47 refused now, by ADR-0203's amendments and
  ADR-0244, and the five passing the clause above), and the re-review's 40 renders in each mode, which are 34 pages
  (six rendered twice, with the same verdicts). Each render was paired with the bytes sent as before - the Markdown
  written before the render, and every word of six or more letters of the HTML's text in it - and the 22 pages
  whose Markdown the review's script had written again after its render were rendered again on 2026-11-10 (44
  calls, one at a time, `gh api rate_limit` read first): each verdict was the one the first render gave. No page
  already rendered was rendered again otherwise. Every added page was scanned as the corpus was for a path of the
  machine and for a secret: none. The corpus is 4,529 pages, 4,233 with the same verdict in both modes; the two
  files are 2.44 MB (1.59 MB of Markdown as JSON strings, 0.85 MB of ids, verdicts and render times), so the
  deployed kit is that much larger.
- **The lists.** Against the reader with the fixes of 2026-11-10, no false pass: the known list is still empty. On
  the code before them, 11 (the batch's page with the tag in a cell, and the re-review's A1 to A7, B4, B4b and B4c).
  161 over-refusals, each named: the 43 above; 102 of the batch, named when it was judged (each by the ADR or the
  review that names its shape); 8 more of the batch that the reader refuses since ADR-0203's amendment of 2026-11-09
  (seven of the shapes that amendment names, one decision 8's); and 8 the sentinel clause now counts - two a
  row-shaped line GitHub shows apart from the table (ADR-0203, decision 5, and ADR-0204), five a second table a
  comment, a tag or a select left open may hide (ADR-0203, decision 8, and ADR-0206, decision 2), one a table whose
  lines a carriage return alone ends (ADR-0203, decision 5). The code before refuses the same 161.
- **A known gap, not counted: 127 pages.** On 127 of the batch's pages the reader finds no unknowns table while both
  modes show the live one with its rows. The rule judges a table the reader finds, so these pass it; they fail closed
  (with no unknowns table, preflight fails), and a later phase is to count them. Trigger: the reader finds a table on
  one of them (the rule then judges it), a project meets a table GitHub shows that the reader does not find, or that
  phase starts.
- **The test's time.** Test 2 reads the 4,529 pages in 4.8 to 10.5 s on the machine they were written on, at low
  priority beside other work (the test before this amendment read its 2,495 in 2.7 s the same hour): one period of
  the 60 s watchdog. The trigger's 20 s and 4 MB stand.
- **The stopping rule** (decision 6) is not met by this batch: the reader was fixed on its pages. The next batch of
  2,000 new pages is the fresh one; by the lead's note it should draw footnote definitions that end in a thematic
  break or an empty list item, which no page of the corpus held before the re-review's.

Rejected alternatives:

- **Keep the clause for every table above the sentinel.** It fails a page where the reader and GitHub agree on the
  table read, on a block below another table; the five pages above would need a line on the known list, which only
  shrinks.
- **Drop the sentinel clause.** It is what tells a table shown from one a block above hides with the rest of the page,
  where no later table is there to say it.
- **Count the 127 now.** A reading of a table the reader does not find is a rule of its own, outside decision 3, and
  they fail closed.

Trigger to revisit: as above; or a page where the table between the read one and the sentinel is not the sentinel's
(a reviewer's shape, rendered).
