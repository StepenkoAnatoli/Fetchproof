# ADR-0233 — A map or a source list that is there and unread is named, a lost plan fails, and a writer refuses a header that lacks a column

- **Date:** 2026-11-09 (amended 2026-12-24, below)
- **Status:** accepted
- **Area:** `fetchproof/lib/checks.mjs` (`subtopic-coverage` and `corpus-shape`, through
  `unreadTable`), `fetchproof/lib/corpus.mjs` (`readCorpus`: the snapshot's `map.unreadable`,
  `sourcesFile` and `planUnreadable`, and its `plan-unparsed` problem; `alignToHeader`),
  `fetchproof/lib/collect.mjs` (`assertHeadersWritable`, which asks `alignToHeader`)
- **Prompted by:** the independent audit of `532c696` (Claude, 2026-11-04): the residual of its
  finding FP-011 (alias B-2) that ADR-0199 named and left - `MAP.md` and `SOURCES.md` lost the
  same way - and its open question 9 ("Does B-2 generalise to a missing or unreadable `MAP.md` or
  `plan.json`?"); its harness cases S02, S03, S04 and S21 (a truncated plan FAILED, a plan holding
  an array or not there PASSED, a map not there PASSED) and its register's open question 4, which
  asked whether `readCorpus` treats those files with the same silence. And a writer's silence
  found while fixing a residual of #442 (2026-11-09): `alignToHeader` refused a header column the
  writer does not write, but dropped one the header lacks with no word
- **Extends:** ADR-0199 (its trigger fired: a map whose table was out of the reader's sight passed
  the gate, so "the same rule then belongs to the check whose subject it is"), ADR-0001 (the
  canonical shape: `research/plan.json` is required and a gate marker), ADR-0004 (the check
  registry), ADR-0204 (the refusals before a collection)
- **Freeze (ADR-0117):** five new findings of existing checks (`subtopic-coverage/map-unparsed`
  and `map-unreadable`, `corpus-shape/plan-missing`, `sources-unparsed` and `sources-unreadable`)
  and a wider refusal of the writers (`UNSUPPORTED_HEADER` for a missing column) are new checks.
  The freeze is lifted for these items by the owner's instruction of 2026-11-06 to do every fix the
  audits found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the
  owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`: D4, keep the freeze
  and record the lift per item; D5 b, "name a map or sources file that is present but whose table
  does not parse. A missing one keeps today's warning, since both files are optional"). A plan
  that parses to no object, named as the plan that does not parse already is, is a bug fix: no
  kind is added. Unrelated work stays frozen.

## Context

ADR-0199 named a lost evidence table and left the other files `readCorpus` reads the same way: a
missing or unreadable file is `null`, and `parseTable(null)` an empty table with no problem.
Measured on `04f91ef` with a probe (2026-11-09), from the passing fixture:

- **The map.** With one row GAP the gate fails on `subtopic-coverage/gap`. With that table kept in
  a closed fenced code block or HTML comment, the file rewritten as prose or emptied, or a
  directory in its place, it PASSED with one warning, `no-coverage-claim` - the warning a project
  that never wrote a map gets. A GAP passed by being moved out of the reader's sight. A table
  hidden by a block never closed is named by hygiene (`table-split`), which then failed.
- **The source list.** Rewritten as prose, kept in a comment, or a directory: nothing was said,
  and `corpus-shape` said the corpus parses cleanly. No check, the handoff or the derived state
  reads the list; `evidence-context` and the audit show its titles.
- **The plan.** A truncated `research/plan.json` failed (`corpus-shape/plan-unparsed`). One that
  holds `[]`, a string or `null`, or is not there, or is a directory, PASSED. It is required and a
  gate marker (`LAYOUT`), `new-project` writes it, `doctor` fails a missing one as
  `shape-shape-missing`, and `research.mjs` refuses to run on a missing or non-object plan; only
  preflight passed over it.
- **A header lacking a column.** `alignToHeader` maps a row onto the header on disk and refuses a
  column it does not know (`UNSUPPORTED_HEADER`); a canonical column the header lacks was
  dropped. An evidence table without `Raw` took a collected row with no capture link, a source list
  without `Used for` a row without it, a contract without `Why it blocks the build` a request's
  unknown without it; `assertHeadersWritable`, asked before a collection, passed the first two.

## Decision

1. **A map that is there and that no check reads fails `subtopic-coverage`.** `map-unparsed`: the
   file holds no subtopic table (a header row of its five columns outside a code block or an HTML
   comment) - kept in a fence or a comment, rewritten as prose, emptied, or a header GitHub makes
   no table of. `map-unreadable`: something stands at `research/MAP.md` that is not a readable
   file. It is the check's one finding, as ADR-0199's is for `citations`: no row can be judged.
   Where the reader named why it found no table (a `table-split` hygiene fails at the header's
   line, with the fix), the remedy sends the reader to that line; otherwise it is to restore the
   table from git or move it out of the block that holds it.
2. **A map that is not there keeps its warning.** `no-coverage-claim`, as AGENTS.md rule 1 and the
   owner's decision D5 b say: a contract without a map is allowed and makes no coverage claim.
3. **A source list that is there and unread is a warning of `corpus-shape`**: `sources-unparsed`,
   `sources-unreadable`, in the same words. One that is not there is not named.
4. **A lost plan fails `corpus-shape`.** `plan-missing` when `research/plan.json` does not exist or
   is not a readable file, in every gated project, as `raw-missing`, `contract-missing` and
   `evidence-missing` are. A plan that parses to an array, a string, a number, a boolean or `null`
   is `plan-unparsed`, the kind a plan that does not parse already has, its detail naming what it
   holds; `corpus-shape` fails it as it fails a parse error.
5. **The snapshot says what stands at each path**, as `evidenceFile` does: `map.unreadable`,
   `sourcesFile` (`present`, `found`, `unreadable`) and `planUnreadable`. `readCorpus` records no
   new problem kind.
6. **A writer refuses a header that lacks a column it writes**, as it refuses one it does not
   know: `alignToHeader` throws `UNSUPPORTED_HEADER` naming the missing columns, and nothing is
   written. Beside an unknown column the refusal still opens with that column. The checks before
   a collection ask `alignToHeader` itself (`assertHeadersWritable`), so a collection is refused
   before it spends, exit 2, a named run refusal. The reader is unchanged: it reads such a table.

## Rejected alternatives

- **A missing map fails too** (the owner's option a). AGENTS.md rule 1 allows a contract without a
  map, with one warning; a project scaffolded before the map or making no coverage claim would
  fail. The owner chose b. A package is still not approved without a classified map: the derived
  state requires `mapClassified`.
- **A warning for the map, as for the source list.** The map's rows are `subtopic-coverage`'s
  subject, and the warning is what let a GAP pass once its table was moved out of sight; a warning
  under the default policy keeps that open.
- **A failure for the source list.** Nothing that blocks or approves reads it; a failure would stop
  a build over an index of titles. The writers already refuse a hidden source table holding rows
  before a collection (ADR-0204), so the list is not written past either.
- **Naming a source list that is not there.** It is optional, the template writes it and the
  collector writes it at its first page; a project without one has lost nothing the gate reads.
- **A problem kind of its own for each loss** (`map-missing` and the like, from `readCorpus`). It
  would travel into the portable state's `corpusProblems` (ADR-0199's reason), and the snapshot's
  facts are enough for the checks. The non-object plan takes the kind it shares a cause with.
- **Judging the plan's schema in the gate** (`queries` or `urls` not a list, an unknown `depth`).
  `research.mjs` refuses those before it spends (`planProblems`), and a collected corpus does not
  rest on them. A plan that is no object at all holds no plan, as one that does not parse.
- **`corpus.plan` read as null when it is no object.** Its readers ask only `plan?.topic`, which
  reads the same; it stays as parsed.
- **The writer adds the missing column** to the header and to each row. That is a migration of a
  reviewed file, which the refusal asks the operator to make; done silently, it rewrites a table
  under review.
- **Writing the row without the cell and saying so.** The cell is still lost: a row without `Raw`
  has no capture link, and the collector's check for an unchanged re-fetch, which matches a row by
  its `Raw` cell, would add a second row at the next one.
- **Refusing only when the dropped cell holds something.** The checks before a collection judge
  the header, not a row; and a table without `Evidence` or `Covered by` cannot hold what the checks
  read in them.
- **The reader names a header that lacks a canonical column.** The checks judge the blank cells it
  leaves: a blank Finding, URL or Status fails, a blank `Covered by` fails a COVERED row, a blank
  Type warns; a blank `Raw` is read as the URL's latest capture, as a blank cell always was. See the
  trigger.

## Consequences

- Of the 44 committed corpora (the root and the 43 under `docs/decisions/`) none is judged
  differently: each verdict, and each set of failing and warning rules, is the same before and
  after, and the template's is too. All 45 pass the writer's header rule for their four tables.
- A map kept in a fence or a comment, rewritten, emptied or unreadable fails preflight on
  `subtopic-coverage` alone, and the commit gate refuses a build behind it (ADR-0048 still lets
  `research/` be committed while preflight fails).
- A deleted map is not told from one never written: it keeps the warning, and a build behind it
  is allowed as before, though no package is approved.
- A source list that is there and unread warns, and under `--strict` fails, as every warning does.
- A plan that is not there, or that holds an array, fails preflight; the handoff, which judges
  integrity (ADR-0187), is unchanged.
- A collection into a table whose header lacks a column the writer writes is refused before the
  search or the fetch; a builder request that adds an unknown to a contract whose header lacks one
  is refused by `applyRequest`'s write, which auto-collect asks before it reserves or runs anything.

## Trigger to revisit

- `MAP.md` or `SOURCES.md` becomes required (`LAYOUT`): a missing one then fails with this rule.
- A deleted map is found to have let a build through: judge a map the last commit holds that the
  working tree lacks, as ADR-0184 judges a removal of HEAD's evidence.
- A check, the handoff or the derived state comes to read the source list: its loss then blocks.
- A row whose header lacks `Raw` is found judged by a capture it was not read from: name the header
  in the reader.

## Amendment, 2026-12-24 - a header that names one of its columns twice

A contract whose header named Status twice was shown by GitHub with both columns, and the kit read the last alone, as a
row's cells are kept by name: CLOSED beside an OPEN the page shows first (Fable's review, 2026-12-24, F-46). A name of the
read table's own columns that stands twice in its header is now a `table-split` at the header's line, "names the column
Status twice, and GitHub shows both while a check reads one - keep one", and the writers refuse the table. A column no
check reads may stand twice.

A header that lacks a column needs no new rule. Without Status the contract fails already, each row with a blank status, and
the map each row as a GAP.

The freeze (ADR-0117) is lifted for it by the owner's decision of 2026-12-24: everything the review found is fixed
(`fetchproof-audit-rest-owner-decisions.md`).

Rejected: reading the first of the two. The other is shown as well, and only the author knows which one is meant.
