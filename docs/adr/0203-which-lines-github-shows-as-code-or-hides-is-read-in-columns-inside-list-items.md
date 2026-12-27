# ADR-0203 — Which lines GitHub shows as code or hides is read in columns, inside list items

- **Date:** 2026-11-06 (amended 2026-11-07 to 2026-11-15, and on 2026-11-27 and 2026-12-24)
- **Status:** accepted
- **Area:** `fetchproof/lib/corpus.mjs` (`hiddenLines`, `footnoteRefs`, `feedHtml`, `parseTable`,
  `notATable`, `tableHidden`; by the amendment of 2026-11-10, `doubtWords`; by the ones after it, `cellTag`, `readTable`'s later
  table and end of the file, `writeCheck` and `tableHiddenError`; by the line-count one, `onGitHub` and `GITHUB_LINE`; by
  batch 3 of the reader gate, `endHtml` and `closesForeign`; by batch 4, `foreignEnd` and `readTable`'s rows; by batch 5,
  `keptSpace` and `crHeaderAt`; by the re-review of 4b51608, `foreignMore`, `foreignLess`, `foreignLead`, `foreignMax`,
  `foreignRecord`, `tagStep`, `selfCloses`, `plainBreaker` and `trimmedAway`; by the re-review of 287c45e, `innerStart`,
  `innerEnd`, `innerPush`, `innerPop`, `stuckAt`, `foreignIn`, `markdownOnly`, `htmlEncoded`, `edgeSpace` and `TRIMS`)
- **Prompted by:** the fresh-eyes review of PR #441 (2026-11-06), findings 3 and 4, the
  re-review of its fix (2026-11-06), findings 1-5, the re-review of 9b9afaa (2026-11-07),
  findings F-A to F-E and N1, the re-review of 88fe19a (2026-11-07), findings F2-F6, the
  re-review of 116a2a3 (2026-11-07), findings 1 and 3-5, the re-review of dde656a
  (2026-11-07), findings F-1 to F-4, the re-review of 50b18d1 (2026-11-08), findings G-1
  to G-6, ADR-0206 (2026-11-08), the fresh-eyes review of #441 and #442 (2026-11-08), I-F1
  and I-F2, and the re-reviews of 934a194 (2026-11-08), C37-F1 to C37-F3, of 09fba94
  (2026-11-09), C37b-F1 to C37b-F6, of 04f91ef (2026-11-09), C37c-F1 to C37c-F3, of a638fba
  (2026-11-09), C36e-F1 to C36e-F3, of 4de067e (2026-11-09), C37d-F1 to C37d-F6, of
  ef0eb1c (2026-11-09), C36f-F2, of c8ff62d (2026-11-10), C37e-F1 to C37e-F3, and of b228080
  (2026-11-10), C37f-F1 to C37f-F4 and C37f-F6 to C37f-F8, the reader gate's first and second
  batches of random pages (2026-11-09 and 2026-11-10; ADR-0239), the reader residuals left
  after #441's reviews (2026-11-10), the gate's third batch (2026-11-10), the fresh-eyes review of 80f74ad
  (2026-11-10), F1 to F6, the gate's fourth batch (2026-11-10, with renders of 2026-11-13), its fifth (2026-11-13),
  the re-review of 2a94f04 and 4b51608 (2026-11-13), C60-F1 to C60-F7, and the re-review of 287c45e (2026-11-14),
  C68-F1 to C68-F10
- **Extends:** the F01 fix of the same branch (independent audit 2026-11-04, F01: a table in a
  code block or an HTML comment is not the table), which had no ADR
- **Freeze (ADR-0117):** a bug fix. F01's rule is that a table GitHub shows as code or hides is
  not the table; as written it hid tables GitHub shows and still read some GitHub hides. No new
  check, flag, error code or format.

## Context

F01 made the header search skip what the stray-row scan already skipped: the lines of a fence or
an HTML comment, both decided by one `blockContext`, fed each line trimmed. The review of #441
found two defects in that reading.

- **Trimmed, an indented line opened what it cannot open.** Four spaces and ```` ``` ```` or
  `<!--` is indented code on GitHub, which opens nothing; trimmed, it opened a fence or a comment
  that ran to the end of the file. An example of how a fence is written, indented above the
  table, hid every table below it: a correct contract was read as having no unknowns (twelve
  failures on a real project of this repository), a correct `EVIDENCE.md` as holding no table,
  with the remedy "restore the file", which changes nothing. With the example's `-->` indented
  below the live table, the visible OPEN table was passed over for an archived CLOSED copy
  further down, and the gate passed.
- **Five shapes of an archived CLOSED copy were still read** (on `main` as well): an opener after
  a list marker (`- <!--`, `` 1. ``` ``), whose indented closer, trimmed, then opened a fence; a
  line indented four inside a fence, which is its content and was taken as its closer; and a
  comment reopened by a `<!--` after the `-->` on the same line, which cmark ends with that line
  and GitHub's sanitizer keeps open to the next raw `-->`.
- **The re-review of the fix found five more** (2026-11-06). A byte-order mark - Windows
  PowerShell 5's `-Encoding utf8` writes one - led the first line, so a fence or a comment opened
  there was not seen. An item opened on an empty line was held open across a blank line, and a
  run of `=` or `-` below a paragraph was read as the paragraph's next line; GitHub ends the item
  and the paragraph there, so a copy indented four below them, shown as code, was read as the
  contract. A lazy continuation line - a paragraph's next line, indented less than its item's
  content - ended the item, so a table indented in the item, which GitHub shows, was read as code
  and a correct contract as having no unknowns. And each list marker on a line asked the rest of
  the line whether it was a thematic break: a line of 40,000 markers took 18-23 s, and a
  package's files reach the reader through the validator.
- **The re-review of 9b9afaa found six more** (2026-11-07), in the reading that fix kept: block
  rules of its own beside CommonMark's, with a "safe way" for the shapes it did not model.
  - F-A: the safe way failed open. Where it ended an item GitHub keeps - one whose paragraph is
    led by an autolink, inline code or an inline tag, or holds a lazy line of those, or a
    delimiter row of another width - a comment or a fence opened right below, at the item's
    column (indented 4 or 5), was read as the paragraph's text. An archived CLOSED copy in it
    passed preflight over the live OPEN table, and `appendRow` wrote into it.
  - F-B: a header and delimiter row written as lazy lines below an item's paragraph were read as a
    table, where GitHub reads more of the paragraph; and rows at column 0 below a table indented
    in an item were read as its rows, where GitHub shows them after the item, as text.
  - F-C: a footnote definition held nothing, so a comment or a fence at column 4 below `[^x]:`
    was read as text; and a definition nothing refers to, which GitHub leaves out with all it
    holds, was read.
  - F-D: a carriage return alone, which ends a line on GitHub, was part of the line, so a fence
    opener followed by one (CR CR LF) was not seen, and the copy in the fence was read.
  - F-E: `isSeparator`'s pattern backtracked over a long line, and the stray-row scan walked back
    over the rows below a named line for each of them: time in the square of either's size.
  - N1: a comment opened in an item and cut off where the item ends - its `-->` at column 0 -
    was taken as closed. GitHub ends the block there but leaves the `<!--` open in its page, and
    the browser hides what follows: the table below it was read.
- **The re-review of 88fe19a found five more in the reading** (2026-11-07; its F1 is the
  writer's, ADR-0204):
  - F2: GitHub shows footnote definitions below the body, in the order of their first reference,
    wherever they stand; the reader took a table in a referenced definition above the body's
    table, and an archived CLOSED copy there passed preflight over the live OPEN table.
  - F3: a comment reopened by a `<!--` after the `-->` that ended its block was closed at any
    `-->`, where GitHub writes one in a paragraph or in code as `--&gt;` and the browser's comment
    stays open: the archived copy below such a line was read. A header in a block the file never
    closes was not named.
  - F4: nested footnote definitions nothing refers to were each marked over all their lines:
    7,200 nested over 200,000 lines took 3.9 s.
  - F5: a header taken in lazily keeps its leading space, which GitHub reads as an empty first
    cell. It was named for its cell counts, with a remedy - one more delimiter cell - that makes a
    table of shifted columns.
  - F6: a header and delimiter row lazy below a footnote definition's paragraph were named in a
    list item's words.
  - Found while fixing them: a label defined twice - GitHub keeps the definition that ends first
    and drops the other, with all it holds; of two nested, the inner one ends first - was read in
    both.
- **The re-review of 116a2a3 found four more in the reading** (2026-11-07; its finding 2 is the
  writer's, ADR-0204):
  - 1: a comment's reach was read in file order, where GitHub shows the footnotes below the body.
    A comment the body leaves open hides them too, but a table in a referenced definition was
    still read: an archived CLOSED copy there passed preflight where GitHub shows no table. And a
    comment reopened in a footnote definition hid the body below it, which GitHub shows: the live
    OPEN table was passed over for the copy, and a contract with no copy was named hidden.
  - 3: a `[^label]` in a code span or an inline comment, which GitHub reads as no reference, kept
    a definition GitHub leaves out, and the table it holds was read.
  - 4: a line of nested referenced definitions was ordered with the outermost. GitHub moves each
    out to its own place, so the table it shows second was read.
  - 5: a file that ends inside an HTML block of type 1 or 3 to 5 - `<pre>`, `<script>`, `<?`,
    `<![CDATA[` - takes in what is written at its end, which `open` did not say.
  - Found while fixing them, each checked on GitHub's renderer: a comment the body reopened stays
    open past a `-->` in a footnote definition, which GitHub shows below the body; and a comment
    cut off inside a footnote definition hides the rest of that definition and the definitions
    GitHub shows after it - a table in either was read - but not one it shows before it.
- **The re-review of dde656a found four more in the reading** (2026-11-07; its F-5 and F-6 are
  the writer's, ADR-0204), each where a rule of the reader's own stood in for GitHub's inline
  parse or for the browser:
  - F-1: a table GitHub shows that the header search passes over - its header without outer
    pipes, in a block quote, on a list marker's or a footnote label's line, or its lines ended by
    a carriage return
    alone - was named only when no table was read. With an archived copy of the header further
    down, the copy was read as the contract, and preflight passed while the table GitHub shows
    first held an OPEN unknown.
  - F-2: three rules dropped references GitHub reads - `<!` and any letter taken for a
    declaration, which needs uppercase letters and a space after them; a label given up at a
    backtick or a `<` where no code span or tag starts; and a reference followed by `(` with no
    link after it - so a definition GitHub shows was left out, and the next one's archived copy
    read in its place: preflight passed on a CLOSED copy.
  - F-3: two references GitHub does not read were counted: one in a row's cell past the header's
    count, which GitHub drops unparsed, and `[^label]` followed by `[ref]` where a link reference
    definition defines `ref`, which GitHub reads as a link.
  - F-4: one comment state served the body and every footnote definition, so a definition's own
    reopened comment was dropped while the body's was open, and the archived copy it hides read.
  - Found while fixing them, each checked on GitHub's renderer: a bare URL or a `www.` link written
    straight before a `[^label]` takes it in, outside brackets only; `![^label]` opens no image; a
    label is the text GitHub merges into one - escapes and entities decoded, up to a code span,
    inline HTML or a line break - and is case-folded, as a definition's label is, not lowercased;
    a comment or a tag left open in an HTML block of any type, not only a comment's, hides what
    follows; a footnote definition the body's open comment reaches in the file is shown when the
    body closes the comment further down; and a label holding an entity name the kit does not know
    cannot be judged.
- **Found while fixing those, in the fix's own first reading** (2026-11-08), each rendered by
  GitHub. GitHub's page is one HTML stream, and what it writes between two HTML blocks - a
  paragraph's raw inline HTML, the markup of every block - can end a tag or a comment the first
  one left open, where the kit, reading only the blocks, keeps it open:
  - shapes this ADR had named as read more strictly than GitHub - a reopened comment closed only by
    an HTML block's `-->`, a comment the body leaves open hiding every footnote, a footnote's comment
    hiding past a `-->` - were not stricter wherever a later table is read. GitHub showed the OPEN
    table the kit hid, above the CLOSED copy the checks read, and preflight passed;
  - a tag left open hid every table to its close, where the browser ends it at the first `>` or
    quote mark GitHub writes, and showed the OPEN table above the copy read;
  - an HTML block after such a tag or comment was read in the state the kit kept, where the browser
    may read it from text: a `<!--` or an open value in it hid, on GitHub, the table the kit read,
    in the body, in a footnote below a body that did so, and in the footnote after one that did;
  - a table without outer pipes that a tag hides was never weighed, as the doubt was looked for
    only at the headers the header search takes: GitHub showed it first, and the copy below passed.

## Decision

1. **One pass over the raw lines, `hiddenLines(lines)`,** returns, line by line: `at`, the block
   that hides a line - `{ kind: 'fence' | 'indented' | 'comment' | 'html' (with its `type`) |
   'tag' | 'footnote', line }`, naming the line that opened it, for a reopened comment the line of
   the `-->` it was reopened after (`reopened`), and for a comment or a tag a footnote definition
   leaves open that definition's line (`footnote`); `open`, a fence or an HTML block of type 1 or
   3 to 5 the body ends inside, a comment or a tag it leaves open, or a comment cut off in the body
   where the block holding it ends (`runaway`); `heads`, whether GitHub makes a table of a header
   there, or why not; `rowOf`, the table a line is a row of; `segs`, how many lines GitHub reads in
   it; `endWhy`, why a table ended there; `note`, the innermost footnote definition GitHub shows
   that holds a line, with its place in the footnotes' order; `tables`, every table GitHub makes,
   with its header as GitHub read it; `uncertain`, the first reference whose label the kit
   cannot decode (decision 7); and `doubtOf`, whether GitHub may show a line the kit hides, or hide
   one it shows - a tag with the block GitHub wrote first after it (`first`), a comment with the
   `-->` that may close it (`closer`), a line past an HTML block the browser may read otherwise,
   or past inline HTML or a `<select>` that may leave it in a comment, a quoted value or a select
   (`unsure`; decision 8); and `endUnsure`, the first of those that leaves the body's end in
   doubt. The header search, the stray-row scan, the search for the heading
   above a table and the writer (ADR-0204) all ask it.
2. **cmark-gfm's block parser, line by line** - the parser GitHub renders with; `blocks.c` and
   `table.c` read on 2026-11-07:
   - a line ends at LF, CR LF or a carriage return alone; a NUL reads as U+FFFD; a byte-order mark
     is skipped on the first line only; a tab advances to the next multiple of 4 columns;
   - containers - block quotes, list items, footnote definitions, each measured from its parent's
     offset - hold the lines that continue them: a quote, a line with `>` indented 0-3; an item, a
     line indented past its parent's to its content, or a blank line once it holds a block; a
     footnote definition, a line indented 4, or an empty one. A line that continues none and is
     no lazy line closes them, with all they hold;
   - openers, in cmark's order: `>`, an ATX heading, a fence (a backtick fence's info string holds
     no backtick), an HTML block of the seven types (the seventh not over a paragraph), a setext
     underline, a thematic break, a footnote definition `[^label]:` (its content 4 past its
     parent's), a list item (indented 0-3; over a paragraph only non-empty and, ordered, from 1;
     at most 100 opened on a line), indented code (not over a paragraph), a table's header over a
     paragraph's last line, and a table's rows;
   - leaves: a paragraph runs to a blank line; a fence to a run of its own character at least as
     long, indented 0-3, with nothing after it; indented code over lines indented 4 and blank
     lines; an HTML block of types 1-5 to its end condition, checked on its first line too, and
     of types 6 and 7 to a blank line; a heading and a thematic break end with their line;
   - a lazy line - one that continues no container, opens no block and is not blank, below an
     open paragraph - is more of the paragraph. A table takes no lazy line;
   - a table is a paragraph's last line over a delimiter row with as many cells - cells of `-`
     with an optional `:` at either end, between pipes or with none (`:--`); after one failed
     attempt that paragraph makes none. Its rows are the lines below it that are not blank and
     start no block, to a cap on its cells;
   - GitHub writes an HTML block out as it stands and the browser reads what it writes, so the
     raw lines of every HTML block, of any type, are read as the browser's tokenizer reads them
     (`feedHtml`): a comment from `<!--` to `-->` or `--!>` (`<!-->` and `<!--->` close at once);
     a bogus comment from `<!`, `<?`, or `</` followed by neither a letter nor `>`, to the first
     `>`; a tag, its attributes and their quoted values, to its `>`; and the nine tags GitHub's
     tagfilter writes out as text (`<script`, `<style` and `<textarea` among them, before a space,
     a tab, a line end, `>` or `/>`) as text, and one it writes as it stands as the raw text it
     opens (amended below, I-F2). A comment or a tag a block ends inside - a `<!--` after the
     `-->` that ended a comment's block,
     a `<div title="` - stays open in the page and hides what follows, to where the raw lines of a
     later HTML block close it, unless GitHub may close it earlier (decision 8). A `-->` in text
     or in code is written escaped (F3); the inline HTML of a paragraph, a heading or a cell - a
     tag, a comment, a processing instruction, a declaration or CDATA, whole to cmark-gfm - is
     written as it stands, and the browser may end it earlier and be left in a comment or a quoted
     value, which decision 8 weighs (G-1). A comment
     cut off where its container ends (N1) hides the rest of the file. A file that ends inside an
     HTML block of type 3 to 5 takes in what is written at its end but hides no footnote: the
     browser's bogus comment ends at the first `>` of the footnotes section GitHub writes below;
   - this is read in the order GitHub shows the page: the body, then the footnote definitions,
     each with a tokenizer of its own, as GitHub writes each in a place of its own (F-4). A comment
     or a tag the body leaves open hides every definition too, and a `-->` in a definition, shown
     below the body, closes it for none of the body, and leaves the definitions shown after it in
     doubt (decision 8); a definition the comment reaches in the file is shown when the body closes
     the comment further down. One a definition leaves open - cut off or never closed - hides the
     rest of that definition and the definitions shown after it, and nothing of the body (finding 1);
   - a footnote definition nothing refers to is left out, with all it holds. A reference is a
     `[^label]` that cmark-gfm's inline parse (`inlines.c`, read on 2026-11-07) makes one of, in a
     paragraph, a heading or a table row's cells up to the header's count (F-3), the link reference
     definitions of the whole file known first - taken out of the paragraphs they lead, as
     cmark-gfm takes them: not in a code span, an autolink - `<...>`, or outside brackets a bare URL
     or a `www.` link written straight before it - or inline HTML (a tag, a comment, a processing
     instruction, a declaration of `<!`, uppercase letters and a space, CDATA); not escaped; and
     not part of a link - followed by an inline link `(...)`, a `(` its destination leaves open
     kept in it as cmark-gfm keeps one (G-4), or by a `[ref]` a definition defines, or holding a
     link, which deactivates the brackets around it until a bracket not an image's opens after it
     (cmark-gfm's `no_link_openers`; F-2, F-3, G-2). A `!` before it opens no image. Its label is the text GitHub merges into one - escapes and entities decoded, up to
     a code span, inline HTML or a line break - matched to a definition's after both are
     case-folded and their spaces collapsed, as cmark-gfm matches them, by
     GitHub's own fold tables, of Unicode 9 or 10: the cased blocks they cover are folded, and any
     other character is kept as written (G-3). A label's definition that
     ends after another of it is left out too: the second, or the one holding a nested one
     (cmark-gfm's `process_footnotes` keeps the first to end). The others are shown below the
     body, in the order of their first reference (F2), a nested one moved out to its own place in
     that order, and a line is the innermost definition's that holds it (finding 4).
3. **A table in indented code is not the table.** GitHub shows it as code. It was read before F01
   and after it, and below an item a blank line ended or a heading's underline until the
   re-review.
4. **A heading in a code block or a comment heads no section.** Taken as one, a `# example` in a
   fence above the table set the section the stray-row scan runs to.
5. **A header GitHub makes no table of is not the table, and is named with why.** The header the
   reader takes is the first with the table's columns that GitHub makes a table of, outside a
   block that hides it, in the order GitHub shows them: the body's first, else the first in the
   footnote definition GitHub shows first, a header counted in the innermost definition that
   holds it (F2, finding 4). A table with the header that GitHub shows before it, in that order,
   and that the header search passes over - its header without outer pipes, in a block quote, on
   a list marker's or a footnote label's line - is a `table-split` problem with the reason and the
   remedy, and one whose lines a carriage return alone ends cannot be judged wherever it stands
   (F-1); the writer refuses beside both (ADR-0204). With none, the first such header GitHub makes no
   table of is a `table-split` problem, with the reason and the remedy: its header and delimiter
   row are lazy lines below a list item's paragraph, a footnote definition's or a block quote's,
   each named in its own words (F6); its header alone is, and GitHub reads its leading space as
   an empty first cell (F5); its delimiter row is indented 4 past the header; GitHub does not read
   the delimiter row; an earlier delimiter row in the paragraph had another number of cells, or
   this one has; a carriage return alone stands in either line; or it stands straight below
   another table's rows, of which GitHub makes it one more. The writer refuses in the same words
   (`notATable`, ADR-0204). With no header but one a block the body never closes hides - a fence,
   an HTML block of type 1 or 3 to 5, a comment, a reopened comment, or a comment cut off where
   its block ends - that block is named: a header in the body before one in a footnote definition,
   which is named as one GitHub shows below the body; below a cut-off comment, the first header
   below the cut (F3). A header hidden by a comment a footnote definition leaves open is not
   named here, as the body ends inside no block; the writer names it (ADR-0204). The table's rows
   are the
   lines GitHub reads as its rows
   (`rowOf`); the line that ends them, when GitHub shows it apart from the table - at a column
   where the item or footnote holding the table ends, indented 4 past it, after a carriage return
   alone, or holding no cell - is named once, with why, and the rows run on below it are its
   consequence.
6. **Not followed, and named here.** Three shapes are read more strictly than GitHub shows them,
   so a project is blocked, or a row refused, that GitHub would show: a table inside a block
   quote, whose lines start with `>`, which the header search does not take (named before the
   table read, F-1, and refused by the writer beside it, ADR-0204); what follows a comment cut off
   where its block ends, hidden to the end of the file, where the browser shows text again after
   the next raw `-->`; and the rows below a line of prose straight below a table, which GitHub
   reads as one more row and which ends the table here (since the amendment of 2026-11-13 for batch 4 a line of plain
   text there is read as a row, and only one holding another character ends the table). The comments and tags GitHub may close
   earlier than the kit are no longer named here: no check can judge a table they leave in doubt,
   and it is refused (decision 8). The shapes of the inline parse once named here - a definition
   the body's reopened comment reaches, a `[^label]` followed by `(`, one in a link's destination,
   a bare URL or a link reference definition - are read as GitHub reads them (decision 2). Two
   are not modelled: the rows of an HTML block of type 1, skipped by the stray-row scan though the
   browser shows a `<pre>`'s; and a second table with the header after the one read, also shown
   (ADR-0204).
7. **A label holding an entity name the kit does not know cannot be judged.** The kit decodes
   eleven names - `amp`, `lt`, `gt` and `quot`, each in capitals too, `apos`, `nbsp` and `Hat` - and every
   numeric reference; GitHub decodes the 2,125 of HTML5. Such a label may name a definition GitHub shows, or none, and so move the
   footnotes it shows and their order. Where the table is looked for among the footnotes, the
   first such reference is a `table-split` problem with the remedy - write the character itself
   or a numeric reference - and the writer refuses it before any other refusal (`uncertain`,
   ADR-0204).
8. **A table no check can tell GitHub shows or hides is refused.** The kit reads the raw lines
   of HTML blocks in the pass, and the inline HTML GitHub writes as it stands after it; what GitHub
   writes between them may end, in the browser, a tag or a comment one left open earlier than the
   kit does. So the reading weighs it:
   - a tag left open hides surely only the table GitHub writes first after its block (`first`):
     the browser ends a tag at the first `>` or quote mark GitHub writes raw, and any block written
     before the table may hold one;
   - a comment left open hides a line surely until a `-->` that may close it on GitHub comes
     before the line: in a paragraph, past a `<`, where it may be inline HTML GitHub writes as it
     stands (`closer`); or, for a line in a footnote, a `-->` in a footnote GitHub shows before
     it, in its order (`sooner`);
   - an HTML block that starts where GitHub may already have closed what an earlier one left open
     is read from text as well (`alt`). Where the two readings leave the browser apart at its end,
     no line its owner reads after it can be judged, nor any footnote GitHub shows after that
     owner: the body's doubt reaches every footnote, a footnote's those shown after it (`unsure`);
   - the inline HTML of a paragraph, a heading or a cell - not in a code span, an autolink, an
     image's alt text, which GitHub writes escaped, or a footnote reference's brackets, which it
     drops (`footnoteRefs`' `spans`) - is read from text with a tokenizer of its own, each line
     with its line end, which the browser reads as white space: one ends a tag's name or an
     unquoted value, and the tagfilter writes a filtered tag out as text before one at the span's
     first `<`, the only one it weighs (amended below, I-F1). The browser may end what cmark-gfm
     takes whole earlier - a processing instruction or CDATA at a `>` in it, a comment at `--!>` -
     and be left in a comment or a quoted value, or in the raw text of a filtered name GitHub
     writes as it stands (amended below); and a `<select>` left
     open where its block ends, an HTML block's too, drops the tables GitHub writes after it until
     `</select>`, another `<select>`, an `<input>` or a `<keygen>`, or the end of the cell it is
     in. Either leaves its owner `unsure` from that line on, with the table that cell is in (G-1,
     G-5; the line ends, the re-review of 50c0afd, A);
   - every table GitHub makes with the header is weighed so, whether the header search takes it
     or passes it over (`doubtOf`). The first in GitHub's order that is in doubt - before the table
     read, that table itself, or anywhere when none is read - is a `table-split` problem naming
     the tag or the comment, with the remedy: close it inside its block, or write inline HTML in
     a code span or escape its `<`. The writer refuses (`doubt`, ADR-0204), and with no table
     read refuses the end of the file past what leaves the body in doubt (`endUnsure`).

   Where it is not exact, the reading errs to a refusal, in each shape rendered on GitHub: an
   HTML block counts as a block written; a
   paragraph of link reference definitions alone, which GitHub writes as nothing, counts as one; a
   container's end counts as one, though the end tag GitHub writes there ends any tag but one in a
   quoted value, and to the writer a tag the body leaves open at the end of the file hides what it
   would add below, even past the list item or block quote that holds the tag; a `<` once seen in
   a comment's hidden paragraphs counts for the rest of them; any `-->` in a footnote counts as one
   that may close; and the doubt lasts to its owner's end and over the footnotes shown after it,
   though a later block may bring the two readings together. So a table GitHub surely hides or
   surely shows may be refused - one below `<div title="x` and a paragraph, which no written block
   ends, is one, and a row the writer would add below a `<?php`, a `<!DOCTYPE` or a CDATA section
   left open at the end of a list item or a block quote, which GitHub shows (2026-11-08), another;
   so are a table below inline HTML that leaves a comment open, which a later HTML block's `-->`
   closes, below a `<select>` a later block or line closes, and below a `<select>` in a cell of a
   raw `<table>`, all of which GitHub shows (G-1, G-5), and the raw text the amendment below
   names.

## Rejected alternatives

- **The review's smallest fix: the raw line, and a line indented 4 or more after a blank line
  opens nothing, outside list items.** Without the items' content columns, a fence written inside
  a list item - its lines indented 2 or 3, its content more - is either not seen, and the
  archived copy in it that trimmed lines did hide (the review's case 01) is read again, or every
  4-column line in an item is taken as code. The columns make both right, and the same machinery
  closes finding 4's list-marker shapes.
- **Keep trimming, and strip list markers before looking for an opener** (the review's 4a).
  It mends `- <!--` and `` 1. ``` `` and nothing else: an indented example still opens a fence,
  which is finding 3.
- **A Markdown parser as a dependency** (markdown-it, micromark, cmark-gfm's bindings). The kit is
  plain Node with no dependencies and no `package.json` (`fetchproof/README.md`), so the reading
  ports the block rules of the parser GitHub runs instead. And no parser models what GitHub's
  sanitizer and the browser do with a comment left open, so that rule would stay ours.
- **Hide every line indented 4 or more.** A line indented four in an open paragraph, or in a list
  item whose content starts at column 4, is shown as text on GitHub, not as code.
- **Narrow F01's words and list the shapes as residuals** (the review's alternative to 4). It
  leaves the false PASS of an indented comment example, which F01 introduced, and correct
  projects blocked.
- **End a list item at any line indented less than its content** (this ADR's first version).
  GitHub continues the item's paragraph with such a line when it starts no block, so a table
  indented in the item, which GitHub shows, was read as code (the re-review's finding 4).
- **Take a line holding a `|` as a table's, never lazy** (the first version of the lazy rule).
  GitHub continues a paragraph with `a | b` when no delimiter row follows it, and makes a table of
  a paragraph line with a delimiter row below it that holds no pipe (`:--`): keyed on the pipe,
  the reader hid text GitHub shows, and read lazily past a table at which GitHub ends the item.
  The delimiter row decides, as in GFM.
- **Keep the safe way, and take it for more shapes** (the 9b9afaa re-review's second option).
  An item ended where GitHub keeps it lets a comment or a fence at its column be read as text,
  so the safe way read tables GitHub hides (F-A); it still read tables GitHub makes none of
  (F-B), and blocked tables GitHub shows. Read by cmark-gfm's own rules, no shape is left to take
  a way about.
- **Strip one carriage return from the end of each line.** A carriage return alone inside a line
  still ends a line on GitHub, so a fence or a row after it would still be read as more of the
  line before it.
- **Hide a cut-off comment only to its next raw `-->`, as the browser does.** Which `-->` reaches
  GitHub's page raw depends on its inline parsing - one in a paragraph is escaped, one in an HTML
  block or inline HTML is not - which this reading does not model. Hidden to the end of the
  file, a table the browser may show is refused, and none it hides is read.
- **Close a reopened comment at any `-->`, as before; or at an inline comment in a paragraph too,
  as the browser does.** The first read the archived copy below a `-->` GitHub escapes (F3). The
  second needs the inline parse - code spans, backslash escapes, which comments are valid inline
  HTML - that this reading does not do. Closed only by an HTML block's `-->`, a table the browser
  shows may be refused, and none it hides is read.
- **Hide every footnote definition once a comment is left open anywhere** (the simpler fix the
  re-review of 116a2a3 offered for finding 1). A comment a definition leaves open hides only what
  GitHub shows after it, and nothing of the body; hidden as well, the body's table and a
  definition GitHub shows before it, whole on its renderer, would block a contract GitHub shows.
- **Name or refuse a table in doubt only where no table is read.** The table GitHub shows above
  the one the checks read is the false PASS itself: the CLOSED copy below passed.
- **Document the doubtful shapes as residuals,** as decision 6 first did. Rendered by GitHub, each
  showed a table the kit hid above the one read, or hid the one read: a false PASS is not a
  residual.
- **Model GitHub's markup exactly.** Which `-->`, `>` or quote mark reaches the page raw depends on
  the whole inline parse and on the sanitizer: modelled exactly, it is the renderer itself.
- **Take any `-->` in a footnote, in the file's order, as one that may close a comment a footnote
  left open.** A footnote GitHub shows after the table is no closer before it: so read, a table
  GitHub surely hides - in a footnote shown between two nested ones - was named as one no check
  can judge.
- **Take any `-->` in a hidden paragraph as one that may close a comment.** GitHub writes one with
  no `<` before it as `--&gt;`, text, and the comment stays open: a correct project hiding an
  archived copy below such a line would be blocked.
- **Count every HTML block after a tag or a comment GitHub may have closed as leaving what follows
  in doubt, without reading it a second time.** It refuses the commonest block there, a closed
  `<div>` ... `</div>`, which the browser reads the same either way.
- **Ship HTML5's 2,125 entity names** (cmark-gfm's `entities.inc`). A table kept by hand beside the
  reading, for a label no contract needs; refused instead, with a remedy of one edit.
- **Read an unknown entity as its text, or as matching any definition.** As text, a definition
  GitHub shows may be left out and the next one's copy read; as a wildcard, one GitHub leaves out
  may be read.

## Consequences

- The header search, the stray scan, the section heading and the writer are judged by one
  reading, so a table is hidden or shown wherever it stands by the same rule.
- The residuals of decision 6 remain, each named with the way it errs.
- A table no check can judge is refused (decisions 7 and 8), so a correct project may be blocked
  until the tag or the comment is closed inside its block, or the label is written plainly; the
  reason names the block or the label, and the remedy is one edit.
- Each rule the re-reviews raised was checked on GitHub's own renderer (`gh api markdown`): 22
  synthetic cases on 2026-11-06 - an empty item before a blank line, `===` and `--` under a
  paragraph, lazy lines of text, of `===`, of `:--`, of `>`, `#` and `[^x]:`, delimiter rows with
  pipes and without, a byte-order mark before a comment - and 55 on 2026-11-07: lazy lines led by
  an autolink, inline code or a tag; the HTML block types, their tags and their ends; footnote
  definitions, referenced and not, and what they hold; a carriage return alone; comments and
  other HTML blocks cut off by their item; the lines that end a table. For the re-review of
  116a2a3, the same day: comments left open, cut off and reopened in the body and in footnote
  definitions shown before and after one another; `[^label]` in code spans, comments, tags,
  processing instructions, autolinks, links, bare URLs, link reference definitions, headings and
  table cells, escaped or not, and followed by `(`; nested definitions both referred to; and the
  shapes of a table the header search passes over. On 2026-11-08, for decision 8: eleven shapes of
  a tag or a comment left open with a table below it that GitHub may show, and six of an HTML
  block after one, in the body and in footnotes, and of a table without outer pipes that a tag
  hides. For the re-review of 50b18d1, the same day: inline HTML the browser ends early in
  paragraphs, headings, cells, list items, link text, image alt text and footnote definitions
  and their references; `<select>` there and in HTML blocks, and what closes it; brackets around
  a link; labels in and past the blocks GitHub's fold tables cover; and link destinations that
  leave a `(` open. For the re-review of 50c0afd, the same day: raw HTML over a line end - after
  a tag's name, an attribute's name, an unquoted value or a filtered tag's name, and a `>` in a
  value - in paragraphs, list items, block quotes, setext headings and footnote definitions.
  Where the reader departs from it, decision 6 names the departure.
- The reading is linear in the file. Each line is read once; a line left blank by its containers'
  prefixes finds the containers it ends by a binary search over two lists kept as they open, not
  by walking each; `isSeparator` reads a line in one pass; and the stray-row scan finds once where
  the rows run on below a named line end; a line of nested footnote definitions is marked once,
  in one sweep over the definitions as they nest, with the innermost (F4, finding 4); and a
  paragraph's references are found in one pass, a code span's closer by a pointer kept for each
  length of backtick run, a quote's and a `-->`'s next place remembered; an HTML block read from
  text as well (decision 8) is read once more, no more, and so is the inline HTML of a text, its
  lines counted as the read goes; and each owner's lines are marked once, from the first of its
  texts in doubt (the re-review of 50c0afd, B: each such text had marked them to the file's end,
  and 20,000 took 3 to 5 s). 40,000 markers on a line
  with 40,000 lazy lines below, 40,000 characters of a delimiter row's, 16,000 rows below a line
  that ended the table, a tag of 50,000 attributes, 7,200 nested footnote definitions over
  200,000 lines, a paragraph of 4,000 backtick runs or of 100,000 to 200,000 comments, tags
  or labels never closed, and 40,000 paragraphs or 20,000 footnote definitions whose raw HTML
  each leaves a comment open are each read within the tests' 2 s bound.
- `open`, `heads` and `tables` let the writer refuse a row that would be hidden, left in a table
  GitHub does not show, or written beside one it shows that the reader does not read (ADR-0204).

## Trigger to revisit

- A table GitHub shows is reported missing, or one it hides is read, in a shape decision 6 does
  not name: model that shape, or name it there.
- GitHub renders with another cmark-gfm release, or another parser, whose block or table rules
  differ. The sixth HTML type's tags (`source` among them, `search` not) and a fourth type opened
  only by `<!` and an uppercase letter are read as GitHub's cmark-gfm reads them on 2026-11-07,
  not as the newest CommonMark does.
- GitHub changes how it renders a comment left open.
- GitHub's fold tables move to a newer Unicode (G-3), or browsers change what a `<select>` keeps
  of the tags written inside it (G-5).

## Amendment, 2026-11-08 - a second table is named, and no line of an HTML block heads a section

ADR-0206 lifts the freeze for one refusal (F01's second-table residual) and settles two shapes recorded here.

- **Decision 6.** Of the two shapes named as not modelled, the second - a table with the header
  after the one read, also shown - is now named where it has exactly the read table's columns and
  a row GitHub reads: a `table-split` problem at its header's line that names the table read, and,
  where a tag or a comment hides it that GitHub may close earlier, one that cannot be judged, as
  decision 8 has it, unless a table before it is in doubt already. The writers refuse beside it
  (ADR-0204, `second`). Decision 1's `tables` carries each table's `rows` for it. The rows of an
  HTML block of type 1 remain the one shape not modelled.
- **Decision 4.** No line of an HTML block heads a section either (the stray-scan residual, a bug fix). The
  stray-row scan reads the lines of a block of type 6 or 7 for rows, as the browser shows their
  text, but took a `# ` line among them for a heading of the table's section, so an OPEN row below
  a `<div>` holding `# not a heading` was dropped with no problem named. GitHub writes the block
  out as it stands, and the browser shows that line as text (rendered 2026-11-08).

## Amendment, 2026-11-08 - a filtered tag is weighed where GitHub's tagfilter weighs it, and the raw text it opens is refused

The fresh-eyes review of #441 and #442 (2026-11-08) found two false passes in decision 2's and
decision 8's model of GitHub's tagfilter (I-F1, I-F2). cmark-gfm's `html.c`, `tagfilter.c` and
`cmark_ctype.c` were read on 2026-11-08. A bug fix under ADR-0117: no new check, flag, error code
or format; the refusal is decision 8's (`table-split`, and `TABLE_HIDDEN` from the writers).

- **Where the tagfilter weighs a `<`.** It writes out as text (`&lt;`) one of nine names -
  `title`, `textarea`, `style`, `xmp`, `iframe`, `noembed`, `noframes`, `script`, `plaintext` -
  followed by a space, a tab, a line end or `>`, or by `/>` (`is_tag` asks `cmark_isspace`,
  which holds no vertical tab and no form feed, and takes a `/` only before `>`). It weighs
  every `<` of an HTML block's lines, and a raw HTML span of a paragraph, a heading or a cell
  once, at its first `<`, writing the rest of the span as it stands. The reader weighed every
  `<` it met in both, and took a vertical tab and a form feed after the name. So a filtered name
  further into a span - after a processing instruction or CDATA the browser ends at its first
  `>`, after a comment it ends at `--!>`, or in a filtered tag's quoted value - was read as text,
  and so was `<title` before a form feed or a vertical tab anywhere, and `<title/x>` in an HTML
  block, where GitHub writes each as it stands. The line ends of the re-review of 50c0afd (A) made
  it worse: a filtered name at a line end further into a span read as text, and four shapes the
  reader had refused were read (I-F1). `FILTERED` now takes the tagfilter's characters, and a
  span's first `<` alone is weighed (`feedHtml`'s `filter`).
- **The raw text such a tag opens is refused.** The browser reads a start tag of the nine as one,
  and the raw text it opens - RCDATA for `title` and `textarea`, RAWTEXT for `style`, `xmp`,
  `iframe`, `noembed` and `noframes`, script data, PLAINTEXT - takes in what GitHub writes after
  it, tables too, up to an end tag of its name that GitHub writes as it stands; only a span past
  an early end, or a spelling the tagfilter misses such as `</style/x>`, holds one. GitHub then
  showed no table where the reader read one, or the live table alone where it read an archived
  CLOSED copy above it, and the writers wrote into a table GitHub hides. Now such a start tag,
  read in text, leaves its owner `unsure` from its line on, as a `<select>` left open does, with
  the table a cell is in, which the cell's end does not save; decision 8 refuses what follows,
  in the raw HTML's words (`why` 'raw'), or an HTML block's, whose remedy is `&lt;`.
- **The name is read as either of GitHub's renderings reads it.** The renders for this amendment
  were made in both of `gh api markdown`'s modes, gfm (the rounds before used it) and markdown
  (the API's default), and the two part on raw text. Gfm reads a tag's name as the browser does,
  to a space, a `/` or a `>`, and takes all nine for raw text. Markdown mode ends the name at any
  character but a letter, a digit, `.`, `_`, `:` and `-` - a vertical tab, a quote mark, `=` -
  and hid the tables gfm shows past `<title` and a vertical tab; it took no raw text from
  `textarea`, `iframe`, `noembed`, `noframes` or `xmp`, and a `title` in an HTML block, a list
  item, a block quote, a heading or a footnote hid nothing past its container, where gfm hid the
  rest. The API does not say which one renders a repository's file, and the file view's own
  markup is neither's: its tables carry gfm's wrapper, its headings markdown mode's anchors (the
  contents API's HTML of a README, read 2026-11-08). So a name opens raw text where either may
  read one: one of the nine with none of those name characters after it (`RAW_TEXT`).
- **Read more strictly than GitHub, and named here** (decision 8's "errs to a refusal"): raw text
  that ends inside its span or at a later block's end tag GitHub writes as it stands -
  `<?x > <title>a</title> ?>`, or `<style>` in a span and `</style/x>` in a block below - which
  no check follows; and a name one rendering takes for raw text and the other does not, where
  both show the table - `<textarea` before a vertical tab, which the reader refused before as a
  comment, and `<title` before one in an HTML block. Every body the tests read was rendered in
  both modes: no other is refused that both show, and none is judged that either hides. The real
  Markdown files of the rounds before and of this repository that hold one of the nine names
  after a `<`, 21 of them, read as they did.

Rejected alternatives:

- **The review's fix as written: the browser's reading of the name, alone.** In markdown mode,
  `<title` before a vertical tab hides the tables after it, which gfm shows: read as the browser
  reads the name, the review's V7, which the reader refused, would have been judged, and its V9
  left judged - two false passes in the API's default rendering.
- **Follow the raw text to its end tag.** Which end tag reaches the page as it stands depends on
  the inline parse - in a span past an early end, or a block's spelling the tagfilter misses - and
  the two renderings end a `title` apart: markdown mode at its container's end and not at
  `</title/x>` in a later block, gfm the other way; script data has escapes of its own. Followed,
  a table one of them hides could be read; refused, the cost is the shapes named above.
- **Markdown mode's narrower set of raw-text names** (`title`, `script`, `style`, `plaintext`) for
  its reading of the name. It would judge `<textarea` before a vertical tab, which both show and
  which was refused before, on a handful of renders: a page where that rendering takes another
  of the nine for raw text would be a false pass.
- **One rendering taken as GitHub's.** The rounds before took gfm, and this one's brief markdown;
  the file view matches neither's markup, and GitHub may move a page from one to the other.

Trigger to revisit: GitHub's two renderings come to read a tag's name and its raw text alike, or
the one that renders a repository's file is known - then read it as that one does, and judge
`<textarea` before a vertical tab and `<title` before one in an HTML block; or a project meets a
table GitHub shows refused past raw text closed in its span or by a later block - then follow the
raw text to its end tag.

## Amendment, 2026-11-08 - GitHub's markdown rendering is read beside the browser's

The re-review of 934a194 (2026-11-08) found the amendment above short of its own claim that the
reader refuses wherever either rendering may hide the table (C37-F1, medium), a remedy that does not
work (C37-F2) and words in the CHANGELOG that name the wrong shape (C37-F3). Every shape below was
rendered in both of `gh api markdown`'s modes on 2026-11-08. A bug fix under ADR-0117: no new check,
flag, error code or format; the refusal is decision 8's (`table-split`, and `TABLE_HIDDEN` from the
writers), in words of its own.

- **Where markdown mode reads the HTML otherwise.** The amendment above read a tag's name as either
  rendering reads it, but where a tag starts as the browser reads it only. Markdown mode reads the HTML
  GitHub writes as libxml2's HTML parser did before HTML5. It drops a `<?` that starts no name - PHP's
  `<?=` and `<? ` - and a `</` that starts no end tag's, and reads what follows as HTML. It ends an
  end tag at its first `>`, quoted or not. It takes a start tag's attribute only from a letter, `_`,
  `:` or `.`, and skips anything else up to a space or a `>`, quote marks too. It ends a `<!DOCTYPE`
  past a quoted identifier after SYSTEM or PUBLIC, `>` and all. It opens a processing instruction at
  a `<?` before a letter past ASCII (`<?é`), as at one before an ASCII letter, by libxml2's own tables
  of letters. Where the browser reads a bogus comment, a tag or a declaration, markdown mode opened a
  `<title>` there, or was left in a quoted value or a comment, and hid the tables after it: the
  re-review's eight shapes, and an attribute it skips (`<br "x='> <title> '">`, `<b x"=" y="`), a
  DOCTYPE identifier holding a `>`, a value or a comment left open past a `<?=`, a `</ ` or an end
  tag's first `>`, in paragraphs, list items, footnotes and HTML blocks, and a `<? <title>` past the
  `>` of a `<?é` instruction. The reader judged each table, and the writers wrote into it. A `<`
  before a digit, an underscore or a letter past ASCII is text to markdown mode too, and it ends a
  comment at `--!>`, `<!-->` and `<!--->` as the browser does.
- **The second reading.** `feedMarkdown` reads raw HTML as markdown mode does, beside `feedHtml`:
  from the first markup on a line the two may read apart (`mdAlike` passes over a tag, an end tag, a
  `<?`, a `</` or a `<!DOCTYPE` both read alike), over that line and every line its owner reads after
  it, until both are back in text. A raw-text tag it reads is refused as the browser's is (`why`
  'raw'). A tag, a quoted value or a comment it is left in where the browser is out of all of them -
  after a span, at the end of a paragraph's text, or where an HTML block ends - is refused in the raw
  HTML's words (`why` 'inline'), with `&lt;` as the remedy in a block. A `<?` before a character
  past ASCII it reads both ways, as an instruction and as dropped, up to its `>`: they agree where no
  `<` comes first, and where one does it is refused as raw text is, in words of its own (`pi`). The
  words name "GitHub's markdown rendering" for what only its reading puts in doubt.
- **Read more strictly than GitHub, and named here** (decision 8's "errs to a refusal"): markdown
  mode's `<title>` hides the tables after it only where libxml2's element tree leaves it open over
  them. Inside an element a later end tag closes - `<a>`, `<b>`, a `<div>`, a table cell - it hid
  nothing (`<a "x='> <title> '">`, `<b x="> <i y="> <title> ">`, `<div>` over `</a b=">" <title/x>`,
  a cell holding `<? <title> ?>`). No check follows that tree, so these are refused. So is a `<?`
  before a letter past ASCII with a `<` before its `>` (`<?é <title> ?>`), which markdown mode reads
  as an instruction: no check follows libxml2's tables of letters. Every other body the tests read is
  judged where both modes show the table and refused where either hides it. The 1,888 pages earlier
  rounds rendered read as before but for the ten of this class among them, and so do the repository's
  772 Markdown files outside `research/raw/`.
- **The inline remedy names the `<` the span starts with, and its line** (C37-F2). GitHub writes a
  backslash inside a raw HTML span as it stands. So "escape its `<`" after a named tag, read as that
  tag's `<`, left the tag raw and the table hidden in both modes; so did it for a comment or a quoted
  value named at a line its span does not start on. Escaping the span's first `<` takes the span out
  of raw HTML, and the tagfilter then weighs an inner tag at its own first `<`. The remedy now reads
  "write that HTML in a code span, or escape the `<` it starts with at line N", N the line of the
  span's first `<`; decision 8's, ADR-0204's and ADR-0207's "escape its `<`" read so.
- **The CHANGELOG's words** (C37-F3). Its example of the fixed shape, `<?php echo "<title>"; ?>`, is
  one both modes show and the reader judges: the bogus comment ends at the title's `>`. The shape that
  was broken needs a `>` before the name, `<?php if ($a > 1) echo "<title>"; ?>`. Its list of
  deliberate over-refusals also left out a span's `<style>` that a later block's `</style/x>` closes.
  Both are corrected in place.

Rejected alternatives:

- **The re-review's smallest fix: look for `<` and a raw-text name inside the bogus comment a `<?` or
  a `</` with no name opens, and inside an end tag past its first `>`.** It closes the three shapes
  and leaves the class. Markdown mode left in a quoted value or a comment there - `<?= <b x="?>`,
  `<?= <!-- ?>` - hid the table with no raw-text name in sight, and so did an attribute it skips and
  a DOCTYPE identifier holding a `>`.
- **Refuse any `<?` or `</` with no name, or end tag with a quote mark, that holds another `<`.** A
  PHP short echo holding HTML, `<?= "<b>bold</b>" ?>`, which both modes show, would be refused, and
  the attribute and DOCTYPE shapes would still be read.
- **Model libxml2's element tree as well, to judge a `<title>` inside an element that closes it.**
  Which element a `<title>` closes or opens in, and which end tag ends it, is libxml2's auto-close
  tables and element stack; a mistake there reads a table markdown mode hides. The shapes are
  refused instead.
- **Read a `<?` before a letter past ASCII as an instruction, by a table of letters of the reader's
  own.** Which characters markdown mode takes for letters is libxml2's tables, which the reader does
  not have. Where its own differed from them, a `<?` markdown mode drops would be read as an
  instruction, and a `<title>` after it, which hides the table there, judged.
- **A second reading over every line, from its start.** Most markup both read alike, and reading it
  twice took the reader's timed bodies from 0.7 and 0.9 s to 1.2 and 1.4 s against the tests' 2 s
  bound on a loaded machine; started at the first markup they may read apart, it costs no more than
  before there.

Trigger to revisit: as the amendment above - GitHub's two renderings come to read raw HTML alike, or
the one that renders a repository's file is known: read it as that one does, and drop the other
reading; or a project meets a table GitHub shows refused past a `<title>` inside an element that
closes it, or a libxml2 or GitHub change makes markdown mode read a shape above as the browser does.

## Amendment, 2026-11-09 - the two readings are compared where a block or a span ends, and a hidden text is read

The re-review of 09fba94 (2026-11-09) found the amendment above short of its claim again: its second
reading was weighed only where the browser is in text (C37b-F1 and F2, medium, false passes), its reading
of a `<?` before a character past ASCII cost work in the square of a line where it said no more than
before (C37b-F3), two remedies leave the table hidden in a mode when followed (C37b-F4), two refusals were
new over-refusals (C37b-F5), and words were untrue (C37b-F6). Read as a class, the browser's own reading had
the same hole. Every shape below was rendered in both of `gh api markdown`'s modes on 2026-11-09. A bug fix
under ADR-0117: no new check, flag, error code or format; the refusal is decision 8's (`table-split`, and
`TABLE_HIDDEN` from the writers), in words of its own.

- **Where an HTML block or a span ends, the two readings are compared.** The amendment above refused where
  markdown mode was left in a tag, a quoted value or a comment and the browser in text. Where the browser was
  in a comment, markdown mode's state was kept as it stood to the owner's next block, though markdown mode
  reads what GitHub writes between: the `>` of a paragraph's `<p>` ends its tag, an apostrophe or a link's
  quote mark its value, and a `<title>` it then read in text hid the tables after it, which the kit judged
  (`<?= <br x="?>" <!--`, a paragraph, then `<?= <title/x> --> ?>`; the same over two spans of a paragraph).
  Where the browser was left in a comment or a quoted value and markdown mode in text, the paragraph after,
  which markdown mode reads, was read by neither (`<?= <br x="?> <!-- " >`, `</a b=">`). Now an HTML block
  that leaves the two in different states leaves its owner `unsure` from there, and so does a span that
  leaves markdown mode in a tag or a value where the browser is in a comment: in markdown mode's words, or,
  where the browser is out of text and markdown mode in it, the browser's (`apart`), with `&lt;` as the
  remedy. Markdown mode left in a tag, which the `>` of the first tag GitHub writes after the block ends,
  beside the browser in a tag or a quoted value, reads on: the browser's tag is read so already
  (decision 8's `first`), and the texts after it as below.
- **A text an HTML block left hidden is read where GitHub may write it after what hides it is closed.**
  Decision 8 weighed a tag left open by `first` and a comment by `closer`, and read the next HTML block
  from text as well (`alt`), but no check read the raw HTML of the texts between, which the reading held
  hidden. GitHub writes them, and both renderings read them once what hides them is closed: the `>` of the
  `<p>` GitHub writes ends a tag, a `-->` in a text's raw HTML a comment. A `<title>` in a paragraph after
  `<div`, or after `<!-- a -->` in a paragraph below a comment left open, hid the tables after it in both
  modes, past a later block that brought the kit's reading back to text, and the kit judged them; so did a
  `<select>` there, and a `<b x="> <title> ">` after `<div title="`. Now the inline scan reads such texts in
  their owner's order (`threads`): past a tag from text; in a comment from the comment, so a text that does
  not close it leaves nothing new; and past a quoted value, which a quote mark GitHub writes may end
  anywhere, a text holding raw HTML is refused (`why` 'value', in the tag's words, with decision 8's
  remedy: close the tag inside its block). What leaves a reading open there leaves the owner `unsure` from
  that text on, as for a text shown. A comment's `closer` is now any `-->` past a `<` on a hidden line: one
  in raw HTML after a first `-->` that was text had kept the next block from being read from text.
- **The `<?` reading** (C37b-F3 and F5). Past a `<?` before a character past ASCII the next `>` and `<` are
  remembered, as the comment reading's are, so a line of many costs linear work: 20,000 of them had made
  `indexOf` pass over 600 million characters, 320,000 now. A `<` the tagfilter writes out in an HTML
  block, or one before anything but a letter, `!`, `?` or `/`, is text to both readings and no longer
  counts: `<?é <title> ?>` as a block, and `<?é a < b ?>`, which both modes show, are judged.
- **The remedies** (C37b-F4). For such a `<?` in a block the remedy was to write its `<` as `&lt;`, which
  hands the tag the instruction hid to both readings: a body both modes showed became one gfm hides. It is
  now "write each `<` between that `<?` and the next `>` as `&lt;`". For raw HTML in a paragraph, escaping
  the `<` the span starts with can leave an inner `<title` before a vertical tab a span of its own, which
  the tagfilter does not weigh and markdown mode reads as raw text: the remedy is now "write the raw HTML
  that starts at line N in a code span, or escape each `<` in it", which leaves no raw HTML; decision 8's,
  ADR-0204's and ADR-0207's "escape its `<`" read so. Followed, each got both modes to show the table, and
  the reader to judge it.
- **Read more strictly than GitHub, and named here** (decision 8's "errs to a refusal"), beside the
  amendment above's: a block that leaves the two readings in different states where what GitHub writes
  before the next block ends both, or the next block brings them together (`<?= <br x='?> <!--`, a
  paragraph, then `<div>`, `-->`, `</div>`), which no check follows; and raw HTML in a hidden text that
  leaves a comment open, which a later block's `-->` closes, refused as for a text shown (`<div`, then
  `Text <?x > <!-- ?> more.`). The repository's 778 Markdown files read as before, and of the 1,997 pages
  the rounds rendered, none is judged where a mode hides the table; the verdicts that changed are
  refusals where a mode hides it, two pages of the second of those shapes, and the three `<?` bodies now
  judged.
- **The words** (C37b-F6). The amendment above reads as closing the claim that the reader refuses wherever
  either rendering may hide the table, and says its second reading costs no more than before; the false
  passes and the `<?` reading above made both untrue, and it stands as written, amended here. The
  CHANGELOG's entry for it said a table either may hide cannot be judged; it is corrected in place.

Rejected alternatives:

- **The re-review's rule alone: refuse wherever a block or a span leaves the two readings in different
  states.** It closes the review's shapes, but not the texts no check read: a `<title>` past `<div` or past
  a paragraph's `-->` was still judged where both modes hide the table. And taken state by state it refused
  tables both modes show where markdown mode and the browser are in tags at different steps (`<div title`,
  `</div title="x`, a `<!DOCTYPE` never closed), five pages of the rounds before that the reader had judged.
- **Feed the hidden texts to markdown mode's reading alone.** The browser reads them too, once what hides
  them is closed: the shapes above hid the table in gfm as well.
- **Read every hidden text from text.** In a comment no `-->` closes, its raw HTML is in the comment for both
  readings, and a table both modes show below `<div>`, `<!-- hidden`, `</div>` and
  `Text <?x > <title> ?> more.` would be refused. Past a quoted value, read from text it misses a quote a span
  holds: `<b x="> <title> ">` after `<div title="`, which hides the table in both modes, would be judged.
- **Follow GitHub's own quote marks past a quoted value** - a link's, an image's, an autolink's, a footnote
  reference's attributes: modelled exactly, it is the renderer itself, as decision 8 says; a text holding
  raw HTML there is refused instead.

Trigger to revisit: as the amendments above; or a project meets a table GitHub shows refused past a hidden
text's raw HTML, or past a block that leaves the two readings apart which the next block brings together.

## Amendment, 2026-11-09 - a paragraph GitHub writes inside a tag, and a text on a block's line, are read as GitHub writes them

The re-review of 04f91ef (2026-11-09) found the amendment above short of its claim that a text an HTML block
left hidden is read where GitHub may write it after what hides it is closed: in a tight list item GitHub
writes a paragraph with no tag before it (C37c-F1, medium, a false pass), and a text a carriage return alone
puts on a block's line was not read at all (C37c-F2, medium, a false pass); and a block's remedy named a line,
not which `<` (C37c-F3). Neither false pass is a regression: the reader before that amendment judged the same
pages. Every shape below was rendered in both of `gh api markdown`'s modes on 2026-11-09. A bug fix under
ADR-0117: no new check, flag, error code or format; the refusal is decision 8's (`table-split`, and
`TABLE_HIDDEN` from the writers), in words of its own.

- **A paragraph in a tight list item.** cmark-gfm writes a paragraph whose parent is an item of a tight list
  with no `<p>` before it (html.c), and a list is tight unless a blank line stands between two of its items or
  between two blocks of one. So where an HTML block ends at its marker on an item's line with a tag left open -
  `- <?x ?> <div x` - and the item's next line is a paragraph, GitHub writes that paragraph's text inside the
  tag, and the browser reads it as attributes: an `a='` there opens a value no later quote mark closes, and the
  rest of the page is hidden in both modes. The amendment above read such a text as though the `>` of a `<p>`
  had ended the tag - the premise of markdown mode's tag reading on beside the browser's too - and the next
  block, `<div x="">`, brought both readings back to text, so the table was judged and the writers wrote into
  it: the re-review's TL2, TL5 (both readings in the same state), TL3 (past a comment) and TL4 (raw HTML in the
  text), and two more of the class, TL6 (a bogus comment, `<!x`, which the browser ends at the `>` inside the
  text's quoted value, past which a `<title>` opens: hidden in gfm) and TLM (markdown mode alone in a tag,
  `<b 1="`, beside the browser's quoted value: hidden in markdown mode). Whether the list is tight depends on
  all of it, which no check follows, so the text of such a paragraph leaves the owner `unsure` from its line
  (`why` 'tight'), where the browser is left in a tag or a bogus comment, or markdown mode in a tag. A quoted
  value or a comment takes the text in with or without the `<p>`, so neither counts; nor does a paragraph after
  a blank line in the item, which makes the list loose; nor a heading or a table the paragraph turns out, a
  setext heading too, or a paragraph past the item's end, each written after a tag of its own; nor link
  reference definitions alone, which GitHub writes as nothing. The remedy: close the tag inside its block.
- **A text on a block's line.** A carriage return alone ends a line on GitHub, so a paragraph can stand on the
  line of an HTML block or a closing fence, after it or before it. The reading keeps one record per line
  (`at`), and the block's own named that line, so the inline scan took the block for what hides the text: it
  read the text neither as the tag or the comment the block left open hides it (CR1 past `<div x`, CR2 past a
  comment, CR3 behind a closing fence) nor as shown (CR4 after `<div>`, CR5 before it), and a `<title>` in its
  raw HTML hid the tables after it in both modes. And a comment's `closer` was looked for only on a line whose
  record was the comment's, so a `-->` in such a text, which closes the comment on GitHub, left the next block
  unread from text, and a `<title/x>` there hid the table in gfm (CR6). Now each text carries the record its
  owner was left in where the block pass read it, and the inline scan reads it under that record - unless the
  footnotes' order has put its line under a footnote GitHub drops or another owner's record since, which is
  not read, as before; and the closer is looked for in every text the comment hides.
- **The block remedy names which `<`** (C37c-F3). Where a block leaves markdown mode in a tag, a quoted value or
  a comment, or the browser out of text where markdown mode is back in it, the remedy read "write the `<` at
  line N that opens it as `&lt;`", which names a line: A5's holds three, and escaping the first or the third
  left the table hidden in markdown mode, the third with the same words again. It now names the markup whose
  `<` left text, and which of its spelling where the line holds more than one: "write `<br` at line 5 as
  `&lt;br`", "write the second `<!--` at line 5 as `&lt;!--`". Followed, each, and the remedy above, got both
  modes to show the table and the reader to judge it.
- **Read more strictly than GitHub, and named here** (decision 8's "errs to a refusal"), beside the amendments
  above: such a paragraph whose text leaves the tag at the item's end, where GitHub shows the table - plain
  words, or `Use <b x=">" y="<title>"> here.` past `</a b` - which no check follows, as what keeps the tag
  open is the whole of GitHub's inline writing. The repository's 783 Markdown files read as before. Of the
  2,047 pages the rounds rendered, none is judged where a mode hides the table, and 22 verdicts changed: 19
  refusals where a mode hides it, and three pages of that shape.
- **The words.** The amendment above says a text an HTML block left hidden is read where GitHub may write it
  after what hides it is closed, from text past a tag, and that markdown mode's tag beside the browser's is
  ended by the `>` of the first tag GitHub writes after the block: GitHub may write a text first, and a text on
  a block's line was not read. It stands as written, amended here; the CHANGELOG's entry for it, and the one
  it corrected, are corrected in place.

Rejected alternatives:

- **Follow the whole list to tell whether it is tight.** A blank line between any two of its items, or between
  two blocks of any item, nested lists' ends among them, makes it loose, past the paragraph in question: the
  reading would hold the paragraph's verdict until the list ends, and a mistake judges a table GitHub hides.
  Only a blank line right after the block, which makes the list loose whatever follows, is let through.
- **Read the paragraph's text inside the tag.** What reaches the tag is GitHub's inline writing of the whole
  paragraph - text escaped but for `'`, entities decoded, links, code and emphasis written as tags, raw HTML as
  it stands - which modelled exactly is the renderer itself (decision 8). Refused instead, at the cost named
  above.
- **Refuse that first text in the inline scan, with or without raw HTML** (the re-review's second option for
  C37c-F1). The same refusals, but where the paragraph's container and its line are known only to the block
  pass.
- **Refuse a text whose line holds a block's own record** (the re-review's cruder option for C37c-F2). It
  refuses a text the browser shows after the block's carriage return whose raw HTML leaves nothing open (CR7,
  which both modes show), and the closer is still missed.
- **Name the `<` by its column.** A column counts a tab as one character or several, as the editor has it; the
  markup's own spelling is what the reader looks for on the line.

Trigger to revisit: as the amendments above; or a project meets a table GitHub shows refused past a paragraph
on a list item's next line whose HTML block left a tag open.

## Amendment, 2026-11-09 - an inline comment, CDATA and a processing instruction end where cmark-gfm's scanners end them

The re-review of a638fba (2026-11-09), the commit of ADR-0207's fourth amendment, found decision 2's and decision 8's
inline HTML - "a tag, a comment, a processing instruction, a declaration or CDATA, whole to cmark-gfm" - ended where
cmark-gfm does not end it (C36e-F1, medium, a false pass; a regression of that commit in two shapes, and a new
over-refusal in one): the reader ended an inline comment at its first `-->`, CDATA at its first `]]>` and a processing
instruction at its first `?>`. cmark-gfm's `src/scanners.re` (lines 57 to 63) and `src/inlines.c` (`handle_pointy_brace`,
lines 913 to 1001, and its flags, lines 47 to 50) were read on 2026-11-09, fetched from github/cmark-gfm at 27d942c, the
head of master, whose two files are byte for byte those of the tag 0.29.0.gfm.13. Every shape below was rendered in both
of `gh api markdown`'s modes on 2026-11-09, below a paragraph and in a cell. A bug fix under ADR-0117: no new check,
flag, error code or format; the refusal is decision 8's (`table-split`, and `TABLE_HIDDEN` from the writers).

- **Where cmark-gfm ends them.** Each scanner eats a run of its closing character in steps that leave no end inside it.
  A comment - two dashes, then any of a run of non-dashes, a dash and a non-dash, or two dashes and a non-`>`, then
  `-->` - ends only at the first `>` after a run of dashes of 2, 5, 8 ..., counted past its opening `<!--`: not at a
  `--->` or `---->` after its text, a common way to close one, past which it runs on to a later `-->`, while
  `<!---->` ends at once. CDATA ends only at a run of `]` of the same lengths, counted past its `<![CDATA[`, not at a
  `]]]>` after its text; a processing instruction only at an odd run of `?`, counted past its `<?`, not at a `??>`
  after its text, while `<??>` ends at once (corrected in place, 2026-11-09: this said "not at `??>`" with no count,
  which `<??>` contradicts - the re-review of ef0eb1c, C36f-F2). `<!-->` and
  `<!--->` end at once, as before. Where one finds no end its `<` is text, and a flag keeps any later one of its kind
  from being tried in the same text (`FLAG_SKIP_HTML_*`); the comment's flag is asked at every `<!`, so after a comment
  with no end, CDATA and a declaration are text too.
- **What the reader read otherwise.** A backtick run GitHub reads past such an end, or inside where GitHub ends one
  later, was an opener to one reading and not to the other. Before ADR-0207's fourth amendment that moved only its own
  pairing; since, the closer search's memo carries a search that reached the end, and the runs it noted, to every later
  span of the text. GitHub hid the next row and all after it, in both modes, where the reader judged the table: a
  comment opened with `<!---` and closed with `--->` that quotes a phrase between two backticks and two apostrophes, and
  then a span holding `<?x > <!-- ?>` (the review's fpA); the same after a processing instruction closed with `??>` or
  CDATA closed with `]]]>` holding a run of two (fpP, fpQ); and two shapes the code before that amendment had put in
  doubt - fpA's comment before spans the memo then refuses (fpB), and a comment GitHub runs on to a later `-->` over a
  run of two (fpC). The same two comments around a run of two, then a span GitHub pairs, put a table GitHub shows in
  doubt (ovr). With no backtick at all, a comment GitHub runs on past an attribute's quote mark -
  `Note <!-- a ---> <a title=' --> end` - left the browser in the value and hid the rest, while the reader read the
  comment to its first `-->` and judged the table, before that amendment too. Found while fixing, and shared by the
  code before: after a comment with no end, CDATA or a declaration holding a run of two, then such a span, hid the rest
  where the reader read the CDATA or the declaration as raw HTML.
- **Now** `rawHtmlAt`, in `footnoteRefs`, ends each where its scanner does (`scannedEnd`) and keeps cmark-gfm's four
  flags, the comment's asked at every `<!`. Each kind reads to the end of a text once at most, so the reading stays
  linear, as the memo of a `-->` not there, which the Consequences above remember, kept it; the paragraph of 200,000
  `<!--` the tests time is read within the same bound. (The code span's closer those Consequences find by a pointer
  for each length of run has been cmark-gfm's own search since ADR-0207's fourth amendment, `backtickCloser`.) Checked
  against a line-by-line port of `handle_pointy_brace`, of its scanners as re2c reads them (the longest match) and of
  the backtick search, over 300,000 random texts of comments, processing instructions, CDATA, declarations and tags
  with every end the scanners weigh, quote marks, backtick runs, backslashes and line ends (about 93,000 distinct in
  each of three seeds): the raw HTML the reader reads is the port's in every one, where the code before read otherwise
  in about one in seven. Of the 20 shapes rendered - the review's, and those that tell the run lengths and the
  comment's flag apart - each is read as GitHub showed it; the code before read 14 of them otherwise. The repository's
  1,217 Markdown files read line for line as before, and the 44 projects' preflight verdicts and printed warnings, read
  in-process, are unchanged.

Rejected alternatives:

- **The flags kept per kind** (the re-review's "no later construct of that kind is tried"): cmark-gfm asks the
  comment's flag before it looks past the `<!`, and GitHub, rendered, read CDATA and a declaration after a comment with
  no end as text. Kept per kind, the reader would read them as raw HTML and judge a table GitHub hides.
- **The review's three shapes alone** - a comment that does not end at `--->` or `---->`, a processing instruction not
  at `??>`, CDATA not at `]]]>`: a comment also ends at a run of five or eight dashes, and runs on past one of six or
  seven, and a processing instruction runs on past `????>` (each rendered). The counting rule is the scanner's own; the
  shapes alone leave the rest of it.
- **A refusal of any table past a comment, a processing instruction or CDATA that holds a backtick, or with one between
  two** (decision 8's way where the reader cannot follow GitHub): the scanners are a few lines and linear, and such a
  refusal would put in doubt prose GitHub shows, a `<!-- note -->` beside a span of code.

Trigger to revisit: a render of a comment, a processing instruction or CDATA ended at a run of its closing character,
or of a `<!` after a comment with no end, that reads otherwise than `scannedEnd` and the flags (GitHub's renderer
moved): read `scanners.re` and `handle_pointy_brace` again.

## Amendment, 2026-11-09 - the paragraph a tag reads is found past what GitHub writes as nothing, and a text on a footnote's line is its own owner's

The re-review of 4de067e (2026-11-09), the commit of the tight-list-item amendment above, found that amendment short of
its claims in two medium false passes - neither a regression: the reader before it judged the same pages - and four low
findings (C37d-F1 to C37d-F6). Every shape below was rendered in both of `gh api markdown`'s modes on 2026-11-09. A bug
fix under ADR-0117: no new check, flag, error code or format; the refusal is decision 8's (`table-split`, and
`TABLE_HIDDEN` from the writers).

- **The paragraph a tag reads, past what GitHub writes as nothing** (C37d-F1). The amendment above looked for the
  paragraph only on the item's next line. GitHub writes a footnote definition below the body or not at all, and link
  reference definitions alone as nothing, so the paragraph after them in the item is still the first block GitHub
  writes there after the HTML block, and where the list is tight it writes that paragraph inside the tag: TLF4 and
  TLF5 (a definition holding a comment, a fence) hid the table in both modes where the reader judged it, and so did
  five shapes found while fixing - TLF2 (two definitions), TLFE (an empty definition line, then a continuation), TLFF
  (a definition whose fence takes the empty line after it), TLRF (link reference definitions, then a definition) and
  TLRB (link reference definitions, then a blank line). The tag's record is now carried past them. Past a footnote
  definition opened on the line after it, to the definition's last line - unless that line is blank in the definition
  itself, not in a fence, an indented code block or an HTML block of type 1 to 5 it holds, nor past a thematic break
  or a list it holds: cmark-gfm marks the definition then (blocks.c, `last_line_blank`), which makes the list loose,
  and GitHub writes the `<p>` (TLF1, an empty definition; TLFB, an empty line after one: shown, judged). A line of
  spaces short of four columns past the item's content ends a definition and is a blank line of the item, which makes
  the list loose too (TLFS: judged); one that reaches them is a blank line in the definition. (Corrected in place,
  2026-11-10, by the amendment below: this named no thematic break or list, and said a line of spaces ends a
  definition.) Past a paragraph of link reference definitions
  alone, to its last line, or to the blank line that ended it: cmark-gfm marks that blank line on the paragraph and
  then drops the paragraph, so the blank line leaves the list tight (TLRB, hidden in both modes); a second one is the
  block's and makes it loose (TLRB2: judged).
- **A text on a footnote definition's line is its own owner's** (C37d-F2). The amendment above read each text under
  the record its owner was left in, unless the footnotes' order had put its line under a footnote GitHub drops or
  another owner's record, and took the owner of a text's raw HTML from its line's footnote. A carriage return alone
  puts a body's text on a definition's line, so the text was skipped - CRF1, a paragraph, CRH, a heading, and CRC, a
  cell, beside a definition nothing refers to; CRF3, a text a tag hides, beside one something refers to - or read as
  the footnote's (CRF2), and the `<title>` in its raw HTML hid the tables after it, in both modes or in gfm. Now each
  text carries the footnote definition the block pass read it in: none, and it is the body's; one GitHub shows, and it
  is that footnote's - where its definition left nothing open, what the body or an earlier footnote leaves open hides
  it, as before; one GitHub drops, nothing referring to it or its label repeated, and it is not read (UF1, judged).
- **The block remedy counts the markup over the whole line** (C37d-F4). Which of its spelling the markup is was
  counted in the part of the line a carriage return alone ends, while the remedy names the line: OC1's line holds two
  `<br`, one in each part, and the remedy said "write `<br` at line 5 as `&lt;br`"; followed on the first, it left the
  table hidden in markdown mode with the same words. It says "write the second `<br` at line 5" now, and followed, both
  modes show the table.
- **A bogus comment in words of its own** (C37d-F6). Where the block leaves the browser in a bogus comment - `<!x`, a
  `<?`, a `</` before no letter - the paragraph's text does not become attributes: the comment ends at the first `>`
  GitHub writes, and the browser reads what follows as HTML (TL6, where a `<title>` there hid the table in gfm). The
  reason says so, and the remedy closes it: "close the `<!x` at line 5 with a `>` inside its block".
- **Read more strictly than GitHub, and named here** (decision 8's "errs to a refusal"), beside the shapes the
  amendment above names, and for the reason of its rejected alternative "Follow the whole list": a list that a blank
  line between two of its items makes loose, where GitHub writes the `<p>` and shows the table (TLL1, C37d-F3); and
  the shapes that amendment names - the text leaves the tag or the bogus comment at the item's end, or a quote mark
  GitHub writes later closes the value it opens - now met past a footnote definition as well.
- **Measured.** ADR-0239's frozen corpus of 2,495 pages reads with no false pass, where 14 pages were (the review's
  TLF4, TLF5, CRF1 to CRF3, CRH and CRC among them), and the same 43 over-refusals, each named. Of the first batch of
  2,000 random pages, the 40 pages of these two classes are refused; of the 1,948 pages that held no false pass, 8 more
  are refused that both modes show: seven of the shapes named above, and one a body's cell on a definition's line, now
  read as the body's, whose comment a later block's `-->` closes (decision 8, as before).
- **The words.** This ADR's header and its "Prompted by" stopped at the re-review of 50b18d1; they now name each
  amendment's review. The amendment above on inline comments said a processing instruction ends "not at `??>`" with no
  count, which `<??>` contradicts (the re-review of ef0eb1c, C36f-F2): corrected in place.

Rejected alternatives:

- **Carry the record past a footnote definition whatever its last line** (the re-review's cruder option). It refuses
  TLF1, TLF3 and TLFB, whose definition ends on a line blank in it, where GitHub writes the `<p>` and shows the table;
  the block open over that line tells them apart (corrected in place, 2026-11-10, by the amendment below: this said
  the line the block pass is on).
- **Count a blank line after link reference definitions as one that makes the list loose**, as every other blank line
  in an item is. GitHub hid TLRB in both modes: cmark-gfm marks that line on the paragraph it then drops.
- **Take a text's footnote from its line, and skip a line a dropped definition shares** (the amendment above, and the
  re-review's variant with each text read under its own record alone). The line is the wrong unit either way: the
  first skips the body's text beside a definition, the second reads the text of a definition GitHub drops (UF1, which
  GitHub shows) as the body's.
- **Name the part of the line a carriage return alone ends, or its column.** The reader's line is the one the remedy
  names; the parts are where GitHub's lines end, which an editor may not show.

Trigger to revisit: as the amendments above; or a render of a paragraph past a footnote definition or link reference
definitions in a tight list item that the reader reads otherwise; or a cmark-gfm release that marks a blank line on
another block (blocks.c, `add_text_to_container`).

## Amendment, 2026-11-10 - raw HTML a bare web address runs into is named, and its remedy undoes the link first

ADR-0207's first amendment (2026-11-08) recorded as not covered that where a bare URL runs into raw HTML, in a row
written before the writers escaped it, this record's remedy - write the raw HTML that starts at a line in a code span,
or escape each `<` in it - does not work, and left this record's words as they were. GitHub's autolink extension runs
the link up to the first space or `<` and takes in a backslash or a backtick written before that `<`, which then opens
the raw HTML still. Followed, the remedy left the table in doubt in the kit and hidden on GitHub in both modes (the
fresh-eyes re-review of ab08129, 2026-11-08, F2's remedies r1 to r3; frozen renders 4d7e6f50, e8364ac1 and 8a501a7f of
ADR-0239's corpus). Found while fixing that finding. A bug fix under ADR-0117, done under the owner's instruction of
2026-11-06 and decisions of 2026-11-08 (D4): no check, flag, refusal, code or format is added, and which tables are in
doubt is unchanged - only the words of one shape.

Decision: where a bare link GitHub makes - read as the reader reads it (`footnoteRefs`: `urlMatch` at a `:`,
`wwwMatch` at a `w`, outside every bracket) - stops at the first `<` of a raw HTML span that starts on the line the
remedy names (`gluedOnLine` in `hiddenLines`; the record's `glued`), the reason adds "a bare web address runs into that
raw HTML, and its link takes in a backslash or a backtick written before its `<`", and the remedy reads "write a
backslash before that address's `:`, or before the dot after its `www`, and escape each `<` of the raw HTML that starts
at line N". That is the shape the writers write (`unglued`, ADR-0207's first amendment), which GitHub shows as the text,
with no link, in both modes (frozen renders 394923ae, 71f7c2b7, 39b2f819, 580ac8fe and 1ea01281, 2026-11-08).
Followed, the kit judges the table and the next row is written - followed where GitHub makes the link, which the words
name since the amendment of this date below. Raw HTML no bare link runs into keeps the code span or
the escape. Over the repository's 44 corpora no problem reads otherwise, and over ADR-0239's 2,495 frozen pages no
verdict moves; 55 of them get these words (read 2026-11-10).

Rejected alternatives:

- **An autolink, `<url>`, as the remedy** (the follow-up's own example). ADR-0207's first amendment rejected it for the
  writers, and its reasons hold for a person who follows the words: the quote comparison drops a backslash but not `<`
  or `>`, so a quote copied from the cell would no longer match its capture, and a `www.` address is no autolink
  between angle brackets unless a scheme is written into it, which changes the text.
- **A space after the address, or `&lt;` for its `<`** (the re-review's r4 and r6, which GitHub shows): each changes the
  text a quote is compared on, as that amendment found.
- **Every inline remedy worded so.** Where no link runs into the span, a backslash before a `:` asks for a change that
  undoes nothing.

Consequences:

- A row written before the writers undid the bare link is refused with words that, followed, get the next row written
  (followed at the dot of an `https://www.` address or at a port's `:`, they did not, until the amendment below).
- The remedy asks for the backslash wherever a bare link runs into a raw HTML span that starts on the line it names,
  though the span in doubt may be another one on that line; followed there, it costs a backslash that undoes a link.

Trigger to revisit: GitHub's autolink extension ends a bare link otherwise (ADR-0207's trigger) - read it as GitHub
does in `urlMatch`, `wwwMatch` and `linkStop`, and the remedy follows.

## Amendment, 2026-11-10 - a blank line is the open block's it reaches, a tag of a table's part in a cell is read, and the opener is counted once

The re-review of c8ff62d (2026-11-10), the commit of the amendment above, found that amendment's rule for a definition's
last line short of cmark-gfm's (C37e-F1, medium, a false pass - not a regression: the reader before it judged the same
pages), the markup its remedies name counted at a cost in the square of a line (C37e-F2, low, a regression of that
commit), and the bogus comment's words wrong (C37e-F3, low). The reader gate's first batch of 2,000 random pages
(ADR-0239, amended 2026-11-10) found a shape no ADR named, on one page in both modes: a tag of a table's part written
raw in a cell. Every shape below was rendered in both of `gh api markdown`'s modes on 2026-11-09 or 2026-11-10. A bug
fix under ADR-0117: no new check, flag, error code or format; the refusal is decision 8's (`table-split`, and
`TABLE_HIDDEN` from the writers), in words of its own. Read either way, the freeze is lifted for these items by the
owner's instruction of 2026-11-06 to do every fix the audits found (`fetchproof-audit-rest-brief-2026-11-06.md`, "The
owner's words") and the owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4).

- **A blank line is the innermost open block's** (C37e-F1). The amendment above carried the tag's record past a
  footnote definition to its last line, unless that line was blank in the definition itself, which cmark-gfm marks.
  But cmark-gfm marks the innermost block open over a blank line and clears the mark of each block that holds it
  (blocks.c, `add_text_to_container`), and an open list or thematic break matches every line (`check_open_blocks`),
  where an empty list item takes no blank line. So a blank line after a definition's thematic break, or after the
  empty last item of a list the definition holds, is that block's, however many follow: the definition is never
  marked, the list stays tight, and GitHub writes the paragraph inside the tag. The re-review's A1 to A7 (an empty
  item; past a line of six spaces, which continues the definition; second; below an empty first line; ordered; past
  two blank lines; on the definition's line) and B4, B4b and B4c (a thematic break so) hid the table in both modes
  where the reader judged it and the writers wrote into it. The reader now marks a footnote definition in which a
  thematic break or a list item opens directly (`taker`), clears the mark when any other block opens there, and
  carries the record past its blank line while the mark stands. A heading, a block quote, a closed fence, an HTML
  block of type 6 and a table there take no blank line, so the definition is marked past them, as before (B3, B1,
  B7, B6 and B11: shown, judged). A line of spaces short of four columns past the item's content ends the definition
  and is the item's blank line (one tab, B10); one that reaches them is the definition's (two tabs, B9; six spaces,
  A2): the amendment above said a line of spaces ends a definition.
- **The markup counted once** (C37e-F2). The amendment above counts which of its spelling the markup a remedy names
  is over the whole line (C37d-F4). The reader counted it at every block end in a list item that left the browser in
  a bogus comment, and for every footnote definition that left the two readings apart, so one line of N such blocks
  parted by a carriage return alone was read in time N squared: 2.3 s for 4,000 list items `- <?x ?> <!x`, where the
  reader before c8ff62d took 0.12 s, and 2.6 s for 4,000 such definitions. Each record now keeps the line and the
  place (`sinceAt`), and `doubtWords` counts once, where the words are made: 61 ms and 132 ms. The tests time it
  against itself (equalWork), not against a wall clock.
- **A bogus comment ends at the first `>` GitHub writes** (C37e-F3). The amendment above says so; the reader's words
  said "the first `>` in its text", and GitHub writes a typed `>` as `&gt;`, which ends no comment (G8: it runs on to
  the `>` of the `</li>` GitHub writes, and both modes show the table). They say "the first `>` GitHub writes after
  it" now. G8 is still refused, as the shape the amendment above names: the text leaves the bogus comment at the
  item's end.
- **A tag of a table's part in a cell** (the reader gate's first batch). GitHub writes raw HTML in a cell as it stands
  (none of these names is on its tagfilter's list), and the browser builds the table from GitHub's cells and the tags
  a cell holds, as the HTML standard's "in cell" insertion mode reads them: a start tag of `caption`, `col`,
  `colgroup`, `tbody`, `tfoot`, `thead` or `tr` ends the cell and its row, and of `td` or `th` the cell, opening
  another; the end tag of the table, of the row, or of the row group the cell is in (`</thead>` in the header,
  `</tbody>` in a row) ends them; `<table>` opens a table inside the cell, which takes in the cells and rows after it
  unless the cell closes it. The batch's page - `| U-01 | q | Note it </tr > ... | OPEN |  |` above
  `| U-02 | LIVE | w | OPEN |  |` - showed U-01 cut short and its Status as a row of its own, in both modes, where the
  reader judged the table. The browser's reading and the markdown rendering's (which ends a tag's name where its own
  name characters end: `</tr` before a vertical tab is a tag to it alone, rendered so) now note in each cell the first
  tag that changes the table (`cellTag`), and the table is in doubt (`why` 'part'), with the remedy to write that
  tag's `<` as `&lt;`, naming which of its spelling on the line where the line holds more than one: "write `</tr` at
  line 7 as `&lt;/tr`". Judged, and rendered so: `</td>`, which ends the cell alone, the row keeping its cells; the
  end tag of a row group the cell is not in, which is dropped (`</thead>` and `</tfoot>` in a row, `</tbody>` in the
  header); and a `<table>` the cell closes holding no row (one of the batch's pages holds one). `</th>` is read as
  `</td>` is, by the same rule of the standard. The writers write such a tag with its `<` escaped already (ADR-0207,
  amended 2026-11-10).
- **Read more strictly than GitHub, and named here** (decision 8's "errs to a refusal"): a `<table>` the cell closes
  holding a row or a cell. The browser builds it inside the cell, with rows of its own, and the corpus's verdicts,
  which take every row under a table, take them as the outer table's (rendered: both modes' verdicts hold the inner
  row as a row of the outer table, cut short); whether GitHub's table then holds just the kit's rows is what no check
  reads. And G8, above.
- **Measured.** ADR-0239's corpus, now 4,529 pages with the batch's 2,000 and the re-review's 34: no false pass,
  where the code before had 11 (the batch's page, A1 to A7, B4, B4b and B4c), and 161 over-refusals, each named, the
  same 161 on the code before. The repository's 1,229 Markdown files read as before, for each of the kit's headers.
- **The words.** The amendment above said a definition's last line blank in it makes the list loose, that a line of
  spaces ends a definition, and, in a rejected alternative, that the line the block pass is on tells the shapes
  apart: corrected in place, each marked. ARCHITECTURE's corpus row and the CHANGELOG's entry for that amendment are
  corrected in place too.

Rejected alternatives:

- **Carry the record past a definition whose last block is a thematic break or a list, whatever its last line** (the
  re-review's second option). It reads the same pages, as such a definition takes no blank line of its own; it is
  stated by what the block pass sees last, where the mark follows cmark-gfm's rule for the blank line itself, which a
  later block that opens there clears.
- **Count the markup within the part of the line, as before c8ff62d**: the remedy names the line, and the count in
  the part named the wrong `<br` (C37d-F4). Counted where the words are made, it is the same count, once.
- **Refuse any tag in a cell**: GitHub shows `<b>`, `<br>` and `<sup>` in place, and the writers' rows hold none.
- **Follow the browser's table building whole** (the "in table", "in row" and "in cell" modes, foster parenting):
  modelled exactly, that is the browser (decision 8); the first tag that changes the table is enough to doubt it.
- **Judge a `<table>` holding rows inside a cell**: GitHub's table may well hold the kit's rows, but no verdict the
  corpus keeps can show it, and the remedy costs one `&lt;`.

Trigger to revisit: as the amendments above; or a render of a tag of a table's part in a cell that reads otherwise
than `cellTag`; or a cmark-gfm release that marks a blank line on another block; or a batch of the gate that draws a
footnote definition ending in a thematic break or an empty list item and reads otherwise.

## Amendment, 2026-11-10 - the glued link's remedy names the place where GitHub makes the link

The re-review of 90d6b4e (2026-11-09), C41-F4 (low, a remedy; not a regression): the amendment above that undoes a bare
link first offered a backslash "before that address's `:`, or before the dot after its `www`" as equals. GitHub's
autolink extension makes a link at the `:` after an http, https or ftp before it looks for a `www.`, and its domain check
skips a backslash and the character after it. So followed at the dot of an `https://www.` address, or at a port's `:`
(`http://localhost:3000/`), the link still ran up to the `<` and took the backslash in, GitHub hid the table in both
modes, and the kit refused again in the same words (the re-review's pages k54-cellB-dot, k54-paraB-dot and
k54-cellL2-portcolon, rendered 2026-11-09: one of four sentinels or no table, the link `https://www%5C.x.example/%5C`;
k54-cellC-colon, the scheme's `:`, showed the table and every sentinel). The reader knew which place applies: `unglued`
writes the `:` for a link made at the scheme and the dot for one made at a `www`. ADR-0239's frozen corpus holds no page
of either shape; the seed pages' renders are the evidence, and no page was rendered again. A bug fix under ADR-0117,
done under the instruction and decisions this record cites: which tables are in doubt is unchanged, only the remedy's
words.

Decision: `gluedOnLine` says where GitHub makes each link that runs into a span on the remedy's line - `scheme`, `www`,
or `both` where links of each kind do - and the remedy names that place (`UNGLUE`, corpus.mjs): "write a backslash before
the `:` after that address's `http`, `https` or `ftp`, and escape each `<` of the raw HTML that starts at line N"; for a
`www.` with no scheme, "before the dot after that address's `www`"; for both, "before the `:` after the `http`, `https`
or `ftp` of each such address, or before the dot after its `www` where it has none". Followed so, the kit judges the
table, each shape (scheme, `www.` alone, a port, ftp, both on one line). The reason's words are unchanged.

Rejected alternatives:

- **Keep both places and add "the first, for an address with a scheme".** Two places to choose from, where the reader
  already knows the one that works.
- **Name the port's `:` as a third place.** A backslash there leaves the link made at the scheme, as the dot does.

Consequences: a row written so before is refused with words that, followed, get the next row written for every shape
the reader reads; where the span in doubt is another on the line than the one a link runs into, the remedy still asks
for that backslash, as the amendment above says.

Trigger to revisit: as the amendment above's.

## Amendment, 2026-11-10 - the reader's words say what GitHub shows: a table one column off, past a carriage return or a list marker, and the line a table ends at

The reader residuals left after #441's reviews named decision 5's words wrong in five shapes, decision 1's `endUnsure`
short of its own "first", and the 2026-11-08 amendment's raw text worded by the wrong rendering. Words only: each
shape is refused, or judged, as before - no problem is added or dropped where a table is read or refused - and the
writers refuse in the same words (ADR-0204). A bug fix under ADR-0117: no new check, flag, error code or format.

- **A lazy header one column off.** Decision 5 names a lazy header's leading space as the empty first cell GitHub
  reads (F5). Where that cell makes the header's count the delimiter row's, GitHub makes the table, one column off
  (the frozen render bf1fb7e822bd46aea23f, both modes: a header of an empty cell, then `ID`), and the reader said
  "heads no table on GitHub", with a remedy - indent the header as the delimiter row is - that left the counts
  apart. It says "heads a table GitHub shows one column off", that the delimiter row, one cell longer than the
  header as written, makes the table, and to drop that cell too; the writers say the table "is shown on GitHub one
  column off" (`notATable`'s third value, `shows`).
- **No words for a block quote's lazy header.** `notATable` named a lazy header below a block quote's paragraph, and
  no input reached it: the delimiter row of such a table stands on a `>` line, which the header search never takes.
  The writers named the table GitHub makes there as one on a list item's marker line (`unreadShape` read the
  header's line for `>`); they read the delimiter row's line too, and name a block quote.
- **A delimiter row led by a list marker.** `- | - | -` below a header opens a list item (cmark-gfm's `blocks.c`
  opens it before it tries a table), so GitHub makes no table, and the reason given was "GitHub does not read it as
  a table", with a blank line above the header for remedy, which changes nothing. The marker is named, and the
  remedy is to start the row with a pipe (`why` 'marker').
- **A carriage return alone, by the line it stands on.** Decision 5's "a carriage return alone stands in either
  line" said "heads no table" where GitHub makes a table at that line all the same - past a carriage return before
  the header, or one more after the delimiter row (review D's G7 and G7b, rendered 2026-11-07: the table, and a
  header with no rows) - and named the header and the delimiter row alike; the writers said "its lines end with a
  carriage return alone" there. The reader now says which (`crInOf`): 'line' where the carriage return ends a line
  that text goes on past - the one line the header and the delimiter row stand on, or text beside either on its
  line, as in a file whose lines end with one - named "its lines end with a carriage return alone", to end them
  with LF or CR LF, as before; the header's, the delimiter row's, or both, where nothing else stands on that line,
  one carriage return too many, named so, to remove it. Where GitHub makes a table there, the reader says the table
  cannot be judged, as the writers did.
- **The line a table ends at.** Decision 5 names the line that ends the rows where GitHub shows it apart from the
  table. A pipe-bearing line that splits to another count than the header's was named by its cells - "does not start
  with |, ... add the leading pipe" - where what ended the table on GitHub was the column it stands at below a table
  in a list item or a footnote, its indentation 4 past the table, or a carriage return alone in it, whose raw
  character the words printed, moving a terminal's cursor back over them. Each is named by what ends it now; a
  carriage return alone in a name the words quote is a space (`crFree`), and a row's first cell is cut at 40
  characters, as the line's own is. A footnote definition, and a row past the cells GitHub fills in (cmark-gfm's
  `MAX_AUTOCOMPLETED_CELLS`, 0x80000: 524,288), end a table at a row-shaped line the reader stopped at and did not
  name, while each row below was named as standing after a line "which is not a row": that line is named now where
  a row the stray-row scan names stands right below it (`endWhy` 'footnote', 'cap'), and the rows run on below it
  are its consequence, as decision 5 has it.
- **The first doubt is the first in the file.** Decision 1's `endUnsure`, "the first of those that leaves the body's
  end in doubt", kept a doubt the block pass sets - a `<select>` an HTML block leaves open, a paragraph GitHub may
  write inside a tag - over a text in doubt above it, which the inline pass, run after the block pass, finds; the
  end of the file was refused in the words of the later one. It is the first in the file now, of the two; so is a
  footnote definition's, which leaves every footnote GitHub shows after it in doubt.
- **The rendering that reads raw text.** The amendment of 2026-11-08 reads the raw text a filtered tag opens by
  either rendering's name for it, and a record of it was worded "the browser reads" whichever rendering's it was.
  Past a vertical tab, a quote mark or `=` after the name, only GitHub's markdown rendering reads the name so (the
  browser's name runs on), and the words say so (`markdown`; found fixing the re-review of 934a194, C37-F1).
- **Measured.** ADR-0239's frozen corpus, 4,529 pages: the same verdict on every page - the table read, judged or
  refused, its line and row IDs, the writers' record's kind and line, the problems' kinds - 0 false passes, and the
  same 161 over-refusals, each named. The words moved on 77 pages: 63 a raw-text tag only the markdown rendering
  reads; 6 a carriage return alone beside a header or a delimiter row; 5 a name with its carriage returns as spaces;
  one each a lazy header one column off, a line at the item's column, and a line holding a carriage return. 110 more
  carry the line a carriage return stands on in the writers' record (`crIn`), their words as before. The worktree's
  1,231 Markdown files read alike for each of the kit's headers.

Rejected alternatives:

- **Remove the carriage return, wherever it stands in the header's line.** Where text stands before the header on
  its line - 92 pages of the frozen corpus - that joins the two lines, and the header is no header; there the
  carriage return is a line end, and the old words were right.
- **Name a lazy header below a block quote's paragraph in the reader, and a row-shaped footnote definition or a row
  past the cap with nothing below it.** GitHub shows no table, or no row, there either, and naming them adds a
  refusal where none was: a verdict, not words. Left open.
- **Name a table's own doubt by the first in the file too.** A table past both a text in doubt and an HTML block's
  `<select>` is named with the record that marked its line first, the block pass's; both are true causes, and the
  remedy of either leaves the other named on the next run. The end of the file has decision 1's rule.

Trigger to revisit: as the amendments above; or a render of a carriage return alone beside a header that reads
otherwise than `crInOf`; or a gate batch that draws a delimiter row led by a list marker, a footnote definition or a
cap ending a table, and reads otherwise.

## Amendment, 2026-11-10 - a later table GitHub hides, and the end of the file it does not show past the table read, put the page in doubt; an `<svg>` or a `<math>` left open is read, and a tag in a cell is read where it ends the table

The reader gate's second batch of 2,000 random pages (ADR-0239, amended 2026-11-10) held, against the reader at
b228080, four pages of a class the gate's sentinel clause had excused, with three of the first batch's: the reader
judges an earlier table led by an `ID` cell - an archived copy, or a table of another kind - which GitHub shows with
the reader's rows, while below it a block the file never closes (`<SCRIPT`, a fence, `<span x='` and a fence, a
`<script>` whose end tag lacks its `>`, a comment), or an HTML block with no blank line above the table, hides the
live table and the sentinel. It held one page of a shape no ADR named: an `<svg` in an HTML block, then a paragraph, a
thematic break and an HTML block above the table, where GitHub's markdown rendering shows nothing after the break.
Probed further (V8, rendered on 2026-11-10), the shape hides what follows a break below the table too, while the
table shows: a marker there, which the gate's rule owes, was hidden, and the reader judged the table - as it judged one
above a comment, a `<script>` or another block never closed after the table, though no page of the corpus holds a
marker or the sentinel past one. And the batch held eleven tables that GitHub showed whole and the reader refuses
since the amendment that reads a tag of a table's part in a cell: such a tag in a row's last cell. The re-review of
b228080 (2026-11-10), the commit of that amendment, found four medium false passes, none a regression (C37f-F1 to F4:
`</td>` then `<table>` in one cell; `<table><table></table></table>`; a `<template>` a cell leaves open, in gfm; a tag
that ends a table not led by `ID`, then a `<select>`), a new over-refusal (C37f-F6: `<table><table></table>`), the
words of one refusal (C37f-F7) and two mutants its tests let pass (C37f-F8). Every shape below was rendered in both
of `gh api markdown`'s modes on 2026-11-09 or 2026-11-10, but the blocks the end of the file names, which the reader
read as never closed before (ADR-0204, decision 1). The later table and the end of the file are refusals of their own
(`TABLE_HIDDEN` with the kinds `later` and `end`), which the freeze reads as checks; the rest are decision 8's
refusals in words of their own. Read either way, the freeze is lifted for these
items by the owner's instruction of 2026-11-06 to do every fix the audits found
(`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4); the choices are the lead's decisions 2 to 5 and 10 of 2026-11-10
(`fetchproof-reader-gate-g3-decisions.md`), on the phase-1 pull request's list for the owner.

- **A later table GitHub hides puts the page in doubt** (the lead's decision 2). After the table the checks read, in
  GitHub's order - the body by line, then the footnotes - the first table the header search would take as well (led
  by `ID`, or with the header's columns) that GitHub hides is named (`readTable`, a `table-split` problem), and the
  writers refuse (`TABLE_HIDDEN`, `later`): one a block the file never closes holds (a comment, a fence, an HTML block,
  a tag, or a comment cut off where its container ends), one that stands inside an HTML block (GitHub writes it out as
  text), and one decision 8 says GitHub may hide - the last only where no table before it is in doubt already, as for a
  second table (ADR-0206): decision 8 names the first in doubt, and its remedy settles the rest. The words are "`| ID |
  ...` heads a table after the table at line N that the checks read, and GitHub hides it" (or "cannot be judged"),
  with why and the block's own remedy. The checks read the table above it, and the file may mean the one GitHub hides:
  a gate that passes on an archived copy keeps every check off the live table (the batch's four pages and the first
  batch's three, refused now). Not named, as before: a table in a comment that is closed or in a fence that is closed -
  a copy kept for the record, as ADR-0206's remedy keeps one, or an example - and one in a footnote definition nothing
  refers to. This narrows ADR-0206's decision 3 (amended 2026-11-10). Measured over ADR-0239's corpus, it adds 66
  over-refusals on the frozen pages and none on the batch or the seeds, each a page where GitHub shows the table read
  and hides the later one or shows it cut short, named in ADR-0239's list: 61 where a block never closed hides it on a
  page that holds no sentinel line, two inside an HTML block, one that a tag left open may hide, and two the reader
  cannot judge that GitHub shows cut short. Two tests change with it: a footnote's copy that a comment the body never
  closes hides, and a table that a tag left open takes in, were left alone; the writers refuse beside each now.
- **The end of the file past the table read, which GitHub does not show as Markdown, puts the page in doubt** (the
  lead's decision 10). The gate's rule owes, in each mode, the sentinel paragraph and every marker a page holds below
  the table read (ADR-0239), and a block the body never closes below the table takes them in on GitHub while the table
  and a row written to it show. Now the first line past the table's last row that starts such a block - a comment (one
  reopened, or cut off where its container ends, too), a tag, a fence, an HTML block of type 1 (`<pre>` too), 3, 4 or
  5 - or decision 8's doubt there (`endUnsure`: raw HTML that leaves the browser in a comment, a quoted value or raw
  text, or an `<svg>` or a `<math>` an HTML block left open, past a thematic break or a void element below the table)
  is named (`readTable`, a `table-split` problem), and the writers refuse (`TABLE_HIDDEN`, `end`), with the block's
  remedy - close it where it should end - or the doubt's. The words are "the end of the file, past the table at line N
  that the checks read, is not shown as Markdown on GitHub" (or "cannot be judged"), with why. A fence or a `<pre>`
  shows the rest as code or as text, but no paragraph in it, so the sentinel paragraph is not shown there either. A
  block closed before the end of the file, and an `<svg>` left open with no break or void element after the table, are
  judged as before. The table is read in the file's order, as the gate reads markers: a body block never closed below
  a footnote definition that holds the table read is refused, though GitHub shows the footnotes after the body. With no
  table read, the end of the file was refused so already (ADR-0204, decision 1); this takes back ADR-0204's leave to
  write into a table above a block never closed (amended 2026-11-10). Measured over ADR-0239's corpus, it adds 19
  over-refusals on the frozen pages and none on the batch or the seeds, each on a page that holds no sentinel line and
  no marker, named in ADR-0239's list: 15 where the table stands in a footnote definition above a block the body never
  closes (eight HTML blocks of type 1, two each of types 3, 4 and 5, and a fence that holds the live table below an
  archived copy in the footnote), two blocks never closed below a table in the body, and two raw `<title>` tags below
  one. Not covered, and in the trigger below: a comment or a tag a footnote definition leaves open, or its raw HTML in
  doubt, which hides the footnotes GitHub shows after it - ten frozen pages would be refused, each an over-refusal, and
  no page of the corpus holds a marker there. Three tests change with it: ADR-0204's write into a table above a fence
  never closed, I-F1's raw `<title>` below the table (BD), and C37e-F2's 6,000 list items, whose last bogus comment
  is left open at the end of the file.
- **An `<svg>` or a `<math>` an HTML block leaves open** (the lead's decision 3). GitHub's own processing of the HTML it
  writes reads these elements apart from the browser. Rendered in both modes (25 shapes, 2026-11-10): where an HTML
  block leaves one open - no end tag of its name in an HTML block after it, and not written `<svg/>` - GitHub writes
  nothing it shows after the next void element an HTML block holds (`<hr>`, `<br>`, `<img>`; `<hr/>` in the markdown
  rendering only), in either mode, and in its markdown rendering nothing after the next thematic break, whatever stands
  between (a paragraph, two, a heading, a list, a quote, `***` or `___`). The batch's page is that shape. An `<svg>` in
  a paragraph, one closed in its own block or a later one, and a void element in the block that opens it or in a
  paragraph leave what follows as the reader read it (rendered). The reader notes the element an HTML block leaves open
  (`feedHtml`, `foreign`), and the tables after such a void element, or such a break, are in doubt (`why` 'foreign'),
  with the remedy to close the element with its end tag inside its block. The sweep's page below an HTML block of
  `</svg>` then `<svg>` (ADR-0239, decision 5) is this shape: its second table, past an `<img>` block, is named in
  these words now.
- **A tag in a cell, read where it ends the table** (C37f-F1, F2 and F6). The cell's own end tag - `</td>` in a row,
  `</th>` in the header - leaves the browser in the row (the HTML standard's "in row" mode), where a `<table>` ends the
  table: GitHub cut the row and wrote the rest as loose text (P1, P3), and in the last cell the table stands whole
  while the row a writer adds lands outside it (P2: rendered with the row `appendRow` writes, which neither mode
  showed). `</th>` in a row and `</td>` in the header are dropped (P9, P8: shown whole). Tables do not nest directly:
  in the table a cell opens, a `<table>` closes it and opens another, and only a caption holds one, so in
  `<table><table></table></table>` the last `</table>` ends GitHub's table (N1, and past a closed caption N2; in the
  last row, N3 as P2), while `<table><table></table>` stands whole (Q22, which that amendment refused: judged
  now). `cellTag` keeps a level for each table open in the cell, with whether its caption is open, and where the
  browser is past the cell's own end tag (`mode`); a tag that ends the table there is the cell's part, in words of its
  own: "it ends the table there, past the end of its cell or its row before it".
- **A `<template>` a cell leaves open** (C37f-F3). The browser reads what follows it by the rules of a document's head
  and takes the cells, rows and tables GitHub writes after it into that element, up to its end tag (gfm dropped U-02:
  TM1, TM3); GitHub's markdown rendering reads it as any element (shown). The reader reads it as raw text is read: the
  table it stands in and the tables after it are in doubt, with the remedy to escape its `<`.
- **A `<select>` past a tag that ended its table** (C37f-F4). A cell's tag that ends its table - `</table>`, or a
  `<table>` past the cell's end - leaves the rest of that table's cells outside any table, where no cell's end closes a
  `<select>`, and the browser drops the tables GitHub writes after it until the select is closed (S1 to S3; S3 in a
  table not led by `ID`: no unknowns table in either mode). The reader reads that table's later cells as no cell's
  (`endedTables`) and names the select with the tag that ended the table, whose `<` the remedy escapes.
- **The two readings of a cell start alike** (C37f-F7). GitHub's markdown rendering's reading of a cell starts from the
  browser's at the first markup the two may read apart (`mdFrom`), so a `<table>` both read alike before it is open to
  both: Q31 (`<table></table` and a vertical tab before its `>`), which gfm cuts and the markdown rendering shows
  whole, is refused in the browser's words ("it opens a table inside the cell"), not in the markdown rendering's.
- **A tag in a row's last cell that ends only that cell or the row** (the lead's decision 4). Past the cell's own end,
  a start tag of `td` or `th` adds a cell at the row's end, and one of a caption, a column, a column group or a row
  group, `</tbody>` or `</tr>`, ends the row; the row GitHub writes next is a row of the table, as written. The batch's
  eleven pages and the ten tags written so (and two after each other) were each rendered with the row `appendRow`
  writes below the last row: both modes showed it in the table. The reader judges them now (`last`). Refused still:
  `<tr>` there (an empty row comes first, rendered so), and by the standard's rules a cell past a tag that ended the
  row, and a tag in a row with fewer cells than the header, which GitHub fills in after it.
- **Read more strictly than GitHub, and named here** (decision 8's "errs to a refusal"): a void element after an
  `<svg>` left open other than the three rendered so (W5: an `<input>` in a later HTML block, shown in both modes); a
  tag of a table's part in the header's last cell (rendered: `<tbody>`, shown whole); the 66 frozen pages of the later
  table above, and the 19 of the end of the file, by design; a tag left open below the table, which the browser ends at
  the next `>` or quote mark GitHub writes, and a bogus comment it ends at the next `>`; and in the last row, a tag that
  ends the table after its rows (P2, N3), where GitHub shows the table whole but not the row a writer adds.
- **The tests** (C37f-F8). The re-review's mutants fail them now: a remedy placed past escaped pipes (`cellPlace`
  without its escaped-pipe step: Q7), and a footnote definition whose thematic break or list another block follows
  (`taker` never cleared: K7, K9 and K10, which GitHub shows, are judged).
- **Measured.** ADR-0239's corpus, now 6,573 pages with the batch's 2,000 and the re-review's 44: no false pass, where
  the code before had 22 (the first batch's three of the class above, the batch's five, and 14 of the re-review's), and
  360 over-refusals, each named. The repository's 800 Markdown files (`research/raw/` aside) read as before, for each of
  the kit's headers. The writers write each new shape with its `<` escaped already (ADR-0207, amended 2026-11-10).

Rejected alternatives:

- **Leave a hidden later table alone**, as ADR-0206's decision 3 did: the checks pass on the copy GitHub shows and keep
  every check off the live table it hides - the gate's false passes above, which its sentinel clause had excused.
- **Name only a later table with the unknowns table's columns, or one holding an OPEN row**: which table the file means
  is the operator's call, and the header search takes any table led by `ID` (the batch's g3-b2-9 reads an empty
  `| ID | | | | |` first).
- **Name only a later table a block never closed holds**: two of the first batch's three stand inside an HTML block.
- **The batch page's shape alone** (a paragraph, a break and an HTML block after the `<svg>`): the renders show the
  break alone does it in the markdown rendering, and a void element in an HTML block in both.
- **Refuse any `<svg>` or `<math>` an HTML block holds**: one closed in its block, or written `<svg/>`, is shown as
  written.
- **Model what a `<template>` or a foreign element holds**: decision 8 - the doubt is enough, and the remedy costs one
  `&lt;` or one end tag.
- **Count a `<table>` in the table a cell opened as the cell's part, and name Q22 under decision 8** (the re-review's
  second option for F2 and F6): GitHub shows Q22 whole, and the levels follow the standard.
- **Keep refusing a tag of a table's part in a row's last cell**: the eleven pages and the ten tags show the table whole
  with the row a writer adds.
- **Narrow the gate's sentinel clause to blocks that start in the table, and leave the end of the file alone** (the
  other option the writer put to the lead for decision 10): the gate's test reads only GitHub's verdicts and cannot
  say where a block starts, so the narrowing would rest on the reader's own model, which is what the gate checks.
- **Leave a fence or a `<pre>` never closed below the table alone**, as GitHub shows the rest as code or as text: no
  paragraph is shown in it, so the gate owes a sentinel paragraph that is not there, and a live table in it is no
  table (the frozen page whose fence holds one below a footnote's archived copy).
- **Read the end of the file past a footnote's table in GitHub's order**, the footnotes after the body: the gate reads
  the markers below the table in the file's order, and the 15 footnote pages above are the cost, named.

Trigger to revisit: as the amendments above; or a page where the reader names a later table hidden that GitHub shows
(the batch's g3-b2-1493 is one, refused for a row-shaped line as well: a tag the reader reads as never closed, in a
list item and a footnote definition past a vertical tab, which GitHub ends); or a render of an `<svg>` or a `<math>`
left open that reads otherwise than `foreign`; or a page where a construct a footnote definition leaves open hides a
marker or the sentinel past the table read, which the end of the file does not cover; or the gate's next batch.

## Amendment, 2026-11-10 - a line is the file's, and GitHub's is said beside it where a carriage return alone makes them differ

The reader residuals (2026-11-10): the writers named a table GitHub makes past a carriage return alone at GitHub's line
count, and the reader at the file's - a carriage return alone before the header (review D's G7) was line 3 in hygiene's
`table-split` and "the table at line 4" in the writers' refusal - and the reader named such a table, standing before the
table it reads, at GitHub's count, hygiene's `path:line` with it. A bug fix under ADR-0117: words, and the line a problem
and a refusal name; no problem is added or dropped.

Decision: every line the reader and the writers name is the file's, counted at LF, as git, `grep -n` and every other
line the kit names count it; where a carriage return alone before a table GitHub makes moves GitHub's count, the words
say GitHub's beside it - "(line 4 as GitHub counts lines, a carriage return alone ending one)" - and the writers' record
carries it (`gline`).

Rejected alternatives:

- **GitHub's count everywhere.** Every other line the kit names - hygiene's `path:line`, a check's, the ledger's - is the
  file's, so one file would be read in two counts, and a line GitHub makes no table at would need a count of its own.
- **The numbers as they were, with words saying which count each is.** Hygiene's `path:line` for the reader's table
  before the one it reads would still be GitHub's count, with no word beside it.

Consequences: the reader and the writers name a table past a carriage return alone at one line. Whether a table is
read, refused or judged does not change: the line a problem and a refusal name moves, and only where the two counts
differ.

## Amendment, 2026-11-10 - batch 3 of the reader gate: the footnotes past the table read are read in the order GitHub shows them, a footnote GitHub drops is named, and the fresh-eyes review of 80f74ad's six findings

The reader gate's third batch of 2,000 random pages (ADR-0239, amended 2026-11-10: batch 3 of the reader gate) held,
against the reader at 80f74ad, 24 false-pass pages (45 page-modes) in five classes, and 130 tables GitHub showed whole
that the reader refuses, nine of a shape no ADR named. The fresh-eyes review of 80f74ad (2026-11-10), the commit of the
amendment above, found six more: three shapes the reader judged where GitHub hid the table or the sentinel, one a
regression (F1 to F3), the end of the file read from the blocks at the top level only (F4), and two over-refusals the
amendment above made, one with a remedy that, followed, left the page refused (F5, F6). Every shape below was rendered
in both of `gh api markdown`'s modes on 2026-11-10, but those named as read by the standard's rules. The footnotes
past the table read and a footnote GitHub drops are refusals of the `end` kind in words of their own (`TABLE_HIDDEN`,
`end`), which the freeze reads as checks; the rest are decision 8's refusals, or the reader reading what it misread.
Read either way, the freeze is lifted for these items by the owner's instruction of 2026-11-06 to do every fix the
audits found (`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of
2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4); the choices are the lead's decisions 13 and 15 of
2026-11-10 (`fetchproof-reader-gate-g3-decisions.md`), on the phase-1 pull request's list for the owner.

- **The footnotes past the table read are read in the order GitHub shows them** (the lead's decision 13; class A, 17
  pages: the case the amendment above left to its trigger). GitHub writes the footnote definitions below the body, in
  the order of their first reference, and one that leaves a comment open - `<!--` as its text or in a paragraph it
  continues, or past a `<?x >` the browser ends at its first `>` - or a tag hides everything GitHub writes after it:
  the rest of its own definition and every footnote after it, wherever the definitions stand in the file. The block
  pass now notes the first such construct in that order, or the first a footnote's raw HTML leaves in doubt
  (`hiddenLines`, `noteEnd`); where the table read stands in the body, or in a footnote before that one, and GitHub
  shows a footnote line after it, the footnotes are named (`readTable`, a `table-split` problem) and the writers
  refuse (`TABLE_HIDDEN`, `end`): "the footnotes past the table at line N that the checks read are not shown as
  Markdown on GitHub" (or "cannot be judged"), with why - "GitHub shows the footnotes below the body, in the order of
  their first reference, and in the footnote definition at line M ..." - and the remedy to close it inside its
  definition, or the doubt's. One with nothing GitHub shows after it, the last in that order, hides nothing and is
  judged. The body's end of the file is read in the file's order, as before.
- **A footnote definition GitHub drops, past the table read, is named** (decision 13; class B, 2 pages). GitHub writes
  no definition that no reference it reads names - a reference inside a comment or an HTML block, which GitHub writes
  as it stands, is none, as the reader read it already - and none that repeats a label. The reader judged the table
  above such a definition, which may hold what the file means. Now the first past the table's last row is named and
  the writers refuse (`end`): "the end of the file past the table at line N that the checks read is not all shown on
  GitHub: a footnote definition that starts at line M and that nothing refers to, which GitHub drops - refer to it from
  the text, or remove it" (a repeated label: give it a label of its own, or remove it). One above the table is left as
  it was: the gate's rule owes what stands below the table.
- **A `</table>` past a part that left the table open ends it** (class C, 3 pages: the residual of C37f-F4). In a cell,
  `</tr></table>`, `</tbody></table>` and their kin end the table at the `</table>`, as `</table>` alone does, and a
  `<select>` after it takes in what GitHub writes next; `cellTag` read the first part alone and left the table open.
  Now, past a part that leaves the table open, it follows where the browser is (`after`: in a cell it added, a caption,
  the table, or a table nested in either), and a `</table>`, or a `<table>` in the table, ends the table there. The
  select is named past the tag that ended the table (`endTag`), whose `<` the remedy escapes: escaping the part before
  it would leave the table ended all the same.
- **An `<svg>` a list item's processing instruction hides from one reading is kept** (class D, 1 page, in mode
  markdown). After `- <?x`, the reader read the next HTML block a second way, as GitHub's markdown rendering reads it,
  and kept the `<svg>` that reading left open only there, so the amendment above's thematic break did not put the
  table in doubt. The block keeps it now (`endHtml` takes the second reading's `foreign`).
- **A line shaped like a delimiter row below the delimiter row is a row** (class E, 1 page). GitHub shows
  `| --- | --- |` there as a row of dashes; the reader skipped it and read a row fewer. It reads it now, as GitHub does.
- **The cell a `<td>` or a `<th>` adds in a row's last cell ends at its own end tag** (F1, a regression of the
  amendment above). `</th>` closed the `<th>` there, which the reader did not take as the cell's end, so a `<table>`
  after it was read as nested while the browser is in the row, where it ends the table (C10; C10LA, with the row
  `appendRow` writes; C13: GitHub cut the table in both modes). `cellTag` notes the cell such a tag adds (`own`) and
  takes its end tag as the cell's.
- **A `<template>` past a `</table>` that ended its table** (F2). In a later cell of that table, which the reader reads
  as no cell's, the template rule was off, and gfm showed neither the unknowns table nor the sentinel (T1, T2). It is
  read there too (`past`), and the tables after it are in doubt.
- **An `<svg>` closes itself only at a `/` outside a value, and an end tag ends it only where both readings name it**
  (F3). In `<svg x=a/>` the `/` is the unquoted value's and the element stays open (F20, both modes); in `</svg` and a
  vertical tab the browser reads another name than libxml2 (F22, gfm). `feedHtml` takes a self-closing `/` only from
  the state before an attribute, and clears `foreign` only where both readings name its element.
- **A block a list item or a block quote leaves open at the end of the file** (F4). A fence or an HTML block of type 1
  or 3 to 5 left open there takes in the rest of the file as one at the top level does (E1, E3: the sentinel paragraph
  shown as code or text). The block pass notes it (`tail`, where no footnote follows), and the end of the file past the
  table read is refused as for one at the top level; the later-table check reads it so too.
- **A paragraph's `</svg>` closes an `<svg>` an HTML block left open** (F5, a regression of the amendment above). A
  drawing with a blank line in it is closed by the `</svg>` its next paragraph holds (F10, F10B: shown whole), which
  the reader did not read. `closePara` reads that end tag now (`closesForeign`); with none, the element stays open
  (F10N).
- **A later table in a `<pre>`, a `<script>` or another block that ends at its end tag or marker** (F6, a regression
  of the amendment above). Such a block (types 1 and 3 to 5) closed below the table read holds a copy or an example
  GitHub does not show as a table, as a closed fence does, and a blank line, the remedy the reader gave, does not end
  it (L2R: refused word for word with the remedy followed). It is judged now; one in an HTML block a blank line ends
  (types 6 and 7) is named as before, with that remedy (L1). (Corrected in place, 2026-11-13, by the amendment for the
  re-review of 4b51608: this said GitHub shows such a copy as text, which it does not do from a `<?`, a `<!X` or a
  `<![CDATA[` to the first `>` after it, which the browser hides. Since batch 4 such a block exempts a table only where
  it holds nothing else: the amendment for batch 4, class 3.)
- **Read more strictly than GitHub, and named here** (decision 8's "errs to a refusal", each page in ADR-0239's list
  under this amendment's name): a comment or a tag a footnote definition leaves open, or its raw HTML in doubt, past
  the table read, before footnote lines that hold no marker (19 frozen pages and 20 of the batch); a footnote
  definition GitHub drops past the table read that holds no marker (nine frozen pages, one a map whose topic line is
  `[^1]: a footnote topic`); a `<table>` in a cell with a row the cell opens and closes, which GitHub shows inside that
  cell (one frozen page and three of the batch, which the gate's reading of the verdicts counted otherwise before:
  ADR-0239, amended 2026-11-10); in the last row, a `<table>` the last cell leaves open, which GitHub shows inside the
  cell while a row a writer adds would go into the inner table (three of the batch; the row by the standard's rules,
  not rendered); a `<template>` a cell leaves open with nothing after it in its table (five of the batch, and the
  review's T0); a `<title>` in the text of a processing instruction or an attribute value in a cell, which GitHub
  drops (one); a `<math` or an `<svg` with no `>` in an HTML block, whose attributes take in the thematic break after
  it, so the markdown rendering shows what follows (one); and a fence a block quote leaves open at the end of the
  file, which GitHub shows as code with the sentinel line (the review's E2; the gate reads no line led by `>` as the
  sentinel).
- **Measured.** ADR-0239's corpus, now 6,631 pages: no false pass, where the reader at 80f74ad had 33 (the batch's 24
  and nine of the review's pages); 406 over-refusals, each named - 359 of the 360 named before (the other, a later
  table in a closed `<pre>`, is judged now: F6) and 47 new (29 frozen, 15 of the batch, three of the review's). The
  batch read whole: no false pass, 151 over-refusals, each of a shape named. The repository's 812 Markdown files
  (`research/raw/` aside) read as before, for each of the kit's headers. The writers write each new shape escaped
  (ADR-0207, amended 2026-11-10).

Rejected alternatives:

- **Leave the gap open** (a construct a footnote leaves open, read in the file's order, as the amendment above did):
  the batch's 17 pages are its false passes, and the order is GitHub's (the lead's decision 13).
- **Refuse wherever a footnote leaves a construct open, shown after it or not**: one with nothing shown after it hides
  nothing; without that test (`shownAfter`) 29 frozen and 11 batch pages more were refused.
- **Name a dropped definition only where its reference stands in raw HTML** (the batch's two pages): which definitions
  GitHub drops is the reader's to tell, the file may mean any of them, and the remedy costs a reference or a line.
- **Keep naming the part a select follows** (class C's words as they were): its remedy, followed, leaves the
  `</table>` ending the table and the page refused, as F6's did.
- **Judge a `<table>` with rows a cell closes** (the four pages above): the rows the browser builds in the cell are
  that table's, and the amendment above's `rows` rule errs to a refusal; decision 15 corrected the gate's reading of
  the verdicts, not the reader, and relaxing the rule is the lead's question.
- **Exempt a closed HTML block of type 6 or 7 as F6's types are** (the review's other option): a blank line ends one,
  so a table in it with none above it is one GitHub hides by accident, the second batch's class the amendment above
  refuses.

Trigger to revisit: as the amendments above; or a render where a footnote after one that leaves a construct open is
shown; or a render of a `<table>` with rows in a cell, or of the row a writer adds below a last cell's open `<table>`,
that reads otherwise; or a project of the kit's own where a footnote definition nothing refers to stands below a
table; or the gate's next batch.

## Amendment, 2026-11-13 - batch 4 of the reader gate: an `<svg>` and a void element in one HTML block, an `<svg>` end tag GitHub's gfm rendering does not close at, a line with no `|` straight under a table, a table a tag left open takes in, and a later table in a closed block that holds other text

The reader gate's fourth batch of 2,000 random pages (ADR-0239, amended 2026-11-13: batch 4 of the reader gate) held,
against the reader at 2a94f04, seven false-pass pages (11 page-modes) in three classes, and 121 tables GitHub showed
whole that the reader refuses, eleven of a shape no ADR named. The batch's own probes rendered 19 pages more, and the
fix's 15 (2026-11-13), to settle each class and where it ends. Every shape below was rendered in both of `gh api
markdown`'s modes on 2026-11-10 or 2026-11-13, but those named as read by the standard's rules. They are decision 8's
refusals, or the reader reading a row GitHub shows (class 2), which the freeze reads as checks: read either way, the
freeze is lifted for these items by the owner's instruction of 2026-11-06 to do every fix the audits found
(`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4); the choices are the lead's decisions 17 to 19
(`fetchproof-reader-gate-g3-decisions.md`), on the phase-1 pull request's list for the owner.

- **An `<svg>` and a void element in one HTML block** (class 1: g3-b4-25 and 1249, both modes, and the batch's
  variants). `<div><svg>` and an `<hr>`, a `<br>` or an `<img>` in the same block hid what GitHub wrote after the void
  element, in both modes; the reader read a void element past an `<svg>` only in a later block (the amendment of
  2026-11-10 above). Now a void element a block holds past its own `<svg>` or `<math>` start tag, before an end tag
  closes it, puts what follows in doubt (`same`), with the remedy to close the element before it. An end tag of an
  element the block opened above the svg, after the void element, ends that: `<div><svg><img src="x.png"></div>`
  showed the table below it (the second batch's W4, judged as before); one of an element closed before the svg does
  not (not rendered: read on the safe side). The amendment for the re-review of 4b51608 withdraws this: no end tag
  ends it now, and W4 is refused, named (C60-F2).
- **An end tag GitHub's gfm rendering does not close an `<svg>` at** (g3-b4-1864's page, gfm; 709 and 1866 alike).
  `</svg >`, and `</svg` with a tab or a form feed before its `>`, closed an `<svg>` an HTML block left open in GitHub's
  markdown rendering and not in its gfm rendering, which hid the table below a later `<hr>`; `</svg>`, `</SVG>` and a
  form feed before `</svg>` closed it in both (eight pages rendered on 2026-11-13). Now an end tag both readings name
  closes it in the gfm rendering only with its `>` straight after its name, and one with an attribute or a `/` there
  is read as the spellings rendered (not rendered in raw HTML: those pages wrote it as a line GitHub escapes, which
  closes nothing). Past such an end tag the gfm rendering alone holds it open (`gfm`): a later void element is named
  with the end tag, whose remedy writes it `</svg>`, and a thematic break, past which only the markdown rendering
  hides anything, hides nothing (g3-b4-820, judged as before). (Corrected in place, 2026-11-13, by the amendment for
  the re-review of 4b51608: this did not hold where a block between opened an `<svg>` of its own, which took the place
  of the one the gfm rendering alone held open, G1 and G3; it holds since that amendment counts them, C60-F1 and F7.)
  (Corrected in place, 2026-11-15, by the amendment for the re-review of 287c45e: nor where a `<div>` opened inside
  the svg is open at the end tag, which the markdown rendering then closes nothing at either, so a thematic break hid
  the table, K6, C68-F10; that rendering's stack reads it now.)
- **A line with no `|` straight under a table is a row** (class 2, the lead's decision 17: g3-b4-1122). GitHub
  continues a table with any line that starts no block of its own, a line with no `|` too, its text in the first cell
  (the GFM spec's own example of where a table ends); the reader ended the table there and judged it while GitHub
  showed a row more, and the rows below it. Now such a line of plain text - ASCII letters, digits, spaces and the
  punctuation no inline syntax takes, as the gate compares a cell - is a row of the table: named (`table-arity`, with
  the blank line it lacks), its text the row's ID, which the checks read as any row's, and the rows below it are the
  table's. A line holding any other character ends the table, named (`prose`) by the first: the kit does not read its
  first cell as text GitHub shows as typed. GitHub shows Markdown, raw HTML and an entity otherwise, and a colon, a
  letter past ASCII or an em dash as typed, which the kit does not read so (corrected in place, 2026-11-13, by the
  amendment for the re-review of 4b51608: this said such a line holds Markdown, raw HTML or an entity, and that no check
  could read its first cell as GitHub shows it; C60-F5). A pipe-bearing line of another number of cells that does not
  start with `|` ends it as before.
- **A table a tag left open takes in** (g3-b4-702 and 1643, gfm; the batch read them as class 2, but their line with
  no `|` was not the cause: written as rows, they were judged as well). The table GitHub writes first after an HTML
  block that leaves a tag open is in that tag: the browser reads its `<table>` start tag as part of the tag, so it
  builds no table there, and that table's cells are no cells (`eaten`): a `<select>` in one is closed by no cell's
  end, and a `<template>` takes in what GitHub writes after it, both named with the tag left open, whose remedy closes
  it in its block. A table GitHub writes after something else past such a tag - a block, the end of a list item - is
  built (`built`): what GitHub wrote first ended the tag, and its cells are cells, where a `</table>` and a
  `<template>` are read as in any table (rendered: the two pages; the `eaten` shapes alone again on 2026-11-13).
- **A later table in a closed block that holds other text** (class 3: g3-b4-480, both modes). The exemption of the
  amendment above (F6) - a later table in a block that ends at its end tag or marker is a copy GitHub does not show as
  a table - and of a closed comment and a closed fence before it held wherever the block closed: a `<SCRIPT` below the
  table read, closed past the live table and the sentinel, showed both as text, the live table as no table, and the
  reader judged the table read. Now such a block - a comment, a fence, indented code, an HTML block of type 1 or 3 to
  5 - exempts a table only where it holds nothing past its first line, which is not read, but the table, blank lines
  and, on its last line, its end marker alone (`holdsMore`); one that holds other text took in what the file wrote
  around the table, may hold the table the file means, and is named so, with a remedy for each reading (rendered:
  closed past the sentinel, a comment hid it, and a `<script>`, a `<pre>` and a fence showed it as text or code, not
  as the paragraph the gate reads, in both modes; closed before it, each showed it). (Corrected in place, 2026-11-13,
  by the amendment for the re-review of 4b51608: this said the block holds nothing but its start, the table, blank
  lines and its end, that such a copy is shown as text, and that the `<SCRIPT` and the blocks rendered hid what GitHub
  shows as text or code; C60-F3.)
- **Read more strictly than GitHub, and named here** (each page in ADR-0239's list under this amendment's name): a
  later table in a closed comment, fence or HTML block that holds other text, which GitHub does not show as a table
  while it shows the table read (12 frozen pages: eight judged before, among them the one F6 made judged, and four
  refused before for a construct a footnote leaves open or raw HTML at the end of the file, now named for this first;
  corrected in place, 2026-11-13, by the amendment for the re-review of 4b51608: this said GitHub hides such a table
  with that text, which a fence or a `<pre>` shows as code or text, C60-F3); and an
  `<svg>` start tag a quoted attribute value an earlier block left open takes in, in a block with a void element after
  it (one of the batch). The batch's eleven shapes no ADR named are named by the amendment that reads each shape: an
  `<svg>` closed by a heading's `</svg>` (three) or left at a `<p>` start tag before the void element (one), and one
  the reader reads as an HTML block that GitHub reads in a footnote's paragraph (one), by the amendment of 2026-11-10
  that reads an `<svg>` left open; a `<select>` in a row below the one whose cell ends its table (three), by batch 3's;
  a `<select>` left open where its block ends (two), by decision 8; and a processing instruction a list item opens,
  which GitHub ends at the item's end (one), by the amendment that reads a later table.
- **Measured.** ADR-0239's corpus, now 6,687 pages: no false pass, where the reader at 2a94f04 has 24 (the batch's
  seven and 17 of the 34 seeds); 430 over-refusals, each named - the 406 named before (four now under this
  amendment's name), nine more of the frozen corpus (eight above, and one whose sentinel the gate reads as shown now:
  ADR-0239, amended 2026-11-13) and 15 of the batch. The batch read whole: no false pass, 122 over-refusals, each of a
  shape named. The repository's 812 Markdown files (`research/raw/` aside) read as before, for each of the kit's
  headers. 16,000 tables in one closed comment are read in 0.6 s.

Rejected alternatives:

- **Wait for a later block, as before**, for a void element past an `<svg>` its own block opened: the batch's two
  pages, and its variants.
- **Close an `<svg>` at any end tag both readings name, as before**: the gfm rendering did not at `</svg >`, and hid
  the table (the batch's three pages).
- **Read an end tag with an attribute or a `/` as closing an `<svg>` in neither rendering** (the reading first
  written): the renders of those spellings were of a line GitHub writes escaped, not of an end tag; in raw HTML they
  are read as the spellings rendered.
- **Read every line with no `|` under a table as a row**: a line of Markdown or HTML is shown otherwise than as typed,
  so the ID the checks read would not be the one GitHub shows.
- **End the table at such a line and name it, as before**: GitHub shows the row and the rows below it; a check that
  reads fewer rows than GitHub shows is the false pass the batch found.
- **Exempt a closed block wherever it closes** (F6 as it was): the batch's page. **Exempt it where it closes before the
  sentinel**: the reader knows no sentinel; the block's own text is what it can read.

Trigger to revisit: as the amendments above; or a render of an end tag with an attribute or a `/` in raw HTML that
the gfm rendering closes an `<svg>` at; or a render where a line under a table that the reader reads as plain text is
shown otherwise; or a project of the kit's own with a line of prose straight under a table; or the gate's next batch.

## Amendment, 2026-11-13 - batch 5 of the reader gate: a character at a row's edge that GitHub keeps and the kit's trim drops, and a later table whose header GitHub reads past a carriage return alone

The reader gate's fifth batch of 2,000 random pages (ADR-0239, amended 2026-11-13: batch 5 of the reader gate) held,
against the reader at 4b51608, six false-pass pages (11 page-modes) in four shapes. Three pages, of two shapes, are the
reader's, below; the other three are the gate's reading of its own sentinel line, which ADR-0239's amendment settles.
The fix's probes rendered 13 pages more in both modes on 2026-11-13 to settle where each fix ends. Both refusals are
decision 8's, which the freeze reads as checks: read either way, the freeze is lifted for these items by the owner's
instruction of 2026-11-06 to do every fix the audits found (`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's
words") and the owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4); the choice is the
lead's decision 21 (`fetchproof-reader-gate-g3-decisions.md`), on the phase-1 pull request's list for the owner.

- **A character at a row's edge that GitHub keeps and the kit's trim drops** (g3-b5-14, gfm). The kit reads a row and
  its cells with JavaScript's `trim`, which drops a vertical tab, a form feed and the Unicode spaces - a no-break space
  among them - as it drops spaces and tabs. GitHub skips only spaces and tabs before a row, and spaces, tabs, vertical
  tabs and form feeds after a cell's `|` (cmark-gfm's table scanner), and trims spaces and tabs alone off a cell's text;
  its gfm rendering writes a vertical tab it keeps as a replacement character (U+FFFD) and keeps a form feed, and its
  markdown rendering drops both. So a vertical tab leading a line with no `|` under the last row showed as a
  replacement character before `then x` in the gfm rendering, where the reader judged the row `then x` (the batch's
  page); one ending such a line, or the ID cell's text, showed the same way after it; and a vertical tab, a form feed
  or a no-break space before a row's first `|` was a first cell of its own, which showed the row's cells one column
  right of where the kit read them, in both modes (each rendered on 2026-11-13). Now such a row is refused
  (`keptSpace`): a `table-split`, as a row whose ID GitHub shows otherwise is (ADR-0244), naming the character, with the
  remedy to remove it. (Corrected in place, 2026-11-15, by the amendment for the re-review of 287c45e: it read one
  character at a cell's edge, so a vertical tab beside a form feed or a no-break space was judged, K3 to K3c, C68-F8,
  and no header, so one led by such a character over a delimiter row of one cell more was judged, WB8R, C68-F1; it
  reads the whole run now, and the header as GitHub counts it.) A vertical tab or a form feed after a cell's `|`, which
  GitHub skips (rendered: before the ID and before the status), reads as before; so do a form feed and a no-break space
  at the edge of a cell's text, which the browser shows as white space and the gate trims as the kit does (not
  rendered here). The Unicode spaces past the no-break space are read by the rule that holds for it, not rendered.
- **A later table whose header GitHub reads past a carriage return alone** (g3-b5-1244 and 1926, both modes). GitHub
  ends a line at a carriage return alone; the kit ends one at a line feed, and says GitHub's line beside its own where
  the two differ (the amendment of 2026-11-10: a line is the file's). The search for a later table (the amendments of
  2026-11-10 and 2026-11-13: a later table GitHub hides, and one in a closed block that holds other text) read a header
  only at the start of the kit's line, so `<div x="">`, a carriage return and the live table's header - in the block
  GitHub opens at a `<SCRIPT` straight under the archived table read and closes past the live table and the sentinel -
  was no later table: the reader judged the archived table while GitHub showed the live one as text, in both modes. Now
  a header with the read table's columns that GitHub reads past a carriage return alone in a line of the file, over a
  delimiter row, is a later table too (`crHeaderAt`), named by that line, at the file's line and at GitHub's. Rendered
  on 2026-11-13: the block closed past the sentinel, and never closed, both refused now; the same page with a line feed
  for the carriage return, refused as before.
- **Read more strictly than GitHub, and named here** (each page in ADR-0239's list under the name given): a later table
  whose header GitHub reads past a carriage return alone, in a block never closed that hides it with the rest of the
  file, whose sentinel the gate waives in both modes as GitHub shows an `ID`-led table between (one frozen page, refused
  before for the block and now first for this table, so renamed). The batch's 13 shapes no name carried are named by the
  amendment that reads each shape: an `<svg>` or a `<math>` start tag and a void element in one HTML block, which closes
  the element with its own end tag after the void element (two), and an `<svg>` end tag with a vertical tab before its
  `>`, which the markdown rendering drops and so closes the svg (one), by the amendment of 2026-11-13 for batch 4; an
  `<svg>` or a `<math>` a `<p>` start tag before the thematic break ends (one), by the amendment of 2026-11-10 that reads
  one left open; a type-1 block the body never closes below the table read (a `<SCRIPT`, a `<textarea>`), with the
  sentinel or a marker after it shown as text (two), by the amendment of 2026-11-10 that reads the end of the file; a later table a `<template>` start tag in a cell
  of a table between takes in, while GitHub shows the sentinel after it (one), by the amendment of 2026-11-10 that reads
  a later table, and decision 8; and six under names the list carried - an `<svg>` a `<p>` start tag before the void
  element ends (three), a type-1 block never closed with the marker after it shown (two), and a `<select>` left open
  where its block ends (one).
- **Measured.** ADR-0239's corpus, now 6,725 pages: no false pass, where the reader at 4b51608 has ten (three of the
  batch's six and seven of the 19 seeds; the batch's other three are the gate's reading's); 445 over-refusals, each
  named - the 430 named before (one renamed, above), two more of the frozen corpus whose sentinel the gate reads as
  shown now (ADR-0239, amended 2026-11-13: batch 5 of the reader gate), and the batch's 13. The batch read whole: no
  false pass, 130 over-refusals, each of a shape named. The repository's 814 Markdown files (`research/raw/` aside)
  read as before, for each of the kit's headers.

Rejected alternatives:

- **Read such a row as GitHub shows it** - a replacement character in the cell, the row one column right: GitHub's two
  modes show a vertical tab otherwise, so no one reading matches both, and the checks would read an ID or a Status in a
  column the row's writer did not mean.
- **Refuse every row that holds such a character**: GitHub skips a vertical tab or a form feed after a cell's `|`
  (rendered), so those rows show as the kit reads them, and a refusal there would be stricter than GitHub for nothing.
- **End a line at a carriage return alone throughout the reader**: every line the kit names is the file's, as git and
  `grep -n` count it (the amendment of 2026-11-10 rejected GitHub's count everywhere); the reader reads GitHub's lines
  inside the file's where they change what GitHub shows, as here.
- **Read such a header only where the kit's line opens an HTML block**: a header GitHub reads on a line of its own is a
  header whatever text the carriage return follows.

Trigger to revisit: as the amendments above; or a render where a Unicode space other than the no-break space before a
row's first `|` is not a cell of its own; or a project of the kit's own with a carriage return alone in a table's file.

## Amendment, 2026-11-13 - the re-review of 4b51608: an `<svg>` or a `<math>` nested in one an HTML block left open, a void element past an `<svg>` whatever end tag follows, a line a carriage return alone parts under a table, and the words of batch 4's classes

The peer's re-review of the reader commits 2a94f04 and 4b51608 (2026-11-13; its findings C60-F1 to F7), read after the
gate's loop of batches ended (ADR-0239, amended 2026-11-13: the end of the gate loop), found three classes of false
pass - 23 pages, composed by its breaker and its reviewer and rendered in both of `gh api markdown`'s modes on
2026-11-13 - and an over-refusal, a cost and words. Nine of the pages are regressions of 2a94f04, the fix of the
amendment of 2026-11-10 for batch 3; the rest are older. No real file meets any of them: none of the 1,785 real
Markdown files the review read, and none of the repository's 815, or of 369 in other projects, reads otherwise with the
fix. The refusals are decision 8's, which the freeze reads as checks: read either way, the freeze is lifted for these
items by the owner's instruction of 2026-11-06 to do every fix the audits found
(`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4); the choice to fix them with no new batch is the lead's decision 23
(`fetchproof-reader-gate-g3-decisions.md`), on the phase-1 pull request's list for the owner. The review's pages join
ADR-0239's corpus (ADR-0239: the note of 2026-11-13 under the end of the gate loop).

- **An `<svg>` or a `<math>` nested in one an HTML block left open** (C60-F1, medium: 14 pages). GitHub's processing
  reads these elements as a plain stack of open elements, with none of the browser's ways out of an svg at a `<div>`,
  an `<hr>` or an `<img>`: a start tag of either name inside one open opens another, a `<svg/>` none, and an end tag
  closes one of its name, so the end tag of an element nested in the one an HTML block left open - in a later block, a
  paragraph or a heading - leaves that one open, and GitHub writes nothing it shows past the next void element an HTML
  block holds, or in its markdown rendering past the next thematic break. (Corrected in place, 2026-11-15, by the
  amendment for the re-review of 287c45e: neither rendering reads them as a plain stack - in the markdown rendering an
  end tag of its name closes nothing past a `<div>` or a table's part opened inside one, and in the gfm rendering
  nothing past an HTML element opened past an integration point, C68-F2.) The reader kept one record of the element
  left open, however many GitHub held: a paragraph's or a heading's end tag of the name closed it, as `closesForeign`
  answered by the last tag of the name it read, counted none of the paragraph's own start tags and read none past a
  `![` (SV1, SV3, SV5, SM1, SH1, HF1, SC1, IM1, GM1: the regressions); a later block's end tag closed it whatever the
  block opened before it (SV2, SV7, X4F); and a nested `<svg>` took the place of one the gfm rendering alone held open
  (G1, G3). It judged the table GitHub hid: nine pages in both modes, three in the gfm rendering alone, two in the
  markdown rendering alone. Now the elements are counted, for each rendering and each name (`foreignMore`,
  `foreignLess`), in one model `feedHtml`, `endHtml` and `closesForeign` share. A start tag of either name adds one in
  both renderings, unless the `/` before its `>` stands outside a value (NS1: judged; T1: refused). An end tag both
  readings name takes one from each rendering that holds one open; one the markdown rendering alone closes at, from
  that rendering's. A paragraph's or a heading's end tag closes the paragraph's own element of its name first, and one
  the block left open only past those, with the `<p>`, past which what the paragraph opens stays open; past a `![`
  with an `<svg>` or a `<math>` start tag after it, every such start tag of the paragraph is counted open in a
  rendering that holds one (IM1: the image's text is not read). (Corrected in place, 2026-11-15, by the amendment for
  the re-review of 287c45e: an ATX heading's raw HTML was not read then, C68-F10, nor a paragraph's own `<svg>` past
  what ends its element early, C68-F4; both are read now.) `endHtml` keeps, of a block's two readings, the greater
  count of each rendering and name (`foreignMax`). A void element past them is named with the outermost element open
  (`foreignRecord`), and by the rendering that alone holds one, where one does (MD1, GO1: read by the stack, not
  rendered); a thematic break, with the outermost the markdown rendering holds (G2). (Corrected in place, 2026-11-15,
  by the amendment for the re-review of 287c45e: GO1x, rendered, hid the table in both modes, as the markdown
  rendering's end tag closes nothing past a `<div>`; where the kit reads the gfm rendering alone as holding one open,
  the words name it "and perhaps its markdown rendering", C68-F6.) Counted, not stacked: an end tag
  of one name that closes an element of the other name nested in it leaves that one counted open (X4F, which the gfm
  rendering shows: the safe side). The amendment of 2026-11-10 for batch 3 said a paragraph's `</svg>` closes an
  `<svg>` an HTML block left open: it does past the elements of its name the paragraph opened itself.
- **A void element past an `<svg>` its block opened, whatever end tag follows** (C60-F2, low: seven pages, older). The
  amendment for batch 4 read an end tag of an element the block opened above the svg, after the void element, as
  ending what GitHub hides there (`opened`, `above`), matching the element by its name alone. V10 - the block
  `<div><svg><img src="x.png"><div></div>`, whose inner `</div>` matched - and six pages whose end tag closes nothing
  that holds the void element (`</span>` with a `<div>` between, `</p>`, `</form>`, `</div>` past a `<table>`, `</td>`
  with no table, and `</div>` after `<div` and a vertical tab: F2S1 to F2S5, F2T1) were hidden by GitHub, in both
  modes or in the gfm rendering (F2S3, F2S5), and judged. The review's checks found no rule short of failing closed
  that tells these from the end tags past which GitHub shows what follows (W4, V1 to V5, V11, CI1, F2A2, F2B1, F2B2:
  each closes an element that holds the void element). So no end tag ends it now: a void element an HTML block holds
  past its own `<svg>` or `<math>` start tag, before an end tag closes that element, puts what follows in doubt
  whatever end tag follows it, and the shapes GitHub shows are refused, named below.
- **A line with no `|` that a carriage return alone parts, straight under a table** (C60-F6, low: two pages, older).
  GitHub ends a line at a carriage return alone, and continues a table with a line that starts no block of its own;
  the reader took a line for a row only where it was one of GitHub's lines (`rowOf`), so such a line ended the table,
  unnamed, while GitHub showed its parts as rows of it, and a row below it with no leading `|` too - on S2 the page's
  only OPEN unknown, read by no check (P2, S2: both modes). `hiddenLines` now also returns `wasRowOf`, the table any
  part of a line is a row of, and a line with no `|` a part of which GitHub reads as a row of the table read is named
  (`table-split`), with the blank line it lacks. (Corrected in place, 2026-11-15, by the amendment for the re-review
  of 287c45e: `wasRowOf` holds the table the last of a line's parts that is a row is a row of, so a line whose later
  parts made a table of their own was not named, CW1, nor one with a `|`, CRP, C68-F3; the first part decides now,
  `firstRowOf`, and a line with a `|` is named too.) Judged as before: a carriage return before the line feed (one line
  end), one before any text (the table ends at the empty part), and one in a list item's line.
- **Class 3, said as the reader draws it** (C60-F3, low: an over-refusal, and words). The reader reads no part of a
  closed block's first line, the `<!--`, the fence and its info string, or the start tag, and what follows them there,
  and takes its end marker alone on its last line. So a caption on a line of its own under the `<!--` or the fence
  (C1, C4, RP1), or text after the `-->` (X7), refuses a copy GitHub shows as no table, while a caption on the `<!--`
  line (C2) and a marker there (C6) leave the copy exempt, and two copies in one block refuse each other (C3). Kept,
  on decision 8's safe side: a line the block holds besides the table may be the text the file means, as on the
  batch's page, and the reader cannot tell it from a caption; the four rendered pages are named. The amendment for
  batch 4 said the block holds nothing but its start and its end besides the table and blank lines, and that the
  blocks rendered hid what GitHub shows as code or text, and the refusal said GitHub hides the table: corrected in
  place, and the refusal says that GitHub does not show it as a table.
- **Words of a line under a table the kit does not read as plain text** (C60-F5, words). The `prose` refusal said the
  line was shown as Markdown or HTML, which `Note: reviewed on Monday.`, a letter past ASCII, an em dash, a `!`, a `_`
  and a tab are not: GitHub shows them as typed (P8, P11: in a row). The refusal stands, as the kit reads as text
  GitHub shows as typed only ASCII letters, digits, spaces and `.,;'"?()+=/#@%-`; its words now name the first
  character outside them (`plainBreaker`: in a code span where it is printable ASCII, else by its code point) and list
  them.
- **Words of a line JavaScript's trim leaves empty, and three sentences** (C60-F7). The arity words for such a line
  under a table, a no-break space alone, which GitHub shows as a row (K2), printed an empty code span; they name its
  characters by code point now (`trimmedAway`), with the remedy to remove them if the line is meant to be blank. The
  end-tag bullet of the amendment for batch 4, which did not hold for G1 and G3, is corrected in place, as are
  ARCHITECTURE's sentence that a block a list item leaves open at the end of the file (`tail`) is read as `open` is
  (the end check and the later-table search read it so, not the naming of a header such a block hides) and the
  timings of ADR-0239's amendment for batch 4, which gave three of the four its commit named.
- **Linear again** (C60-F4, cost). Where no blank line parted the headers in one closed block, `holdsMore` read each
  header's rows to the block's end: 8,000 headers in one comment took 8.9 s, and 4,000 took 2.3 s. A header with the
  block's first other line above it now gets that line at once, as the scan would give it (exact), so the rows are read
  for two headers of a block at most; and the copies and searches of `opened` and `above`, quadratic in the elements an
  HTML block holds open, went with class 1's cancellation. 8,000 headers are read in 0.4 s (4,000 in 0.3 s), and the
  reading is linear in the file again, as the Consequences above say. A test times each shape against itself
  (`equalWork`), not against a wall clock: 4,000 headers in one comment, 4,000 svgs and 8,000 end tags of an element
  not open in one HTML block; the code before fails it.
- **Read more strictly than GitHub, and named here** (each page in ADR-0239's list under this amendment's name): a
  void element an HTML block holds past an `<svg>` or a `<math>` start tag, and after it an end tag that closes an
  element holding the void element, one the block opened before the svg or inside it, past which GitHub shows what
  follows (the review's CI1, F2A2, F2B1, F2B2, V1 to V5 and V11, which the code before judged, and SV6, which it
  refused as well; and W4, the second batch's page, a test's now). Of the fifth batch's pages outside the corpus, two
  of W4's shape are refused now, both shown in both modes.
- **Measured.** ADR-0239's corpus, now 6,798 pages with 73 of the review's: no false pass, where the code before has
  23 (C60-F1's 14, C60-F2's seven, C60-F6's two); 461 over-refusals, each named: the 445 named before, each read as
  before, and 16 of the review's, the eleven above, four under the name class 3 has in the amendment for batch 4 (C1,
  C4, RP1, X7), and one under the name the amendment of 2026-11-10 for batch 3 gives a footnote definition GitHub
  drops (N9). The fifth batch's 1,981 pages outside the corpus: no false pass, and the two above. The repository's 815
  Markdown files (`research/raw/` aside) and 369 of other projects read as before, for each of the kit's headers.

Rejected alternatives:

- **One count for both names and both renderings** (a plain depth): the review's verifier found it misses HF1, GM1,
  G1 and G3, and written naively opens G2 or T1.
- **A stack of the open elements, as GitHub keeps it**: exact for X4F, but searched at each end tag it costs what
  C60-F4 found in `opened`; counted, the reader errs only where an end tag of one name closes an element of the other
  nested in it, and to a refusal. (Corrected in place, 2026-11-15, by the amendment for the re-review of 287c45e:
  GitHub keeps no plain stack, and counted, the reader erred to a false pass where an end tag of the svg's own name
  closed nothing past an element opened inside it, LP1 to LP6, C68-F2; each rendering's stack, read at its top, is
  kept now.)
- **Keep class 1's cancellation and block it at any start tag after the void element** (the review's Fix C): it closes
  V10 and keeps W4, V1 to V6, V11 and F2B2 judged, but leaves F2S1 to F2S5 and F2T1 judged while GitHub hides them.
- **Record the elements opened past the svg, and cancel only at an end tag that closes one open at the void element**
  (the review's report, its fix A): as written it opens F2A1 and F2A5 again, the shapes class 1 fixed.
- **Read the text after the `<!--` on a block's first line as other text** (the review's report, for C60-F3): it
  refuses C2 as well, and leaves the first line of a block of type 3 to 5 unread.
- **Read more lines with no `|` as plain text** (C60-F5's second way: a colon outside an emoji's name, letters past
  ASCII): `:name:` must stay refused, as GitHub shows an emoji for it, and a character past ASCII may be one GitHub
  shows otherwise than typed. Deferred, with the trigger below.
- **Strike "linear" and record the cost** (C60-F4's other way): the early return is exact and cheap, and the
  Consequences above say linear.

Trigger to revisit: as the amendments above; or a render where an element nested in an `<svg>` or a `<math>` an HTML
block left open, or the one left open, is closed otherwise than this model reads it (corrected in place, 2026-11-15:
this fired, LP2, LP3, LQ1, LT2, LPP1, K5 and K6 in the re-review of 287c45e, C68-F2; the amendment for it sets the
trigger that follows); or a rule, checked against
renders, that tells an end tag past a void element that ends what GitHub hides from one that does not (V10, F2S1 to
F2S5 and F2T1, against W4 and V1 to V5); or a project of the kit's own with a line of prose under a table that holds a
character `PLAIN_TEXT` does not take.

## Amendment, 2026-11-15 - the re-review of 287c45e: a header GitHub counts otherwise than the kit, the end tags GitHub's two renderings let close an `<svg>` or a `<math>`, the raw HTML of every paragraph and heading, a footnote written inside an `<svg>`, and the words

The peer's re-review of the reader commit 287c45e (2026-11-14; its findings C68-F1 to F10) found two classes of false
pass, both older than the commit: one the kit's own `cells` remedy led to, a table GitHub shows one column off its
names (C68-F1), and one in the model the amendment of 2026-11-13 for the re-review of 4b51608 drew, which said GitHub
reads an `<svg>` as a plain stack of open elements, as neither of its renderings does, and whose own trigger had fired
(C68-F2); and eight low findings. Its breaker and its reviewer composed the pages by hand and rendered them in both of
`gh api markdown`'s modes on 2026-11-13 and 2026-11-14; 80 join ADR-0239's corpus (ADR-0239, amended 2026-11-15: the
note on the loop reopened). None of the repository's 819 Markdown files, or of 378 in other projects, reads otherwise
with the fix. The owner chose to fix both C68-F1 and C68-F2, which reopens the gate's loop (the owner's decision of
2026-11-15, `fetchproof-audit-rest-owner-decisions.md`, "Fix both F1 and F2"; the lead's decision 24,
`fetchproof-reader-gate-g3-decisions.md`), and the low findings are fixed with them. The refusals are decision 8's,
which the freeze reads as checks: read either way, the freeze (ADR-0117) is lifted for these items by the owner's
instruction of 2026-11-06 to do every fix the audits found (`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's
words") and the owner's decisions of 2026-11-15.

- **A header GitHub counts otherwise than the kit** (C68-F1, medium: false passes in both modes). Before a header's
  first `|`, a no-break space, a vertical tab, a form feed or another of the 21 characters beyond spaces, tabs, line
  feeds and carriage returns that JavaScript's `trim` drops (`JS_SPACE`) is a cell of its own on GitHub, and past its
  last `|` such a character is one too, but for a vertical tab or a form feed, which GitHub's count skips after a `|` as
  the block reader's does (not rendered). The block reader counted the header as cmark-gfm does (`rowCells`) and made
  the table over a delimiter row of one cell more, while `headerAt` read its names through JavaScript's trim, and the
  reader read the rows under names GitHub showed one column off: WB8R, WB8V, WB8F, WB8B (U+FEFF on line 5), WB8I
  (U+3000), WB8L (U+2028), WB8E (with no row) and WB8T (past the last `|`). The `cells` words for such a header over a
  delimiter row of the kit's width, "give the delimiter row one cell per column", led there (WB8, CH2, DL4). Now
  `readTable` takes GitHub's table at the header's line (`read.tables`: its header as GitHub reads it, past the markers
  of the blocks holding it, the spaces and tabs before it and a first line's byte-order mark): where GitHub counts other
  cells than the names the kit reads, or keeps a vertical tab at the edge of a name (`keptSpace`), the header is
  refused, rows or none (`table-split`), naming the character and where it stands (`edgeSpace`: before the first `|`,
  past the last), with the remedy to remove it and the delimiter row's extra cell; the writers refuse in words of their
  own (ADR-0207, amended 2026-11-15). The `cells` words name the character where it makes the count, with the remedy to
  remove it; a row led by one under a header led by one is named as GitHub reads both (CH3). Each remedy chain the
  review followed (WB8D, CH2, CH3, WB8R; WB8 and DL4) ends at the table the kit reads, never judged before it. A
  header on a file's first line past a byte-order mark is read as before, as GitHub skips the mark (BOM1, shown in both
  modes): the breaker's fix, `keptSpace` of the kit's line, refused it.
- **The end tags GitHub's two renderings let close an `<svg>` or a `<math>`** (C68-F2, medium: false passes on 22
  pages, synthetic). GitHub's gfm rendering reads its HTML as the HTML standard's tree builder does in its fragment
  case: no start tag is a way out of an svg or a math, and past an integration point - an svg's `<foreignObject>`,
  `<desc>` or `<title>`, a math's `<mi>`, `<mo>`, `<mn>`, `<ms>` or `<mtext>`, or an `<annotation-xml>` with an HTML
  encoding - a start tag opens an HTML element, which a `/` closes only where it is void, and at which the svg's end
  tag stops. Its markdown rendering runs libxml2's HTML parser first, where an end tag of the default priority -
  `</svg>`, `</math>`, a paragraph's `</p>`, a heading's, GitHub's own `</li>` or `</blockquote>` at a container's end -
  closes nothing past an open element of a higher end priority, a `<div>` or a table's part; there a `/` closes any
  element, and a name is read as libxml2 reads it (`<div"x">` is a `<div>`, `<hr"x">` an `<hr>`, so a void element is
  one by either rendering's name). The reader closed the svg at each end tag of its name and judged the pages: in the
  markdown rendering LP1 to LP4, LP6, LQ1, LT2, LPP1, PD1, PH1, K5 (a list item's end), K5q (a quote's), K6 (`</svg >`
  past a `<div>`), VM1 and VM2; in the gfm rendering LS1, LDS1 and K7; in both LP5, LM5, LT3 and K9 (below). Now each
  rendering keeps a stack of the elements that bear on what an end tag closes (`inner`, each entry pointing to the one
  below it, so a push or a pop is one step a tag): in the markdown rendering an element of libxml2's higher end
  priority opened inside an open svg or math, and an svg or a math opened inside one; in the gfm rendering an
  integration point, every element but a void one opened past one (a `<p>` on top closed at a start tag that closes
  one), and an svg or a math opened past one. An end tag of an svg or a math closes one only where its rendering's
  stack lets it (`innerEnd`), and the first end tag a stack keeps from closing one is recorded (`stuck`). The stacks
  only keep closings from happening: the counts and the void-element rule stay as they were. In the gfm rendering a
  paragraph or a heading in HTML context pushes its own element, so that a raw end tag in it pops nothing below it
  (else `x </svg> y` past a `<foreignObject>` left open would close the svg). The words name the end tag and what kept
  it from closing the svg - "may close nothing", as the stacks may keep open what GitHub closes (X4F) - with the
  remedy to close that element before the end tag, as the remedy before it, to write the svg's end tag, changed
  nothing where one stood (LP1). Judged as GitHub shows them: end tags in order (LP0), a `<div/>` (LS2), an
  `<annotation-xml>` with no HTML encoding (LA1), an svg nested past a `<div>` inside an svg, each closed in order (LN1:
  the review's optional level per svg, kept as `level` entries in the one stack), and a `<p>` past an integration
  point that a `<div>` closes (LFP1).
- **The raw HTML of every paragraph and heading** (C68-F4, low: false passes, older). What ends a paragraph's or a
  heading's element before its own `<svg>` - a raw `</p>` or a heading's end tag (PE1, PE2, SE2; H2E in the gfm
  rendering alone), a block start tag (PD2), an end tag of an element it did not open (OD1), or an image's `![` before
  it (PI1) - leaves that svg open past the paragraph's end in both modes. The reader read a paragraph's raw HTML only
  past an svg an HTML block had left open, and an ATX heading's never. Now every paragraph and heading that holds an
  svg or a math start tag, or is read past one left open, goes through `closesForeign`, an ATX heading too, and what
  its own end cannot close - an svg past what ended its element, or one an element of its own keeps the end from
  closing (`kept`: PD1, PH1) - stays open, named by the paragraph or the heading (`by`). Only with the stacks above:
  alone, it made AH1 a false pass in the markdown rendering. Judged as GitHub shows them: an image before an svg its
  end tag closes (IS1), and a setext or an ATX heading whose `</svg>` closes the one an HTML block left open (SH2,
  SH3). A paragraph of a block quote that leaves its own svg open past a raw `</p>` is refused so too, which GitHub
  shows, the quote's end closing it (BQ1, named).
- **A footnote written inside an `<svg>` the body leaves open** (C68-F2's K9: a false pass in both modes). GitHub
  writes the footnotes below the body, inside what the body leaves open, so a void element in a footnote's HTML block
  hid the footnote's table, while the reader read each footnote with nothing open. Now what the body leaves open, and
  what a footnote GitHub writes before another leaves open, is carried into the footnotes in GitHub's order, after the
  pass: the first void element an HTML block holds in such a footnote, or in the markdown rendering its first thematic
  break, puts what follows in doubt (`voidAt`, `breakAt`), on the safe side, as the footnote may close the element
  before it; the words name the footnote (`note`).
- **The words a void element's doubt says** (C68-F5 and F6, low). A void element past an `<svg>` an HTML block opens
  is refused whatever end tag follows, as the amendment of 2026-11-13 for the re-review of 4b51608 found no rule short
  of failing closed that tells the shapes apart; but where an end tag closes the svg after the void element in its
  block (D1, D2, D3, D6), a `</div>` closes it before the void element, in its block or in a block between (FR-A,
  FR-D), or a `</div>` or the `</svg>` closes it in a later block (FR-B, FR-C), GitHub showed the table in both modes,
  while the words said it writes nothing it shows, with a remedy that changes the drawing. The words now say GitHub may
  write nothing it shows, wherever they speak of an `<svg>` or a `<math>` left open, and every remedy offers to leave
  the drawing out of the file. Where the kit reads the gfm rendering alone as holding one open with no end tag of its
  name to blame, the words name "GitHub's gfm rendering, and perhaps its markdown rendering" (GO1x hid the table in
  both modes; FR-F's markdown rendering showed it, so the bare "GitHub" would be false there).
- **A line a carriage return alone parts, keyed by its first part** (C68-F3, low: false passes in both modes). The
  naming of such a line (C60-F6) asked of `wasRowOf`, which holds the table the last of a line's parts that is a row is
  a row of, so `then x`, an empty part and a table of the line's own (`a` over `-:` and `b`) keyed the line to that
  table and left the page judged (CW1; CW1L in a list item); and it named a line with no `|` alone, so `<b>x</b>` and a
  carriage return before a row of the table, an OPEN one, was named by nothing (CRP). Now the line's first part
  decides (`firstRowOf`, filled with -1 and set at a line's first part alone: a `??=` there never assigns, and would
  have undone C60-F6), and a line with a `|` is named too, with the remedy to remove the carriage return. `wasRowOf`
  keys a row cell's tags as before.
- **The whole run at a cell's edge** (C68-F8, low: false passes in the gfm rendering). `keptSpace` read one character
  at a cell's edge, so a vertical tab beside a form feed or a no-break space there was missed: at the ID's edge, which
  the gfm rendering shows with a replacement character (K3, K3a, K3b), and leading a line with no `|` (K3c). It reads
  the whole run of what JavaScript's trim drops at each edge now, and refuses a vertical tab anywhere in it; a header's
  name ending in one (HV1; K4 is the same page) is refused by the header's check above.
- **A later header GitHub makes no table of, and one GitHub shows with a character that shows as nothing** (C68-F9,
  low, outside the gate's rule). A header with the read table's names that GitHub makes no table of - led by a
  no-break space (K11), over a delimiter row of four cells (K11b) - ended the stray-row scan, so an OPEN row below it,
  which GitHub shows as text, was read by no check, and the page read as all closed. The scan now runs past such a
  header in a paragraph and names it, with the reason `notATable` gives; a header on a line an HTML block holds ends it
  as before. And a header GitHub shows with the table's names but for a format character, a zero-width space before
  `ID` (K12), headed no table the kit read, so a writer started a second table below it: it is named now, with the
  character (`invisible`), and the writers refuse.
- **Words** (C68-F10, and the sentences C68-F2 and F3 made untrue). The amendment of 2026-11-13 for the re-review of
  4b51608 said GitHub reads the elements as a plain stack; that a paragraph's or a heading's end tag closes the
  paragraph's own element first, while an ATX heading's raw HTML was not read; that the rendering that alone holds one
  open is named, which GO1x contradicts; that `wasRowOf` holds the table any part of a line is a row of; and, under
  its rejected alternatives, that the counts err only to a refusal. Each is corrected in place, marked, as are batch
  4's end-tag bullet (K6) and batch 5's bullet on a row's edge (K3, WB8R). `crHeaderAt` reads a delimiter row a
  carriage return alone ends on its line, below a later header's, as no delimiter row (K10, where GitHub showed only
  the table read): its JSDoc said "or the next line" and says so now; the rule is unchanged.
- **Read more strictly than GitHub, and named here** (each page under this amendment's name in ADR-0239's list, or the
  name it had): a void element past an `<svg>` an HTML block opens, which a `</div>` closes before it, in its block or
  a block between, or a `</div>` or the `</svg>` in a later block closes after it (FR-A, FR-B, FR-C, FR-D); a paragraph
  in a block quote that leaves its own `<svg>` open past a raw `</p>` (BQ1); and a later header GitHub makes no table
  of, named with its rows (K11, K11b). D1, D2, D3 (an end tag that closes an element holding the void element) and D6
  (the svg's own end tag after it) take the names the amendments of 2026-11-13 gave their shapes, and SEL1 the name of
  a second table a select may hide. The code before judged BQ1, K11 and K11b, and refused the other nine. Three frozen
  pages named before, an `<svg>` an HTML block leaves open that an ATX heading's `</svg>` closes, are judged now, as
  GitHub shows them, and their names are gone. Of the fifth batch's pages outside the corpus, one more is refused,
  shown in both modes: a list item's paragraph that leaves its own `<math>` open past an end tag it did not open, which
  GitHub closes at the item's end (BQ1's shape).
- **Measured.** ADR-0239's corpus, now 6,878 pages with 80 of the review's: no false pass, where the code before has
  45, in 66 page-modes; 470 over-refusals, each named: the 461 named before less the three above, and the review's
  twelve. The fifth batch's 1,981 pages outside the corpus: no false pass, and the one above. The repository's 819
  Markdown files (`research/raw/` aside) and 378 of other projects read as before, for each of the kit's headers. The
  reading stays linear in the file: each tag is one step on a stack, the footnotes are sorted once, and the new scans
  read each line or cell once (forms of each shape, at a size and at twice it, measured).

Rejected alternatives:

- **The breaker's fix for C68-F1, `keptSpace` of the header's line**: it refuses BOM1, a file whose first line is the
  header past a byte-order mark, which GitHub skips and shows as read.
- **A list of the characters GitHub keeps at a header's edge**: GitHub's own count, which the block reader already
  makes, takes every one of them, those not rendered (U+2000 to U+200A among them) and the edge past the last `|` too.
- **One stack of the open elements, searched at each end tag**: neither of GitHub's renderings keeps one plain stack
  (above), and the search costs what C60-F4 found; each rendering's stack, read at its top, costs one step a tag.
- **Carry what the body leaves open into each footnote as the pass reads it**: GitHub's order of the footnotes is
  known only once the pass has read every reference, so the first such void element in that order is found after it.
- **"May" only where an end tag follows the void element in its block** (the breaker's fix for C68-F5): FR-A, FR-B and
  FR-C keep the definite words, false; and the bare "GitHub" for the gfm rendering alone (its fallback for C68-F6) is
  false for FR-F.
- **Read a delimiter row a carriage return alone ends on its line in `crHeaderAt`** (K10): the review named it as
  words, and GitHub showed only the table read there; deferred, with the trigger below.

Trigger to revisit: as the amendments above; or a render where an `<svg>` or a `<math>` the stacks read as closed is
open on GitHub; or a real file the stricter reading refuses; or a page where a delimiter row a carriage return alone
ends on its line, under a later header, hides a table GitHub shows (K10's shape, `crHeaderAt`).

## Amendment, 2026-11-27 - batch 6 of the reader gate and the re-review of c641676: a closed block below the table read that holds text, a paragraph's own element inside its own `<svg>`, the end tags that end a paragraph's element, the gfm rendering's stack past an integration point, an `<svg>` its parent's end tag closes, two readings that stack apart, a header led by a format character, and a control character in an ID

The reader gate's sixth batch (G7, 2026-11-26, 2,000 random pages on c641676; ADR-0239, amended 2026-11-27) found two
false passes of one class, and the peer's re-review of c641676 (2026-11-26) found C79-F1 (medium), C79-F2 (medium by
class), C79-F3 (low, a regression of c641676) and C79-F4 to F9 (low), each with pages rendered in both modes. The
owner decided on 2026-11-26 to fix them in one cluster and end the loop ("Fix it, then stop": the lead's decisions 25
and 26, `fetchproof-reader-gate-g3-decisions.md`). The new refusals are decision 8's, which the freeze reads as checks:
read either way, the freeze (ADR-0117) is lifted for these items by the owner's instruction of 2026-11-06 to do every
fix the audits found (`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words"), the owner's decisions of
2026-11-08, and the owner's decision of 2026-11-26.

- **A closed block below the table read that holds text** (batch 6, form (a) of decision 25; g3-b6-1603 and
  g3-b6-1715, false passes in both modes). A fence, a `<pre>`, a comment or a `<script>` opened straight under the
  table's last row and closed past the line after the table: GitHub shows nothing the block holds as Markdown, and the
  reader cannot tell which line the file means to follow the table. Now a block GitHub closes - a fence, or an HTML
  block of type 1 to 5 - that opens next below the table read, glued under its last row or past blank lines only, and
  holds a line of text past its first that is not led by a `|`, refuses the end of the file (`end`, with `closed`, the
  line of that text, and words of its own: "the text below the table at line N that the checks read is not shown as
  Markdown on GitHub"). A block past a line of text or a heading is not: that line is what the file shows after the
  table. A block that holds no line but a table's (a copy kept for the record) is class 3's, judged as before. The
  line a block opens on is its own: `<!-- prettier-ignore-end -->` glued under a table, a common annotation, holds no
  text past it (five frozen pages hold such a comment, judged). Over-refusals, named (ADR-0239): two frozen pages
  (a `<SCRIPT` block the tagfilter writes out, and a fence in a list item past the table, the sentinel outside it),
  g3-b6-1715 (a `<script>` GitHub writes out, its sentinel shown as text, form (b)), and three pages of batch 6 of the
  same class, not joined.
- **A start tag of a paragraph's own element inside its own `<svg>`** (C79-F1: FP1 to FP3, FP6, LU1, LU3, R5p, FPT1
  and FPB1 false passes). In both renderings a raw `<p>` (a heading's own `<hN>`, a list item's `<li>`) read inside a
  paragraph's own svg or math is an element of its name inside the svg, which takes the end tag GitHub writes for the
  paragraph's element, so the svg stays open past the paragraph. Now each such start tag (by the browser's name in gfm,
  libxml2's in markdown; not self-closed; not on the stack past a point) goes on a list of its own, `same`, not on
  `inner`: a raw end tag of its name pops it where nothing the paragraph opened since stands above it, and ends
  nothing (FP7, FP8); an own `</svg>` or `</math>` past it drops the entries it held (FPS1); while the list holds one,
  the element's end leaves the svg open (`kept`, the words "where the `<p>` at line N inside it keeps the paragraph's
  end from closing it"), and an end tag that ends the element leaves it open too (FPT1, hidden in markdown). In a list
  item the list takes `<p>` and `<li>` both, as the reader cannot tell a tight list (`</li>`) from a loose one
  (`</p>`). Named: FP4, FPL1, FPQ1, OD1P and LU1b, shown in both modes.
- **The end tags that end a paragraph's element** (C79-F3, a regression of c641676: B1, B1b, B1d, B2 and B3 shown in
  both modes and refused). An end tag of an element the paragraph did not open ended its element in both renderings.
  Now it ends the element only where an element of its name may be open around it (`endsAround`): the element's own
  end tag (`</p>`; in a heading any heading's), a container's GitHub writes around it (`blockquote`; `li`, `ul`, `ol`),
  any in a footnote definition, libxml2's implied `html`, `body` and `head`, or a name the owner's raw HTML opened
  before - its HTML blocks and every paragraph and heading before it, by both names, never cleared (`seen`, the safe
  side). And a raw `<p>` in a paragraph, or a raw `<h1>` to `<h6>` in a heading, read while none of its own svg or math
  is open, opens another element of the element's name that GitHub's end tag closes with what it holds (PP1, PS1 to
  PS4c, shown in both modes): it takes the element's place (`fresh`). The breaker's fix as worded - in markdown only a
  name the owner's earlier raw HTML opened - is not taken: it misses the element's own `</p>` and `</hN>`, a
  container's end tag and a paragraph's own raw HTML, and judged PE1T, PE2T, BQ2 and OD2T, which hide in the markdown
  rendering (decision 26); they stay refused.
- **The gfm rendering's stack past an integration point** (C79-F2: A1, A2, A3, A3P, S-TD, S-SPAN, FORM and ENC1 false
  passes in gfm; C79-F6: A4, A4b, A4p, A5 and A6b refused, shown in both modes). A `<p>` on the stack pops only at the
  start tags at which the HTML standard's in-body rules close one (`P_CLOSERS`: not `<td>`, not `<form>`, `<table>` as
  GitHub's no-quirks fragment reads it; ENDS_P stays the markdown rendering's superset). An `<annotation-xml>` is a
  point only where its first attribute named `encoding`, read with the browser's tokenizer to the tag's real end, is
  `text/html` or `application/xhtml+xml` (ASCII case-insensitive), or holds a character reference, or the tag runs past
  its text (`htmlEncoded`). A point is one only in its namespace (`<foreignObject>`, `<desc>`, `<title>` in an svg; the
  others in a math; a point where the reader cannot tell). A point closes only at an end tag whose `>` follows its name
  (`endTight`). An end tag of `p`, `li`, `dd`, `dt`, `h1` to `h6` or an in-body block end tag pops through the HTML
  elements above one of its name where none bounds its scope (`scopeDepth`: an `<object>` does, O1; a `<button>` a
  `</p>`'s; `<ol>` and `<ul>` an `</li>`'s), any other end tag only its own top (O2). Where a paragraph's element is
  on the stack (past a point), it ends only as those rules end it: at a start tag of `P_CLOSERS`, at its own end tag,
  or at a block end tag that pops through it - never at "any other end tag" (S-TD, S-SPAN).
- **An `<svg>` its parent's end tag closes** (C79-F4, a regression: K9B, K9B2, K9M0 and K9Mc0 shown in both modes, and
  the body's table refused, in words that named the body's block as the footnote's). Now the end tag of the element an
  HTML block opened last before the outermost svg or math it opens (`around`, the direct parent, by both names, while
  no raw text is open) closes them all, as both renderings do, where neither stack holds an element inside them and no
  element of its name was opened inside them (`inside`): AA1, an `<a>` inside the svg, and AD1, a `<div>` inside it,
  stay refused. A footnote the carry takes the body's svg into is named as one GitHub "may write" inside it.
- **Two readings of a block that stack apart, and both first void elements** (C79-F5: X1 hidden in markdown and judged;
  K9M hidden in gfm and judged). Where a block is read two ways (`alt`), the merge kept the deeper stack, which may be
  the one that blocks less. Now a stack the two readings build apart carries a `split` entry no end tag pops and past
  which no svg or math closes, in words that name the block and the markup left open before it; X2, its control
  (shown in both modes), is refused and named. And an owner keeps its first void element by the browser's name and its
  first by the markdown rendering's alone, both merged from `alt` and both read by the footnote carry.
- **A header led by a format character** (C79-F7: H1, shown one column off). K12 takes the format characters out of
  the whole header line before it is split, so one before the first `|` - a cell of its own on GitHub - is named, in
  words that say GitHub shows the names one column right.
- **A control character in an ID or a Status** (C79-F8: E1, a vertical tab inside an ID; E2, U+0001 in an ID; false
  passes in both modes). A C0 control but a tab, a line feed, a form feed or a carriage return, U+007F to U+009F, or a
  noncharacter in a row's ID or Status cell is refused (`oddCell`), as one whose ID GitHub shows otherwise is
  (ADR-0244): GitHub's gfm rendering showed each as U+FFFD, its markdown rendering dropped a C0 one and showed U+0092 as
  U+FFFD. One in another cell, or one GitHub skips after a `|`, is not refused: no check reads it, and 14 frozen pages
  hold a vertical tab so, which both modes show.
- **The words** (C79-F9). ENDS_P's comment no longer calls it either rendering's set; the comments of `POINTS` and
  `htmlEncoded`, the design note on the foreign state (the merge fails closed only with the `split`), `endHtml`'s merge
  and `closesForeign`'s JSDoc say what the code does. The bullets of the amendment of 2026-11-15 read with this one:
  "an end tag of an element it did not open (OD1)" is now an end tag of an element open around it, the list of what
  keeps a paragraph's own svg open adds a start tag of the element's own name, the K9 carry reads both first void
  elements and can refuse the body's tables in "may write" words, and K12 reads a format character before the first
  `|` too.

Rejected: naming K9B, K9B2, K9M0 and K9Mc0 as over-refusals instead of option 2 (they are README-shaped: an icon link
whose `<svg>` lacks its end tag); option 2 as first worded, any element its block opened before the svg (AA1, AD1:
false passes; and a count of opens misread `<a></a><svg>`); marking the owner unsure wherever the two readings' stacks
differ (refuses X2 at its block, where the `split` refuses it only past an end tag the split keeps from closing);
refusing a control character anywhere in a row (14 frozen pages GitHub shows, none read by a check); a form (a) that
takes any closed block in the section (a fence after a line of text is the file's own), or only a glued one (the class
is a block opened below the table, by decision 25's words), or a block's first line (`<!-- prettier-ignore-end -->`).

The measure (the gate's rule, ADR-0239, amended 2026-11-27): 0 false passes over the frozen corpus of 6,999 pages,
517 over-refusals, each named; on the batches outside it, read as amended, batch 6 0 false passes and 95 over-refusals
of named classes, C79's leftovers 0 and 0. Real files: 0 of the seven roots' Markdown files read otherwise.

Trigger to revisit: a page a review or a user shows that the reader judges while GitHub hides its table, in a shape of
this amendment; or a real file the new refusals refuse.

## Amendment, 2026-12-24 - the front matter, and the lines a section is read from

- **Front matter.** GitHub takes the lines between a `---` on a file's first line and the next `---` out of the Markdown and
  shows their data as a table of its own (the GitHub blog, "Viewing YAML Metadata in your Documents", 2013-09-27, updated
  2019-01-04, read 2026-12-24). A contract's table written there is no table on GitHub, and the kit judged it (Fable's
  review, 2026-12-24, F-47). The post does not say what is shown where the lines are no YAML, and GitHub's Markdown API,
  which the frozen renders come from, does not treat them as front matter. So the kit does not say the table is hidden: it
  is in doubt, by decision 8's one path (`doubtOf`, kind `front`), `hygiene` fails it and the writers refuse. Without a second
  `---` the block runs to the next `...`, which ends a YAML document too.
- **The cost.** A file that opens with a thematic break, and has another below its table, is refused the same way. The step
  says so: a line above the first `---` ends it. No corpus file of this repository opens with one.
- **A section.** `sectionOf` read every line of the file, so a Build intent inside a comment passed the gate (F-102). It now
  takes a heading only from a line GitHub shows as text, and answers nothing where GitHub shows no line of the section's
  body. `build-intent` fails and names the line of the one that is hidden. A heading in the front matter is still read, as
  nothing on record says what GitHub shows of it where the block is no YAML. The two readers that ask whether a write would
  lose somebody's words still read every line (`shown: false`).

The freeze (ADR-0117) is lifted for it by the owner's decision of 2026-12-24: everything the review found is fixed
(`fetchproof-audit-rest-owner-decisions.md`).

Rejected: reading a hidden Build intent and warning. The person who opens the contract sees none.
