# ADR-0212 — A Finding that is a web address alone, over a page with no title and no sentence, is the collector's draft

- **Date:** 2026-11-08 (amended the same day and on 2026-11-10, below)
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
is ADR-0208's alone. (A URL asked for may hold a space too, and its draft then read as a claim: the
amendment below.)

## Rejected alternatives

- **The collector drafts from the URL it got.** It would make the two sides agree for the rows
  written from now on, but a row an older collector wrote holds the URL it asked for, and the state
  judges the corpora already collected; the state's reading covers both.
- **Record the URL asked for, in the capture's front matter or the ledger, and draft from it.** A
  new key is a format change under ADR-0117, and the captures and entries already written hold
  none. (They hold the command, which names it: the amendment below reads it there.)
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

## Amendment, 2026-11-08 - a URL asked for that holds a space

The re-review of c0bdbbf (2026-11-08), C36b-F5, low: the decision rests on a URL that holds no
space - "a claim written over it, which holds a space, still counts as a rewrite" - and a URL asked
for may hold one: a request's and a plan's rules ask only that `new URL()` parse it. The collector
drafts the URL as asked, so behind a redirect an untouched row over a page with no title and no
sentence held no lone URL and read as rewritten, the fail-open this ADR closes. Its breaker found
every other shape of the asked URL closed. A bug fix under ADR-0117, done under the instruction and
decisions this ADR cites; no key or format is added.

Decision: there, a Finding the same as a URL the capture's fetches asked for, compared as ADR-0208
compares a draft (`sameAsDrafted`), is the collector's draft too. The URL asked for is read from the
ledger's command (`requestedUrl`), as the checks read it for a redirect: the transports write a
part of the command that holds a space as a JSON string (`command`), which `requestedUrl` reads
whole. The lone-URL rule stays, for an entry whose command names no URL and for a reviewer who writes
another lone URL.

Rejected alternatives:

- **Let the lone URL hold a space** (`^https?://.+$`). A claim that opens with a URL and goes on in
  words would read as the collector's draft, and its reviewer would have to reword a true claim.
- **This ADR's second rejected alternative, a new key for the URL asked for.** Not needed: the
  ledger's command already records it, and reading it adds nothing to any file.

Consequences: such a row reads as unrewritten where the ledger's command names the URL asked for -
every entry a transport wrote does. An entry whose command names no URL leaves the space case to the
lone-URL rule, which misses it; and one whose command does not quote the URL - none a transport
writes - is read up to its space. The repository's corpora with evidence read as before (44, read
2026-11-08). (A URL the plan asks for is read too since the
amendment of 2026-11-10.)

Trigger to revisit: as above; and a transport writes its command otherwise than `command()` does -
read the URL asked for as it writes it.

## Amendment, 2026-11-10 - a URL the plan asks for is the collector's draft too

The first amendment reads the URL asked for from the ledger's command and named what that leaves: "An entry whose
command names no URL leaves the space case to the lone-URL rule, which misses it". Found while fixing the re-review of
c0bdbbf, C36b-F5: asked for as `http://api.example.invalid/v1/a b`, fetched as `.../a%20b` over a page with no title
and no sentence (`{"rpm": 60}`), an untouched row read as rewritten - `reviewed: true` - where the entry's command was
empty, said `agent page fetch`, or named another URL: a ledger an older collector wrote, or a transport that records
none. A bug fix under ADR-0117, done under the instruction and decisions this record cites; no key or format is added.

Decision: there, a Finding the same as a URL the plan asks for (`research/plan.json`'s `urls`, each a URL or one with
its reason, as `planProblems` reads them), compared as ADR-0208 compares a draft (`sameAsDrafted`), is the collector's
draft too. The collector fetches the plan's URLs as written and drafts the one it asked for, so the plan names it where
the command does not.

Rejected alternatives:

- **Let the lone URL hold a space**, and **a new key for the URL asked for**: the first amendment's reasons hold.
- **Read the request plans too** (`research/requests/`). auto-collect's transports write the URL asked for into the
  command, which the first amendment reads; read too, the requests would add a reader of files this state never read,
  for no fetch the kit makes.

Consequences: such a row reads as unrewritten where the plan names its URL. Left: a fetch whose command names no URL, of
a URL the plan does not name, that holds a space - none the kit's collectors make. The repository's 44 corpora read as
before (2026-11-10).

Trigger to revisit: as above; and a collector found fetching a URL that neither its command nor the plan names.
