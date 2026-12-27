# ADR-0207 — A cell the kit writes carries no raw HTML: each `<` is escaped, but a URL's

- **Date:** 2026-11-08 (amended twice the same day, three times on 2026-11-09, five times on 2026-11-10, three times on 2026-11-13, once on 2026-11-15, once on 2026-11-27 and once on 2026-12-24, below)
- **Status:** accepted
- **Area:** `fetchproof/lib/corpus.mjs` (`escapeRawHtml`; `escapedCells` behind `appendRow` and
  `upsertRow`), `fetchproof/lib/artifact-state.mjs` (`findingsReviewState`),
  `fetchproof/lib/evidence-context.mjs` (the extractor's suggestion); by the amendment,
  `unglued`, `escapeUrl`, `escapeLine` and `codeSpan` in `corpus.mjs`, and `collect.mjs`,
  `scaffold.mjs`, `decompose.mjs`, `brief.mjs`, `timeline.mjs`, `bin/new-project.mjs` and
  `template/research/MAP.md`; by the second amendment, `escapeAnywhere` and `unglued` in
  `corpus.mjs`, `renderGateWarnings` in `render.mjs`, the prior's and the known unknowns' quotes
  in `brief.mjs`, and `collection-attempts` in `checks.mjs`; by the third amendment, `escapeRawHtml`,
  `escapeAroundCode`, `urlMatch` and `wwwMatch` in `corpus.mjs`, the known unknowns' parts in
  `brief.mjs` and `renderGateWarnings` in `render.mjs`; by the fourth amendment, `backtickCloser`,
  `codeSpans` and the reader's `footnoteRefs` in `corpus.mjs`; by the fifth, `codeSpans`; by the sixth, `codeSpan`,
  `unescapeMarkdown` and `shownText` in `corpus.mjs`, `collection-attempts` in `checks.mjs` again, the
  manifests' topic in `lib/audit.mjs` and `lib/artifact.mjs`, and `bin/new-project.mjs`
- **Prompted by:** the fresh-eyes review of #441 and #442 (2026-11-08), M-H1, high, a regression of
  #441: the kit's own collector wrote a page's text into a cell that put the cell's own table in
  doubt, and every later write to that table was refused. Amended for the fresh-eyes re-review of
  ab08129 (2026-11-08), F1 to F5, which found the class still open; and again for the re-review of
  c0bdbbf (2026-11-08), C36b-F1 to C36b-F4 and C36b-F6, which found it open in two more writers and
  two regressions of the first amendment; and again for the re-review of e5d445e (2026-11-09),
  C36c-F1 to C36c-F3, which found it open at a vertical tab or a form feed and two regressions of the
  second amendment; and again for the re-review of 86ffe70 (2026-11-09), C36d-F1 to C36d-F4, which
  found the third amendment's code spans paired where GitHub pairs none, in the writer and the reader;
  and again for the re-review of a638fba (2026-11-09), C36e-F2 and C36e-F3, which found the fourth
  amendment's writer refusing a span GitHub pairs after a bare link holding a backtick (C36e-F1, the
  reader's, is ADR-0203's amendment of that date). And on 2026-11-10 for three items its amendments named as not
  covered.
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
   already, and two autolinks, which stay links - and everything after them is shown. But not
   after a bare URL that runs up to the `<`: GitHub's link took the backslash in (amended below,
   F2 and F4).
   This covers every row the kit writes into a corpus table: the collector's evidence and sources
   rows, and a builder's request written into the contract (`requests.mjs`), whose question is text
   from another machine.
2. **A URL is written as given.** The checks compare it as a URL, and `urlKey` reads a backslash in a
   path as a slash: an escaped `<` would fail `url-mismatch` against the capture's own URL, and the
   collector's and `upsertRow`'s string comparisons would miss the row. A URL is what was asked for
   or fetched; a raw `<` in one comes only from a URL typed into the plan that way. (Amended below,
   F3: that premise was false, and a URL is written with its `<` as `%3C`.)
3. **What a cell is compared with is escaped the same way.** `findingsReviewState` counts a Finding
   as unrewritten when it and the extractor's sentence are equal with the `<` of both escaped, and
   `evidence-context` offers the extractor's pick only when the two differ so. A row written before
   this change, its `<` as the page had it, compares the same, and a Finding whose only change is a
   backslash before a `<` was not rewritten. Without this, every row the collector writes with a `<`
   would read as rewritten, and a corpus nobody reviewed could derive `buildAuthorized`.
4. **A row already written keeps its `<`.** The writers do not rewrite rows; a table such a row put
   in doubt stays so, and its refusal says what to do: write that HTML in a code span or escape its
   `<` - neither of which does where a bare URL runs into the `<` (amended below, F2). A quote is
   unaffected either way: the comparison drops backslashes on both sides (ADR-0192), so a quote
   copied from the escaped cell, or from the capture, matches.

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
  and the recipe it is given, and a URL typed into the plan with a raw `<`, written as typed. (Both
  are covered by the amendment below, with the topic and the rest of the map.)

## Trigger to revisit

- A URL cell is seen to put its table in doubt: write its `<` as `%3C`, which `urlKey` reads as the
  same URL, and compare the collector's and `upsertRow`'s keys the same way. (Fired 2026-11-08, F3,
  and done: the amendment below.)
- A cell with a code span holding a `<` is reported for its backslash: leave a code span unescaped
  where the reader reads one, with one grammar for both.
- A recipe's or a topic's text is seen to put the map in doubt: escape the map's rows as the row
  writers do. (Fired 2026-11-08, F1, and done: the amendment below.)
- A third place compares a cell with the text it was written from: escape both sides there too, or
  give the writers one function that says what a written cell reads back as.

## Amendment, 2026-11-08 - no bare link takes the escape in, a URL's `<` is `%3C`, and text from outside is written so beyond the cells

The fresh-eyes re-review of ab08129 (2026-11-08) found the class open: decision 1's escape undone
after a bare URL (F2, high), the URL cell written raw on a false premise (F3, medium) and the topic
written raw outside any cell (F1, high); a regression of decision 1 (F4, low); and a consequence
this ADR did not record (F5, low). Its report holds each finding's probe and GitHub's renders. A
bug fix under ADR-0117, done under the instruction and decisions this ADR cites: no check, flag,
refusal, error code, configuration key or file format is added, and GitHub shows each text as it
was given - a URL with `%3C` for its `<` - with nothing after it hidden. Every shape below was
rendered on 2026-11-08 in both of `gh api markdown`'s modes, gfm and markdown, with a sentence
after it - the review's 22 contexts, its F2, F3 and F4 cases, and the topic, map, brief and
timeline shapes below, 80 renders - and each showed its table, where it had one, and the sentence;
the kit judged every table GitHub showed.

- **A bare URL that would take the escape in makes no link** (F2 and F4; decision 1 corrected).
  GitHub's autolink extension runs a bare `http`, `https` or `ftp` URL, or one that starts `www.`,
  up to the first space or `<`, and took the backslash decision 1 put before that `<` into the
  link, so the `<` opened raw HTML again. A page's
  `request http://localhost/<?php if ($a > 1) echo "<!--"; ?>` was written with the backslash and
  still put its table in doubt, and the next page was refused, as M-H1 had done; the refusal's two
  remedies, a code span and an escaped `<`, fail for that shape too, as the link takes a backtick
  in as well (F2). A harmless `<` glued to a URL, `/v1/users/<user_id>`, showed a backslash the
  page never had, in a link to `/v1/users/%5C` (F4).
  Now `escapeRawHtml` reads its result as the reader reads a text (`footnoteRefs`, whose `urlMatch`
  and `wwwMatch` follow the extension), and where a bare link would end at an escaped `<` it puts
  a backslash before the `:` after the scheme, or before the dot after `www` (`unglued`). GitHub
  shows that character alone and starts no link there, so the text reads as the page had it,
  without a link, and the `<` stays escaped; markdown mode may still link the URL in the rendered
  text, where the `<` is text already. This is repeated until no such link is left, as one undone
  can uncover another it ran over (once for each link undone, over the whole text each time, which
  was quadratic: the second amendment bounds it, C36b-F4); a link that ends anywhere else stays a link, and a cell written
  again is still unchanged. The quote comparison drops this backslash as it drops the others
  (`normalizeForMatch`), and neither `sameAsDrafted` (ADR-0208, which now makes decision 3's
  comparison for `findingsReviewState`) nor `evidence-context`, which escapes both sides, reads it
  as a change: a quote and an unrewritten row compare as before.
- **A URL is written with its `<` as `%3C`** (F3; decision 2 corrected). Decision 2's premise was
  false: a builder's request, a remote agent's MCP `collect` and a search result each hand the
  collector a URL as another machine spelled it, and `https://docs.example.com/<?x><!--?>`,
  accepted by `requestProblems`, put the evidence and the sources tables in doubt, and the next
  page was refused. Now the writers write a URL cell with each `<` as `%3C` (`escapeUrl`), as the
  URL parser writes it: `urlKey` reads the cell as the same URL, so `url-mismatch` and every check
  that compares it as a URL read as before, and GitHub reads no raw HTML in it. Where a URL cell is
  compared as a string - the collector letting a row stand on an unchanged re-fetch, `upsertRow`'s
  key in the sources table - it is compared both as written and as given, so a row written before
  still stands, and is still replaced. (A third, `collection-attempts`, compared it one way as a
  string: the second amendment, C36b-F3.) Decision 2's reason against a backslash stands: `urlKey`
  reads one in a path as a slash. A `>`, a quote mark or a space in a URL opens no raw HTML and is
  left.
- **What else the kit writes from outside** (F1, and the class beyond the cells; decision 1's last
  sentence and the "Not covered" consequence corrected). The class is every place the kit writes
  text it did not write itself - a page, a title, a topic, a URL, a request, an MCP argument, a
  vendor's message - into a corpus Markdown file, which the reader judges and GitHub renders. Read
  writer by writer on 2026-11-08 (each `writeText` and the template renderer under
  `fetchproof/lib`; the commands under `bin/` write corpus Markdown only through them):
  - **The topic**, from a flag, a builder's request or a remote agent's `collect`, was written as
    given into the contract's heading, the map's Topic section, a code span of the map's template
    and the drafted brief's title. `Styling the <select> element` put the contract's and the map's
    tables in doubt (gfm's sanitizer flattened everything after the heading to text), a PHP
    processing instruction hid the rest of both pages in both modes, a topic opening with three
    backticks put the map's table in a fence, and by the review's trace through `collect.yml` the
    gate failed in CI after the paid collection (F1). Now the scaffold substitutes the topic into
    its Markdown templates as one line of Markdown that shows it (`escapeLine`: its line ends as
    spaces, a backslash before a code fence it opens with, then `escapeRawHtml`);
    `research/plan.json` keeps it as given; and the map's template names the `decompose` command
    without it, as `decompose` maps the project's own topic (ADR-0056). `decompose` writes the
    map's Topic and `brief.mjs` the brief's title through `escapeLine` too: written again, an
    escaped topic is unchanged, so the map's Topic, read back and written into the brief, is not
    escaped twice. `new-project.mjs` reads a `--topic` given again as the project's own where the
    contract's heading holds it so escaped.
  - **The map** (this ADR's trigger "a recipe's or a topic's text is seen to put the map in doubt"
    fired with F1). `decompose` writes the subtopic rows through `escapeRawHtml`, as the row
    writers write a cell; a search result's title and a captured page's headings with no raw HTML;
    a link's destination through `escapeUrl`; a host, a query and an owner in a code span that
    holds them whole (`codeSpan`: a run of backticks one longer than any they hold, padded where
    they begin or end with one), where a backtick in them had closed a span of one; and a vendor's
    error with no raw HTML. `<?x > <!-- ?>` in a title, a heading or an error had hidden the rest
    of the map.
  - **The brief's quote of a prior**, which a remote agent's `collect` can register, is quoted
    with no raw HTML, which had hidden the rest of the brief, its judged sections with it, while
    the kit read them answered. `research/PRIOR.md` is evidence and keeps its bytes: the ledger
    holds their hash. (Not so for a prior of more than one paragraph, list item or quote, which
    the escape read as one run: the second amendment, C36b-F2.)
  - **The timeline's detail**, a URL as asked for or a vendor's error, is written with no raw HTML,
    as a cell is; an error holding `<?x > <!-- ?>` had hidden the rest of the timeline.
  - **Copied, not written:** the brief's verified table and known unknowns, the gate's warnings
    the brief and the audit print, and the audit's tables and title copy a cell, the reviewer's
    note or the map's Topic as written, so they carry the writers' escape and nothing is escaped
    twice. (False for the warnings, which copy a server's charset and move a quote out of the
    brackets of its cell, and for the known unknowns, which split a cell in two: the second
    amendment, C36b-F1.)
  - **Not judged as corpus Markdown:** the captures under `research/raw/` (evidence, as fetched),
    `research/plan.json`, the JSON and JSON-lines files, and the CI job's summary, which names
    hosts alone.
- **A machine that derives approval over a corpus this version collected runs this version or
  later** (F5, a consequence, recorded). An older kit compares a Finding with the extractor's
  sentence byte for byte, or escaped as it escaped, so a row this version wrote with a backslash
  before a `<` or before a URL's `:` reads there as rewritten: a fail-open toward
  `buildAuthorized` on that kit, which a validator rederiving a package's approval on another
  machine would meet. No check refuses the mix: one would be a new refusal under ADR-0117.

Rejected alternatives:

- **The review's fix for F2 and F4: write the URL as an autolink, `<url>`, before the escaped
  `<`.** The quote comparison drops a backslash but not `<` or `>`, so a quote copied from such a
  cell would no longer match its capture; and a `www.` URL is no autolink between angle brackets
  unless a scheme is written into it, which changes the text. The backslash before the `:` or the
  dot keeps the text; the cost is the link, which F4's link to `%5C` had lost already.
- **A space after the URL, or `&lt;` for its `<`** (the review's remedies r4 and r6, which GitHub
  shows). Each changes the text a quote is compared on.
- **The review's fix for F3: `new URL(u).href` at the intakes** - the request and plan rules,
  `collect.yml`'s `isUrl`, the callers of `isWebUrl`, MCP and search. Every intake would have to
  hold to it, and one missed writes the raw `<` again, the failure itself; and `href` rewrites more
  than the `<` (the host's case, a trailing slash, spaces and quote marks), so the cell, the plan
  and the ledger would no longer hold the URL as asked for. The writer is the one place every URL
  passes on its way into a table (ADR-0003), and `%3C` is what `href` writes for a `<`.
- **Refuse a URL or a topic holding a `<`.** A new refusal under ADR-0117, which the owner would
  have to agree to, and it refuses a legitimate topic - `Styling the <select> element` - and the
  pages a search or a builder named.
- **Read the map's Topic back unescaped** (the review's other option for F1). Every Markdown place
  that writes it would need an escape of its own, and the audit's title for a project scaffolded
  before, whose map holds its topic raw, would change its bytes under an unchanged fingerprint,
  which `writeImmutable` refuses (`IMMUTABLE_AUDIT`). Read as written, the topic is Markdown
  wherever it goes; `research/plan.json` holds it as given.
- **Escape again what is copied** - the brief's tables, the audit's. The audit is immutable: an
  unchanged corpus whose older row holds a raw `<` would render other bytes under the same version,
  and the re-render would be refused.
- **Escape `research/PRIOR.md`.** It is evidence, and the ledger holds its hash.

Not covered: a row written before keeps its raw `<` and its URL as given (decision 4), and where a
bare URL runs into such a `<` the refusal's remedy - a code span or an escaped `<` - does not
work there: a backslash before the URL's `:` does, or a space after the URL (the reader's words,
ADR-0203, are not changed here). (They are by ADR-0203's amendment of 2026-11-10.) A topic holding a
`<` shows its backslash where it is read back
outside Markdown: the audit's manifest, the package manifest's `topic` and `new-project`'s
"already a project about" line. (Shown as given since the amendment of 2026-11-10.) A topic that opens
as a heading, a quote or a list item is written
so in the map's Topic section, as before; no table is hidden by it. A `<select>` a reviewer wrote
by hand into a cell, which the cell's end closes, is copied as it stands where a gate warning
quotes that cell, into the brief's list of warnings, where nothing closes it. (Covered by the
second amendment: the brief, the audits and the package print a warning's text escaped.)

Trigger to revisit: GitHub's autolink extension ends a bare link otherwise, or a page shows the
reader's `urlMatch` and `wwwMatch` and GitHub parting - read the link as GitHub does there, and
`unglued` follows; a URL cell is seen to put its table in doubt with a character other than `<` -
write that one as the URL parser writes it, in `escapeUrl`; a writer of corpus Markdown is added -
write what it takes from outside through `escapeRawHtml`, `escapeLine`, `escapeUrl` or `codeSpan`;
an older kit is seen deriving approval over a corpus this version collected - record the kit's
version in the package and refuse the mix, under an ADR that lifts the freeze for it.

## Amendment, 2026-11-08 - text the writer places outside one run of inline text is escaped as text read anywhere, `unglued` is bounded, and a URL is compared as a URL

The re-review of c0bdbbf (2026-11-08), the first amendment's commit, found the class open in two more
writers and two regressions of that amendment; its breaker's report holds each finding's probe and
GitHub's renders. A bug fix under ADR-0117, done under the instruction and decisions this ADR cites:
no check, flag, refusal, error code, configuration key or file format is added.

- **C36b-F1, high: the gate's warnings.** The brief and the audits print the gate's warnings
  (`renderGateWarnings`) above the brief's verified table and judged sections and above all three of
  the audit's tables, and so do the package's `README-FIRST.md`, above its review steps, and its
  collection summary, above its review state. A warning copies text from outside: a server's
  `Content-Type` charset, which the keyless transport names in a capture's `omitted` when it cannot
  decode it (route A), and a quote of under three words that `quote-too-short` moves out of the
  brackets of its cell's `[quote: ...]` marker (route B). GitHub links nothing inside those
  brackets, so the first amendment's escape left the URL there glued to its escaped `<`; printed
  outside them, GitHub linked it. Either way `<?x > <!-- ?>` reached the page as raw HTML, and
  GitHub hid the brief's verified table and judged sections, all three tables of the audit, which
  is immutable, and what follows the list in the package's two files, in both modes, while the kit
  read them answered. The first amendment's "Copied, not written" said these copies carry the
  writers' escape; they do not.
- **C36b-F2, high: the prior.** `escapeRawHtml` reads its text as one run of inline text, as GitHub
  reads a cell, and the brief quoted the prior through it whole. GitHub reads each paragraph, list
  item and quote of the prior on its own, so a `[` left open, or a backtick that paired across a
  paragraph, kept the escape from seeing a bare URL glued to raw HTML in the next paragraph, which
  GitHub linked, and the rest of the brief was hidden in both modes. A remote agent's `collect`
  can register such a prior.
- **C36b-F3, medium, a regression: `collection-attempts`.** It compared the URL cell of the E-row a
  KNOWN-UNKNOWN cites with the ledger's URL as strings. The cell holds the URL with its `<` as
  `%3C`, and the ledger holds it as fetched, so a page the kit fetched read as never reached for, a
  warning, and under `--strict` a failure. The first amendment named two string comparisons of a URL
  cell; this was a third.
- **C36b-F4, medium, a regression: `unglued` was quadratic.** It read the whole text again for each
  link it undid: 8 s against 60 ms before, for a 21 KB title holding 1,000 glued URLs, inside the
  corpus lock (a page's title has no cap, and a prior may be 10 MB).
- **C36b-F6, low: the sentences** the first amendment made untrue, here and in ADR-0212, the
  CHANGELOG and the architecture map: corrected in place, with a pointer to this amendment.
- **Found fixing them.** GitHub's bare link runs on over a vertical tab and a form feed
  (`cmark_isspace` holds neither), where the reader's `urlMatch` and `wwwMatch` end it, as at a
  space; so a URL glued to raw HTML across one was left glued by `unglued`, and
  `a http://x.example/a`, a vertical tab, `b<?x > <!-- ?>` in a cell hid the rest of its page in both
  modes while the kit judged the table (rendered 2026-11-08). The first amendment's trigger "a page
  shows the reader's `urlMatch` and `wwwMatch` and GitHub parting" fired. And the brief writes a
  KNOWN-UNKNOWN's Evidence cell as two list items, split at its `day one:` label: a part of a cell
  read apart from the brackets of the cell, as route B's quote is.

Decision:

1. **Text the writer places where GitHub does not read it as one run of inline text is escaped as
   text read anywhere** (`escapeAnywhere`, `corpus.mjs`). Each `<` is escaped as `escapeRawHtml`
   escapes it, and a backslash goes before the `:` after the scheme of every bare `http`, `https`
   or `ftp` URL, in any case, and before the dot after every `www`, whose run GitHub ends at an
   escaped `<` - read at every place, whatever bracket, backtick or block is around it, and
   wherever the text starts. That is more than GitHub links, and a backslash before a `:` or a dot
   shows nothing outside a code span. An autolink `escapeRawHtml` left as it stands is passed over,
   as GitHub starts no bare link inside one and one undone there would be no autolink, so its `<`
   would be escaped when the text is written again. One pass; written again, a text is unchanged.
   It writes:
   - the brief's quote of a prior, each line behind `> `, a carriage return's line too: on GitHub a
     carriage return alone ends a line, so the line after it had left the quote, and a fence there
     took the rest of the brief in (rendered both modes, 2026-11-08);
   - the gate's warnings, where they are rendered (`renderGateWarnings`, `render.mjs`), for every
     file that prints them: the brief, the audits, and the package's `README-FIRST.md` and
     collection summary (`artifact.mjs`, unchanged). Each warning's detail, fix and the rows it
     names are written so, their line ends as spaces, so each stays one list item. A warning whose
     text holds no `<` and no line end is printed as before. The audit's fingerprint takes the
     warnings as printed (ADR-0143), so an audit printed before with such a warning earns a new
     version when printed again, and none is overwritten (`writeImmutable`);
   - the two parts of a KNOWN-UNKNOWN's Evidence cell the brief prints apart.
   (The warnings and the parts keep the code spans they pair themselves: the third amendment,
   C36c-F2 and C36c-F3.)
   A cell, a topic, a heading and the timeline's detail keep `escapeRawHtml`: each is one run of
   inline text GitHub reads as it reads a cell, where the reader's reading is exact and leaves no
   backslash in a code span or a link's text. (Not at a vertical tab or a form feed, where the
   reader's bare link stopped short of GitHub's and a cell the kit wrote was left glued: the third
   amendment, C36c-F1.)
2. **`unglued` does work in proportion to the text** (C36b-F4). One reading of the reader's undoes,
   in order, each glued link whose context the links undone before it leave as it was: what an
   undone link ran over, and the raw HTML the reader read after it, is read as text from then on, so
   a backtick or a bracket there may open a code span or a link text around what follows, and the
   reading stops after the link that exposed one. The next reading finds what an undone link
   uncovered. After four readings that undid something, the rest is undone by `escapeAnywhere`'s
   pass. Counted as the regular expressions the escape runs, a text of 1,000 glued URLs costs 1.4
   times a control of the same shape whose URLs a space ends, and the nested shape 0.1 times, against
   626 and 101 before; `collectOne` over the review's 21 KB title takes 309 ms, against 10.5 s on the
   code before (this machine, under other load). Over the tests' and the review's 45 fixed cases and
   60,000 random texts the result is the one-link-at-a-time result, apart from the vertical-tab
   shapes below and one text nested deeper than four readings.
3. **A link is judged by where GitHub's stops** (found here): at the first space, tab, line feed,
   carriage return or `<` after it, not where the reader's `urlMatch` and `wwwMatch` end it.
   (Since the third amendment they end it there too.)
4. **`collection-attempts` compares the cited row's URL with the ledger's as a URL** (`urlKey`), as
   its neighbours - `url-mismatch`, staleness, supersession - compare it (C36b-F3). A URL a
   KNOWN-UNKNOWN's Evidence cell names is still found in the cell's text as written. (And read as GitHub shows it
   since the amendment of 2026-11-10.)

Rejected alternatives:

- **A wrapper over `renderGateWarnings` in `brief.mjs`, for the brief and the audit alone** (this
  change's first draft, as `render.mjs` was being changed by another commit at the same time). It
  left the package's two files printing a warning's raw HTML, the same failure, and it made two
  renderings of one list, the duplication ADR-0143 set aside ("One renderer per output"). The
  other commit changes `render.mjs` apart from `renderGateWarnings`, so the two do not meet.
- **The escape where the two warnings are made** (`checks.mjs`: the charset in `partial-only`, the
  quote in `quote-too-short`), or in the keyless transport's message. A finding's detail is printed
  to the terminal and into JSON as well, where a backslash is noise; a capture's `omitted` is a
  record of the fetch, and the browser transport writes a server's content type there too; and every
  warning copies some text from a cell or a capture, so two places would not be all.
- **For C36b-F2, the review's first option: `escapeRawHtml` over each block of the prior, split as
  GitHub splits it.** The split is GitHub's block grammar - blank lines, list items and their
  continuation lines, quotes, headings, fences, tables, footnote definitions - and a second copy of
  it in the writer would part from GitHub's where the reader's own copy is still being corrected
  (ADR-0203); where the two parted, a URL would be left glued, the failure itself. Line by line is no
  remedy: a backtick on an earlier line of the same paragraph shifts which backticks GitHub pairs.
  Reading every place with nothing open around it needs no grammar; its cost is a backslash GitHub
  would not have needed, which shows only inside a code span.
- **The review's second option: quote the prior in a fenced code block, or in code spans.** GitHub
  reads nothing inside a fence, but a prior is a paragraph or a few, and in a code block each
  paragraph is one line that GitHub does not wrap, read by scrolling across; a code span holds no
  paragraph break, and a line opening with three of its backticks opens a fence.
- **`escapeAnywhere` for every cell as well.** One escape; but it puts a backslash GitHub shows into
  a code span, and leaves one before the `:` of a URL in a link's text, where a cell's exact reading
  leaves none - the first amendment's own tests hold a cell so.
- **Bound the readings and leave the rest**, or **undo every link a reading finds** without stopping
  at a backtick or a bracket. The first leaves a crafted text's URL glued, the failure itself; the
  second undoes a link that the first link's undoing put in a code span, where GitHub then shows the
  backslash (found by the random comparison: 107 of 20,000 texts).
- **For C36b-F3, compare both through `escapeUrl`**, as the collector's standing row does. It holds
  for the `<` alone, and the first amendment's trigger names the next character `escapeUrl` may
  write otherwise; whether a URL was reached for is a question about the URL.
- **End the reader's bare link where GitHub's ends** (`urlMatch`, `wwwMatch`). The reader is
  ADR-0203's and reads the six spaces there by its own record, and another commit is changing it;
  the writers judging by GitHub's stop close their side, and the reader's is recorded below. (Done
  by the third amendment, once that commit had landed.)

Consequences:

- The brief, the audits and the package's `README-FIRST.md` and collection summary print a
  warning's text with no raw HTML GitHub reads; the terminal and the JSON print it as before.
  `render.mjs` imports `escapeAnywhere` from `corpus.mjs`, a pure function, and stays without
  policy or I/O of its own; nothing `corpus.mjs` imports reaches `render.mjs`.
- An audit whose warnings hold a `<` or a line end earns a new version when printed again over an
  unchanged corpus; the one before is untouched, and stays hidden on GitHub.
- A prior's quote and a known unknown's parts may show a backslash inside a code span, before the
  `:` of a URL that runs into a `<` there; so may a crafted text past four readings, anywhere it
  holds such a URL in a code span. (And before each `<` in a code span, which this did not name,
  C36c-F2; a known unknown's parts show neither since the third amendment.)
- Not covered: the kit's reader still ends a bare link at a vertical tab or a form feed, so a
  hand-written cell holding such a URL glued to raw HTML is judged while GitHub hides what follows
  it. (Not a hand-written cell only: a cell the kit wrote left a later URL glued, C36c-F1. Both are
  closed by the third amendment.)

Trigger to revisit: a file prints the gate's warnings other than through `renderGateWarnings` -
route it there; a writer places text from outside where GitHub does not read it as one run of
inline text - write it through `escapeAnywhere`; the reader's `urlMatch` and `wwwMatch` follow
GitHub past a vertical tab and a form feed (an ADR-0203 change) - `unglued` may judge by the
reader's stop again (fired 2026-11-09: the third amendment, which keeps `linkStop` and reads a text
holding either out of context); GitHub links a bare URL `escapeAnywhere` does not try - a scheme or
a `www` spelled otherwise - extend its pass.

## Amendment, 2026-11-09 - a text holding a vertical tab or a form feed is undone out of context, the reader reads a bare link there as GitHub does, and a list item keeps the code spans it pairs itself

The re-review of e5d445e (2026-11-09), the second amendment's commit, found the class still open at a
vertical tab or a form feed (C36c-F1, medium; not a regression, as the parent wrote the same bytes)
and two regressions of the second amendment (C36c-F2, medium; C36c-F3, low); its breaker's report
holds each finding's probe and GitHub's renders. With them the reader's own stop at those two
characters, which the second amendment left not covered (found while fixing the re-review of
c0bdbbf), is closed. A bug fix under ADR-0117, done under the instruction and decisions this ADR
cites: no check, flag, refusal, error code, configuration key or file format is added.

- **C36c-F1, medium: a later URL left glued past a vertical tab or a form feed.** GitHub's bare link
  runs on over both and takes in a `[` or a backtick after one; the reader's ended there, read a
  bracket or a code span opened, and tried no later link inside it. `unglued` takes its links, and the
  context after each, from the reader, so a page's title `Docs http://a.example/x`, a vertical tab,
  `[y http://b.example/z<?x > <!-- ?> tail` was written into EVIDENCE.md's Finding and SOURCES.md's
  title with its second URL glued to the escaped `<`. GitHub linked it, took the backslash in, and hid
  the second row, the sources table and, through the brief's verified table, its judged sections, in
  both modes, while the kit judged them. The second amendment's consequence named only a hand-written
  cell as not covered, and its decision 1 called the reading of a cell exact; neither held at those
  two characters. The Firecrawl route keeps a page's title as given, and the map writes search titles
  and page headings through the same escape.
- **C36c-F2, medium, a regression: a known unknown's day-one command in a code span.** The second
  amendment wrote each part of a KNOWN-UNKNOWN's Evidence cell through `escapeAnywhere`, which escapes
  a `<` inside a code span too and writes a backslash before the `:` of a URL that runs into one, and
  GitHub shows both there. A day-one `curl -H "Authorization: Bearer <token>"
  https://api.example.com/v1/users/<id>`, written by hand as AGENTS.md rule 3 asks, read with three
  backslashes in the brief, and failed in curl when copied. The second amendment's consequence named
  only the backslash before the `:`.
- **C36c-F3, low, a regression: a warning quoting a code span.** A reviewer's short quote of
  `<select>`, which `quote-too-short` copies into its warning, showed a backslash before the `<` in
  the brief, the audits and the package's two files.
- **Found fixing them.** The reader also began a `www.` link after a vertical tab or a form feed,
  where GitHub begins none (`www_match` asks `cmark_isspace` of the character before it as well):
  GitHub then pairs the backtick the reader's link had taken in, and a cell holding `a`, a vertical
  tab, `www.x.example`, a backtick, `b `, a backtick, `<?x > <!-- ?>` and a backtick hid the rest of
  its page in both modes while the kit judged the table, as did a paragraph opening with a vertical
  tab or a form feed before the same text (rendered 2026-11-09). The second
  amendment set aside ending the reader's bare link where GitHub's ends while another commit changed
  the reader; that commit has landed, and the trigger above names this change.

Decision:

1. **A text holding a vertical tab or a form feed is undone out of context** (`escapeRawHtml`): its
   bare links go through `unlinked`, as `unglued`'s go past four readings, with no reading of a
   bracket or a backtick; any other text is read by `unglued` as before. The review's four shapes are
   written with a backslash before the second URL's `:`, or the dot after its `www`, and GitHub shows
   both rows, the sources table and what follows them in both modes (rendered 2026-11-09; the
   breaker's remedy probe, the same bytes, was rendered so before). The cost is `unlinked`'s: a
   backslash GitHub would not have needed, shown only inside a code span of such a text.
2. **The reader reads a bare link at a vertical tab and a form feed as GitHub does** (`urlMatch` and
   `wwwMatch`, through `LINK_SPACE`: a space, a tab, a line feed or a carriage return, the four of
   `cmark_isspace`): a link runs on over both, and a `www.` one starts after neither. A cell written
   by hand holding a URL glued to raw HTML across one, or a `www.` after one with a code span after
   it, now puts its table in doubt, as GitHub hides what follows it; a host after `http://` that is a
   vertical tab, which GitHub links, stays judged. ADR-0203 recorded no decision on those six spaces;
   the reader's own record, the comment over its inline reading, is corrected. No corpus in this
   repository holds either character (724 Markdown files read 2026-11-09), and the preflight verdict
   of the root corpus and of each of the 43 projects under `docs/decisions/` reads as before.
3. **A gate warning and each part of a known unknown's Evidence cell keep the code spans they pair
   themselves** (`escapeAroundCode`, `corpus.mjs`; `knownUnknowns` in `brief.mjs` writes both parts
   through it, and `renderGateWarnings` in `render.mjs` each warning, its list item and its Fix line
   together, as GitHub reads them as one paragraph). The text is written as `escapeAnywhere` writes
   it, but a code span is left as it stands where that would put a backslash inside one. The spans
   are read as GitHub reads them once nothing else can take a backtick in, and nothing else is let
   to: each `<` outside them is escaped, so no raw HTML is read; a backslash goes before the `:` or
   the dot of each bare URL outside them whose run reaches an escaped `<` or the backticks that open a
   span, which GitHub's link would take in; and a text holding a closing bracket followed by `(` or
   `[`, where a link's destination, title or label may take backticks in, or a span over a line end,
   is `escapeAnywhere`'s whole. What the brief writes before a part, the label `Known so far:` or
   `Day-one verification:`, holds no backtick, bracket or `<`, and a warning is escaped whole, its
   check, rule and rows with it. The result is read back by the reader (`footnoteRefs`), and where it
   finds raw HTML or a link glued to an escaped `<` in it, the text is `escapeAnywhere`'s. A warning
   or a part with nothing to escape inside a span is written as before.

Rejected alternatives:

- **For C36c-F1, collapse the white space of a Firecrawl title** (the review's narrower option), as
  the keyless route's `titleOf` does. The map's search titles and page headings, and a route still to
  come, take the same escape and would stay open, and a title would no longer be kept as given.
- **For C36c-F1, the reader's fix alone** (decision 2), `unglued` judging by the reader's stop again
  as the trigger above allowed. It closes the shapes rendered, but leaves the writer on a reading the
  reviews found wrong twice at these two characters; out of context there is no reading to be wrong,
  and a text holding either is rare.
- **For C36c-F2 and C36c-F3, the review's other option: record the backslash in the consequence.** A
  copied command stays broken, in the one file phase 2 must read.
- **Leave a `<` alone inside every pair of backticks the text holds, part by part, and escape the
  rest by `escapeAnywhere`** (the review's fix read literally). A bare URL glued to a span's opening
  backticks takes them into its link on GitHub, so the span is none and its `<` is raw: split out of a
  cell's bracket, `ask at http://x.example/a` and a code span holding `<?x > <!-- ?>` hid the item,
  the Decision section and all after it in both modes, GitHub's link ending in the backtick (rendered
  2026-11-09; the reader reads it so). Such a URL is undone instead.
- **The reader's own code spans** (an output of `footnoteRefs`, as `unglued` takes its links): one
  grammar for both, as this ADR's first trigger asks. It would add an output to the reader's inline
  function for one writer, where, with the rest escaped and those links undone, the spans need only
  backticks, backslashes and autolinks; and the reader reads the result back (decision 3), so where
  the two readings part, every `<` is escaped.
- **The same for the prior.** A prior is several blocks, which GitHub splits by its block grammar, and
  a span is paired within one; the second amendment's reason against copying that grammar into the
  writer stands. A prior's code spans keep `escapeAnywhere`'s backslashes.
- **The same for a cell.** Decision 1 and its rejected alternative stand for a cell: no cell has been
  reported for its backslash (this ADR's first trigger), and a cell the brief or the audit copies is
  printed as written.

Consequences:

- The brief shows a known unknown's day-one command and a warning's quoted code span as written,
  with nothing after them in doubt (rendered both modes, 2026-11-09), and the audits and the
  package's two files print the warnings as the brief does. An audit printed before with such a
  warning earns a new version when printed again; none is overwritten.
- In a warning or a part, a bare URL glued to a code span's opening backticks loses its link, a
  backslash before its `:`, where GitHub had linked it over the backticks.
- A cell, a title or a heading holding a vertical tab or a form feed and a URL glued to raw HTML may
  show a backslash inside a code span of it.
- A cell written by hand holding a URL glued to raw HTML across a vertical tab or a form feed, or a
  `www.` after one before a code span, puts its table in doubt, and the writers refuse that table
  (ADR-0204) until it is escaped. For a URL glued so the refusal's remedy does not undo it, as the
  first amendment's Not covered records for a row written before; a backslash before the URL's `:`
  does. (The refusal says so since ADR-0203's amendment of 2026-11-10.)
- Not covered: a prior's code spans (above).

Trigger to revisit: GitHub's autolink extension reads a vertical tab or a form feed as a space - read
the six again in `LINK_SPACE`; a code span of a warning or a part is reported with a backslash it
should not show, or raw HTML is found after one - read the spans with the reader's grammar; a writer
places text from outside as the whole text of a list item after a label of its own - write it
through `escapeAroundCode`.

## Amendment, 2026-11-09 - a code span is paired as cmark-gfm pairs it, by one function the writer and the reader share: none past 80 backticks, and none its closer search refuses

The re-review of 86ffe70 (2026-11-09), the third amendment's commit, found the third amendment's
decision 3 short of its claim in the writer and the reader alike: both paired code spans GitHub does
not pair (C36d-F1, high, a regression of the third amendment; C36d-F2, medium, a false pass the parent
shared), and the words and the tests that went with them were short too (C36d-F3 and C36d-F4, low);
its breaker's report holds each finding's probe and GitHub's renders. The third amendment's trigger -
raw HTML found after a code span of a warning or a part: read the spans with the reader's grammar -
has fired, and the reader's grammar had the same two gaps. A bug fix under ADR-0117, done under the
instruction and decisions this ADR cites: no check, flag, refusal, error code, configuration key or
file format is added.

- **The two gaps.** cmark-gfm, which GitHub runs, pairs no code span whose opening run is longer than
  80 backticks (`MAXBACKTICKS`, `src/inlines.c` line 34, read 2026-11-09); cmark's own limit is 1000,
  which `codeSpans` and the reader's `footnoteRefs` had taken, each in a copy of its own. And its
  search for a closer keeps a memo (`scan_to_closing_backticks`, lines 309 to 349): a search that
  reaches the end of the text with no closer says so, and every search notes where each run it
  passes starts, by length, the closer included; from then on an opener of a length whose run last
  noted starts before it finds no closer, though a run of that length may follow, because a later
  search noted an earlier run over the one the first search saw. After a lone backtick, a span of two
  holding a run of three refuses the next span of three; after a run of three that nothing closes, a
  span of two quoting one backtick refuses the next span of one (a sentence a page about Markdown may
  hold: open a fence with three backticks, quote a backtick between two, write a tag in a span of
  one); and in a LaTeX-style quote, two backticks opening it and two apostrophes closing it, the first
  span's own closer refuses the second. Each hid the rest of its page in a paragraph, a list item and
  a table cell, in both of GitHub's modes (rendered 2026-11-09).
- **C36d-F1, high, a regression: a `<` written raw in a span GitHub does not pair.** `escapeAroundCode`
  kept a `<` inside each span `codeSpans` paired, and the read-back through `footnoteRefs` paired the
  same spans and passed it. A server's `Content-Type` charset, which `charsetOf` keeps quoted with
  spaces, backticks and `<`, is named in a partial capture's `omitted`, and the `partial-only` warning
  copies it into the brief, the audits and the package's two files: a label holding `<?x > <!-- ?>`
  between runs of 81 backticks, or in such a span, hid the brief's verified table, both judged
  sections and all after them in both modes, while preflight passed and the kit judged the brief. The
  parent had escaped every `<` there. A known unknown's part did the same from a contract written by
  hand.
- **C36d-F2, medium, a false pass: the reader judged what GitHub hides there.** A cell written by hand
  holding raw HTML in such a span was judged while GitHub hid the next row and the end; and
  `unglued`, which undoes the links the reader reads, read a URL in such a span as code and left it
  glued: a page's title `Docs`, 81 backticks, `http://b.example/z<?x > <!-- ?>`, 81 backticks, was
  written so into EVIDENCE.md's Finding and SOURCES.md's title, and GitHub linked the URL, took the
  backslash in, and hid the second row and the sources table. The class C36c-F1 closed at a vertical
  tab and a form feed was open at a second place where the reader parted from GitHub.
- **C36d-F3 and C36d-F4, low.** The third amendment's decision 3 ("the spans are read as GitHub reads
  them once nothing else can take a backtick in") named neither gap; `codeSpans`' comment said a run
  over 1000 closes none; the CHANGELOG said a span the text pairs itself is written as it stands and
  the rest escaped; and docs/ARCHITECTURE.md's corpus row kept the second amendment's "past a vertical
  tab or a form feed, where the reader's `urlMatch` ends one" beside the third's "a link runs on past a
  vertical tab and a form feed". No test held a run over 80 or a memo shape, and none held the third
  amendment's line-end fallback: taking it out failed none.

Decision:

1. **A code span is paired as cmark-gfm pairs it, by one function the writer and the reader share**
   (`backtickCloser`, `corpus.mjs`; `codeSpans` and `footnoteRefs` ask it for each opener's closer, in
   the order they read the openers): an opener of more than 80 backticks closes none, and otherwise the
   search runs to the next run of its length and keeps the memo as cmark-gfm keeps it, the closer noted
   with the runs it passes. Two copies had held the same 1000; one, read against `inlines.c`, is what
   this ADR's trigger asks of both. It stays linear, as cmark-gfm's does: at most one search reaches
   the end, and each other stops at its own closer, past which the next opener lies. Checked against a
   line-by-line port of cmark-gfm's search over 500,000 random texts of backtick runs and letters
   (about 332,000 distinct, about 7% of them paired otherwise than before): none paired otherwise than
   the port.
2. **The writers follow from it** (the third amendment's decision 3, and `unglued` through the
   reader): a `<` in what GitHub pairs as no span is escaped in a warning and in a part, and a span
   GitHub pairs is kept - between runs of 80, and the LaTeX-style quote's first span; a URL in such a
   non-span is read as the link GitHub makes of it, and undone. The review's shapes were rendered in
   both modes in a cell, below a paragraph, in a page's title in EVIDENCE.md and SOURCES.md, in a
   known unknown's part and in the warning of a charset, and the kit now writes and reads each as
   GitHub shows it (62 pages, 2026-11-09); so were eight random texts whose pairing the memo or the
   limit decides, and each span the kit kept was a span GitHub wrote.
3. **The reader puts in doubt what GitHub hides there** (C36d-F2): a cell, a paragraph or a heading
   written by hand holding raw HTML between runs of more than 80 backticks, or in a span the memo
   refuses, as ADR-0203's decision 8 has it for raw HTML; the writers refuse such a table (ADR-0204)
   until its `<` is escaped. No Markdown file of this repository holds a run of more than 7 backticks;
   of its 1,213 Markdown files the memo pairs otherwise in 12 blocks, all in captures under
   `research/raw/`, and the reader reads every file line for line as before; the warnings of the root
   corpus and of the 43 projects under `docs/decisions/` print byte for byte as before.

Rejected alternatives:

- **80 alone** (the breaker's first remedy, tried on a copy): the memo's shapes need no long run, and
  the sentence about Markdown above hides the rest of its page in both modes. With the memo taken out
  of the fix, the new tests fail at the first memo shape.
- **The memo without the closer noted** (the runs a search passes, but not the run that closes it):
  in the LaTeX-style quote the first span's own closer is what refuses the second; with it not noted,
  the new tests fail there.
- **Each copy fixed in its place** (`codeSpans` and `footnoteRefs` keeping a pairing each): the two had
  parted from GitHub together and agreed with each other, which is why the read-back passed; one
  function read against `inlines.c` cannot part from itself, and where the writer's reading of a text
  and the reader's still part (below), the read-back writes every `<` escaped.
- **A stricter writer rule: keep no span in a text that holds a run over 80 or a run nothing closes.**
  Simpler for the writer, but the reader must pair as GitHub does anyway to judge a table written by
  hand, and with one function the writer has the same reading; the rule would also put backslashes
  in a day-one command after any lone backtick.
- **A refusal wherever the memo may apply** (any span after a run nothing closes), as ADR-0203's
  decision 8 errs to one elsewhere: cmark-gfm's memo is a few lines and linear, and such a refusal
  would put in doubt prose that quotes one backtick before writing code, which GitHub shows.

Consequences:

- A gate warning or a known unknown's part holding raw HTML between runs of more than 80 backticks,
  or in a span the memo refuses, is written with a backslash before that `<`; GitHub reads that text as
  text, so it shows the `<` alone, and nothing after it is hidden. The brief, the audits and the
  package's two files print it so, and an audit printed before with such a warning earns a new version
  when printed again.
- A page's title or a Finding holding a URL glued to raw HTML in such a non-span is written with a
  backslash before the URL's `:`, or the dot after its `www`; GitHub shows that character and makes no
  link there.
- A table written by hand holding raw HTML in such a non-span is in doubt, as GitHub hides what follows
  it.
- `codeSpans` still reads a backtick inside a bare URL the text keeps as an opener, which GitHub's link
  takes in. Past a run nothing closes, the memo can then refuse a span GitHub pairs, and a `<` in it is
  escaped (a backslash shown in a span), or the two readings part otherwise and the read-back writes the
  text as `escapeAnywhere` does. Over 60,000 random texts, no output put a table below it in doubt.
- ADR-0203's account of the reader's linear time names "a code span's closer by a pointer kept for each
  length of backtick run"; that is now cmark-gfm's own search, which its memo keeps linear, and its
  test's paragraph of 4,000 runs is read within the same bound.
- Not covered: `codeSpan`, which writes a text from outside - `decompose`'s failed search query, a host,
  an owner - between runs one longer than any it holds. A text holding a run of 80 backticks or more
  gets a fence GitHub pairs none of, and its raw HTML is read: a query holding a run of 80 and
  `<?x > <!-- ?>` hid the rest of its page in both modes (rendered 2026-11-09). The reader now puts that
  page in doubt, where it judged it; the writer is not changed here. (It is by the amendment of 2026-11-10.)

Trigger to revisit: a render of runs of 80 and 81, or of a memo shape above, that reads otherwise than
`backtickCloser` (GitHub's renderer moved) - read `inlines.c` again; a code span of a warning or a part
reported with a backslash it should not show, or raw HTML found after one - compare the writer's and
the reader's reading of that text; a text from outside seen to reach `codeSpan` with a run of 80
backticks or more - give `codeSpan` a fence GitHub pairs, or write the text as text.

## Amendment, 2026-11-09 - the writer reads a bare link GitHub makes, so a backtick inside one opens no code span

The re-review of a638fba (2026-11-09), the fourth amendment's commit, found that amendment's decision 2 - a span GitHub
pairs is kept - short after a bare link holding a backtick (C36e-F2, low, a regression of that commit), and
docs/ARCHITECTURE.md stating the closer search's refusal without its condition (C36e-F3, low). It also found the reader
ending an inline comment, CDATA or a processing instruction where GitHub does not end it, which the memo carried to
every later span, so its decision 3 - the reader puts in doubt what GitHub hides there - did not hold past one
(C36e-F1, medium); ADR-0203's amendment of this date records that fix, as ADR-0203's decisions 2 and 8 hold what the
reader reads as inline HTML. A bug fix under ADR-0117, done under the instruction and decisions this ADR cites: no check, flag, refusal,
error code, configuration key or file format is added.

- **C36e-F2.** `codeSpans` read a backtick inside a bare URL that GitHub's autolink extension links, and takes in, as an
  opener. With no later run of its length, its search reached the end, and the memo then refused a span GitHub pairs:
  `Docs at https://api.example.com/v1/x`, a backtick, a fence quoted as two, three and two backticks, then
  `curl -H "Authorization: Bearer <token>"` in a span of three. `escapeAroundCode` wrote a backslash before that `<`,
  and GitHub showed it in the span of a gate warning and of a known unknown's part, in both modes; the read-back
  passed it, as the `<` was escaped. The fourth amendment named this in its Consequences, and its decision 2 and the
  CHANGELOG said such a span is kept.
- **Decision.** `codeSpans` reads a bare link as the reader does - `urlMatch` at a `:`, `wwwMatch` at a `w`, outside
  every bracket, where cmark-gfm's autolink extension makes one - and asks no closer about a backtick the link takes
  in, unless the link's run stops at a `<` that opens no autolink: `escapeAroundCode` undoes that link, as the `<` is
  escaped or a span its backticks open holds it, and GitHub reads them as openers. The search still notes the runs
  inside a link as it passes them, as cmark-gfm's does. So the fourth amendment's Consequences on a bare URL's backtick
  no longer hold. Rendered in both modes, in a warning's item and a part's line: the review's URL and a `www.` link
  holding a backtick are kept with the span after them, no backslash in it; a URL inside a bracket, where GitHub makes
  no bare link, and one glued to the `<` a span holds are written as before, and GitHub pairs the span their backtick
  opens. Over 40,000 random texts of bare links holding backticks, glued or not and in brackets or not, comments, code
  spans and raw HTML, no output put a table below it in doubt, and none held a backslash the writer wrote inside a span
  the reader pairs, outside the texts written whole as `escapeAnywhere` writes them; the code before wrote 5 such.
- **C36e-F3.** docs/ARCHITECTURE.md's corpus row said every search notes the runs it passes, "so a later opener of a
  length whose run last noted starts before it finds no closer" - which, as written, leaves the second span of two
  unpaired where no search reached the end; the code's comment and the fourth amendment said "from then on". The row
  now says once a search has reached the end.

Rejected alternatives:

- **Keep the behaviour and qualify decision 2 and the CHANGELOG** (the re-review's second remedy): a day-one command
  after a bare URL holding a backtick would show, and copy with, a backslash before its `<`, the class the third
  amendment closed (C36c-F2); reading the link as the reader does costs one call where the reader makes the same one.
- **Read every bare URL as a link, inside a bracket and glued too**: GitHub makes no bare link inside a bracket, and the
  writer undoes one glued to a `<`; read as links, their backticks would open nothing to the writer where GitHub pairs
  them, and the span GitHub writes would hold the `<` escaped.

Trigger to revisit: as the fourth amendment's; or a code span after a bare link is reported with a backslash it should
not show - compare `codeSpans` with the reader's reading of that text.

## Amendment, 2026-11-10 - a topic read outside Markdown shows as given, a URL an Evidence text names is read as GitHub shows it, and `codeSpan` writes a fence GitHub pairs

Three items this record's amendments named as not covered, followed up: a topic holding a `<` shows its backslash where
it is read back outside Markdown (the first amendment's, found while fixing the fresh-eyes re-review of ab08129, F1);
a URL a KNOWN-UNKNOWN's Evidence cell names is found in the cell's text only as written (the second amendment's decision
4, found while fixing the re-review of c0bdbbf, C36b-F3); and `codeSpan` given a run of 80 backticks or more (the
fourth amendment's, found while fixing the re-review of 86ffe70). The reader's words for a bare URL glued to raw HTML,
the first amendment's other item, are ADR-0203's amendment of this date. A bug fix under ADR-0117, done under the
instruction and decisions this record cites: no check, flag, refusal, code, configuration key or file format is added.

1. **A topic read back outside Markdown shows as given.** The map's Topic is written through `escapeLine`, so a topic
   holding a `<` was read back with a backslash before it, and printed so where nothing reads Markdown: the audit
   manifest's `topic`, which `audit --list` prints, the package manifest's `topic`, and `new-project`'s "already a
   project about" line (`Styling the \<select> element`). Those three now read it through `unescapeMarkdown`
   (corpus.mjs), which drops the backslash the writers put before an ASCII punctuation character. The topic as read,
   `corpus.map.topic`, is unchanged, and with it the audit's title and file, its slug (`makeSlug` drops punctuation and
   backslashes alike), its fingerprint and every hash over the corpus; `new-project` still compares a topic given again
   with the Topic as written.
2. **A URL an Evidence text names is read as GitHub shows it.** A KNOWN-UNKNOWN whose Evidence names the page it failed
   to fetch read as never reached for - a warning, a FAIL under `--strict` - where the URL's `<` stood as `\<`, as the
   reader's remedy asks, as `appendRow` writes a cell (`https\://docs.example.com/v1/users/\<id>`), as `%3C`, or as
   `&lt;`. Now `collection-attempts` reads the text as GitHub shows it (`shownText`: the backslash escapes dropped, the
   entities the kit decodes decoded), takes each run from an `http` or `https` scheme to the next white space, and that
   run with up to eight trailing punctuation characters taken off one by one, and compares each with the ledger's URLs
   by `urlKey`, which reads `<` and `%3C` alike; the cell as written is still matched as a string. The check can then
   pass where it warned, so a verdict under `--strict` can move from FAIL; over the repository's 44 corpora its
   findings are the same (read 2026-11-10).
3. **`codeSpan` writes a fence GitHub pairs.** It fenced a text with a run one longer than any it holds, so a text
   holding a run of 80 backticks or more had an opener of 81 or more, which cmark-gfm pairs with nothing
   (`MAXBACKTICKS`), and its raw HTML was read: `decompose`'s failed search query holding a run of 80 and
   `<?x > <!-- ?>` hid the rest of the map in both modes (the frozen render c388a0097016dcf0d781 of ADR-0239's corpus).
   Now the fence is that run where it is 80 or shorter; else the shortest length from 1 to 80 that no run of the text
   has, as cmark-gfm closes a span only at a run of the opener's length (frozen renders 0959948bd3ae9ababe69 and
   9f02d9a5acab7ad40a58 show a span of a short fence around a run of 81 whole, in both modes); and where the text holds a
   run of every length from 1 to 80, the text is written with a backslash before each ASCII punctuation character,
   which GitHub shows as the text, in no span, but for the emoji shortcodes, mentions and bare addresses it still finds
   in that text (the amendment of this date below).

Rejected alternatives:

- **Read the map's Topic back unescaped in `readCorpus`**, for these three as for the rest. The first amendment rejected
  it: an audit of a project whose map holds its topic escaped would change its title's bytes under an unchanged
  fingerprint, which `writeImmutable` refuses (`IMMUTABLE_AUDIT`), and every Markdown place that writes the topic
  would need an escape of its own. Unescaped only where the text leaves Markdown, nothing else moves.
- **Match each spelling the writers give a ledger URL** - as fetched, through `escapeUrl`, through `escapeRawHtml` and
  `unglued` - in the cell. A list of the writers' spellings misses the one a person writes (`&lt;`, a backslash before
  another character) and the next a writer adds; read as shown, every spelling GitHub shows as the URL is one.
- **Refuse a query holding a run of 80 backticks or more at `decompose`.** A refusal of its own, which the freeze would
  have to lift, for a text the writer can write whole.

Consequences:

- A topic holding a `<`, a code fence or an escaped `:` shows as given in the manifests and in `new-project`'s line; an
  audit written before keeps the manifest entry it was written with.
- A KNOWN-UNKNOWN that names a URL the ledger holds, in any spelling GitHub shows as that URL, reads as reached for. A
  URL followed by more than eight punctuation characters before the next space is not found, nor one GitHub shows only
  through an entity the kit does not decode. (A URL followed by an ellipsis read as the folder above it too, a URL the
  ledger does not hold, until the amendment of this date below.)
- A text holding a run of every length from 1 to 80 - at least 3,240 backticks - shows as text, with no code span.
- In the first amendment's Not covered, the topic is covered here and the reader's words in ADR-0203's amendment of this
  date; in the fourth's, `codeSpan` is covered here. A row written before keeps its raw `<` and its URL as given.

Trigger to revisit: a plain-text output found printing the map's Topic as written - read it through `unescapeMarkdown`;
the kit decodes another entity a writer may put in a URL - `shownText` reads it too; cmark-gfm's `MAXBACKTICKS` moves -
`codeSpan` follows it.

## Amendment, 2026-11-10 - a tag of a table's part in a cell is escaped as any raw HTML is

- **Context.** The reader gate's first batch of random pages (ADR-0239, amended 2026-11-10) found a tag of a table's
  part - `</tr>`, `<td>`, `</table>` and their kin - written raw in a cell, which GitHub writes as it stands and the
  browser reads as part of the table: the row is cut, or the table ends. The reader now puts such a table in doubt
  (ADR-0203, amended 2026-11-10). The question for this ADR was whether the writers could write one.
- **Decision: no change.** Decision 1 already covers it: every cell but a URL is written with a backslash before each
  `<` (`escapeRawHtml`), a URL with its `<` as `%3C` (`escapeUrl`), and GitHub writes neither as a tag. Checked on
  2026-11-10 for each tag of the class - `<caption>`, `<col>`, `<colgroup>`, `<tbody>`, `</tbody>`, `<td>`, `<tfoot>`,
  `<th>`, `<thead>`, `<tr>`, `</tr>`, `<table>`, `</table>`, a whole table, and `</tr` before a vertical tab - in a
  prose cell and in a URL, written by `appendRow`: the row was written escaped and both tables read back judged. The
  reader's test of the shape writes one through `appendRow` and reads the table judged after it.

Trigger to revisit: as the amendments above.

## Amendment, 2026-11-10 - an ellipsis after a URL names no folder above it, and the escaped fallback's words

The re-review of 90d6b4e (2026-11-09) found two of the third 2026-11-10 amendment's items short: C41-F3 (low; a gate
passes what it warned) and C41-F5 (low, words). A bug fix under ADR-0117, done under the instruction and decisions this
record cites: no check, flag, refusal, code, configuration key or file format is added.

1. **No try ends in a segment of dots** (C41-F3). Item 2 tried each URL a KNOWN-UNKNOWN's Evidence names with up to eight
   trailing punctuation characters taken off one by one, so `https://www.vendor.example/billing/...` was tried as
   `.../billing/..`, which `new URL` resolves to the host's root; `urlKey` drops the scheme, `www.` and the trailing
   slash, so a ledger holding `https://vendor.example/` - a page the unknown does not name - made it read as reached for,
   where the code before item 2 warned (the re-review's E1 to E3). GitHub takes trailing dots and question marks off a
   link, so no link it shows ends in a path segment of one or two dots. Now no try is made of a run that ends in such a
   segment, with nothing after it but question marks; a backslash counts as a slash there, as the parser reads it
   (`namedUrls`, `DOT_END`). The loop goes on cutting, and `.../billing/` is tried as before. A dot segment written
   inside a URL, which GitHub's link keeps, is read as before. Verdicts can move: such an unknown warns again, a FAIL
   under `--strict`; over the repository's 44 corpora collection-attempts finds the same (read 2026-11-10, the C50
   probes).
2. **The escaped fallback's words** (C41-F5). Item 3 said a text holding a run of every length from 1 to 80, written
   with a backslash before each ASCII punctuation character, shows on GitHub as the text, in no span, and `codeSpan`'s
   comment that nothing in it is read as Markdown. GitHub still finds an emoji shortcode (`:+1:`), an email address, an
   `@mention` and a bare web address in the text it shows, and makes an emoji or a link of each (the re-review's page of
   every run, rendered in both modes 2026-11-09: the emoji and the email in both, the mention in gfm, the web addresses
   in markdown). The words say so now; no code changes, as no caller reaches the fallback: the longest text one passes
   is `decompose`'s failed query, which `scrubError` cuts to 160 characters, and the fallback needs 3,240 backticks.

Rejected alternatives:

- **Cut every trailing punctuation character at once, as GitHub's autolink does.** GitHub keeps a `)` it balances and an
  entity's `;`, which the loop's shorter tries cover, and porting its rule is a change of its own; only the tries that
  name another page are the defect.
- **Compare each try's resolved path with the run's** (a try counts only where its path is the run's cut short). The
  same verdicts by a longer road: the only cut that changes a path's meaning is a dot segment's.
- **Escape the shortcode's colons, the mention's `@` and an address's dot otherwise in the fallback.** GitHub finds them
  in the text it shows, after the backslashes are read, so no escape keeps them; for a path no caller reaches, the words
  are the fix.

Trigger to revisit, added: GitHub's autolink keeps a trailing dot - try such a run again; a caller passes `codeSpan` a
text the fallback can reach - name the shortcodes, mentions and addresses it holds where it is called.

## Amendment, 2026-11-10 - a `<template>`, an `<svg>` or a `<math>`, and a tag that ends a table in a cell are escaped as any raw HTML is

- **Context.** The reader gate's second batch of random pages and the re-review of b228080 (ADR-0239, amended
  2026-11-10) found more raw HTML that changes the table the browser builds, or what GitHub writes after it: a
  `<template>` a cell leaves open, `</td>` then `<table>` in one cell, `<table><table></table></table>`, a `<select>`
  past a tag that ended its table, and an `<svg>` or a `<math>` an HTML block leaves open. The reader now reads each
  (ADR-0203, amended 2026-11-10), and judges a tag in a row's last cell that ends only that cell or the row. The
  question for this ADR was whether the writers could write one.
- **Decision: no change.** Decision 1 covers each: every cell but a URL is written with a backslash before each `<`
  (`escapeRawHtml`), a URL with its `<` as `%3C` (`escapeUrl`), and GitHub writes neither as a tag. Checked on
  2026-11-10 for eleven shapes - `<template>`, `<template><tr><td>x`, `<svg>`, `<math>`, `<svg><hr>`,
  `</td><table></table>`, `<table><table></table></table>`, `<table><table></table>`, `</table><select>`,
  `<td><table>`, and a table inside a caption - in a prose cell and in a URL, written by `appendRow`: each row was
  written escaped and both tables read back judged. A row `appendRow` writes below a row whose last cell holds such a
  tag, written by someone else, was rendered: both modes showed it in the table where the reader judges it, and not
  where the reader refuses (the re-review's P2 and N3).

Trigger to revisit: as the amendments above.

## Amendment, 2026-11-10 - batch 3 of the reader gate: the writers write its shapes escaped, and the row a writer adds below a last cell's `<th>` and `<table>`

- **Context.** The reader gate's third batch and the fresh-eyes review of 80f74ad (ADR-0239 and ADR-0203, amended
  2026-11-10: batch 3 of the reader gate) found more raw HTML the reader read otherwise than GitHub: `</tr></table>` or
  `</tbody></table>` and a `<select>` in a cell, `<th></th><table></table>` in a row's last cell, alone or past a
  `</td>`, a `<template>` past a `</table>`, `<svg x=a/>`, `</svg` and a vertical tab, and a comment, a tag or
  `<?x > <!-- ?>` in a footnote definition. The review's F1 made the amendment above untrue for one shape: of a row `appendRow` writes below a row
  whose last cell holds such a tag, it says both modes showed it in the table where the reader judges it - and the
  reader at 80f74ad judged C10LA, `<th></th><table></table>` in the last cell with a written row below, which neither
  mode showed in the table. The reader refuses it now, and the statement holds again for every shape rendered.
- **Decision: no change.** Decision 1 covers each. Checked on 2026-11-10 for twelve shapes in a prose cell - the eight
  above, `<!--`, `<div`, `---` and `[^n1]: <!--` - each written by `appendRow`, with a row after it: each was written
  escaped (each `<` with a backslash before it; `---` and `[^n1]:` as a cell's text), and the table read back judged
  with both rows. A footnote definition is no row the writers write.

Trigger to revisit: as the amendments above.

## Amendment, 2026-11-13 - batch 4 of the reader gate: the writers write its shapes escaped, and the row a writer adds below a line of plain text GitHub reads as a row

- **Context.** The reader gate's fourth batch (ADR-0239 and ADR-0203, amended 2026-11-13: batch 4 of the reader gate)
  found more raw HTML the reader read otherwise than GitHub - an `<svg>` and a void element in one HTML block, `</svg`
  with a space, a tab or a form feed before its `>`, a `<select>` or a `<template>` in a table a tag left open takes in,
  a later table in a closed block that holds other text - and a line with no `|` straight under a table, which GitHub
  shows as a row. The reader now reads such a line of plain text as a row of the table, so `appendRow` writes its row
  below that line, where it wrote it above before; a line of other text ends the table, and the writers refuse the
  file, naming the line.
- **Decision: no change.** Decision 1 covers the raw HTML. Checked on 2026-11-13 for ten shapes in a prose cell -
  `<div><svg><img src="x.png">`, `<svg><br>`, `</svg >`, `</svg` and a form feed then `>`, `then x`, `<b>x</b>`,
  `x <select>`, `x <template>`, `<!--` and `<SCRIPT` - each written by `appendRow`, with a row after it: each `<` was
  written with a backslash before it, and the table read back judged with both rows. Below a line `then x` straight
  under the table, the row `appendRow` adds stands below that line, and GitHub showed the table with the line and the
  added row as its rows, in both modes (rendered on 2026-11-13); below `a *note*` it refused the file. A line straight
  under a table is the file's own, which no writer writes.

Trigger to revisit: as the amendments above.

## Amendment, 2026-11-13 - batch 5 of the reader gate: the writers write no character at a row's edge that GitHub keeps, and refuse a file whose table the reader refuses for one

- **Context.** The reader gate's fifth batch (ADR-0239 and ADR-0203, amended 2026-11-13: batch 5 of the reader gate)
  found a vertical tab GitHub keeps at a row's edge, a vertical tab, a form feed or a no-break space before a row's
  first `|`, which GitHub reads as a cell of its own, and a later table whose header GitHub reads past a carriage return
  alone. The reader refuses each now.
- **Decision: no change.** The writers write none of these: `escapeCell` writes a carriage return as a space and trims
  each cell with JavaScript's `trim`, which drops a vertical tab, a form feed and the Unicode spaces at its edges, and
  every row they write starts with `|`, at the indentation of the row it follows or replaces, of spaces and tabs only.
  Checked on 2026-11-13: `appendRow` and `upsertRow`, given cells that start and end with a vertical tab, a form feed
  or a no-break space, wrote rows with none at a cell's edge, and the table read back judged with both rows; six files
  whose table the reader refuses for one of these - a vertical tab leading a line with no `|` under the last row or
  ending the ID cell, a row led by a vertical tab, a form feed or a no-break space, and a later header past a carriage
  return alone - were each refused by `appendRow` (`TABLE_HIDDEN`) and left as they were. Such a character in a
  table's line is the file's own, which no writer writes.

Trigger to revisit: as the amendments above.

## Amendment, 2026-11-13 - the re-review of 4b51608: the writers write its shapes escaped, and refuse a file whose table the reader refuses for one

- **Context.** The re-review of the reader commits 2a94f04 and 4b51608 (ADR-0203 and ADR-0239, amended 2026-11-13: the
  re-review of 4b51608) found an `<svg>` or a `<math>` nested in one an HTML block left open, a void element past an
  `<svg>` its block opened with an end tag after it, and a line with no `|` that a carriage return alone parts straight
  under a table, which the reader read otherwise than GitHub. The reader refuses each now.
- **Decision: no change.** Decision 1 covers the raw HTML, and a line straight under a table is the file's own, which
  no writer writes: `escapeCell` writes a carriage return as a space. Checked on 2026-11-13: `appendRow`, given six
  cells holding the shapes - `<div><svg><svg></svg><img src="x.png">`, `</svg >`, `<math></math>`, `<svg x=a/></svg>`,
  `<div><svg><img src="x.png"></div>` and a carriage return between two words - wrote each `<` with a backslash before
  it and no carriage return, and the table read back judged with both rows; seven files whose table the reader now
  refuses for one of these - an `<svg>` nested in one an HTML block left open (SV1, SV2, G1), a void element past an
  `<svg>` and a `</div>` (W4, V10), a line a carriage return alone parts under the last row (P2, S2) - were each refused
  by `appendRow` (`TABLE_HIDDEN`) and left as they were.

Trigger to revisit: as the amendments above.

## Amendment, 2026-11-15 - the re-review of 287c45e: the writers write its shapes escaped, and refuse in words of their own a header GitHub counts otherwise and one it shows with a character that shows as nothing

- **Context.** The re-review of the reader commit 287c45e (ADR-0203 and ADR-0239, amended 2026-11-15: the re-review of
  287c45e) found a header GitHub counts otherwise than the kit reads its names, an `<svg>` or a `<math>` an end tag of
  its name does not close on GitHub, a paragraph's or a heading's own `<svg>` past what ends its element, a footnote
  GitHub writes inside an `<svg>` the body leaves open, a line a carriage return alone parts keyed by its last part, a
  vertical tab in a run at a cell's edge, a later header GitHub makes no table of, and a header GitHub shows with a
  zero-width space, which the reader read otherwise than GitHub. The reader refuses each now.
- **Decision: no change to what the writers write.** Decision 1 covers the raw HTML, and a header, a footnote or a line
  straight under a table is the file's own, which no writer writes. Two refusals have words of their own: a table the
  reader reads under a header GitHub counts otherwise (`off`) says "is shown on GitHub with a header other than the one
  the kit reads" and names the line, as the split words, "is not read whole", are false there; and a table GitHub shows
  with the kit's names but for a format character in its header, where the kit reads none (`invisible`), says so and
  that a new table would stand beside it and number its own rows from the first id again, where a writer started one
  below it. Checked on 2026-11-15: `appendRow`, given six cells holding the shapes - `<div><svg><div></svg></div>`,
  `<math><mi><div></math>`, `x </p><svg> y`, and a no-break space, a vertical tab, or a vertical tab and a form feed
  at a cell's edge - wrote each `<` with a backslash before it and none of those characters, and the table read back
  judged with both rows; fifteen files whose table the reader now refuses for one of these (WB8R, WB8E, WB8T, CH3,
  HV1, K12, LP1, LP5, PD1, PE1, K9, CW1, CRP, K3, K11) were each refused by `appendRow` (`TABLE_HIDDEN`) and left as
  they were.

Trigger to revisit: as the amendments above.

## Amendment, 2026-11-27 - batch 6 of the reader gate and the re-review of c641676: the writers write its shapes escaped, and refuse a file whose table the reader refuses for one

- **Context.** Batch 6 of the reader gate and the peer's re-review of c641676 (ADR-0203 and ADR-0239, amended
  2026-11-27) found a closed block below the table read that holds text, a paragraph's own element inside its own
  `<svg>`, end tags that end a paragraph's element or do not, the gfm rendering's stack past an integration point, an
  `<svg>` its parent's end tag closes, two readings of a block that stack apart, a header led by a format character,
  and a control character in an ID, which the reader read otherwise than GitHub. The reader refuses each now, or judges
  it where GitHub shows it.
- **Decision: no change to what the writers write.** Decision 1 covers the raw HTML: a cell the kit writes carries
  each `<` escaped, so none of these shapes is one a writer makes; a block below the table, a header and a paragraph
  are the file's own. A control character in a cell is the caller's text: the reader refuses a row only where one
  is in its ID or its Status. `appendRow` refuses (`TABLE_HIDDEN`) a file whose table the
  reader now refuses, through `writeCheck`, and leaves it as it was (corpus.test.mjs: H1, and the blocks of batch 6),
  in the words of the reader's refusal: a closed block below the table in words of its own ("the text below the table
  at line N that the checks read is not shown as Markdown on GitHub").

## Amendment, 2026-12-24 - a cell of the timeline that would hold a link is a code span

A failed fetch's error quotes the page's title. A title that held the Markdown of an image put one into TIMELINE.md, which
each preview of the file fetched, and a link in a title read as the kit's own (Fable's review, 2026-12-24, F-97).
`escapeRawHtml`, which the first amendment put on the timeline's detail, covers the `<` alone.

A cell of the timeline that holds a `[`, a `<` or a backtick is written with `codeSpan`, and the detail of a failed fetch
always is. So is the error of a failed search in the map. Any other cell is written as before. A bug fix; no format changes.
The repository's own TIMELINE.md, which CI regenerates and compares, changes in its four lines of failed fetches.

Rejected: a backslash before each `[`. A reader of the file itself would see them in every such title, and the error is
the vendor's words, which a code span shows as they are.
