# ADR-0217 — A quote holds at most 32 fragments, and the gate refuses one with more by name

- **Date:** 2026-11-08 (decisions 6 and 7: 2026-11-09; amended 2026-12-26, below)
- **Status:** accepted
- **Area:** `fetchproof/lib/quotes.mjs` (`MAX_QUOTE_FRAGMENTS`, `quoteTooManyFragments`,
  `anchorFound`'s `maxFragments`, `comparedCaptures`, and the marker scan of `quoteAnchors` and
  `unreadableQuoteMarkers`), `fetchproof/lib/checks.mjs` (`citations`, its new
  `quote-too-many-fragments` finding, and the quote recheck), `fetchproof/lib/measure.mjs`
- **Prompted by:** the fresh-eyes review of PR #442 (2026-11-06), finding 2: the residual ADR-0202
  left, with this cap as its remedy and as its trigger; #442's own residual, a crafted quote whose
  leftmost chain passes the bound still costing O(fragments x occurrences). Decisions 6 and 7: two
  more ways to the same end, found on 2026-11-08 while writing this one
- **Extends:** ADR-0202 (amended: the cap it set aside is taken), ADR-0175 (a quote the gate does
  not compare blocks), ADR-0193 (a state the recheck cannot judge reopens), ADR-0195 (what measure
  counts as found)
- **Freeze (ADR-0117):** decisions 1 to 5 are a new refusal of an existing check
  (`citations/quote-too-many-fragments`), a limit on what a Finding may quote. The freeze is lifted
  for this one item by the owner's instruction of 2026-11-06 to do every fix the audits and the
  reviews of #441 and #442 left (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's
  words"; the brief names "a cap on a quote's fragments (ADR-0202's trigger ...)" among the review of
  #442's open items) and the owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`,
  D4: keep the freeze, record the lift per item). Decisions 6 and 7 are bug fixes under ADR-0117, a
  security gap: no verdict moves, and no check, flag, refusal or format is added - only the time a
  check takes. Unrelated work stays frozen.

## Context

ADR-0202 made `anchorFound` try a quote's leftmost chain first, one `indexOf` per fragment, which
decides a quote it places within the 300-character bound and one with a fragment that does not occur
after it. Only a complete chain that goes past the bound runs the set pass, and that pass can read
every occurrence of every fragment: O(fragments x occurrences). A crafted quote reaches it. Measured
on 2026-11-08 on the operator's PC (Node 24.20.0, while other work ran on its two cores, so the
figures are approximate), over 200 KB of `a a a ...` with the last fragment past a 400-character run:

- 1001 fragments, a four-word first fragment and then `a` a thousand times: 1590 ms;
- the same with `a` first, so the placements so far span the whole page: 2610 ms.

The review measured about 3.6 s in each of the three callers - `citations` (which preflight and the
commit gate run), the quote recheck and `measure.mjs` - before ADR-0202, and 56 s for 2001 fragments
over 4.77 MiB. The cost grows with the quote's length times the capture's, and a capture may hold up
to `CAPTURE_MAX_BYTES` (10 MiB). In every project but the kit's own checkout, which also runs the
suite, the commit hook's watchdog is 120 s, and a watchdog kill is decided by posture, which on a
default machine allows the commit (ADR-0142, ADR-0020, ADR-0214): a crafted Finding could hold the
gate until it was killed.

ADR-0202 set the cap aside as a limit of its own, under the freeze, with the trigger "a crafted quote
is used to hold a gate: take the fragment cap, through an ADR that lifts the freeze for it". The
owner's instruction of 2026-11-06 asks for every fix the reviews of #441 and #442 left, and the brief
written under it lists this cap as ADR-0202's trigger, on the review's crafted quote.

What real quotes need, counted on 2026-11-08 over the root corpus and the 43 projects under
`docs/decisions/`: 431 evidence rows, 227 of them quoted, 557 quotes - 554 of one fragment, two of
two, one of three (E-05 of `docs/decisions/2026-10-06-kit-vs-prompt-evaluation`). The most quotes in
one row is 13 (E-04 of `docs/decisions/2026-10-04-gap-audit-provenance`), each of one fragment.

Two more ways for a crafted Finding to hold the gate were found on 2026-11-08 while writing this,
neither needing an ellipsis, measured the same way:

- **Each quote normalized its capture again.** `anchorFound` normalized the body it was given on
  every call, and `citations`, the quote recheck and `measure` called it once a quote: 0.1 to 0.5 s
  for a 2 MB capture, by what the capture holds (about 0.1 s for repeated prose, 0.3 to 0.5 s for
  `a a a`). Over one 2 MB capture ten quotes took 1.0 s in `citations` and a hundred took 9.1 s, so
  a Finding of some hundreds would pass the watchdog (expected from those figures, not run). The
  recheck also read both captures again for each citation it served.
- **A cell's unclosed `[quote:` openers were read in quadratic time.** `markersOf` and
  `unreadableQuoteMarkers` looked for each opener's closing bracket from that opener on, to the end
  of the cell when none came, and `unreadableQuoteMarkers` tested each attempt against every span:
  2000, 4000 and 8000 openers (a 20, 40 and 80 KB cell) took 242, 664 and 2973 ms in `quoteAnchors`
  and 374, 1450 and 7454 ms in `unreadableQuoteMarkers`, which `citations` and `measure` both run on
  every row.

## Decision

1. **A quote holds at most `MAX_QUOTE_FRAGMENTS`, 32 fragments,** counted as written: the pieces
   `quoteAnchors` splits on its ellipses, a piece that compares as nothing included
   (`quoteTooManyFragments`). That is more than ten times the most a real quote uses.
2. **`citations` refuses a quote with more as `quote-too-many-fragments`, fail,** before anything
   else is asked of it, the short-quote floor included, and never compares it. The finding names the
   row, the quote's first 40 characters, its count and the cap, and the remedy: quote fewer pieces of
   the passage, or split it into several markers of at most 32 fragments each. It blocks for the
   reason `quote-unreadable` blocks (ADR-0175): a quote nothing compares is a quotation nothing
   checks. A `quote-not-found` would say it is missing from a capture it was never compared with.
3. **The quote recheck reopens** a citation whose old row holds such a quote, too short or not, and
   names it: a state the recheck cannot judge reopens (ADR-0193).
4. **`measure` counts such a quote as a quote not found,** as it counts a marker the gate cannot
   read, and it gives no quote coverage (ADR-0195).
5. **`anchorFound` itself places nothing above `maxFragments`** (by default `MAX_QUOTE_FRAGMENTS`)
   and returns before it reads the body, so a caller that forgets the cap is bounded too, and a quote
   the gate compares costs at most O(32 x occurrences). Every caller in `lib/` asks
   `quoteTooManyFragments` first, so that `false` never reaches a reader of the gate as "not in the
   capture". Only the two tests that drive the search itself with hundreds of fragments (F04's and
   the review of #442's) lift it.
6. **A check call reads and normalizes each capture once** (`comparedCaptures`), however many
   quotes, rows and citations compare with it: one for each call of `citations`, of
   `evidence-supersession` (the quote recheck, a moved citation's included) and of `measureCorpus`,
   keyed on the capture's file name as the corpus spells it. A capture is read when a row first needs
   it and normalized when a quote is first compared with it; its body is dropped then, and the
   compared text kept until the call returns. `anchorFound` takes that compared text in place of the
   body - a value only `comparedCaptures` makes, so a plain string is still normalized and nothing
   unnormalized is searched as if it were. The recheck asks it whether a capture could be read, so a
   file that is gone is still a reason to reopen, never an empty page.
7. **A cell's brackets are matched in one pass.** A stack maps each `[` to the `]` that closes it
   (`bracketCloses`) - what reading on from each opener found, for every opener at once - and
   `unreadableQuoteMarkers` sorts its spans and walks them once beside its attempts, which come in
   order. The answers are the old ones: pinned on four cells in the tests, and the old and the new
   scans agreed on 400,000 random cells of brackets, markers, code spans and URLs (two seeds).
   `quoteAnchors` and `unreadableQuoteMarkers` take `{ work }`, a count of the characters the
   bracket pass reads and the spans walked, so a test counts the work instead of timing it.

The worst a quote can cost now, measured the same way: the densest shape at the cap (32 fragments,
`a` first) took 183 ms over 200 KB and 1176 ms over 2 MB, of which normalizing the capture was 0.3 to
0.5 s, which decision 6 has a check pay once a capture; the search alone took 0.8 to 0.9 s over 2 MB
(2026-11-09). At 33 fragments the matcher returned at once, having read no fragment and not the body.
Linear in the capture, so about five times that at the 10 MiB limit (expected, not measured). After
decisions 6 and 7, over one 2 MB capture, ten quotes took 142 ms in `citations` (1009 before) and a
hundred 140 ms (9102 before); 8000 unclosed openers took 14 ms in each scan, and 80,000 in an 800 KB
cell 43 and 99 ms. Over the 44 corpora, `citations`, `evidence-supersession` and `measure` give
byte-identical output before and after all seven decisions.

## Rejected alternatives

- **A cap on all the fragments of one Finding cell.** It would bound a row's quotes together, but a
  row is not what the search works on; it refuses a cell of many honest one-fragment quotes (13 in a
  real row today); and rows are unbounded too, so it would not bound the gate either.
- **The cap inside `anchorFound` alone, with no finding of its own.** `citations` would report
  `quote-not-found` - "does not occur in" the capture - for a quote that may well be there.
- **The cap at the callers alone, `anchorFound` unbounded.** A future caller that forgets it runs the
  unbounded search; the default in `anchorFound` costs nothing and keeps the bound where the cost is.
- **Counting the compared fragments, not the written ones.** The search runs over the compared ones,
  but a writer reads the written ones, and the rule should be checkable by reading the cell. Counted
  as written, the cap refuses at least as much, so the bound holds either way.
- **A warning, not a fail.** The quote would stay uncompared and the gate pass: an unchecked
  quotation passing, which ADR-0175 refuses for a marker the gate cannot read.
- **Comparing the first 32 fragments and ignoring the rest.** It would check a prefix, and a quote
  whose later fragments were invented would pass.
- **A time budget per quote.** The verdict would depend on the machine's speed and load: the same
  quote found on one machine and refused on another.
- **A lower cap (8, 16) or a higher one (64, 100).** Lower leaves less room for an honest elided
  passage, a table row quoted cell by cell, and would refuse the independent audit's own F04 case
  (21 fragments), which this cap leaves to the search; higher costs a crafted quote proportionally
  more, and no real quote is near either.
- **The ends kept as runs of reach** (ADR-0202's last alternative). The densest crafted case would
  cost per run rather than per occurrence, but each quote would still pay its listing, for a second
  structure to get right; the cap is simpler.
- **For decision 6, one cache for the process, or one on the corpus snapshot every check reads.** A
  cache that outlives the call serves a capture edited since, so it needs invalidation; one on the
  snapshot puts state on what every check shares, outside the quote check. Per call, a preflight run
  normalizes a quoted capture twice (`citations` and the recheck): a constant.
- **A cache bounded by bytes, dropping the capture least recently used.** Memory stays under the
  bound, but rows that alternate over more captures than it holds pay the normalization again, which
  is this attack with more captures. No real corpus comes near a bound (see Consequences).
- **One normalization per row** (`citations` and `measure` already read the body once a row). It
  closes many quotes in one row, not many rows over one capture, nor the recheck's citations.
- **Keyed on the capture's text, or a hash of it.** The text must be read to be keyed; the name is
  what the corpus resolves a row to. Two spellings of one file are normalized twice: time, not a
  verdict.
- **Every capture normalized up front.** It pays for captures no quote compares with.
- **For decision 7, a cap on a cell's markers or openers.** A new refusal, for a cost one pass
  removes.
- **A regular expression for a balanced marker.** JavaScript's regular expressions have no recursion,
  and one bounded in depth is the one-level reading the 2026-10-03 gap audit refused.

## Consequences

- No real quote is refused: none of the 557 holds more than three fragments.
- A quote of more than 32 fragments costs no search at all; one at the cap, at most 32 reads of each
  occurrence. A passage that needs more is quoted in fewer pieces or split: split, each quote is
  checked on its own, so the 300-character bound holds inside each one and not across the split.
- A check call holds the compared text of every capture it compared until it returns, where it held
  one row's capture at a time: about the size of the corpus's quoted captures, at most 6.4 MB in the
  repository today (its largest raw directory, every file counted). A corpus of hundreds of quoted
  captures near the 10 MiB limit would hold gigabytes; a trigger below.
- Tests: eight new ones, each red on the old code. Four for the cap: the matcher refuses 33 fragments
  having read none of them and not the body, and finds 32 (`quotes.test.mjs`); `citations` refuses 33
  by name, before the short-quote floor, and the gate fails on it alone, while 32 are compared and
  found (`quotes.test.mjs`); the recheck reopens on 33 and passes 32 (`quote-recheck.test.mjs`);
  measure counts 33 as not found and covering nothing (`measure.test.mjs`). Three count
  normalizations as `String.prototype.normalize` sees them: `citations` normalizes one capture once
  for six quotes in two rows (`quotes.test.mjs`), the recheck the old and the new capture once each
  for three quotes and two citations (`quote-recheck.test.mjs`), and measure one capture once for six
  quotes in two rows (`measure.test.mjs`) - six times each on the old code. One counts the scan's
  work: two reads of the cell's characters for 10 and for 4000 unclosed openers, and 500 spans walked
  for 500 markers (`quotes.test.mjs`); the old scan kept no count and fails there at zero, and the
  count's value is what a scan reading on from each opener could not give. None of the eight times
  anything. The two search tests of F04 and of the review of #442 pass `maxFragments: Infinity`, so
  they still drive the search past the cap, with up to 401 and 1002 fragments.
- `docs/measurements/2026-10-refresh-baseline/movement.mjs` calls `anchorFound` with a body and has
  no state for the cap, so it would report such a quote as `not-found`; no quote in the corpora
  reaches it.
- **What is still not bounded: the number of quotes.** The cap bounds one quote's search and
  decision 6 one capture's normalization, but each quote is still searched. An absent quote costs one
  `indexOf`, 0.3 ms over a 2 MB compared capture; a crafted quote at the cap over a crafted capture -
  31 fragments `a`, then one past a 400-character run, over 2 MB of `a a a` - took 0.8 to 0.9 s each
  on 2026-11-09, so about 140 of them, a 31 KB Finding cell or as many rows over one capture, would
  still pass the watchdog, and about 30 over a 10 MiB capture (expected from those figures, not run).
  Closing it needs a bound on all the search one check does - a new limit - or a watchdog kill that
  blocks, the posture rule (ADR-0142, ADR-0214): neither is a quote's, and both are the owner's.

## Trigger to revisit

- A real quote needs more than 32 fragments, or a writer is found splitting one only to satisfy the
  cap: raise it, with the census.
- A crafted Finding is used to hold a gate through many quotes at the cap: bound the search one check
  does in all, or make a watchdog kill block.
- A real corpus whose compared captures together near the heap: bound them by bytes, accepting a
  normalization again past the bound.
- The search's cost changes (the ends kept as runs): what the cap buys moves with it.

## Amendment, 2026-12-26 - a long fragment is placed in time in proportion to the page

`indexOf` skips ahead by the last 250 characters of what it looks for, so over a page that repeats itself a longer fragment took
the product of the two lengths: 18 s for a quote of 32 KB over a capture of 512, where this record counts one quote at under a
second. Found beside the phase-2 review of the collection (2026-12-26, F5), whose comparison had the same cost. Such a fragment is
placed by a linear search now (`placesOf`), with the same answers: 60,000 judgments over random texts of few letters, and every
quote of the corpora. Four of their 564 fragments are longer than 250 characters, the longest 278. What stays unbounded is the
number of quotes, as above.

Rejected: **a cap on a fragment's length.** It would be one more refusal, and a long passage may be quoted for good reason.
