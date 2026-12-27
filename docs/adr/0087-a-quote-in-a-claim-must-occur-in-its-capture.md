# ADR-0087 — A quote in a claim must occur in its capture

- **Date:** 2026-09-28
- **Status:** accepted; amended by ADR-0126 (a quote under three words but at least 40 characters is not short) and
  2026-12-24, twice, below (a page cannot write a marker; whole words, and words a page took back), and 2026-12-26, below
  (where a word ends)
- **Area:** `lib/quotes.mjs`, `lib/checks.mjs` (`citations`: `quote-not-found`, `quote-too-short`)
- **Evidence:** `docs/decisions/2026-09-28-quote-anchors/` (U-01..U-03)

## Context

The kit proves that a cited page was fetched and not edited. It cannot tell whether a claim
reads that page correctly, and a gate that judged prose would be wrong. One part of that gap
needs no judgement at all: whether a quoted passage actually occurs in the cited page.

- **The failure is real.** A deep-research report attached six quotations to real, well-placed
  citations, and none of the six occurred anywhere in its corpus (E-01).
- **Working links are not supported claims.** Across 14 models, working and relevant
  citations supported their specific claim only 24-77% of the time (E-04).

## Decision

- **The marker:** an EVIDENCE Finding may carry `[quote: ...]`, the same shape as
  `[render-reviewed: ...]`. A row may carry several. An ellipsis (`...` or `…`) separates
  fragments, and every fragment must occur in the row's capture, in order.
- **Matching:** exact after normalization, for comparison only. At least one normalized
  fragment must be nonempty and match; formatting-only fragments alongside real text are
  ignored, while an anchor with no remaining text cannot be reported as found.
  - **Normalization:** NFKC, curly quotes and long dashes to plain ones, Markdown link
    syntax to its text, emphasis, backticks and escapes removed, whitespace collapsed, case
    folded.
  - **Where it applies:** to the capture body, after its front matter.
- **Severity:**
  - A quote not found is `citations/quote-not-found`, blocking under every policy. The
    capture refutes a claim about itself, the same class as an edited capture.
  - A quote under three words is `citations/quote-too-short`, a warning.
  - A row with no marker is not a finding. Anchors are opt-in.
- **Proven on real captures:** in the research project's own corpus, five quotes, taken from
  pages with Markdown links, backticks and footnotes, were all found.

## Rejected alternatives

- **A fuzzy fallback (0.92 similarity, as OpenContracts uses).** There, a failed quote only
  loses its quotation marks. Here it fails the gate, and a 0.92 match accepts an invented
  word inside a real sentence, which is the failure being caught.
- **Checking quotation marks in free prose.** Across this repository's 17 corpora, a naive
  pairing of quotation marks read the text between two quotes as a quote, again and again.
  That makes a checker that is wrong about prose.
- **Judging whether the quote supports the claim.** That is prose judgement, and it stays
  with the reviewer (AGENTS.md: no gate judges prose).
- **A new EVIDENCE column.** It would change a table format that every corpus and parser
  shares. The marker fits in the existing Finding cell, as `[render-reviewed: ...]` already
  does.

## Amendment, 2026-12-24 - a page cannot write a marker

A marker is a reviewer's word that a passage was copied. The kit drafts a Finding from the page, and a page that printed
`[quote: ...]` had the kit write that marker: the gate found the passage in the capture and counted a checked quote in a
row nobody had read. `[quote the docs]` failed the gate (ADR-0175) on a row nobody had written (Fable's review,
2026-12-24, F-4).

Where the text is extracted (`lib/finding.mjs`), the `[` that would open a marker, or an attempt at one, is written `(`.
That holds for the page's sentence and for its title. A row already written is not changed. It still counts as drafted
until it is rewritten: the comparison of ADR-0208 leaves `(quote:` out as it leaves `[quote:` out. A kit from before this
amendment does not, so it takes such a row drafted by this kit for a rewritten one.

Rejected:

- **A second guard where the gate reads.** The gate cannot tell a page's marker from a reviewer's.
- **Take the marker out.** What stands around it can close up into another: `[[quote: quote: x]`.
- **A bracket that only looks like `[`.** A person would read a marker there.

## Amendment, 2026-12-24 - whole words, and words a page took back

A quote the check found could say the opposite of its page: "supported on Windows 11" was found in "unsupported on Windows
11", "$10" in "$100", and a sentence the page had struck out counted as the page's word (Fable's review, 2026-12-24, F-33
and F-60).

1. **Each fragment begins and ends at the edge of a word or a number**, beside an ellipsis too. A word is a run of letters,
   marks and digits, with the hyphens inside it: "commercial use" is not in "non-commercial use". A number holds the points
   and commas between its digits. A word also ends where the page has something the comparison drops or spells out - a
   link's syntax, emphasis, a code mark, a footnote's number, a long dash - and beside a character of a script that puts no
   space between its words. A quote may begin after an apostrophe inside a word, as in `l'offre`.
2. **A quote found only in text the page strikes through fails**, by a rule of its own, `quote-struck-through`. Struck means
   between the `~~` marks a capture holds. A quote that copies a `~~` shows what it quotes, and is found.
3. The finding says how the quote stands there, and so do the recheck after a refresh (ADR-0193) and `measure`.
4. The excerpts the kit prints (`evidence-context`) are cut between words, where they had been cut inside one: a quote
   copied to the end of an excerpt is still found.

All 558 quotes in the repository's 45 corpora are found as before.

What it does not see: words struck by raw HTML, `<s>` or `<del>`; a page the keyless transport fetched, whose capture keeps
no strike-through; and the two gaps ADR-0193 names, a new heading above the words and a changed passage under an ellipsis.
The README says once what a found quote does not prove.

The freeze (ADR-0117) is lifted for it by the owner's decision of 2026-12-24: everything the review found is fixed
(`fetchproof-audit-rest-owner-decisions.md`).

Rejected:

- **Edges at spaces alone.** Three of the 558 quotes end where a link of the page's does.
- **A hyphen ends a word.** The page's "non-commercial use" would carry "commercial use".
- **Fail a quote whenever a struck copy of it stands in the page.** The page may say it again in its present text.

## Amendment, 2026-12-26 - where a word ends, and what a draft keeps of its page

The phase-2 review of the reader, 2026-12-26, findings 6 and 22 to 25, corrects the two amendments above.

- **A word ends before a capital that a small letter stands against, unless another capital or a digit follows that one.** A
  converter writes a term and its definition so. It ends after JSON's `\n`, `\r` and `\t` too, before any capital. A sentence copied
  from there was refused as inside a longer word. For a day any capital began a word, and "SQL databases are supported" was found once
  the page said "NoSQL databases are supported" (the last review before the push, 2026-12-27, finding 11).
  - What it still finds: a quote that ends or begins inside a name whose next part is written so, "Java" in "JavaScript", "Git" in
    "GitHub", "Allowed" in "NotAllowed".
  - Its price: a sentence that opens with a word in capitals, and that a converter glued to the word before it, is refused again:
    "API keys expire" in "keysAPI keys expire", "HTTP 429 is returned" in "errorsHTTP 429 is returned".
- **A hyphen joins a letter to a digit after it, too.** "2xx responses are not billed" was found in "Non-2xx responses are not
  billed". Between two digits it joins nothing: "10 requests" is in "5-10 requests".
- **A symbol read as a digit is no digit of the number beside it.** "$101" was found in `$10¹`.
- **Nor can a page write the note that a partial capture was reviewed.** `[render-reviewed: ...]` is drafted with a `(`, as a
  quote marker is.
- **A draft keeps the page's `~`.** A sentence the page strikes out is drafted struck out, where it had been drafted as its
  claim, and `10~20` had been drafted as 1020.

All 558 quotes in the repository's 45 corpora keep their verdict. The freeze (ADR-0117) is lifted for the quotes that fail
now by the owner's decision of 2026-12-24 that everything the review found is fixed
(`fetchproof-audit-rest-owner-decisions.md`).

Not seen: a number that a page parts with `**`. "210" is found in `2**10`, since `20**24**` is 2024 to a reader.

Rejected:

- **A word ends before any capital, or after a digit too.** "uploads of 10" would be found in "10GB".
- **A hyphen joins two digits.** Honest quotes of "5-10 requests" would fail.
