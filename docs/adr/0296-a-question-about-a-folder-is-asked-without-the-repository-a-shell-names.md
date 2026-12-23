# ADR-0296 — A question about a folder is asked without the repository a shell names

- **Date:** 2026-12-23
- **Status:** accepted
- **Area:** `lib/core.mjs` (`REPOSITORY_NAMES`, `askingGit`), `lib/auto-collect.mjs` (`repositoryOf`),
  `lib/panel.mjs` (the guard of a saved key), `lib/gate.mjs`, `hooks/edit-gate.mjs`, `lib/machine.mjs`,
  `lib/handoff.mjs`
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
3. **Auto-collect decides once a cycle which repository is the project's, and the whole cycle works in it.**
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

Pinned in `test/git-output-trust.test.mjs`, `test/panel.test.mjs`, `test/gate.test.mjs` and
`test/repo-hygiene.test.mjs`.

## Consequences

- A panel started from any shell collects into the project's own repository.
- A project inside another repository, whose own store only the shell names, is taken for the outer one's: git
  finds that one first. Its requests then wait on what is uncommitted there.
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

## Trigger to revisit

A name git adds that moves a repository, its refs or its objects (git(1); `git rev-parse --local-env-vars`); or a
project served by a repository only the shell names that needs new topics.
