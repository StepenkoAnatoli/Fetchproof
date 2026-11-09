# ADR-0238 — A quote copied from what the kit printed compares as the text it shows

- **Date:** 2026-11-09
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
  added, and a quote found before is found now. Done under the owner's instruction of 2026-11-06 to do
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
   as that character. What follows then treats it as the character it is: a format character is dropped,
   a TAB or a line separator folded into a space, a control compared as itself. So a sentence copied
   from the excerpt, the Finding or the pick, escapes and all, is found where its capture holds it, and a
   quote copied from the capture itself compares as before.
2. **Nothing else is read.** An escape of a character `printable` prints as it is - `\x41`,
   `\u00e9`, `\u{1f600}` - stays text and matches only the same text. The excerpt still escapes
   every such character, and the quote is stored as written: the compared text is never stored
   (ADR-0087).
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
  found, escapes or none.

## Trigger to revisit

- A quote is found that matches only because an escape was read where the capture holds something else
  than the character it names: narrow what is read, with the quote in hand.
- `printable` writes its escapes in another form: `unescapePrinted` reads the characters by the same
  class, but a new form must be read too, or a copy fails again.
