# ADR-0205 - A clean review loop is the completed-head approval

- **Date:** 2026-12-20
- **Status:** accepted
- **Area:** `fetchproof/skills/auto-build/` (`SKILL.md`, `references/merge-protocol.md`,
  `references/fetchproof.md`, `references/mandate.md`, `references/stage-handoffs.md`,
  `assets/claude-md-auto-build-mandate.md`),
  `fetchproof/skills/skill-router/SKILL.md` (one row)
- **Order:** the owner, 2026-12-20: whenever a pull request is ready, the agent asks an external
  reviewer to review it, fixes every finding and asks again until the reviewer finds nothing,
  then runs break-test on that head; break-test clean means merge, break-test fixes go back to
  the reviewer. He chose that the agent merges on its own once both are clean, in every
  repository, auto-build and Fetchproof runs included, and that it stops and asks after ten
  reviewer rounds on one pull request.
- **Amends:** [ADR-0146](0146-the-kit-ships-a-skill-set-and-a-role-aware-router.md)'s auto-build
  adaptations, for the merge stop only: "the owner's reply approving the completed head" becomes
  "a clean pass of the owner's review loop on the completed head".
- **Freeze (ADR-0117):** inside the item ADR-0146 lifted (the skill set). Skill text and
  documentation only. No command, flag, format, check, configuration key or line of the kit's
  code changes.

## Context

auto-build's Stage 8 stopped at the open pull request, sent a merge summary and waited for the
owner's typed reply naming the head SHA; the Fetchproof note made that a stop no standing
mandate could pre-answer. In practice the owner was already running the same loop by hand
before each reply - asking a reviewer bot to review, fixing, asking again, then merging when it
found nothing - and replying "merge" only after it came back clean. The reply added a wait, not
a judgment.

## Decision

1. **The completed-head approval is a clean pass of the owner's review loop on that head**: the
   external reviewer finds nothing, then break-test finds nothing, both on one head SHA. The run
   records the SHA in `MANDATE.md` and `RUN.md` and merges with `--match-head-commit <sha>`.
2. **What stays.** The approval is still tied to one head and lapses on any change to it (the loop
   goes back to the reviewer). Every other merge condition holds: the gate equals the baseline,
   the readiness script, the kit's commit gate, a green suite, `preflight` exit 0, and never
   `--admin`, `--auto`, `--no-verify` or a force-push. The loop approves and does not merge:
   the merge is still `merge-protocol.md` sections 5-7, and a merge step of the loop's own runs
   only through them (break-test of PR #444). The other owner stops in the Fetchproof
   note (the Mandate, money, secrets, destructive acts, Critical or S1 findings) are unchanged.
3. **The summary still ships.** The merge summary, "Stale, not relied on" included, is posted on
   the pull request before the merge instead of waiting for "stale acknowledged".
4. **The loop's stops are owner stops.** Its round cap, a disputed finding raised again, a
   reviewer that does not review, and a decision break-test leaves to the owner end Stage 8
   BLOCKED with Next action "awaiting owner".
5. **The kit names no reviewer** (ADR-0012). The loop's steps, and which reviewer it asks, live in
   the owner's own review-loop skill outside the kit; the kit's text says "an external reviewer".
6. **`GO` holds, `GO MERGE` merges** (the owner, 2026-12-20, answering the break-test of PR
   #444, N1). A Mandate reply of `GO` still holds the merge after a clean loop: Stage 8 ends at
   the open pull request with Next action "awaiting owner: merge <completed-head-sha>", and the
   report says the Mandate held it. `GO MERGE` records merge intent; the clean loop on the
   completed head approves that head, and the merge then runs per `merge-protocol.md`, readiness
   checks included, with no separate typed reply. Inside a Fetchproof project a standing
   mandate's `GO MERGE` or `Merge: allowed` is no longer read as `GO`, so Fetchproof runs can
   merge on a clean loop; every other Fetchproof condition and stop stays. *Why:* `GO` stays the
   owner's way to hold one run - he chooses at the Mandate, before any code exists, whether this
   run may merge on its own; without the distinction a clean loop would merge every run, and
   reading a standing `GO MERGE` as `GO` would leave no Fetchproof run that ever merges on it.

## Consequences

- An auto-build run under `GO MERGE` that reaches Stage 8 with a clean loop merges without a
  typed reply; under `GO` it stops at the open pull request, the merge held for the owner.
- A run without the review-loop skill installed has no way to obtain the approval: Stage 8 ends
  BLOCKED at the open pull request ("awaiting owner: review-loop skill missing"), and no
  substitute loop stands in for it; `references/stage-handoffs.md` lists it among the missing
  skills with no fallback (PR #444 review, round 1).
- The installed copies of these files must match the kit's bytes again for `install.mjs` to keep
  updating them (ADR-0146's ownership check); copies edited by hand are left as somebody else's.
