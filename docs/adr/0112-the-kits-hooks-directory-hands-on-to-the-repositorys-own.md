# ADR-0112 — The kit's hooks directory hands every hook on to the repository's own

- **Date:** 2026-10-01 (amended 2026-11-15, 2026-12-25 and 2026-12-28, below)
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

## Amendment, 2026-12-25 - the machine's hooks folder is read once, from whichever of git's files names it

The phase-2 review of the gates, the config and the install, round 6 (2026-12-25), findings 2, 4, 11 and 18.
The freeze (ADR-0117) is lifted for the refusal of item 3 and the record's field of item 5 by the owner's decision of
2026-12-24 that everything the review found is fixed (`fetchproof-audit-rest-owner-decisions.md`).

A machine-wide `core.hooksPath` can stand in the system's file, in `~/.config/git/config`, in `~/.gitconfig`, and in every file one
of those includes. git reads them in that order, each include where it stands, and the last line wins. The install asked
`git config --global`, which reads one of these files, in the repository the install was run in. So:

- a folder the system's file named, or `~/.config/git/config` beside a `~/.gitconfig`, was replaced and recorded nowhere. The
  install said "was unset", and that folder's hooks ran in no repository;
- an install run again in a repository that a conditional include (`includeIf`) covers recorded that repository's folder over the
  machine's;
- under an `[include]` that stands below the `[core]` section, the folder its file names is read after the gate's line. The install said
  it was installed, git ran the other folder, and doctor's fix was the same install;
- `core.hooksPath` was written before the record of what it replaced, and nobody looked whether git had taken the record.

1. **One reading, `machineHooks`,** answers the install, the uninstall and doctor: each `core.hooksPath` line of the machine's files, in
   git's order, asked from outside any repository. The last is the folder git runs in a repository that sets none. Where the machine
   names none, what git reads in place counts, as before.
2. **The folder recorded as replaced** is the one git runs, then git's record, then the state's while its folder is there, as the
   amendment above has it, and last a folder that a line under the gate's still names: what an older kit left unrecorded. Doctor warns
   of such a folder, and the next install records it. An empty value, which turns a hooks folder off, is recorded and put back as it is.
3. **An install refuses where git would read another folder after its line,** and so does its preview. The refusal names both files and
   the step, to move the `[include]` above `[core]`. Doctor gives that step where git runs such a folder already.
4. **The record is written first, then `core.hooksPath`,** and each is checked. Where git refuses one, the record is as it was.
5. **An uninstall takes out each line of the gate's** in the user's own files, in the file that holds it, read last or not. It writes the
   folder back where the install wrote over a line of the operator's own, which the install record says (`wroteOver`), and else only
   where no line that is left names it. Typed in a repository that a conditional include covers, the uninstall took that include's line for
   one that is left: it said that it had restored the folder, and no repository elsewhere ran it (the last review before the push, 2026-12-27, finding 5).
   The record of a gate that an older kit installed does not say it, and there such a line does not count. The folder is then set for the
   whole machine, as that kit set it, where the include alone had named it.

Consequences:

- The hooks hand on to one folder. In a repository that a conditional include covers, git runs the gate where that include stands above
  the gate's line, and the gate hands on to the machine's folder and not to that repository's own. Where the include stands below, git
  runs its folder there and no gate; the install says so when it is run in that repository, and so does doctor.
- A git older than 2.26 does not say which scope a line is of. It is asked for the system's file and the user's one after the other.

Rejected: **no say for a folder that only a conditional include names** (item 1, last sentence). No record would be needed, and an install
typed in a repository it covers would stop that folder's hooks there without a word. **Asking git with `GIT_DIR` set to a folder that is
not there.** git holds that path against the conditions of `includeIf`, and dies on one it cannot resolve. **A record for each conditional include.** The hooks would have to judge git's conditions themselves.

## Amendment, 2026-12-28 - an uninstall over an older kit's record sets no folder for the machine that a conditional include names

Item 5 above ends so: where an older kit had recorded a folder that a conditional include alone named, the uninstall set it for the whole
machine, "as that kit set it". That kit had not set it. It had recorded it, and its hooks handed on to it. The uninstall wrote it into
`~/.gitconfig` in the gate's place, so the hooks of one client's repositories ran in all others after the kit was gone. Reproduced on
Linux: the kit of 74b9885 installed from a repository that an `includeIf` covers, then this kit, then `install-hooks.mjs --uninstall`. An
install of this kit in between does not help, as it keeps the record and what it does not say.

1. **An uninstall whose record does not say what the install wrote over (`wroteOver` is missing) looks at the conditional includes**
   (`conditionalHooks`): the files that the `includeIf` lines of the machine's own files name, and those that these include in turn,
   whichever repositories they are for. Where one of them names the recorded folder, it is left to that file. The uninstall takes out the
   gate's line, and says the folder, the file, and what to do if every repository had it.
2. **Every other record is restored as before**: one that says what it wrote over, and an older one whose folder no such file names.

Consequence: whoever had one folder in a line of his own and in a conditional include as well, and lets an older kit's install be taken
out, has to write his line again. The two records are the same, and a folder that no longer runs, with a sentence that says so, is
better than one that runs where nobody set it.

Rejected: **refusing the uninstall where an older record leaves it open.** Every older record does, and most name a folder that was the
machine's. **Asking git which conditions hold.** git answers for the repository it stands in alone.
