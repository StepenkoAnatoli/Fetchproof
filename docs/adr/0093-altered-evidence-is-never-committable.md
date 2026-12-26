# ADR-0093 — Altered evidence is never committable, whatever else is staged

- **Date:** 2026-09-29 (amended 2026-11-09, 2026-11-15, 2026-11-26 and 2026-12-24, below; since 2026-12-25 it holds for a project below a gated top level too, ADR-0182)
- **Status:** accepted
- **Area:** `lib/gate.mjs`, the commit gate
- **Amends:** ADR-0048. The phase-1 allowance still holds, now for completeness findings only.

## Context

While the verdict fails, the commit gate lets through a commit confined to `research/` and
the project's scaffolding (ADR-0048). The reasoning is that committing evidence is the
workflow. An open unknown, a gap or a missing brief is the normal state of phase 1.

The allowance did not look at *why* the verdict failed. A break-test on 2026-09-29 (PR #140,
item 1) appended a typed line to a tracked capture:

- Committed alone, the hook allowed it ("confined to research/").
- Committed beside one code file, the hook blocked it on `provenance/body-unmodified`.

So whether altered evidence entered history depended on what else was staged. The kit
promises that evidence is fetched, not typed, and here that promise was a function of an
unrelated file.

## Decision

- **The rule:** before the phase-1 allowance, a commit is blocked when preflight fails with
  an **integrity** finding. That means a provenance rule in `INTEGRITY_RULES`:
  - `body-unmodified`: a capture edited after its fetch;
  - `chain-intact`: seq, prev or entry hash broken;
  - `ledger-unparsed`: a line that does not parse, torn or not;
  - `fetch-entry-exists`: a cited capture with no fetch behind it.
- **The message:** the block says the evidence was altered, and gives the remedy: restore
  from git, or re-collect.
- **Everything else is as before.** Completeness findings stay committable inside
  `research/`, and code stays blocked while the verdict fails.

## Rejected alternatives

- **Block every provenance finding.** `ledger-missing` and `raw-missing` are normal
  mid-collection, or in a part-staged corpus. Holding them would undo ADR-0048's point.
- **Include the prior's order rules** (`prior-single`, `prior-precedes-collection`). They
  judge a claim recorded in an immutable chain, which cannot be repaired. Blocking them
  would lock the project out of committing for good. They stay visible in every verdict.
- **Leave it, because handoff refuses a tampered corpus later.** That is discovery at the
  far end, after the altered bytes are in history and have travelled.
- **Block at the edit-time hook as well.** The edit hook gates the agent's product edits.
  The bytes that matter are the ones committed, and the commit gate judges exactly those
  (ADR-0024).

## Consequences

- A corpus with a real integrity failure cannot be committed without an override
  (`--no-verify`, `GATE_OFF` or a local `hooksPath`), and each of those is recorded.
- A Windows checkout's line-ending smudge does not trigger this. The gate judges the index,
  which holds LF bytes, and that case is diagnosed by handoff (ADR-0020).

## Amendment, 2026-11-09 - of the three overrides, `--no-verify` is not recorded

The first consequence says each of the three overrides is recorded. Two are, in
`research/overrides.log`: a use of `research/GATE_OFF`, which the gate says it could not record when
the log cannot be written (ADR-0225), and a repository-local `core.hooksPath`, which doctor logs once
for each value it finds (ADR-0236), when it can write the log. `--no-verify` records nothing - git skips the hook, and a hook git did not run writes
no line - so a commit of altered evidence taken that way is visible only in the commit and in its
author's reply. The decision stands. Found with ADR-0120's amendment of this date (independent audit
2026-11-04, FP-083 (H-2); ADR-0225).

## Amendment, 2026-11-15 - a remedy the gate prints never loses what was paid for

The phase-2 review of the gates and hooks, round 3 (2026-11-15), findings 2 and 3 (medium, data). What blocks is
unchanged; the words of two blocks and the commands their fixes name change, under ADR-0117 and inside ADR-0273's rule.
The class: no fix line the gate prints shortens the ledger on disk, deletes a capture, or sends the operator to pay
again for bytes that are on disk.

1. **A capture whose ledger line is on disk and not staged is named so** (finding 2). A page collected since HEAD, its
   capture and its row staged by name and the ledger dotfile left out, was blocked as evidence "altered after it was
   fetched" and "a hand-written capture", and every remedy the fix named lost what was paid for: the ledger restored
   from git (`git restore --staged --worktree`) lost its line on disk, the capture restored was deleted from the index
   and the disk, and collecting it again paid again. Where every integrity finding is a cited capture the staged ledger
   has no entry for, and the ledger on disk parses, its chain is intact, it keeps every entry the staged one holds and it
   records each such capture with the hash of the bytes staged, the block says so and its fix is `stage the ledger on
   disk (git add -f research/raw/.fetches.jsonl), which keeps every entry the staged one holds`.
2. **Every other integrity failure is put right in the index alone** (finding 2). The fix is `git restore --staged
   <file>`, which puts HEAD's copy back in the index or takes a file HEAD lacks out of it and leaves the file on disk as
   it is, and a page is collected again only where no copy of it as fetched is left.
3. **The ledger the index no longer holds is put back as its copy on disk allows** (finding 3). `git rm --cached` of the
   dotfiles, or `git rm -r --cached . && git add .` under a rule that hides them, printed `git checkout HEAD --` of the
   ledger, which wrote HEAD's over one that held the entries collected since - which no commit held, so they were lost for
   good. Now a ledger on disk that keeps every entry HEAD and the index record is staged as it is (`git add -f`); one that
   is not there, or holds no line HEAD lacks, is checked out as before, with the captures; any other, or one that cannot
   be read, is left as it is, and HEAD's goes back into the index alone (`git restore --staged`). The ledger that loses
   an entry HEAD records takes the same step.

The two new commands embed the ledger's path, the kit's own, and are on ADR-0273's list (amended 2026-11-15).

Rejected: the review's smallest fix for finding 2 alone, the restore text kept for the other rules (it still restored
the working tree); `git reset -- <file>` for the index alone (it works on every git, and agents are told not to run
`git reset`); the prefix test the review named for finding 3 (the sanctioned migration, `rebuildLedger`, keeps each entry
by seq and file and not by bytes, and the gate's own test of an entry kept is that one, #312).

Consequences: an operator who staged a capture without its ledger line is told to stage the line, and nothing printed
loses a capture or a ledger line; a ledger untracked by accident keeps the entries collected since.

Tests: red on 62dda1b and green here, offline, each running the printed command and reading the files after it: the
capture whose line is on disk (the ledger and the capture unchanged, and the next verdict allows), an altered capture
put right in the index alone, and the ledger untracked with a newer one on disk, with a diverged one, and with none
(gate).

## Amendment, 2026-11-26 - a commit that names its files is told to name the ledger too

The phase-2 review of the gates and hooks, round 4 (2026-11-15), finding 11 (low, a false red; a gap the amendment above
left). `git commit <paths>` makes the commit from HEAD and the named paths as they are on disk, through a temporary index
git hands the hook, and what is staged for other paths is not in it (git-commit(1), `--only`: "Make a commit by taking the
updated working tree contents of the paths specified on the command line, disregarding any contents that have been staged
for other paths"). A page
committed by naming its capture and its row, the ledger dotfile left out, was blocked by item 1 above, and its fix, "stage
the ledger on disk (git add -f research/raw/.fetches.jsonl) ... then commit again", run as printed, staged the ledger in
.git/index and gave the same block again; its "is not staged" was untrue the second time. The reason says the ledger on
disk is not in this commit, the finding's detail says the same, and the fix names both ways of choosing files: `stage the
ledger on disk (git add -f research/raw/.fetches.jsonl), which keeps every entry the staged one holds, and commit it with
the capture - a commit that names its files (git commit <paths>) must name research/raw/.fetches.jsonl among them`. What
blocks is unchanged, and the command is the one on ADR-0273's list.

Rejected: telling the two commits apart by the index git hands the hook (`GIT_INDEX_FILE` names a temporary one for `git
commit -a` and `--include` too, and the words cover both ways at no cost).

Tests: red on 9249599 and green here, offline: a commit that names the capture and the row, from the temporary index
git makes for it, told to name the ledger; the printed `git add -f` alone leaving it blocked, and the ledger named among
the paths clearing it (gate). The words of the existing test of item 1 follow the reason (gate).

## Amendment, 2026-12-24 - the kit rewrites no ledger, and a recorded rewrite is named

`rebuildLedger` could change old entries and chain the ledger anew, with a `migration` entry to say so. Nothing called it.
A ledger so rewritten verifies as one never touched does, the commit gate lets it pass where each entry keeps its `seq` and
files (ADR-0184), and no check named the entry (Fable's review, 2026-12-24, F-96).

The function is gone. `provenance` warns of each `migration` entry, `ledger-migrated`: its line, its day and its reason,
and that the entries above it were chained anew then, so the ledger git holds from before is the one to compare with.

It stays a warning, under every evidence policy: the chain cannot say whether a rewrite was honest, and no step would end
a failure. The kit's own corpus has two such entries, of 2026, in lines 6 and 8 of its ledger, and passes with two warnings
more. `--strict` counts them, as every warning.

The freeze (ADR-0117) is lifted for it by the owner's decision of 2026-12-24: everything the review found is fixed
(`fetchproof-audit-rest-owner-decisions.md`).

Rejected:

- **Fail it.** An old project would be locked out for a rewrite its history explains.
- **Keep the function for a later migration.** Git keeps it. The next one can be written for the entries it changes.

## Amendment, 2026-12-25 - a capture swapped for what is no file is a capture removed

The phase-2 review of the gates, the config and the install, round 6 (2026-12-25), finding 29. Below a gated top level a
capture whose entry in the index became a link to an altered copy was committed as "the gate passes", where the same change made in place
blocks. git lists such a change as one of type and not as a deletion, and the finding that a capture leads outside the project is not one of
the integrity rules. `stagedRawDeletions` counts it now, and another repository in the capture's place too, with the words "deleted, or swapped for what is no file". Putting the fetched file
back over such a link passes, and so does a changed file mode.
