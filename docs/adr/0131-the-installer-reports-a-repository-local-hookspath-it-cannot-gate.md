# ADR-0131: The installer reports a repository-local hooksPath it cannot gate

Date: 2026-10-03 (amended 2026-11-09, 2026-11-15, 2026-11-26 and 2026-12-25, twice, below)
Status: accepted. Lifts the freeze (ADR-0117) for this one check. Refines the override rule (ADR-0081).

## Context

The commit gate is one machine-wide `core.hooksPath`. A repository that sets its own
`core.hooksPath` - husky, lefthook, simple-git-hooks and pre-commit all do [husky alone does, by the four
tools' sources read on 2026-12-24: the phase-2 review of the docs, round 4, finding 13] - displaces it in
that repository: git runs one hooks folder, the local one wins, and the kit's hook never
runs there. That is the third override, silent by nature, and `doctor` and preflight detect
it at check time and record it in `research/overrides.log`.

An outside review (2026-10-02) carried the same finding through three rounds: the installer
read and wrote only the global path and said "installed" while the operator stood in a
repository where the gate would not run. The README disclosed it after round two; the
review, rightly, did not accept a paragraph as closure of a check it had asked for in code.

## Decision

- `installCommitGate` probes the working directory it is run from with
  `localHooksPathOverride` and returns `displaced: { cwd, local }` when that repository sets
  a local `core.hooksPath`, `null` otherwise. The dry run carries it too.
- `install-hooks.mjs` says it on stderr, after the install line, naming the local path, the
  tools that set one, and the remedy (`git config --local --unset core.hooksPath`), and
  **exits 0**: the machine-wide gate is installed, and this one repository is where it will
  not run.
- The install still goes through. It is machine state, and every other repository on the
  machine gets the gate.
- The installer does not write `research/overrides.log`. It is not a check; `doctor` records
  the override when it judges that project, as before.

## Rejected

- **Refusing the install.** The gate would then be installed nowhere because one repository
  had husky, which is worse than everywhere but one.
- **Exit 1 on a displacement.** The command did what it was asked; a scripted install would
  fail on a fact about the directory it happened to run in. The project-level verdict is
  doctor's, which already warns there, and the two agree on severity.
- **Walking the operator's disk for repositories with a local hooksPath.** Reading
  directories nobody authorised, for a finding the install cannot act on anyway.
- **Chaining the kit's hook behind the local one.** It would mean editing another tool's
  hook folder, which is theirs, and husky's own install rewrites it.

## Trigger to revisit

A fail-closed posture in gated projects - where a displaced gate blocks the commit instead
of warning - would be a new ADR, not an amendment of this one.

## Amendment, 2026-11-09 - preflight records nothing

The context says `doctor` and preflight detect the third override at check time and record it in
`research/overrides.log`. Preflight records nothing: it warns, `gate-integrity/local-hooks-path`,
and writes no file. Doctor is what records it, as the decision's last item says, and since
ADR-0236 it records a value once, and again at each change of it, where it appended a line on every
run. The decision stands. Found with the same claim in AGENTS.md, CONTEXT.md and the archived
ADR-0007, which ADR-0236 corrects (independent audit 2026-11-04, FP-018 (E-4), and the correction
of the override log's wording after FP-083 (H-2)).

## Amendment, 2026-11-15 - a value set for one worktree is the repository's own too

The phase-2 review of the gates and hooks, round 3 (2026-11-15), finding 10 (low, words). With `extensions.worktreeConfig` -
which `git sparse-checkout` turns on - `git config --worktree core.hooksPath <dir>` sets the folder git runs in that
worktree, and it displaces the machine-wide gate there as a local value does; `localHooksPathOverride` asked `--local`
alone, so preflight's `gate-integrity/local-hooks-path`, this record's install-time report and doctor's warning and record
said nothing of it. `repositoryHooksPath` asks `--local`, and where that holds none `--worktree` - which is `--local` where
the extension is off (git-config(1)), and which a git older than 2.20, with no worktree scope, refuses, the answer then
none as before - and returns the value with its scope; `localHooksPathOverride` returns its value. The unset doctor and
install-hooks print names that scope, `git config --worktree --unset core.hooksPath` for a worktree's value, and their
words say "for this worktree". Where both scopes hold one, the local is named first, and the worktree's once that is
unset. No check, flag or file is added: the same warning and record, for the value git runs.

Rejected: `git config --show-scope` (git 2.26; the kit names git 2.9 and later); asking `--worktree` first (the common
husky case would print `--worktree` for a local value, which a git older than 2.20 refuses); one command that unsets
both (none does).

Tests: red on 62dda1b and green here: a value set for one worktree read as the repository's own, doctor's warning and fix
naming `--worktree`, install-hooks' dry run reporting it, the local scope named first (machine).

## Amendment, 2026-11-26 - the value git runs, where it names another folder than the machine-wide one, an empty one included

The phase-2 review of the gates and hooks, round 4 (2026-11-15), findings 7 (low, a false red and a false line in
research/overrides.log; a regression of the amendment above) and 9 (low, a false green; older for the local scope). A bug
fix under ADR-0117: the same warning and record, for the value git runs.

1. **A value is the repository's own displacement where git runs it and it names another folder** (finding 7). git reads
   the system, global, local and worktree scopes and then a command's `-c`, "with last value found taking precedence over
   values read earlier" (git-config(1), FILES and SCOPES). A worktree value set to the machine-wide gate's own folder -
   to take the gate back in one worktree of a repository whose local scope holds husky's `.husky` - was reported as
   displacing the gate while git ran it: `preflight --strict` failed, doctor printed an unset and appended a
   `local-hooks-path` line to research/overrides.log, and install-hooks' dry run said the gate would not run there. Where
   both scopes held one, the local was named, and its printed unset took husky from every other worktree and left the
   value git runs. `repositoryHooksPath` asks `git config --show-scope -z --type=path --get-all core.hooksPath` and takes
   the last value outside the command scope (a `-c` of the command doctor runs under is not the repository's); it is a
   displacement when that value is the local or the worktree scope's and names a folder other than the machine-wide one -
   the last the system and global scopes give, or the folder an install is about to set (`machineWide`: install-hooks
   passes the kit's githooks). One folder is one by real path, a relative value read against the top level, where git
   runs the hooks (githooks(5), DESCRIPTION), and case folded on Windows (`sameHooksFolder`); doctor's `gate-hooks-path`
   compares the effective value with the global one by the same rule. A git older than 2.26, which does not know
   `--show-scope` (exit 129), is read as the amendment above reads it, the local first: that amendment rejected
   `--show-scope` because the kit names git 2.9 and later, and the reading kept for an older git answers that.
2. **An empty value is one** (finding 9). Under `git config core.hooksPath ""` git runs none of the gate's hooks (the
   review's run: a commit with no hook run), and every reader tested the value for truth, so doctor, preflight's
   `gate-integrity/local-hooks-path` and install-hooks read it as unset, at the local scope since that reader was
   written and at the worktree scope since the amendment above. They test for none now, and name the value
   `core.hooksPath="" (empty, so git runs none of the gate's hooks)`; doctor's `gate-hooks-path` reads an empty effective
   value as one too.

Rejected: the review's `git config --show-scope --get core.hooksPath` alone (a git older than 2.26 refuses it, and the
command scope would count as the repository's); comparing the values as text (a `~`, a relative value, a separator or a
letter's case can name one folder two ways); naming each scope that holds a value (the warning is for the value git runs,
and the next is named once that is unset).

Tests: red on 9249599 and green here, offline: an empty local and worktree value read as one by the reader, preflight's
reader, doctor's warning and `gate-hooks-path`, and install-hooks' dry run; a worktree value naming the machine-wide
folder over a local `.husky` reported by none of them; the worktree value named first where both scopes hold one (machine);
an empty value named by `gate-integrity` (checks).

## Amendment, 2026-12-25 - the command that unsets the value is named in a project alone

Found with F-89 of Fable's review (2026-12-24). `install-hooks.mjs` printed that command in every repository that sets a hooks
folder of its own, and it turns the repository's own hooks off. In a folder that is no project of the kit's nothing asks for that.
The line that the gate does not run there stays; the command is printed in a project's folder only, as doctor's is (`isProject`;
ADR-0235, amended that day).

## Amendment, 2026-12-25, the second - and in every folder below the project's

The phase-2 review of the machine config, 2026-12-25, finding 34. git runs one hooks folder in all of a repository. In a
gated project's `src/` neither `install-hooks.mjs` nor doctor gave the command any more, and doctor said that the folder is no
project of the kit's. Both ask now whether the folder they run in, or one above it up to the repository's top level, is a
project (`inProject`). Doctor writes its record in the project's own folder alone, as before.
