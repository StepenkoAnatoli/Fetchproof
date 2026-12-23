# ADR-0277 — A merge git commits and git am's commit are judged as git commit's is, and --no-verify stays the committer's bypass

- **Date:** 2026-11-15 (amended 2026-11-26 and 2026-11-27, below)
- **Status:** accepted
- **Area:** `fetchproof/githooks/pre-merge-commit` and `fetchproof/githooks/pre-applypatch` (they run the commit gate,
  then hand on), `fetchproof/githooks/pre-commit` (it hands on by the name it ran as, and after a block under `git am`
  names am's own way out), README.md's "What the gate does not stop" and its install step, CONTEXT.md's **commit gate**
- **Prompted by:** the phase-2 review of the gates and hooks, round 3, 2026-11-15, finding 1 (medium, a false green)
- **Extends:** ADR-0112 (the hooks folder hands every hook on to the repository's own; two of its pass-on files now
  judge first), ADR-0002 (one hook, one posture), ADR-0214 (what the hook hands the posture). Reverses nothing.
- **Freeze (ADR-0117):** a bug fix. No flag, configuration key, exit code or file format is added; two hook files that
  passed every call on now run the gate first, and README and CONTEXT.md say which commits are judged.

## Context

The commit gate is git's `pre-commit` hook, and git runs `pre-commit` for `git commit` alone. The kit's hooks folder
has a file for every hook name, and each but `pre-commit` handed the call on to the repository's own hook and judged
nothing (ADR-0112). So a commit git makes itself was never judged:

1. **A merge.** A clean `git merge`, and the merge a `git pull` makes, run `pre-merge-commit` and then
   `prepare-commit-msg` and `commit-msg`, never `pre-commit` (githooks(5): "The default 'pre-merge-commit' hook, when
   enabled, runs the 'pre-commit' hook"; run here on git 2.55.0.windows.5). A branch that left a gated project failing
   and brought code - a teammate's, committed past the gate - merged in unjudged on every machine.
2. **`git am`.** It runs `applypatch-msg` and `pre-applypatch` for each patch, and `pre-applypatch` "can be used to
   inspect the current working tree and refuse to make a commit if it does not pass certain tests" (githooks(5)).
3. **A cherry-pick, a revert, a rebase.** `git cherry-pick` and `git revert` run `prepare-commit-msg` alone; a rebase
   with the merge backend, the default, runs `pre-rebase` before it starts and `prepare-commit-msg` for each commit;
   `git rebase --apply` runs `pre-rebase`, then `applypatch-msg` and `pre-applypatch` for each commit, as `git am` does
   (run here). A refusal of `prepare-commit-msg` stops each of them (exit 128, "'prepare-commit-msg' hook failed").

What bypasses a hook matters as much as what runs it: the kit's override for a commit it refuses is `git commit
--no-verify`, which records nothing, and the operator's bypass must stay the operator's. By git's documentation and by
run here: `git merge --no-verify` skips `pre-merge-commit` (githooks(5): it "can be bypassed with the `--no-verify`
option"), and a merge that hook refuses is left in place - "Not committing merge; use 'git commit' to complete the
merge.", `MERGE_HEAD` kept - for a `git commit` whose `--no-verify` makes it; `git am --no-verify` skips
`pre-applypatch` and `applypatch-msg` (git-am(1); git 2.40's release notes: "Conditionally skip the pre-applypatch and
applypatch-msg hooks"), and `git am --continue --no-verify` makes a refused patch's commit; `prepare-commit-msg` "is not
suppressed by the `--no-verify` option" and "should not be used as a replacement for the pre-commit hook"
(githooks(5)); and `git rebase --no-verify` "bypasses the pre-rebase hook" (git-rebase(1)), and nothing else -
`pre-applypatch` ran under `git rebase --apply --no-verify` here. `reference-transaction` runs for every ref update,
`git commit --no-verify`'s included, and a refusal in its "prepared" state aborts the update (githooks(5), and run here).
`pre-merge-commit` is git 2.24's ("A new 'pre-merge-commit' hook has been introduced"); an older git runs no hook for a
merge's commit.

## Decision

1. **`pre-merge-commit` runs the commit gate, then hands on.** The kit's file sources the `pre-commit` beside it, which
   judges the index - the merge's result - against HEAD, the branch merged into, as it judges a commit's, and on an allow
   hands on to the repository's own `pre-merge-commit`: `pass_on` hands on by the name git ran (`${0##*/}`). A refused
   merge stays git's to finish: `git commit --no-verify`, the override the gate's Fix already names, completes it, and
   `git merge --abort` takes it back.
2. **`pre-applypatch` runs the commit gate for `git am`, then hands on, and under `git rebase --apply` hands on only.**
   git am marks its session with `rebase-apply/applying` and a rebase's with `rebase-apply/rebasing` (run here, a linked
   worktree too: `git rev-parse --git-path rebase-apply/applying`). Under `git am` a refusal names am's own way out,
   since `git commit --no-verify` commits the index with a message of its own and leaves the session open: "git am
   --abort takes the patch back out; git am --continue --no-verify (git 2.40 or newer) makes the commit anyway".
3. **A cherry-pick, a revert and a rebase are not judged, and the words say so.** The one hook git runs for each such
   commit that could refuse it is one `--no-verify` does not skip, and a gate there would leave the operator no bypass of
   their own. README's "What the gate does not stop" names them, a fast-forward (which makes no commit), and the git
   versions below which a merge or `git am --no-verify` is not what this record says; its install step and CONTEXT.md's
   **commit gate** no longer say "every commit".

## Rejected alternatives

- **`prepare-commit-msg` as the gate for cherry-pick, revert and rebase.** It is the one hook those run per commit and its
  refusal stops them, but `--no-verify` does not skip it: a refused cherry-pick would have no bypass but uninstalling the
  hook, and `git commit --no-verify` itself runs it - the kit's own override would be judged too. githooks(5) says it
  "should not be used as a replacement for the pre-commit hook".
- **`reference-transaction`, refusing a branch update that brings an unjudged commit.** It sees every ref update - a
  commit, a merge, a cherry-pick, a rebase, a fetch, a branch created - with no way to tell them apart but the refs and
  the object ids, runs for `git commit --no-verify` too, and would need the gate to judge a commit after it is made, from
  its tree, on every ref update of every repository on the machine. No `--no-verify` reaches it.
- **Judging `git rebase --apply` in `pre-applypatch` as `git am` is.** Its `--no-verify` skips `pre-rebase` alone; a
  refused rebase step would leave the operator `git rebase --abort` or hand-made commits. It hands on, as the merge
  backend's rebase does.
- **`pre-rebase`, refusing a rebase of a branch whose commits would be refused.** It runs before any commit exists, with
  the upstream and the branch as arguments, and would need the gate to replay the rebase to judge its result; `git rebase
  --no-verify` skips it, so it could stand in for a bypassable check, at the cost of a second gate that reads commits
  rather than an index. Not built: the merge and am cases are the ones a hook can judge as it is.
- **`pre-push`.** It judges what leaves the machine, not what enters a branch, and a CI's preflight already reads every
  pushed commit where a project runs it.
- **A version check in the hook, judging `git am` only where `--no-verify` exists (git 2.40).** git's own default
  `pre-applypatch` runs `pre-commit` on every version, and the refusal names the version; an older git leaves `git am
  --abort` and a commit made by hand.

## Consequences

- A clean merge, a `git pull` that merges, and `git am` into a gated project are judged as `git commit` is: blocked where
  the gate blocks, and decided by the posture where it cannot judge. Each runs one more gate on an allow - a merge's
  verdict is a commit's verdict, the suite rule in the kit's own checkout included.
- `git merge --no-verify`, `git commit --no-verify` after a refused merge, and `git am --no-verify` bypass the gate and
  record nothing, as `git commit --no-verify` does.
- Cherry-picks, reverts and rebases still make commits the gate does not judge, now named; an older git than 2.24 merges
  unjudged.

## Trigger to revisit

git giving `prepare-commit-msg`, `reference-transaction` or the rebase backends a hook `--no-verify` skips; a committer
reached through a cherry-pick or a rebase where the README's words did not suffice; the owner asking for a second gate on
`pre-rebase` or `pre-push`.

## Tests

Red on 62dda1b and green here, offline: a merge into a failing gated project refused, `git commit --no-verify` making the
merge commit, `git merge --no-verify` and `git am --no-verify` bypassing, `git am` refused with am's own words and
`--abort` taking it back, `git rebase --apply` handed on, an allowed merge handed on to the repository's own hook (hook);
the pass-on files' test, which now holds the two judging files apart (hook); README naming what is judged and what is not
(hook).

## Amendment, 2026-11-26 - a merge a rebase makes again is the rebase's, the am line names --skip, and commits git makes with no hook are named

The phase-2 review of the gates and hooks, round 4 (2026-11-15), findings 5 and 8 (low, a false red and words;
regressions of this record) and 14 (low, words; older). A bug fix under ADR-0117: no flag, check, code, exit or file
format is added.

1. **A merge a rebase makes again is handed on unjudged** (finding 5). "By default, the merge command will use the ort
   merge strategy for regular merges, and octopus for octopus merges", and `--strategy` sets one for every merge of a
   rebase (git-rebase(1), REBASING MERGES); with a strategy, a strategy option or more than one parent the sequencer makes
   the merge by running `git merge` itself (git's sequencer.c, do_merge, v2.55.0), and that `git merge` runs
   `pre-merge-commit` (githooks(5): "This hook is invoked by git-merge(1)"). So `git rebase -r -X theirs`, and `git pull
   --rebase=merges` with a strategy option, stopped in a failing gated project with the merge left for `git commit`,
   against decision 3; `git rebase --no-verify` "bypasses the pre-rebase hook" alone (git-rebase(1)), and `git rebase
   --continue` then made the merge with `git commit -n`, unjudged. The kit's `pre-merge-commit` hands on without judging
   while the last line of `rebase-merge/done` is a merge command (`merge`, or `m` abbreviated): the sequencer appends each
   command to that file as it starts it (sequencer.c, save_todo: `rebase -i writes "git-rebase-todo" without the currently
   executing command, appending it to "done" instead`), so the line names the merge being made. A `git merge` an `exec`
   line runs, the way git-rebase(1) gives to override one merge's strategy, is the operator's command and is judged: its
   `--no-verify` is the operator's to type, as decision 3 asks. So is a merge typed while a rebase has stopped at an
   `edit`, a `break` or a pick, as one typed anywhere is. `GIT_REFLOG_ACTION` is no marker: builtin/rebase.c sets none,
   and do_merge gives its `git merge` none.
2. **The am line names `git am --skip`, and what `--abort` takes back** (finding 8). Decision 2's words, "git am --abort
   takes the patch back out", were untrue of a series: `--abort` will "Restore the original branch and abort the patching
   operation" (git-am(1)), taking back every patch the session applied, the ones the gate allowed included, and `--skip`,
   "Skip the current patch", was not named. The line reads: "git am --skip leaves this patch out and goes on with the
   rest; git am --abort takes back every patch this git am applied, the ones the gate allowed included; git am --continue
   --no-verify (git 2.40 or newer) makes this commit anyway, and records nothing (git commit --no-verify commits it with a
   message of its own and leaves git am's session open)".
3. **Commits git makes with no hook at all are named** (finding 14). git-subtree's `add` commits with `git commit-tree`,
   and githooks(5) ties no hook to `git commit-tree` or `git fast-import`; a tool that commits through git's plumbing or a
   library of its own runs none. README's "What the gate does not stop", CONTEXT.md's **commit gate** and decision 3 name
   them beside the cherry-pick, the revert and the rebase, and preflight in CI reads what they bring. `git subtree pull`
   and `git subtree merge` merge with `git merge`, and are judged.

Rejected: the review's smallest fix for finding 5, handing on whenever `rebase-merge/` is there (a merge the operator
types while a rebase has stopped would go unjudged); judging the rebase's merge and printing `git rebase --continue`
(decision 3, and its rejected judging of `git rebase --apply`: a refused step leaves `git rebase --abort` or hand-made
commits, and `--continue` makes the merge unjudged anyway); `GIT_REFLOG_ACTION` (git sets none there). A merge typed
while a rebase is stopped at a merge command it could not finish, after `git merge --abort`, is read as that command's
and handed on: no file git keeps tells the two apart.

Trigger to revisit, added: git's sequencer writing `done` after a command runs, or making a merge in a way that runs no
`git merge`; a hook git adds for `git commit-tree`.

Tests: red on 9249599 and green here, offline: `git rebase -r -X theirs` over a merge that brings code into a failing
gated project, handed on to the repository's own `pre-merge-commit` (hook); an am series refused at its second patch,
naming `--skip` and what `--abort` takes back, and `--skip` keeping the patch the gate allowed (hook); the am line's
words in the merge and am test, and README naming the commits made with no hook (hook).

## Amendment, 2026-11-27 - a merge typed at a rebase's stop is judged, and the am line says what --continue --no-verify passes

The phase-2 review of the gates and hooks, round 5 (2026-11-27), findings 1 (low, a false green; a regression of the
amendment above, item 1) and 9 (low, words; older). The area's last round by the owner's cap of 2026-11-26. A bug fix
under ADR-0117: no flag, check, code, exit or file format is added.

1. **A merge typed while a rebase is stopped at one of its merges is judged** (finding 1). The amendment above handed a
   merge on while `rebase-merge/done` ends with a merge command, and done ends so once the rebase has stopped at that
   merge too: `git rebase -r` stopped at a `merge` line it could not finish, then `git merge --abort` - the advice `git
   status` prints there - or `git reset --hard`, and a clean `git merge` typed then was handed on, code into a failing
   gated project with no gate line. Its Rejected paragraph accepted that case because "no file git keeps tells the two
   apart", and files git keeps do: a stop leaves a mark the running merge does not have, since `pick_commits` removes
   `rebase-merge/message` (with `stopped-sha`, `amend` and `patch`) when it starts and deletes `REBASE_HEAD` before each
   command (git's sequencer.c, v2.55.0). A merge that conflicted leaves `rebase-merge/message` - `do_merge` sets its
   message, and `error_with_patch` writes it - and with `-C`, `REBASE_HEAD` (`make_patch`); a merge that could not start,
   an untracked file in its way, is rescheduled: `save_todo` writes `git-rebase-todo` from that command again and appends
   nothing to done, and `REBASE_HEAD` is written for a command that names a commit alone. So the kit's `pre-merge-commit`
   hands on only while done ends with a merge command, `rebase-merge/message` is not there, `git rev-parse -q --verify
   REBASE_HEAD` fails and the first line of `git-rebase-todo` is not that same command; a merge typed at any stop of a
   rebase - an `edit`, a `break`, an `exec`, a pick or a merge - is judged. The todo's first line, not its first command:
   after a reschedule the todo begins with that command's own line, and skipping comments would only widen the match to
   an identical merge after a comment.
2. **The am line says what `git am --continue --no-verify` passes** (finding 9). Item 2 above said it "makes this commit
   anyway", right after "--skip leaves this patch out and goes on with the rest", and git am keeps `--no-verify` for
   every patch that invocation goes on to apply - `no_verify` is the invocation's and is never written to the session,
   and `am_resolve` commits, then goes on to the next patch in the same process (builtin/am.c, git 2.55.0, as the
   review's verifier read it): a code patch after the refused one went in unjudged and unrecorded. A later stop ends it,
   since a plain `--continue` judges the rest again. The line reads: "git am --skip leaves this patch out and goes on
   with the rest; git am --abort takes back every patch this git am applied, the ones the gate allowed included; git am
   --continue --no-verify (git 2.40 or newer) makes this commit, and every later one that git am --continue goes on to
   make before it stops again, without the gate, and records nothing (git commit --no-verify, with a message of its own,
   commits this one alone, and git am --skip then goes on with the rest, judged)".

Rejected: the review's first fix for finding 1, without the todo's head (a merge line without `-C` that is rescheduled
writes neither mark, and a merge typed there after `git merge --abort` was still handed on: the verifier's run); skipping
comments in the todo before comparing (above); for finding 9, "every later one of this git am" (a later stop ends the
bypass: the verifier's run).

Residual, the stricter side: two identical merge commands in a row in a todo edited by hand leave the first one's merge
judged, since the todo's head is then that same line while the rebase runs it; a refusal there is ended by `git commit
--no-verify` and `git rebase --continue`.

Trigger to revisit, added: git's sequencer leaving `rebase-merge/message` or `REBASE_HEAD` while a merge runs, or clearing
them before a stop ends.

Tests: red on 9fe4cbc and green here, offline: a rebase stopped at its merge by a conflict, followed by `git merge
--abort` and by `git reset --hard`, and one whose merge line without `-C` an untracked file rescheduled, each with a typed
merge that brings code into a failing gated project refused and HEAD unmoved (hook); an am series refused at its second
patch whose line says what `--continue --no-verify` passes, `git commit --no-verify` there and then `git am --skip`,
which judges the next code patch and refuses it, and `--continue --no-verify` at that stop committing it and the code
patch after it unjudged (hook). The amendment above's `git rebase -r -X theirs` test, handed on to the repository's own
`pre-merge-commit`, is kept (hook).
