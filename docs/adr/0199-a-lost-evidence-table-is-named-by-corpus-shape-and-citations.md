# ADR-0199 — A lost evidence table is named by corpus-shape and citations

- **Date:** 2026-11-06 (amended twice 2026-11-10, and 2026-12-25)
- **Status:** accepted
- **Area:** `fetchproof/lib/checks.mjs` (`citations`, `corpusShape`; by the amendment, `hiddenTable`),
  `fetchproof/lib/corpus.mjs` (`readCorpus`'s `evidenceFile`; by the amendment, `readTable`'s `hiddenBy`); by the
  second, `fetchproof/lib/handoff.mjs` (`verifyHandoff`, `handoffRemedy`, `HIDDEN_EVIDENCE_REMEDY`)
- **Prompted by:** the independent audit of `532c696` (Claude, 2026-11-04), finding FP-011
  (alias B-2, Medium); the amendment, by the review of #441 (2026-11-06), finding 3; the second, by that finding's
  class in handoff, found while fixing it (2026-11-10)
- **Extends:** ADR-0001 (the canonical project shape: `research/EVIDENCE.md` is a required,
  gating artifact), ADR-0004 (the contract-check registry)
- **Freeze (ADR-0117):** a bug fix. The shape and the handoff call the file required, and
  preflight passed over its loss saying "the corpus parses cleanly". No new check, flag, error
  code or format: two finding names inside existing checks, and one more fact in the corpus
  snapshot.

## Context

`readCorpus` reads `research/EVIDENCE.md` through `readText`, which answers `null` for a missing
file and for anything at the path that is not a regular file - a directory, a fifo - or cannot be
read. `parseTable(null)` is an empty table with no problem recorded, and the snapshot's
`evidenceFile` (`{ present, found }`) was read only by the handoff. So with the file deleted, or a
directory in its place, `corpus-shape` said "the corpus parses cleanly" and `citations` said
"0 evidence rows, each with a cached page". The verdict was FAIL only because each CLOSED
unknown's citation now dangled - 29 `dangling-citation` findings in the audit's case, which send
the reader to edit citations rather than restore the table. A corpus whose unknowns were all
KNOWN-UNKNOWN cited nothing, so it PASSED with its evidence table gone.

A file that holds no evidence table - emptied, or keeping the table only in a code block, which
the F01 rule no longer reads as the table - was read the same way. The handoff refused all three
(`handoff-evidence-missing`, `handoff-evidence-unparsed`); preflight refused none. The loss of
DISCOVERY.md is named (`discovery-contract/contract-missing`), as are the ledger's
(`provenance/ledger-missing`) and `research/raw/`'s (`corpus-shape/raw-missing`).

## Decision

1. **A lost evidence table is a blocking finding.** `research/EVIDENCE.md` missing, or not a
   readable file, is `evidence-missing`, its detail saying which; holding no evidence table (no
   header row of its six columns outside a code block or an HTML comment) is `evidence-unparsed`.
2. **Named by both checks whose subject it is, and neither passes over it.** `citations` returns
   that one finding and nothing else: no row can be vouched for, and its pass over zero rows
   vouched for nothing; a run narrowed to it (`preflight --check citations`) fails. `corpus-shape`, which
   reports whether the shape is there, names it beside `raw-missing`, so it no longer says the
   corpus parses cleanly. Both details name the file and say to restore it rather than edit the
   citations.
3. **In every gated project, unconditionally**, as `raw-missing`, `contract-missing` and
   `ledger-missing` are: `new-project` writes the file, the shape (`LAYOUT`) marks it required
   and gating, and the handoff refuses its absence whatever else the corpus holds.
4. **The dangling-citation findings stay.** They are true. `citations` runs second, so its
   finding is read before them.
5. **The snapshot says what stands at the path.** `evidenceFile.unreadable` is true when
   something is at `research/EVIDENCE.md` that could not be read as a file. `readCorpus` still
   records no problem for it and judges nothing.

## Rejected alternatives

- **Only when the project has collected something** (a capture, a ledger entry or a CLOSED row:
  the audit's guard against failing a fresh project). A fresh project is written with the file,
  and fails preflight on its OPEN unknowns anyway. The condition would keep a KNOWN-UNKNOWN-only
  corpus with an empty ledger passing without its table, which the handoff then refuses, and
  would make this the one required file judged conditionally.
- **One check names it, the other keeps its pass.** `citations` alone leaves `corpus-shape`
  saying the corpus parses cleanly beside it; `corpus-shape` alone leaves `citations` vouching
  for zero rows, and `preflight --check citations` passing over the loss. The cost of naming it twice is two
  findings with one cause and one remedy; each check is then truthful about its own subject.
- **A problem recorded by `readCorpus`** (the audit's `artifact-missing` or
  `artifact-unreadable`). `corpus.problems` travels into the portable state's `corpusProblems`
  (`artifact.mjs`), where a new kind changes what that state carries, under the freeze; and
  `readCorpus` reports, it does not judge.
- **A new check for the corpus's required files.** A new check under the freeze, for what two
  existing checks already have as their subject.
- **Dropping the dangling citations while the table is lost.** They are true, and once the
  table is restored without one of its rows, they are what says which.

## Consequences

- A gated project without a readable evidence table fails preflight on `citations` and
  `corpus-shape`, both naming the file, before the dangling citations. A KNOWN-UNKNOWN-only
  corpus no longer passes without it.
- The commit gate's phase-1 rule (ADR-0048) is unchanged: a commit confined to `research/` is
  committable while preflight fails, so a deletion of the file can still enter history as
  phase-1 work; nothing can be built behind it.
- `MAP.md` and `SOURCES.md` are read the same way (a missing file is an empty table) and are not
  changed here: neither is required or gating, and the audit leaves the map's case open (its
  harness case S21).

## Trigger to revisit

- `MAP.md` or `SOURCES.md` becomes required, or a lost map is found passing the gate: the same
  rule then belongs to the check whose subject it is (`subtopic-coverage` for the map).
- A legitimate flow is found that runs preflight before the evidence table is written: judge
  then whether the finding waits for the first capture.

## Amendment, 2026-11-10 - a table the reader names as hidden is given the reader's remedy, not "restore the file"

The review of #441 (2026-11-06), finding 3, as it stood after the reader's fix: an evidence table that a fence or
a comment left open above it hides is `evidence-unparsed`, and decision 2's remedy - restore the file rather than
edit the citations - sent its reader to git, where restoring the file undid every edit since the block was opened.
The reader names that block, from the line it starts at, in hygiene's `table-split`, with how to close it. A bug
fix under ADR-0117: no new check, finding name, flag, error code or format; the reader's problem carries one field
more inside `corpus.problems` (`hiddenBy`), which the portable state does not carry (it takes a problem's `kind`,
`artifact` and `detail`).

- **The remedy is the reader's where the reader names why** (`hiddenTable`). Where the reader names a block the file
  leaves open above the header - a fence, an HTML block, a comment, a reopened comment, a comment cut off where its
  block ends, in the body or in a footnote definition - both details say "the table is there, but its header at
  line N is in a fenced code block that starts at line M, which is never closed - close it where it should end,
  rather than restoring the file or editing the citations that now point at nothing" (a comment cut off: "below an
  HTML comment that starts at line M and is cut off at line R, where the block holding it ends, which GitHub leaves
  open to the end of the file - close the comment inside its block"). Where it names another reason - a header
  GitHub makes no table of, a table no check can judge - they point to hygiene's `table-split` at that line, as
  ADR-0233 sends a map's and a source list's reader there. A file the reader names nothing in - emptied, prose, the
  table kept in a closed fence - keeps decision 2's words.

Rejected alternatives:

- **The reader's whole detail in both findings.** The third copy of it in one run, for a remedy hygiene's line
  gives; the block left open is named in full, as its remedy is one edit, and every other reason by its line.
- **Every case pointed to hygiene, as ADR-0233 does for the map.** The commonest cause, a block left open, is named
  in place, with the one line to change.
- **Naming a table a closed fence or comment holds.** The reader names no problem there - a table kept as code or
  out of sight is not the table (F01) - and naming it would add a hygiene failure: a verdict, not words. Left open.

Trigger to revisit: as above; or a reason the reader names that has a remedy in one line, which then belongs in
place too.

## Amendment, 2026-11-10 - handoff names the hidden evidence table too, with a remedy of its own

The class of the review of #441, finding 3, in another module (found while fixing it in the checks, ce76cf4): handoff's
`handoff-evidence-unparsed` said of an evidence table the reader names as there and hidden - a fence or a comment left
open above its header, a header GitHub makes no table of - "rewritten or damaged in transit; nothing can be checked
against it", and gave the push remedy, "Something did not travel", which sends the same file again. A bug fix under
ADR-0117, done under the instruction and decisions this record cites: no check, flag, refusal, code, exit or file format
is added, and the finding keeps its name and its severity.

Decision: the finding takes the reader's words, as the first amendment gives them to the checks (`hiddenTable`, which
checks.mjs exports), and the kind `hidden`, as the chain's findings carry a kind; it is not counted as something that did
not travel, and its remedy is the fix the finding names, made where the corpus is kept (the collector machine), committed
and pushed, then pulled - as for a capture named in two spellings (ADR-0248). A file the reader names nothing in keeps
"rewritten or damaged in transit" and the push remedy.

Rejected alternatives:

- **The words alone, the push remedy kept.** The finding would say "close it where it should end" above a remedy that
  says something did not travel, and the push sends the same hidden table.
- **The fix made on the builder.** The corpus is the collector's to edit (ADR-0150): a builder's edit is lost at the next
  pull, or forks the corpus.

Consequences: handoff's `--json` shows the kind on that finding, and `didNotTravel` false where nothing else failed to
travel; doctor's handoff section prints the new remedy.

## Amendment, 2026-12-25 - handoff names a table that lost its rows

Fable's review, 2026-12-24, F-91. Handoff passed a corpus whose `EVIDENCE.md` held its table and no row beside captures
the ledger records: "handoff OK - 3 ledger entries, 0 evidence rows, every capture they cite on disk". A merge that takes
the scaffold's file leaves that, and nothing had been checked.

`verifyHandoff` names it `handoff-evidence-empty`, a failure, where the ledger records a capture and the file names none
of them, by its name or its address. The remedy looks for the rows in git's log where the corpus is kept, since a push
sends the same table again. The finding is new; the freeze (ADR-0117) is lifted for it by the owner's decision of
2026-12-24 to fix everything that review found.

Not named: a project with nothing collected, one whose pages were all moved to a table of rejected ones, and a package,
whose state says that its collection failed (`packaged`). Rejected: counting rows against captures. A page that was
collected and rejected has a capture and no row.
