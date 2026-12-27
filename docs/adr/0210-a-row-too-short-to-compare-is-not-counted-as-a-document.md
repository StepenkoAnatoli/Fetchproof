# ADR-0210 — A row too short to compare is not counted as a document, and an unknown it alone could corroborate is `unjudged`

- **Date:** 2026-11-08
- **Status:** accepted
- **Area:** `fetchproof/lib/similarity.mjs` (`documentGroups`), `fetchproof/lib/checks.mjs`
  (`corroboration`, its new `unjudged` finding, and `unmeasuredClause`)
- **Prompted by:** the independent audit of 2026-11-04, FP-010 (B-1), confirmed by its skeptic
  review (identical 43-word captures on two hosts graded `independent`, 44 words `mirror`);
  reproduced on this branch on 2026-11-08
- **Supersedes in part:** ADR-0036's amendment "the mirror IS detectable" (2026-09-21): its
  property "two unjudgeable rows stay two documents rather than merging into an invented mirror",
  and its note that the test `corroboration: two hosts is independent support` is the regression
  test of the null rule. The rest of ADR-0036 stands, the null rule's own words included: `null`
  never means "different".
- **Freeze (ADR-0117):** a new finding of an existing check (`corroboration/unjudged`). The freeze
  is lifted for this one item by the owner's instruction of 2026-11-06 to do every fix the audits
  found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the
  owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the
  freeze, record the lift per item). Unrelated work stays frozen.

## Context

`sketch` returns null for a capture with too little text to fingerprint: fewer than
`MIN_SHINGLES` (40) different five-word runs, which the audit put at about 297 bytes of Latin
text. The module says a caller must read null as "unknown", never as "different". But
`documentGroups` made each such row a group of its own, and `corroboration` counted the groups as
distinct documents. So two byte-identical 20-word captures on `a.example.com` and
`b.example.net`, cited by one CLOSED unknown, graded `independent` - "rests on 2 distinct
documents across 2 hosts", the check's best grade - while the same text at 44 words graded
`mirror`. Reproduced on ab08129 at 20 and 43 words. Under `evidencePolicy=strict` or `--strict`
the short pair passed and the longer one failed: a verdict decided by a comparison that was never
made. A row whose capture is not on disk, and a snapshot read without sketches, took the same
path.

ADR-0036 kept two unjudgeable rows as two documents on purpose, calling it "the conservative
direction for a check that can only ever reduce apparent corroboration". It was the reverse.
Counted as distinct, they gave back the host count the grouping exists to correct, and a short
republished copy outscored the honest `one-voice` of two real pages from one vendor - the
inversion ADR-0036 was written to remove. The test that ADR named the null rule's regression
test asserted that pass. ADR-0163 and ADR-0176 met the same path twice, through pages in other
scripts that shingled to nothing, and called an unjudgeable page graded an independent witness
"the exact inversion this module exists to prevent" - but each repaired the tokeniser, so a page
in any script that is simply short still took it.

## Decision

1. **A row whose sketch is null is in no group.** `documentGroups` groups only what it can
   compare: a group is a document the sketches showed, and a row nothing compared could be a copy
   of one of them or a document of its own, so it is counted as neither. The other rows keep their
   indices, and a mirror among them is still found.
2. **The compared rows decide when they can.** When they show distinct documents on two or more
   sites, the unknown is `independent` as before: no further citation can make two compared
   witnesses one. The detail counts only the compared documents and names the others, as in
   "E-08 holds too little text to compare (fewer than 40 different 5-word runs), so it is not
   counted".
3. **Otherwise, with a row left out, the shape is `unjudged`**, a warning: "U-1 cites 2 rows
   across 2 hosts, but E-01 and E-02 hold too little text to compare (...), so whether they are
   independent witnesses or one republished copy was not measured". It is not corroboration and
   carries no `corroborated: true`, so a reasoned `[single-witness: ...]` note on it is accepted on
   the record (ADR-0038) and never reported stale, and a note without a real reason is
   `single-witness-unreasoned`. Like every `corroboration` warning it never fails on its own, and
   fails under `evidencePolicy=strict` or `--strict`.
4. **Why a row was left out is said as what it is:** too little text to compare; no capture to
   compare (`citations` fails that row besides); or not fingerprinted, for a snapshot that holds
   no sketch of its capture.
5. **When every cited row was compared, nothing changes**, word for word.

## Rejected alternatives

- **Reword the `independent` detail and keep the pass** ("similarity not measured"). The pass is
  the defect: it decides a verdict under the strict policies, and a short republished copy would
  keep outscoring an honest `one-voice`.
- **Fall back to the host count when a row is unmeasured, and say so in the detail.** That is the
  old grade with a caveat.
- **Withhold `independent` whenever any cited row is unmeasured.** Citing one more short page - an
  API answer, a changelog line - would take the grade from an unknown that two compared documents
  already corroborate, and the way out would be to drop a citation, the remedy `similarity.mjs`
  already warns a reviewer away from. Measured on this repository: U-2 of
  `docs/decisions/2026-09-26-actions-sept-changes` cites two compared documents on two sites and a
  33-byte API answer, and would have turned from a pass to a warning - a failure under the strict
  policies - with nothing wrong with its support.
- **Merge an unmeasured row into the group of a page it might copy.** It invents a mirror: the
  direction ADR-0036 rejected, and still rejected.
- **A sentinel in the return of `documentGroups`** (a second list of the rows left out, or a
  marked group). The rows left out are exactly those whose sketch is null, which the caller
  already holds; a second value repeats them and changes the shape every reader of the function
  takes.
- **Lower `MIN_SHINGLES` so that short pages are compared.** Below the floor, overlap measures the
  boilerplate two pages share, and a `mirror` would be an artefact of the sample size - the
  floor's own reason.

## Consequences

- A probe over the root corpus and the 44 projects under `docs/decisions/` on 2026-11-08 gave the
  same 190 `corroboration` findings, rule and severity, before and after. One detail changed:
  U-2 of `2026-09-26-actions-sept-changes` read "rests on 3 distinct documents across 2 hosts"
  and now reads "rests on 2 distinct documents across 2 hosts; closest pair 0.00; E-08 holds too
  little text to compare (fewer than 40 different 5-word runs), so it is not counted". No verdict
  moved.
- A corpus whose unknown rests on short pages from two sites gains a warning, a failure under the
  strict policies; a longer page or a reasoned note settles it.
- Tests: four in `checks.test.mjs`, red on the old code (identical short pages on two sites; a
  short third page beside two compared ones; rows with no capture or no sketch; a note on an
  unjudged pair), and the null-group test of `similarity.test.mjs` now asserts no group. Five
  tests had leaned on captures missing from their fixture to stand for two distinct documents -
  the one ADR-0036 named, the two stale-note tests and the two note-stripping tests - and now use
  two compared pages, which is what they mean. Left as they were, four would have gone red, and
  the guard that a row named inside a note is not cited would have passed whether stripping
  worked or not.
- `raw-thin` still warns only below 200 bytes, under the sketch floor, so a capture between the
  two is not called thin. That is the audit's companion remark, left to its own item.

## Trigger to revisit

- An `unjudged` finding is found settled by dropping a citation rather than by a longer page or a
  note: the wording does not say what to do, and should.
- `MIN_SHINGLES` or the shingle rule moves (ADR-0163, ADR-0176): what counts as too little text
  to compare moves with it.
- The `raw-thin` floor is aligned with the sketch floor: the two findings would then name the same
  rows, and whether one should defer to the other is to be decided.
