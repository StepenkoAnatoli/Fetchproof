# ADR-0296 — A question about a folder is asked without the repository a shell names

- **Date:** 2026-12-23
- **Status:** accepted; amended 2026-12-24 (whose repository is the project's where a shell names one, in auto-collect and
  in `lib/machine.mjs`; which names are set aside)
- **Area:** `lib/core.mjs` (`REPOSITORY_NAMES`, `repositoryChosenBy`, `askingGit`), `lib/auto-collect.mjs`
  (`repositoryOf`), `lib/panel.mjs` (the guard of a saved key), `lib/gate.mjs`, `hooks/edit-gate.mjs`,
  `lib/machine.mjs` (`askedOf`), `lib/doctor.mjs`, `lib/handoff.mjs`
- **Amends:** ADR-0147 (decision 5: what "inside a git repository" asks of git), ADR-0148 (where a new topic's
  project is committed) and ADR-0151 (its amendment's rejected bullet on git's trace)
- **Prompted by:** the phase-2 review of the tests and harness, round 7, 2026-12-23, findings 1, 4, 7 and 8

Two states are refused that were not: a key is not saved where git does not say whether its folder is in a
repository, and a new topic waits where only the shell names the project's repository. The freeze (ADR-0117) is
lifted for those two by the owner's instruction of 2026-11-06 to do every fix the audits and the reviews found
(`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4). The rest is a bug fix under ADR-0117. No flag, key or file
format is added.

## Context

A shell can name git's repository, by GIT_DIR and its kin. One set up for a dotfiles repository does, and what is
started from it inherits the names.

Auto-collect asked git about the project in the environment the panel was started with. Under a dotfiles repository
whose work tree holds the project, a collection was committed there and pushed to its remote, and so was a new
topic's corpus; the panel said "pushed", and the builder's repository got nothing. Under a GIT_DIR alone git takes the
folder it stands in for that repository's work tree, so each check pulled there: that repository's branch moved, and
its files were written into the project.

The panel asks git whether the machine config is in a repository before it saves a key in it. Under a GIT_DIR that
names a bare repository, or a folder that is not there, git names none for any folder, and the key was saved inside
one. Every other failure of git's was read as none, too: a repository of another account's, a config git cannot parse.

The commit gate and the edit hook dropped the names, each by a list of its own. Both lists lacked
GIT_REFERENCE_BACKEND, which names where a repository keeps its refs. Under it the gate's scratch (ADR-0183) wrote
the refs of the repository a commit was being made in, and the commit landed on another branch.

Two more kinds of name change what git writes. A trace stands on standard error beside git's reason, and was read
as the reason. GIT_REDIRECT_STDERR, which Git for Windows reads, can put the reason on standard output, where the
edit hook did not look for it.

## Decision

1. **One list of the names that give git another repository**, `REPOSITORY_NAMES` in `lib/core.mjs`, for the commit
   gate's scratch and suite run, the edit hook, auto-collect and the panel's guard. They go in any letter case, as
   Windows reads a name. What git documents beside them and the list leaves out is said there, with why. The test
   harness keeps its wider list, git's own, as nothing outside the suite may say how its repositories read; a test
   holds that it has every name of this one.
2. **`askingGit` builds the environment for every git whose words the kit reads**: without git's traces and
   redirects, in any letter case, and without the names its caller asks out. A git judged by its exit status alone
   is asked as before.
3. **Auto-collect decides once a cycle which repository is the project's, and the whole cycle works in it.** (How it
   decides is item 1 of the amendment of 2026-12-24.)
   - git is asked in the project without the names. The repository it finds is the project's.
   - Where it finds none and the shell sets such a name, git is asked with them, from the temp folder. A work tree
     that is the project's folder, by its real name, is the project's, as it was before.
   - Otherwise there is none, and the requests wait, as before. The note says which names were set aside.
4. **A new topic is not committed on a shell's word alone.** In a repository only the shell names, a topic request
   waits, and so does the delivery of one collected before. The request says which names those are. From a shell
   without them git finds no repository there, so nothing is collected.
5. **The guard of a key fails closed.** git is asked without the names, and without GIT_CEILING_DIRECTORIES, which
   ends its look below a repository that is there. Where the shell sets one of the names, git is asked with them as
   well. A repository by either answer refuses the key, and so does a git that does not say there is none. The refusal
   says which of the three it was. An empty key, which clears the saved one, is not asked about.

Pinned in `test/git-output-trust.test.mjs`, `test/panel.test.mjs`, `test/gate.test.mjs`,
`test/repo-hygiene.test.mjs`, `test/machine.test.mjs` and `test/doctor.test.mjs`.

## Consequences

- A panel started from any shell collects into the project's own repository, or collects nothing and says why.
- A project inside another repository, whose own store only the shell names, keeps that store (corrected 2026-12-24: it
  was taken for the outer one's, and collected there).
- Under a shell that chooses a repository, a project whose own repository tracks nothing of its `research/` yet - not
  committed, or a clone older than it - waits, and the note says to start the panel from a shell without the names
  (2026-12-24).
- A project below the top level of a repository only the shell names is not collected, and the note says so: nothing
  tells such a repository from a dotfiles one.
- No key is saved on a machine where git is missing or cannot parse its own config, and the refusal says so.
- A question that is about the shell's own git keeps its names: the commit gate reads the index git names to its
  hook, and `handoff` asks whether the git commands it prints would run in the shell it was started in.
- The edit hook judges a file of a project in no repository the same with GIT_REDIRECT_STDERR set, on Windows, as
  without it.

## Rejected alternatives

- **Never use a repository the shell names.** A project whose store is elsewhere, given to git by GIT_DIR and
  GIT_WORK_TREE, is collected today by the right remote, and would stop.
- **Ask git in the project itself whether the shell's names give it the project.** By run, the GIT_DIR of another
  repository gives that answer too.
- **Ask for each command of a cycle.** Two answers could send a pull and a push to two repositories.
- **Take the names out of the panel's environment as it starts.** The project of the first bullet would stop, and the
  commands the panel runs for the operator would describe another shell than theirs.
- **Read a git that does not answer as "no repository".** That is how a key got into a repository of another
  account's.
- **Give the harness this list.** It is shorter, and the suite's repositories would read the config and the replaced
  history a shell names.
- **Take what git finds without the names wherever it finds one** (decision 3 as first written). See the amendment.

## Trigger to revisit

A name git adds that moves a repository, its refs or its objects (git(1); `git rev-parse --local-env-vars`); or a
project served by a repository only the shell names that needs new topics.

## Amendment, 2026-12-24 - the shell's repository is asked about the project's folder first, and one around the project is not taken for it

The phase-2 review of the tests and harness, round 8 (2026-12-24), findings 1, 3, 6, 7, 13 and 14. **Freeze (ADR-0117):**
by item 1 the requests wait in one more state, where git finds a repository for the project that does not track its
`research/`. The freeze is lifted for it by the owner's instruction of 2026-11-06 to do every fix the audits and the
reviews found (`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4). The rest is a bug fix under ADR-0117.

1. **Which repository is the project's** (findings 1 and 14). Decision 3 took the first repository git found without the
   shell's names, and git finds one around the project too. A project whose store only the shell names, in a folder that
   another repository holds, was committed to that one and pushed to its remote; or, where that one ignores the project, a
   page was paid for and never delivered; or, below a stray `git init`, it waited for ever. The same where the project's
   folder holds a repository of its own that leaves `research/` out. So:
   - Where the shell chooses no repository (item 3), the project's is the one git finds from the project, as before.
   - Where it does, git is asked with the shell's names from the temp folder. A work tree that is the project's folder, by
     its real name, is said of this very folder, so that repository is the project's, whatever else the folder holds or
     lies in - unless it tracks nothing of the project's `research/` and the one git finds without the names does.
   - Else the one git finds without the names is, if it tracks a file of the project's `research/`.
   - Else there is none, and the requests wait. The note names the shell's names, the repository found and not taken where
     there was one, and what to do: set GIT_DIR and GIT_WORK_TREE as full paths, or start the panel from a shell without
     them. A relative GIT_DIR names another store, and a GIT_DIR alone another work tree, in each folder git is asked from.

   Nothing is pulled, committed or pushed in a repository that is not taken.
2. **A new topic waits, by decision 4, where only the shell's names give the repository.** Where they name the one git finds
   without them - the project's own in full, or a submodule's, which git hands an alias typed there - it is collected. And a
   topic's result that has reached the remote is no longer said to wait (finding 13).
3. **A shell chooses a repository by GIT_DIR, GIT_WORK_TREE or GIT_COMMON_DIR** (finding 6). The other names move a part of
   one, and a shell that sets such a part alone means the repository it stands in, so auto-collect keeps them there. With an
   index or an objects folder of the shell's taken out, the project waited for ever, or was given a commit that shell's git
   could not read. A part of another repository is used too, then, as by any git typed in that shell. Beside one of the three
   they all go, as before; and the commit gate's scratch and suite run, the edit hook and the panel's guard drop the whole
   list, as before.
4. **GIT_IMPLICIT_WORK_TREE is on the list** (finding 7). git hands it, 0, with `GIT_DIR=.` to an alias typed in a bare
   repository's folder. Left behind, it took the work tree from the merge that `git pull` starts, and a project in a
   worktree of that repository was never collected.
5. **`lib/machine.mjs` asks about the folder's own repository** (finding 3), for the top level a relative FETCHPROOF_CONFIG
   is read from and for the repository's own core.hooksPath. Both kept the shell's names, and both do more than report.
   Under a dotfiles shell a declared builder's config was looked for in the folder above, so it was read as a collector and
   its panel collected; and doctor wrote the dotfiles repository's hooks folder into the project's `research/overrides.log`.
   The names are left out (`askedOf`) unless the repository they choose is the folder's: its work tree is this very folder, or
   is the nearer of two that hold it, as git takes the nearest `.git` above a folder, or is the only one that does, and its
   last commit has the folder. Names that do not say which folder they mean - a GIT_DIR alone, which takes any for its work
   tree, or a relative path - are left out where git finds without them a repository whose top is this folder, or whose last
   commit has it. doctor's gate section asks all its questions so. A folder below a work tree that only the shell names is
   taken for one in no repository until it is committed there: nothing tells that work tree from a dotfiles one.

Rejected:

- **Take the shell's repository wherever its work tree is the project's folder,** with no question of what it tracks. A
  dotfiles repository laid over the project's own folder then took the project from its own repository again: by run, its
  branch was pulled and every request waited, where the project is collected today.
- **Take the one around the project where nothing tracks `research/`.** Its remote is another project's, or a profile's.
- **Ask a relative GIT_DIR from the project's folder.** There a GIT_DIR alone gives this folder whatever it names.
- **Leave the names out of `lib/machine.mjs`'s questions always** (the review's smallest fix for finding 3). A project whose
  store only the shell names then had its config looked for at the top of a repository around it, or in the folder asked
  from, and its own core.hooksPath, which displaces the gate, was no longer reported.
