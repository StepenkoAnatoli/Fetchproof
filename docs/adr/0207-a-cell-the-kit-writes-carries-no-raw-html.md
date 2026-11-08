# ADR-0207 — A cell the kit writes carries no raw HTML: each `<` is escaped, but a URL's

- **Date:** 2026-11-08 (amended the same day, below)
- **Status:** accepted
- **Area:** `fetchproof/lib/corpus.mjs` (`escapeRawHtml`; `escapedCells` behind `appendRow` and
  `upsertRow`), `fetchproof/lib/artifact-state.mjs` (`findingsReviewState`),
  `fetchproof/lib/evidence-context.mjs` (the extractor's suggestion); by the amendment,
  `unglued`, `escapeUrl`, `escapeLine` and `codeSpan` in `corpus.mjs`, and `collect.mjs`,
  `scaffold.mjs`, `decompose.mjs`, `brief.mjs`, `timeline.mjs`, `bin/new-project.mjs` and
  `template/research/MAP.md`
- **Prompted by:** the fresh-eyes review of #441 and #442 (2026-11-08), M-H1, high, a regression of
  #441: the kit's own collector wrote a page's text into a cell that put the cell's own table in
  doubt, and every later write to that table was refused. Amended for the fresh-eyes re-review of
  ab08129 (2026-11-08), F1 to F5, which found the class still open.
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
  can uncover another it ran over; a link that ends anywhere else stays a link, and a cell written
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
  still stands, and is still replaced. Decision 2's reason against a backslash stands: `urlKey`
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
    holds their hash.
  - **The timeline's detail**, a URL as asked for or a vendor's error, is written with no raw HTML,
    as a cell is; an error holding `<?x > <!-- ?>` had hidden the rest of the timeline.
  - **Copied, not written:** the brief's verified table and known unknowns, the gate's warnings
    the brief and the audit print, and the audit's tables and title copy a cell, the reviewer's
    note or the map's Topic as written, so they carry the writers' escape and nothing is escaped
    twice.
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
ADR-0203, are not changed here). A topic holding a `<` shows its backslash where it is read back
outside Markdown: the audit's manifest, the package manifest's `topic` and `new-project`'s
"already a project about" line. A topic that opens as a heading, a quote or a list item is written
so in the map's Topic section, as before; no table is hidden by it. A `<select>` a reviewer wrote
by hand into a cell, which the cell's end closes, is copied as it stands where a gate warning
quotes that cell, into the brief's list of warnings, where nothing closes it.

Trigger to revisit: GitHub's autolink extension ends a bare link otherwise, or a page shows the
reader's `urlMatch` and `wwwMatch` and GitHub parting - read the link as GitHub does there, and
`unglued` follows; a URL cell is seen to put its table in doubt with a character other than `<` -
write that one as the URL parser writes it, in `escapeUrl`; a writer of corpus Markdown is added -
write what it takes from outside through `escapeRawHtml`, `escapeLine`, `escapeUrl` or `codeSpan`;
an older kit is seen deriving approval over a corpus this version collected - record the kit's
version in the package and refuse the mix, under an ADR that lifts the freeze for it.
