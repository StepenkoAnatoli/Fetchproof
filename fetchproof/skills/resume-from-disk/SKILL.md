---
name: resume-from-disk
description: Resumes a Fetchproof project after an interruption - a reset sandbox, a cut turn, a new agent - by reading where it stands from disk (doctor, handoff, preflight, git status, the last commit report, docs/ARCHITECTURE.md) instead of starting over. Use at the start of any session that continues earlier work, when the user says "continue", "pick up where you left off" or "resume", or when the state is unclear.
---

# Resume from disk

The repository survives; the session does not. The gate judges the project's files, so the
state can be read rather than remembered.

## Read, in this order

1. `node "$HOME/.agents/fetchproof/bin/doctor.mjs"` - which machine (collector or
   builder), whether the project is gated, what blocks.
2. `node "$HOME/.agents/fetchproof/bin/handoff.mjs"` - whether the corpus is whole here.
3. `node "$HOME/.agents/fetchproof/bin/preflight.mjs"` - which unknowns are proven.
4. `node "$HOME/.agents/fetchproof/bin/research.mjs" --status` - what is collected and
   how many pages a run may take (spends nothing).
5. `git status` and `git log -3` - uncommitted changes are the interrupted task itself,
   possibly partial and unverified: read them as work in progress, never as state to
   trust. The last commit report names the task and how it was verified.
6. `docs/ARCHITECTURE.md` - what the code is, and which seams the task touched.

## Then

- Continue the interrupted task from where the disk says it is. A capture no older than the
  plan's `refreshDays` (30 unless changed) is reused. A search is asked again on every run, and
  charged again where Firecrawl answers it, until every unknown its `why` names is `CLOSED`.
- Re-verify anything the uncommitted work claims before building on it.
- Use `skill-router` to pick the next skill from the state just read.
- If the task cannot be finished, say plainly which state it was left in.

## Before you hand over

Before you hand over an answer, a brief or code that rests on pages an earlier session collected,
look whether they changed: `node "$HOME/.agents/fetchproof/bin/research.mjs" --force` reads each
page the plan names in `urls` again, one collected the same day too, and says of each whether it
changed and which row holds it now. `freshness-recheck` has the steps. On Firecrawl each page
costs a credit, and a PDF one more for each of its pages: `--dry-run` first. Where the operator
has not agreed to that spending, or on a builder, which does not collect, do not look; say instead
the day on which each page was read, and never that it is current or was read today.

Part of Fetchproof, under the PolyForm Shield License 1.0.0: https://polyformproject.org/licenses/shield/1.0.0
Required Notice: Copyright Anatoli Stepenko (https://github.com/StepenkoAnatoli/Fetchproof)
