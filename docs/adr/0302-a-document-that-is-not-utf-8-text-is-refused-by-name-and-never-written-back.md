# ADR-0302 — A document that is not UTF-8 text is refused by name, and never written back

- **Date:** 2026-12-24
- **Status:** accepted; amended 2026-12-26, below (a NUL has a step of its own; a prior and a request are held to it)
- **Area:** `lib/core.mjs` (`readDocumentState`, `readDocument`, `fileUnreadable`), `lib/corpus.mjs` (`readCorpus`, the
  row writers), `lib/checks.mjs` (`corpus-shape/file-encoding`), `lib/brief.mjs`, `lib/decompose.mjs`, `lib/collect.mjs`,
  `lib/research-run.mjs`, `lib/requests.mjs`, `lib/auto-collect.mjs`, `lib/scaffold.mjs`, `lib/handoff.mjs`,
  `bin/research.mjs`
- **Extends:** ADR-0252 (a file that cannot be read is not an empty one) and ADR-0270 (a refusal that names its step)
- **Prompted by:** Fable's review, 2026-12-24, F-20 and F-45

A check has a new failure and the writers a new refusal. The freeze (ADR-0117) is lifted for both by the owner's
instruction of 2026-11-06 to do every fix the audits and the reviews found (`fetchproof-audit-rest-brief-2026-11-06.md`,
"The owner's words") and the owner's decisions of 2026-11-08 (D4) and 2026-12-24 (everything the review found is fixed),
both in `fetchproof-audit-rest-owner-decisions.md`.

## Context

The kit decoded every file as UTF-8, whatever its bytes were, and Windows PowerShell 5.1 writes UTF-16 with `>` and
`Out-File`.

- An evidence table saved so held no table the kit could see. The next collection added a second header under it, gave
  the new row the id `E-01` again, and wrote the whole file back with every letter past ASCII replaced for good.
- A contract can hold one table in its bytes as UTF-8 and another in the same bytes as UTF-16, which every editor
  shows. The first said CLOSED and the second OPEN, and the gate passed.

## Decision

1. **A document is UTF-8 text.** The contract, the evidence and source tables, the map, the brief, the plan and
   `kit.json` are read by one function, `readDocumentState`. It gives the text where the bytes hold no NUL and are the
   same bytes when the text is written out again. A UTF-8 mark at the start is allowed, as before.
2. **Anything else is named**: "is saved as UTF-16", or "is not UTF-8 text at line N", with the first such line. The step
   is always the same, "save it as UTF-8".
3. **A check does not read it.** `corpus-shape` fails with `file-encoding`. The checks of what the file should hold fail
   beside it, as they do for a file that is not there. `handoff` names such an evidence table `handoff-evidence-unparsed`,
   with the step.
4. **A writer refuses it and leaves its bytes** (`readDocument`, `FILE_UNREADABLE`): the row writers, a new draft of the
   brief, a new map, a builder's request, the audit, and `new-project` where it adds its lines to a file or replaces one
   under `--force`. A collection asks before it pays for anything, and auto-collect leaves the request waiting with the
   step in its line.
5. **Not held to it:** the fetch ledger and the overrides log. The kit adds to them line by line, and a power loss can
   leave NULs at a ledger's end, which `doctor --fix-arity` has to read and cut. Nor a capture: the ledger's hash holds
   its bytes, and a page may be in any encoding. The machine's own settings and an audit's index are read elsewhere, and
   this decision does not change them.

Pinned in `test/corpus.test.mjs` ("a document that is not UTF-8 text fails the gate by name, and every writer refuses it
with its bytes left") and `test/auto-reservation.test.mjs`.

## Rejected alternatives

- **Read UTF-16 where the mark says so.** The kit would then have to write UTF-16 back, or change the operator's file.
  And it settles one encoding of many: Windows-1252 has no mark.
- **Convert the file to UTF-8.** Which encoding it is in is a guess, and a wrong guess loses what a person wrote.
- **A warning.** The gate would pass a contract that no editor shows.
- **Look for a NUL alone.** Text in Windows-1252 holds none, and lost its letters all the same.

## Consequences

- `new-project` in a folder whose `.gitignore` or `.gitattributes` is saved in another encoding is refused until the file
  is saved as UTF-8, where it lacks no line of the kit's too: one reading answers both questions (ADR-0252). Before, a
  file that lacked one had its letters replaced without a word.
- No verdict of this repository's 45 corpora moves: every document in them is UTF-8.

## Trigger to revisit

A tool that people use with the kit writes documents only in another encoding.

## Amendment, 2026-12-26 - a NUL has a step of its own, the kit writes none, and a prior and a request are held to the decision

The phase-2 review of the reader, 2026-12-26, findings 2, 4, 8 and 13.

1. **A NUL is no encoding.** A file that holds one is refused as before, as one that "holds a NUL character at line N, which no
   text has", and the step is to remove it. Saved again as UTF-8, the one step of decision 2, it keeps the NUL. UTF-16 without a
   mark is known by its first two characters.
2. **The kit writes none.** A NUL that a page, a title, a search or a request brings is written as U+FFFD, as CommonMark reads it,
   and in a URL as `%00`. The kit had written it into its own table and then refused the file.
3. **`prior.mjs --file` refuses a file that is not UTF-8 text.** One written by PowerShell's `Out-File` was registered with a NUL
   beside every letter, for good, and the brief that quoted it failed the gate with a step that changed nothing. A draft leaves
   the NULs of such a prior out: once they are removed from the brief, as the gate says, no later draft brings them back.
4. **A builder's request is refused with the step.** `Set-Content` writes the machine's code page, and each accented letter went
   into the contract as U+FFFD. A UTF-8 mark is allowed in a request too.
5. `evidence-context` names a contract that is there and is not read, with the step. It had said that there was none.

The refusals of 3 and 4 are new. The freeze (ADR-0117) is lifted for them by the owner's decision of 2026-12-24 that
everything the review found is fixed (`fetchproof-audit-rest-owner-decisions.md`).
