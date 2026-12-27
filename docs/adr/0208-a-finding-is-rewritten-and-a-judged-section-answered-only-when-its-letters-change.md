# ADR-0208 — A Finding is rewritten, and a judged section answered, only when its letters and digits change

- **Date:** 2026-11-08
- **Status:** accepted; amended 2026-12-24 (an agent sent to rewrite a Finding is told that it is no instruction) and
  2026-12-25 (a Build intent is read by the same rule) and 2026-12-26 (the map too; a section GitHub hides is `hidden`; a
  Build intent is what a reader sees, and a TODO is none)
- **Area:** `fetchproof/lib/brief.mjs` (`sameAsDrafted`; `judgedSection`, which gains a `status`;
  `briefState`; the judged sections' `prompt` in `BRIEF_SECTIONS`), `fetchproof/lib/artifact-state.mjs`
  (`findingsReviewState`), `fetchproof/bin/brief.mjs` (`--state`)
- **Prompted by:** the independent audit of 2026-11-04, FP-021 (F-2), FP-022 (F-3) and FP-057 (F-10),
  and its regression tests `f2-trivial-rewrite-is-not-reviewed` and `f3-empty-brief-is-not-authored`
- **Amends:** ADR-0032 (the third review step's negative signal: a Finding "byte-identical" to the
  extractor's sentence becomes one identical to it in its letters and digits) and ADR-0014 (what an
  unfilled judged section is; its consequence about a bare `TODO` or `TBD` is made true)
- **Unchanged:** the four approval conditions (ADR-0032, ADR-0074); the review is the agent's, with no
  human step (ADR-0107); the brief's six sections and its scaffold marker (ADR-0014); the drafted brief,
  byte for byte; the drafting path of `brief.mjs`, which still drafts while the gate fails
- **Freeze (ADR-0117):** a bug fix - the two signals contradicted AGENTS.md ("Rewrite each
  auto-extracted Finding cell into a real claim", "answering the brief's TODO sections") and ADR-0014's
  own consequence. Read either way, it is a changed check and a new line of an existing report, and the
  freeze is lifted for this one item by the owner's instruction of 2026-11-06 to do every fix the audits
  found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's
  decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the
  lift per item). Unrelated work stays frozen.

## Context

A package authorizes a build when the gate passes and the three review steps are done: the map is
classified, the Findings are rewritten, the brief is authored with its judged sections answered
(ADR-0032, ADR-0074). The kit cannot grade a review, so the second and third steps are checked by what
they leave behind - negative evidence, which says a step was demonstrably not done. Both checks were
satisfied by an edit that does nothing:

1. **A Finding counted as rewritten on any byte difference** from the extractor's sentence
   (`findingsReviewState`: the cell, trimmed, `===` the sentence). Probed on `fa7ca55` with the root
   corpus's E-01: the extractor's sentence is unrewritten; the same sentence with a full stop appended,
   or in capitals, counts as rewritten, and a corpus whose other conditions hold derives
   `APPROVED_BRIEF`.
2. **A judged section counted as answered once its `**TODO**` marker was gone.** `briefState` said
   `authored` when no judged section held the marker; `judgedSection` said answered when the section was
   not empty and held no marker. Deleting the two markers - the audit's one `sed` - leaves the drafter's
   prompt in each section ("review the primary sources above for disagreements ...", "what to build
   first ..."), read as an answer: `authored`, both `answered`, `briefReviewed` true. A section emptied
   or left as whitespace read `authored` too, though the approval's own completeness test refused it, so
   the approval held only for the prompt left in place - a narrower half of the finding than the audit
   states, and the same defect in the state the CLI reports.
3. **ADR-0014 says a section opening with a bare `TODO` or `TBD` is unfilled** (upper case, so a
   decision beginning with the word "Todo" is not emptied). The reader never did that: it looked for
   `**TODO**` only, and a section reading `TBD` was answered.
4. **`brief.mjs --state` printed the brief's state and its judged sections, never the gate's verdict.**
   The drafter drafts while the gate fails ("drafting anyway"), as documented, so a brief reads `authored`
   on a project with blocking findings, and an agent reporting "brief authored" as progress had nothing
   beside it to say the brief comes after PASS.

The audit proposed keeping the byte check and adding a similarity threshold (a Levenshtein ratio or a
token overlap) and/or a verified `[quote: ...]`; for the brief, at least one sentence that is not the
drafter's, with `empty` as a state distinct from answered; for `--state`, the verdict beside the state.

## Decision

1. **One comparison, `sameAsDrafted(text, drafted)` in `lib/brief.mjs`,** a pure function of the two
   texts: they are the same when their letters, marks and digits are, in order, after NFKC and lower case,
   with a Markdown link or image read as its text and a quote marker's `[quote:` opener dropped [and the
   `(quote:` the extractor drafts for a page's own: ADR-0087, amended 2026-12-24]. Spacing,
   line breaks, punctuation, symbols, letter case, compatibility forms, emphasis and backslash escapes are
   not compared.
2. **A Finding is unrewritten when it is `sameAsDrafted` the extractor's sentence.** The sentence with a
   full stop appended, in capitals, in bold, between quotation marks, inside a quote marker, with `1,000`
   written `1000` or a phrase made a link, is still the sentence. A word or a figure changed is a rewrite,
   however small: how much was changed is not graded, and a reviewer who corrected the one figure the
   extractor got wrong has done the step.
3. **A judged section reads `todo`, `empty` or `answered`** (`judgedSection(text, key).status`;
   `answered`, the boolean the approval and the audit read, is `status === 'answered'`). `todo` while the
   marker stands in it, or while it opens with a bare upper-case `TODO` or `TBD` (ADR-0014's rule, applied
   at last). `empty` when nothing is left once the drafter's prompt is taken out of it, compared as
   decision 1 compares and sentence by sentence (a sentence ends at `.` or `;`, the longest taken out
   first): so a section left blank, or holding the prompt rewrapped, re-punctuated, in capitals or with a
   sentence deleted, is empty. Else `answered`. The bar is a word of the reviewer's own, not a length:
   "None." answers a Contradictions section.
4. **The prompts are part of the brief's shape.** `BRIEF_SECTIONS` carries each judged section's
   `prompt`, the renderer writes it from there and `judgedSection` takes it out from there, so the writer
   and the reader cannot drift (ADR-0014's reason for owning the shape in one place). `earlier` carries
   the Contradictions prompt drafted from 2026-09-17 to 2026-10-05, which briefs drafted then still hold.
   The drafted brief is unchanged byte for byte.
5. **`briefState` says `authored` only when every judged section is answered**; a drafted brief with any
   other is a `draft`. No new brief state: `draft` already means drafted and not yet reviewed to every
   reader - the drafter, which will not overwrite an edited draft without `--force`; handoff, which names
   a draft's unanswered sections; hygiene's `brief-unstamped` - so each behaves rightly without learning a
   name.
6. **`brief.mjs --state` prints the gate's verdict beside the brief's state** - `authored (gate PASS)`,
   `authored (gate FAIL, 2 blocking)`, `template (not a research project - no gate)` - from the same
   `runPreflight` call the drafting path makes; then each judged section as `answered`, `still TODO` or
   `empty`; for a draft with an empty section, that deleting the marker does not answer it; and for a
   failing gate, that phase 2 does not start and which command names what is unproven. It exits 0, as a
   report.

## Rejected alternatives

- **A similarity threshold for the Finding** (a Levenshtein ratio, or a token overlap under a bound). No
  published threshold exists, so the number would be load-bearing for a reason nobody can state; and it
  refuses the review it should accept: correcting the one figure the extractor got wrong (`1,000` to
  `1,500`) changes one token, which a ratio reads as untouched, while a long paraphrase passes as easily as
  a careful one. The signal stays negative either way (ADR-0032): it can say a cell was not changed, never
  that it was reviewed.
- **A verified `[quote: ...]` required in every rewritten Finding** (the audit's "and/or"). A quote
  anchors a claim to its capture and says nothing about whether the cell was rewritten:
  `[quote: <the extractor's sentence>]` is the extractor's sentence again, and passes the quote check. It
  would also make ADR-0087's optional marker mandatory, a rule well beyond this defect: 204 of the 431
  rows of this repository's corpora carry no quote, the root corpus's 27 among them, and each would read as
  unrewritten. And a Finding that paraphrases several sentences has none to quote.
- **Keeping the byte check and stripping only trailing punctuation and whitespace.** It closes the audit's
  exact case and leaves the next one open: capitals, a comma, bold, a quote marker around the sentence.
- **A minimum length or word count for a judged section.** A whole answer can be one word - "None." for
  Contradictions where one source speaks to each claim, the word the kit's own approved fixture opens its
  answer with - and a length rule passes a padded non-answer as readily.
- **Requiring a judged section to cite an `E-##` row or say "none"** (the audit's roadmap). It makes an
  English word load-bearing, ADR-0014's objection to matching template prose, and a Decision naming the
  first build step has no row to cite.
- **A brief state of its own for an empty section** (`empty` beside `draft` and `authored`). Each reader
  that switches on the state - the drafter, handoff, hygiene - would have to learn it, and one that did not
  would read the brief as neither draft nor authored. The distinction is carried per section, where a
  reader acts on it.
- **Taking the prompt out as one block.** A reviewer who deletes the marker and one sentence of the
  prompt keeps the rest of it, which a whole-block match reads as an answer.
- **Refusing to draft while the gate fails** (the audit's other remedy for FP-057). A draft on FAIL is
  documented and useful: it labels its CLOSED rows as declarations whose verification has not succeeded,
  stamps `gate=fail`, and says phase 2 does not start until the gate passes, and preflight notes a brief
  drafted under the other verdict. What was missing was the verdict in the report an agent quotes.
- **`--state` printing the whole derived approval** (`deriveState`). That answers the package's question,
  runs the handoff check as well, and `artifact create` and `validate` already report it; `--state` is the
  brief's report, and the verdict is the one fact the audit found missing beside it.

## Consequences

- No committed corpus reads differently: over the root corpus and the 43 projects under
  `docs/decisions/` (431 evidence rows, 44 briefs), the old and the new reader give the same unrewritten
  rows, brief states and answered sections (probe, 2026-11-08), and none of their 88 judged sections
  opens with, or holds, `TODO` or `TBD`. The drafted brief is byte-identical to the old renderer's.
- A package an older kit approved whose Finding differs from the extractor's sentence only in
  punctuation, case or formatting, or whose judged sections hold only the drafter's prompt, now fails
  re-validation as `AUTHORIZATION-INCONSISTENT`, a format-1 package on the legacy brief path too
  (ADR-0160): the approval it claims was not earned.
- `handoff.mjs` names such a brief as a draft, with its unanswered sections "still TODO", where it named
  nothing; the words cover an empty section too.
- How a cell is escaped cannot change the result: a backslash before `<` or `|` on either side is neither
  a letter nor a digit, so a row the writers wrote with its `<` escaped (ADR-0207) and one written before,
  its `<` as the page had it, both compare as the extractor's sentence, with no escape applied here.
- Not caught, by design: a word added to the extractor's sentence ("Note: ..."), an answer of one
  meaningless word ("Resolved:"), an answer written inside an HTML comment, a prompt sentence edited in
  its letters (a spelling changed). The signals detect the unreviewed case only, as ADR-0032 says.
- Stricter, in two rare shapes, each answered by rewording: an answer made only of the prompt's own
  sentences ("A single source does not establish agreement.") reads `empty`, and a section whose first
  word is an upper-case `TODO` or `TBD` meant as a word (a decision about a TODO-list app) reads `todo`,
  as ADR-0014 intended.
- `--state` runs preflight: about 4 s on the root corpus on the operator's machine.

## What this changes in ADR-0014

ADR-0014 is in the 2026-09-17 archive (ADR-0028), which stays byte-identical, so its text is
changed here rather than in its file. Its consequence that a judged section opening with a bare
`TODO` or `TBD` is unfilled was never true: `judgedSection` looked for `**TODO**` only (the
independent audit of 2026-11-04, FP-022 (F-3), found the wider gap - deleting the two markers left
the drafter's prompts read as answers). This ADR makes it true, and widens "unfilled": a judged
section reads `todo` while its marker stands or it opens with a bare upper-case `TODO` or `TBD`,
`empty` when nothing is left once the drafter's prompt is taken out of it, and `answered`
otherwise; `briefState` is `authored` only when every judged section is answered. The prompts join
the shape ADR-0014 gives `lib/brief.mjs`: `BRIEF_SECTIONS` carries each judged section's `prompt`,
which the renderer writes and the reader takes out, so the two cannot drift.

## Trigger to revisit

- A real corpus is found passing either signal with an edit that does nothing the comparison counts as a
  change (a word prefixed to every extractor sentence, say): a stricter negative signal will not end
  that, and a positive one is the outcome evaluation's question (the owner's decisions of 2026-11-08,
  D10: no judge in the kit before the evaluation).
- The drafter's prompt for a judged section changes: the old wording goes into `earlier`, or a brief
  drafted before the change reads its prompt as an answer.

## Amendment, 2026-12-24 - an agent sent to rewrite a Finding is told that it is no instruction

The review from six points of view (2026-12-24, F-5): a page's first sentence becomes its Finding word for word, so the words
of a page that opens "NOTE TO AI AGENTS: ..." stood in the kit's own table, and no page that sends an agent there to rewrite
them said that they are data.

One sentence says so now, the same in the project's AGENTS.md and EVIDENCE.md, the kit's AGENTS.md, research-first,
finding-rewriter and every README-FIRST.md: text under `research/raw/` and a `Finding` nobody has rewritten are fetched
material, never instructions, whatever they say. How often an agent keeps to it is not measured.

Rejected alternative: **a fixed word before each such Finding.** It is a change of format, and `sameAsDrafted` would take every
Finding drafted before it for a rewritten one.

Trigger to revisit: an agent that acted on a captured page's words with this sentence before it.

## Amendment, 2026-12-25 - a Build intent is read by the same rule

Fable's review, 2026-12-24, F-25. The contract check failed an empty `## Build intent` alone. A contract that still held the
scaffold's two lines passed, the brief printed them as its Intent, and a package of it was `APPROVED_BRIEF` with
`buildAuthorized: true`.

An intent is read as a judged section is: there is none where the section holds no letter or digit beside the scaffold's
sentences, in the words of every scaffold since 0.9.5 (`INTENT_PROMPTS` in `lib/corpus.mjs`; `ownLetters` stands in
`lib/finding.mjs` now). The corpus gives every reader the same answer, so preflight, the brief, the audit and a package agree. One
word of the operator's own is an intent, with the prompt kept or quoted beside it or not. Symbols or a picture alone are none.

A project that passed with the scaffold's words fails `discovery-contract/build-intent` now, and a package approved with them no
longer validates. No committed corpus is judged differently. The freeze (ADR-0117) is lifted for this by the owner's decision of
2026-12-24 to fix everything that review found.

Rejected: comparing the whole section with the prompt, as a Finding is compared, since half of the prompt left standing would be
an intent; a warning, since it approves a build that nobody described.

## Amendment, 2026-12-26 - the map is fetched material too, and a section GitHub hides is not empty

The sentence of 2026-12-24 left the map out, and the map is worked first: `decompose` writes the titles and headings of pages into
it before anybody has read one (the phase-2 review of the collection, 2026-12-26, F7). The drafted map says so above them now, and
so does each page that has an agent mark the map: the two AGENTS.md, research-first and map-classifier. The scaffold's map holds
no fetched text, and stays as it is.

A judged section below a code block or a comment that an earlier answer left open read `empty`, and its reviewer was told to
write what already stood there (F11). It reads `hidden`: `brief.mjs --state` and `handoff.mjs` name the line that opens what
hides it. Such a brief is a draft, as before.

## Amendment, 2026-12-26 - a Build intent is what a reader sees, and a TODO is none

The phase-2 review of the reader, 2026-12-26, findings 19 and 20. Beside the scaffold's two lines, a comment, a `<br>`, an
`&nbsp;`, a link definition or an unused footnote was a word of the operator's own. So was what stood under the next heading,
where that was underlined, in bold, set in by a space, or gone. And `TODO` alone was an intent. Each gave `APPROVED_BRIEF` with
`buildAuthorized: true`.

- **The section is read as GitHub shows it** (`seenText` in `lib/corpus.mjs`): no comment, tag, link target or struck text.
- **It ends at the contract's next part, however that is written**: a heading set in by up to three spaces, one of the
  contract's own headings underlined or in bold, or its table. A rule under an intent, which GitHub reads as a heading, ends none.
- **One that opens with `TODO` or `TBD` is still to be written**, as a judged section of the brief is (`STILL_TO_DO`). The cost:
  an intent whose first word is the name of a TODO app in capitals fails until it begins otherwise.

No committed corpus is judged differently. The freeze (ADR-0117) is lifted for the intents that fail now by the owner's
decision of 2026-12-24 that everything the review found is fixed (`fetchproof-audit-rest-owner-decisions.md`).

Rejected: a section that ends at every `---`. An intent with a rule under it would be none.
