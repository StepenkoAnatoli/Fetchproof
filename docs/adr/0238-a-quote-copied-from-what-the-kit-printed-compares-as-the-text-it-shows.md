# ADR-0238 — A quote copied from what the kit printed compares as the text it shows

- **Date:** 2026-11-09 (amended twice 2026-11-10, below)
- **Status:** accepted
- **Area:** `fetchproof/lib/quotes.mjs` (`normalizeForMatch`), `fetchproof/lib/render.mjs` (the new
  `unescapePrinted`), `fetchproof/bin/evidence-context.mjs` (its help)
- **Prompted by:** the re-review of 545851b (2026-11-09), C15b-F4, low, a regression of 545851b: a
  sentence copied from evidence-context's excerpt, as the command printed it, into `[quote: ...]` failed
  `citations/quote-not-found` when it held a hidden character - 5 of 5 shapes in the re-review's probe,
  all found on 545851b's parent.
- **Extends:** ADR-0087 (quote anchors: what the comparison undoes), ADR-0218 (the escapes; amended
  again the same day, whose item 4 points here)
- **Freeze (ADR-0117):** a bug fix, a regression's: no check, flag, refusal, code, exit or file format is
  added, and a quote found before is found now (but for one that alters a page's own escape text: the
  amendment below). Done under the owner's instruction of 2026-11-06 to do
  every fix the reviews find (`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the
  owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4).

## Context

ADR-0218's first amendment (2026-11-09) has evidence-context escape each field a cited row shows - the
excerpt, the Finding, the extractor's pick - through `printable`, which writes each control, format
character, line or paragraph separator, lone surrogate and default-ignorable character as `\xNN`,
`\uNNNN` or `\u{N}`. The excerpt is the capture's text as the command shows it to the agent that
judges the unknown, and the kit's guidance has a claim's sentence copied from the capture into
`[quote: ...]` (AGENTS.md, step 4; ADR-0087). Copied from the excerpt, the sentence held the escape where
the capture holds the character. The comparison, `normalizeForMatch`, drops the format characters and
every backslash and folds white space, but kept the escape's letters - `u200b`, `xad`, `x09` - so the
quote was not found: `quote-not-found` is a FAIL under every policy (`checks.mjs`). In the re-review's
probe, five sentences holding a zero-width space, a soft hyphen, a TAB, an emoji's variation selector and
a Persian joiner each failed on 545851b, and each was found on its parent, whose excerpt printed them raw.
Rerun on 30003c6 with six more - a word joiner, U+FEFF, a left-to-right mark, a tag character, U+0085,
U+2028 - 11 of 11 failed. Such characters are not rare in captures: 558 zero-width spaces stand in 32 of
the repository's 188 captures (`quotes.mjs`).

ADR-0218 accepted escapes in research's progress lines because "a progress line is read, not typed". The
excerpt is copied.

## Decision

1. **The comparison reads each escape `printable` writes as the character it names, on both of its
   sides, first** (`unescapePrinted`, `render.mjs`, at the start of `normalizeForMatch`): `\xNN`,
   `\uNNNN` and `\u{N}` whose character is one `printable` escapes, by the same property class
   (`UNPRINTABLE`); a pair of surrogate escapes, as `printableJson` writes a character past U+FFFF, reads
   as that character (only in the spellings the kit writes: the amendment below). What follows then
   treats it as the character it is: a format character is dropped,
   a TAB or a line separator folded into a space, a control compared as itself. So a sentence copied
   from the excerpt, the Finding or the pick, escapes and all, is found where its capture holds it, and a
   quote copied from the capture itself compares as before.
2. **Nothing else is read.** An escape of a character `printable` prints as it is - `\x41`,
   `\u00e9`, `\u{1f600}` - stays text and matches only the same text. The excerpt still escapes
   every such character, and the quote is stored as written: the compared text is never stored
   (ADR-0087). (It holds since the amendment below: two surrogate escapes of such a
   character were read as it.)
3. **evidence-context's help says so**: a character a page hides shows as an escape, and a sentence copied
   with it is still found in its capture.

Over the repository's 44 corpora on 2026-11-09 - the root and the 43 under `docs/decisions/` - 9 of the
431 captures the evidence rows name hold text of that shape, which now compares otherwise: code and
specifications that write `\u0000`, `\x00`, `\x7f`, `\u000a`, a surrogate pair, or U+200C as
`\u200C`. None of the 557 quotes compares otherwise, and no quote's verdict - found, too short -
changed.

## Rejected alternatives

- **The excerpt prints such characters as typed** - for the excerpt, the Finding and the pick, a list of
  the hidden characters ordinary text holds: TAB, the soft hyphen, the zero-width space, the joiners, the
  word joiner, U+FEFF, the emoji presentation selectors. A copy then holds the character. It keeps the
  copy only for the characters on the list, and the rest still fail: a tag character, which the sequence
  of a flag emoji holds (England's), a directional mark, which pages in Arabic, Hebrew and Persian hold,
  U+0085 and U+2028 - none of which may print raw (ADR-0218: each begins a line, drives the terminal, or
  hides text from the reader, and a tag sequence spells text an agent reads). And it is a list again,
  where `printable` decides by property: a list of ranges let the tag characters and the variation
  selectors through, unseen in a line read to decide (the re-review of #442, second pass). An invisible
  character in an agent's context is what the escape exists to show.
- **TAB printed as typed, and the cost named in the help** (the re-review's smallest fix: "copy a quote
  from the capture; hidden characters show here as escapes"). TAB is one of the five shapes, and the help
  would send the reader to the file this command exists to spare them, where an agent's tools may show
  the same characters as nothing.
- **The quote's side alone read so, each fragment tried both ways.** A capture holding `\x09` as text,
  a page of code, would compare as `x09` while a quote copied from it compared both ways: a quote of n
  fragments has up to 2^n readings, or a search of its own beside ADR-0202's. Read on both sides, a
  capture has one compared text (`comparedCaptures`, ADR-0217), and its own escape text and a quote
  copied from it compare as one.
- **Every escape read, of any character.** `\x41` read as `A` would let a quote holding escapes match
  text it does not show. Read only for the characters `printable` escapes, an escape compares as a
  character the comparison already dropped, folded or matched exactly when it stood raw in the quote.
- **The hidden characters dropped from the excerpt instead of escaped.** The comparison drops the format
  characters anyway, so a copy would be found; but the reader would not see that a page held a tag
  sequence or a directional override, which is why ADR-0218 escapes them.

## Consequences

- A sentence copied from evidence-context's excerpt, Finding or pick as printed is found in its capture;
  so is one copied from any other line `printable` wrote, research's progress lines among them.
- A quote holding an escape shows it in EVIDENCE.md, on GitHub and in the brief - `\u200b` where the
  page shows nothing. It names the character the capture holds there.
- A capture's own text shaped like such an escape - a page of code, a specification - compares as the
  character; a quote copied from it compares with it as before, unless the quote begins or ends inside
  such an escape, which none of the repository's 557 does.
- The comparison stays exact after normalization (ADR-0087): an escape compares as the character it
  names and as nothing else, so a quote that differs from its capture in a word or a figure is still not
  found, escapes or none. (Not for a page's own escape text: the amendment below.)

## Trigger to revisit

- A quote is found that matches only because an escape was read where the capture holds something else
  than the character it names: narrow what is read, with the quote in hand.
- `printable` writes its escapes in another form: `unescapePrinted` reads the characters by the same
  class, but a new form must be read too, or a copy fails again.

## Amendment, 2026-11-10 - only an escape the kit writes for a hidden character is read, and what a page's own escape text moves is named

The re-review of 74647cc (2026-11-09), this record's commit, found decision 1 reading more than decision 2 allows
(C15c-F1, medium, narrow in reach) and two of this record's sentences false for a capture holding escape text (C15c-F2,
low). Its breaker's report holds each probe. A bug fix under ADR-0117, done under the instruction and decisions this
record cites: no check, flag, refusal, code, exit or file format is added.

1. **Only an escape the kit writes for a character `printable` escapes is read** (C15c-F1). `unescapePrinted` tested
   each `\u` escape alone, and a lone surrogate is a character `printable` escapes, so each half of a pair was read and
   the two joined into whatever character they name: an emoji, or one of the 777 mathematical letters and digits past
   U+FFFF that NFKC folds to ASCII. A quote whose every letter and digit was written as the two escapes of its bold
   form - no letter of the sentence shown - was found by the citations check, the quote recheck and `measure`, where the
   code before this record failed it; decision 2's `\u{1f600}` stayed text, but its pair `\ud83d\ude00` read as
   U+1F600. Now an escape is read only in a spelling the kit writes for that character: `printable`'s - `\x` and two
   hex digits to U+00FF, `\u` and four to U+FFFF, `\u{N}` past it with no leading zero - or JSON's, which
   `printableJson` and `JSON.stringify` write - `\u` and four, but for the five controls JSON writes as `\b`, `\t`,
   `\n`, `\f` and `\r` - in lower-case hex, as each writes it. Two surrogate escapes read as their character only
   where it is one `printable` escapes, as `printableJson` writes it, and stay text otherwise; one with no partner
   beside it reads as the code unit it names, as `printable` writes a surrogate an excerpt's cut left alone, and pairs
   with no escape beside it: one beside a raw partner stays text (two apart still paired after the comparison's later
   drops, the second amendment's item below). Every character `printable` escapes, written as it prints it or as
   `printableJson` writes it, still reads back (6,321 of 6,321, the 4,126 pairs among them), and no character it prints
   as it is reads from its two escapes side by side (0 of the 1,044,450 past U+FFFF, where all of them did; split,
   they did until the second amendment). Decision 2 holds as
   written now, and `\u{a}`, `\u200B` and `\u000a`, which the kit never writes, stay text too.
2. **A page's own escape text is still read, and what that moves is named** (C15c-F2). The comparison reads both sides
   alike, so a capture of code or a specification holding such a text compares as the character, and verdicts moved
   both ways: a quote that leaves out a capture's `\u200b` text, or writes a space for its `\x0a`, is found (the
   re-review's B1 and B2); one that drops the escape's backslash, changes its letter case, begins inside it, or meets
   U+FF3C on one side is no longer found (C1, C2, C3, C5, C6). The freeze line's "a quote found before is found now" and
   the consequence "a quote that differs from its capture in a word or a figure is still not found, escapes or none"
   were false for them. Decided: the capture's side stays read. Read on the quote's side alone, a quote copied word for
   word from such a capture - a page's own `\x0a` - compares as a line feed against the capture's letters and fails
   (the re-review's B3), where it is found now and was before this record, and the kit's guidance has a quote copied as
   the capture shows it (ADR-0087). Over the repository's 44 corpora on 2026-11-10, 8 of the 431 captures the evidence
   rows name compare otherwise than before this record (9 under item 1's code before), none of the 557 quotes holds such
   text, and no verdict moves, before this record, under it or now. B1 and C1 are pinned in a test, as the spacing
   rule's merges are (ADR-0192).

Rejected alternatives:

- **The quote's side alone read** (the question C15c-F2 asks): the word-for-word copy above fails, for a page of code -
  the class this record exists to close.
- **A quote found under either reading**, both sides read or neither, which finds C1 to C6 again: a second compared
  text for each such capture and a second search for each quote that fails the first, with the floor (ADR-0191) judged
  on two readings, for alterations of a page's escape text that no quote in the repository makes; B1 and B2 would stay
  found.
- **A lone surrogate escape left as text too.** An excerpt cut inside a pair prints its half so, and a quote copied to
  that end would fail again; read as the unit, it compares with the half the capture holds (the re-review's A3).

Consequences:

- Decision 1's reading is the spellings item 1 names; a quote written in other escapes compares as their text.
- The freeze line holds but for a quote that alters a page's own escape text: drops its backslash, changes its letter
  case, begins inside it, or meets U+FF3C (C1, C2, C3, C5, C6). A quote may leave out a page's escape text of a hidden
  character, or write a space for its escape of a white-space character (B1, B2); a word or a figure changed is still
  not found.

Trigger to revisit, added: a quote found that matches only through a page's own escape text - narrow the capture's
reading, with the quote in hand; `printable` or `printableJson` writes an escape in another spelling - read that one too.

## Amendment, 2026-11-10 - a lone surrogate is dropped before the comparison's other drops

The re-review of 90d6b4e (2026-11-09) found the first amendment's item 1 closed for two surrogate escapes side by side
only (C41-F1, medium, narrow; the C15c-F1 class). A bug fix under ADR-0117, done under the instruction and decisions this
record cites: no check, flag, refusal, code, exit or file format is added.

Context: `unescapePrinted` reads a surrogate escape with no partner beside it as the code unit it names, as item 1
decided, so that a quote copied to the end of an excerpt cut inside a pair compares with the half its capture holds (the
re-review of 74647cc's A3). `normalizeForMatch` then drops the format characters, a link's syntax, `*`, `_`, backticks
and backslashes. Two such units with one of those between them stood together after that drop and formed the character
they name: the re-review's S1 to S9 and S11 (halves split by a zero-width space or its escape, a soft hyphen's escape,
`_`, `*`, a backtick, a backslash or an empty link) and a three-word Adlam quote, every letter written as its two escapes
with `_` between, were found against the page, though GitHub shows none of their letters. NFKC runs before the join, so
no ASCII letter is reachable; every character past U+FFFF that `printable` prints as it is and NFKC keeps was.

Decision: `normalizeForMatch` drops every lone surrogate right after `unescapePrinted`, before NFKC and every other drop -
the units it read and any raw one alike; a well-formed pair is one character there and is kept. On the worktree of this
amendment (the C50 probes): none of the 1,044,450 code points past U+FFFF that `printable` prints as they are, written as
two escapes split by any of the seven characters above, compares as its character or as anything at all (on b228080,
sampled every 16th, 65,150 of 65,278 compared as the character); A3, and a quote starting with a cut low half, are found
as before; over the repository's 44 corpora the 557 quotes keep their verdicts (556 found, 1 found and short) and the
227 captures they cite compare as before.

What it moves: a lone surrogate's escape compares as nothing on either side. A quote holding one where its capture holds
the pair's character is not found unless the words around it are the page's; one at a quote's edge is dropped, as A3's
is. A capture's own text of a lone surrogate's escape - a page of code - is dropped too, so a quote that leaves it out is
found, as B1 is, and one that writes the character a page's split escapes spell is not.

The first amendment's item 1 said a lone escape "never pairs" and that no character it prints as it is reads from its
two escapes (0 of the 1,044,450): true of escapes side by side, not of two apart; corrected in place. The same words in
render.mjs, quotes.mjs, the architecture map, the C15c-F1 test's comment and the CHANGELOG are corrected with this
amendment.

Rejected alternatives:

- **Read a lone surrogate escape as nothing in `unescapePrinted`.** It reads back what `printable` and `printableJson`
  write, and a raw lone surrogate - an in-memory text - would still pair after the later drops; one drop with the
  comparison's others closes both.
- **Leave a lone surrogate escape as text** (rejected by the first amendment): a quote copied to an excerpt's cut end
  fails again (A3).
- **Refuse a join after each later drop.** Every drop would need the check, and the next drop added would need it too;
  dropped first, no half is left to meet another.

Trigger to revisit, added: a step that can join code units is added to the comparison before this drop, or a reader of
the compared text needs a lone surrogate kept.
