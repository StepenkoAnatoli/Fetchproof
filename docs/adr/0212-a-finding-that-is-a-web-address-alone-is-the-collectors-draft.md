# ADR-0212 — A Finding that is a web address alone, over a page with no title and no sentence, is the collector's draft

- **Date:** 2026-11-08
- **Status:** accepted
- **Area:** `fetchproof/lib/artifact-state.mjs` (`findingsReviewState`)
- **Prompted by:** the fresh-eyes re-review of ab08129 (2026-11-08), a lead its breaker found
  outside that task: behind a redirect, a row nobody touched over a page with no title and no
  sentence read as rewritten - a fail-open toward `buildAuthorized`.
- **Relates to:** ADR-0032 (reviewed Findings, one of the four approval conditions), ADR-0208 (a
  Finding is rewritten only when its letters and digits change), ADR-0016 (the extractor's
  Finding), ADR-0207 (the writers' escapes, amended the same day)
- **Freeze (ADR-0117):** a bug fix: a corpus nobody reviewed could be read as reviewed. No check,
  flag, refusal, configuration key or file format is added, and the comparison only reads more rows
  as unrewritten, never fewer. Done under the owner's instruction of 2026-11-06 to do every fix the
  reviews found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and
  the owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4).

## Context

`findingsReviewState` finds a Finding nobody rewrote by drafting it again: the extractor's sentence
over the capture's body, falling back to the capture's title or URL, compared with the cell
(`sameAsDrafted`, ADR-0208). The collector drafted the cell the same way, but its fallback is the
page's title or the URL it ASKED for (`collectOne`), while the capture's front matter, the evidence
row's URL cell and the ledger record the URL it GOT. Over a page with no title from which the
extractor takes no sentence - a short JSON answer, `{"rpm": 60}` - both fall back to a URL, and
behind a redirect the two differ: http to https, a moved path, a `latest` that answers with a
version. The row read as rewritten, and a corpus nobody had reviewed met one of the four approval
conditions. Rerun on 8cb1f37 (2026-11-08), which made the comparison `sameAsDrafted`: both
redirects still read `reviewed: true`, as `http` and `https` differ in a letter and a moved path in
more. The capture and the ledger hold only the URL it got.

## Decision

Where the capture has no title and the extractor takes no sentence from its body, a Finding that is
one `http` or `https` URL and nothing else - read without the backslashes a writer puts in one
(ADR-0207) - is the collector's draft, and its row is unrewritten. A claim written over it, which
holds a space, still counts as a rewrite; where the page has a title or a sentence, the comparison
is ADR-0208's alone.

## Rejected alternatives

- **The collector drafts from the URL it got.** It would make the two sides agree for the rows
  written from now on, but a row an older collector wrote holds the URL it asked for, and the state
  judges the corpora already collected; the state's reading covers both.
- **Record the URL asked for, in the capture's front matter or the ledger, and draft from it.** A
  new key is a format change under ADR-0117, and the captures and entries already written hold
  none.
- **Compare the URLs as `urlKey` reads them.** A redirect can go anywhere - a moved path, another
  host - and `urlKey` does not make those the same URL.

## Consequences

- Behind a redirect, a corpus whose title-less pages with no sentence nobody rewrote is no longer
  read as reviewed: `findingsReviewed` stays false until each such Finding is a claim.
- Over such a page, a reviewer who writes a lone URL as the Finding has written no claim, and is
  read so.
- No committed corpus reads differently: over this repository's corpora with evidence, the state is
  the same before and after (read 2026-11-08).

## Trigger to revisit

- The collector records the URL it asked for beside the one it got (an ADR lifting the freeze for
  that key): draft from it, and compare as the collector drafted.
- The extractor's fallback for a page with no title and no sentence changes.
