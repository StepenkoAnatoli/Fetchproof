# ADR-0112 — The kit's hooks directory hands every hook on to the repository's own

- **Date:** 2026-10-01 (amended 2026-11-15 and 2026-12-25, below)
- **Status:** accepted; superseded in part by ADR-0113 (the "global hooks directory" bullet: the hooks folder the install replaced runs)
- **Area:** `githooks/` (`pre-commit` and one pass-on file per git hook name)

## Context

The commit gate is installed as the machine-wide `core.hooksPath`, and git runs hooks from
one directory only. Every repository on the machine therefore stopped running its own
`.git/hooks`: its `pre-commit` and `commit-msg`, and Git LFS's `pre-push` hook, which uploads
the large files a push refers to. Nothing reported it. Confirmed 2026-10-01 (break-test PR
#182, and reproduced here: a repository's own `pre-commit`, `commit-msg` and `pre-push` did not
run, and a refusing `pre-commit` did not stop the commit).

## Decision

- **`githooks/` holds a file for every hook name git knows**: 28 names, read from the git 2.43
  binary. Each file except `pre-commit` is the same short sh script. It finds the repository's
  hooks directory with `git rev-parse --git-common-dir` and runs the hook of its own name there
  with the same arguments and stdin, when that hook exists and is executable. Otherwise it
  exits 0.
  - `--git-common-dir`, not `--git-path hooks`: with `core.hooksPath` set, the latter names the
    kit's directory, and a hook would call itself.
  - A repository whose hooks directory is the kit's own has nothing to hand on to, and stops.
- **`pre-commit` judges first, then hands on.** When the gate allows the commit, or fails open,
  the repository's own `pre-commit` runs, and its exit status decides. When the gate blocks,
  the repository's hook is not run.
- **The cost is measured:** about 19 ms per commit on this machine (85 -> 104 ms), from the
  shell git now starts for `reference-transaction`, `post-index-change` and the other
  per-commit names.

## Not covered, and why

- **A global hooks directory the kit replaced.** `install-hooks` records the previous
  `core.hooksPath` and `uninstall` restores it, but while the kit is installed, hooks there do
  not run. Reading the install state from sh needs a JSON reader the hook does not have.
  **Trigger:** a report of a machine-wide hooks directory the operator relies on.
- **A hook name added in a later git.** It has no file here, so a repository's own hook of that
  name does not run. **Trigger:** a git release that adds a hook name; the test pins the list.
- **A tool that writes its hooks into the kit's directory.** A tool that installs hooks wherever
  `core.hooksPath` points would write into the deployed kit, and the next `install` copies the
  kit's own files back over them. Not tested here (no Git LFS on this machine); hooks in a
  repository's own `.git/hooks` are what this ADR hands on to. **Trigger:** a report of a tool
  doing that.

## Rejected alternatives

- **Say it plainly in `install-hooks` and `doctor`, and change nothing.** That tells the
  operator their hooks are off. It does not turn them back on, and an LFS push still loses its
  upload.
- **Install per repository (`core.hooksPath` local, or a copy into each `.git/hooks`).** The
  machine-wide gate covers every repository, including ones created after install. A
  per-repository install misses exactly those.
- **Only the hooks known to matter (`pre-commit`, `commit-msg`, `pre-push`).** Which hooks a
  repository relies on is the repository's business, and a missing name fails silently. That
  silence is the defect.

## Amendment, 2026-11-15 - pre-merge-commit and pre-applypatch run the commit gate before they hand on

The phase-2 review of the gates and hooks, round 3, 2026-11-15, finding 1 (medium, a false green): a merge git commits
itself runs `pre-merge-commit` and no `pre-commit`, and `git am` runs `pre-applypatch`, and this record's pass-on files
for both handed on alone, so neither commit was judged. ADR-0277 records the choice and what was rejected; here, what it
changes in this folder:

1. **Two pass-on files run the gate first.** `pre-merge-commit` sources the `pre-commit` beside it, always (no longer for a merge a rebase
   makes again, which it hands on unjudged: ADR-0277, amended 2026-11-26 and 2026-11-27);
   `pre-applypatch` sources it under `git am`, whose session git marks `rebase-apply/applying`, and hands on alone under
   `git rebase --apply`, marked `rebasing`, whose `--no-verify` does not skip the hook. Each falls back to the hand-on
   when `pre-commit` is not there.
2. **`pre-commit` hands on by the name git ran.** `pass_on` calls `hand_on "${0##*/}"`, so a merge the gate allows still
   runs the repository's own `pre-merge-commit`, and a patch it allows the repository's own `pre-applypatch`; a refused
   one runs neither, as a refused commit runs no `pre-commit` of the repository's.
3. **The other 25 files are unchanged and alike.** The pass-on test holds the three judging files apart and checks that
   the two new ones run the gate beside them and hand on.

The hand-on's word for a recorded folder that is not there (ADR-0225) stays the commit's `pre-commit`'s alone.

## Amendment, 2026-12-25 - the folder git runs now is the one an install replaces, and git's record counts before the state's

Fable's review (2026-12-24), F-27 and F-87. The folder an install replaced is recorded twice: in git's config, where the hooks read
it, and in the install state, from which the uninstall restores it. Each install took the state's record first and wrote it into
git. So an operator who set `core.hooksPath` to another folder and installed again was told that it was replaced, while the hooks went
on handing on to the folder before it, and `--uninstall` restored that one. And of a folder that is gone doctor said to unset git's
record, which the next install wrote back.

1. **The folder `core.hooksPath` names is the one recorded**, unless it is the kit's own: this one, the one the state says the kit
   set, or another copy of the gate (ADR-0141).
2. **Where it is the kit's own, the gate hands on to the folder git has on record**, and that one is kept, as it was recorded or as
   the operator corrected it, whether or not it is there: its drive may be away.
3. **Where git has none, the state's record counts only while its folder is there.** One that is gone is written back by nothing.
4. **An install and an uninstall ask one function**, `replacedFolder`: what the one records, in both places, the other restores. So an
   uninstall restores no other copy of the kit's gate either, which ADR-0141 had left open. Doctor says of a folder that is not there
   to correct the record, or to unset it once those hooks are gone for good, as the hook does (ADR-0225).

Rejected: **git's record alone, and none in the state.** The state's brings the hand-on back where a global config was replaced.
