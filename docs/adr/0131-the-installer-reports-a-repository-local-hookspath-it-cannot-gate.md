# ADR-0131: The installer reports a repository-local hooksPath it cannot gate

Date: 2026-10-03 (amended 2026-11-09 and 2026-11-15, below)
Status: accepted. Lifts the freeze (ADR-0117) for this one check. Refines the override rule (ADR-0081).

## Context

The commit gate is one machine-wide `core.hooksPath`. A repository that sets its own
`core.hooksPath` - husky, lefthook, simple-git-hooks and pre-commit all do - displaces it in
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
