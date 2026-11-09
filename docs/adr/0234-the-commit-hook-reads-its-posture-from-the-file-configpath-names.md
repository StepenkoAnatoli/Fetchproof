# ADR-0234 — The commit hook reads its posture from the file `configPath` names, the one beside `FETCHPROOF_HOME`'s folder included

- **Date:** 2026-11-09
- **Status:** accepted
- **Area:** `fetchproof/githooks/pre-commit` (which file the posture reader reads: `agents_config`
  and the choice of `CONFIG`; its header); `README.md` ("When the commit gate cannot judge", the
  `failOpen` and `FETCHPROOF_CONFIG` rows, the paragraph under the variables); the githooks entry
  and the machine seam of `docs/ARCHITECTURE.md`
- **Prompted by:** a finding of 2026-11-09, made while the README's "When the commit gate cannot
  judge" was written - that change stated the hook's reading as it was, in that section and in the
  `FETCHPROOF_CONFIG` row, and named it for a fix
- **Refines:** [ADR-0002](0002-one-reader-for-the-fail-open-posture.md) (the hook's deliberate copy
  of the posture reader now also names the module's file) and
  [ADR-0072](0072-the-commit-hook-finds-home-without-home.md) (unchanged where `FETCHPROOF_HOME` is
  unset); applies the path-precedence contract
  (`docs/superpowers/specs/2026-09-16-researcher-path-precedence.md`) to the hook. No decision of
  theirs is reversed.
- **Freeze (ADR-0117):** a bug fix. No command, flag, configuration key, file format or check is
  added: the hook reads a file the kit already defines, by the order the kit already states.

## Context

`lib/machine.mjs`'s `configPath` names the machine config in the order of the path-precedence
contract, under which "a higher authority is never silently replaced by a lower one": an explicit
argument, `FETCHPROOF_CONFIG`, `fetchproof.config.json` in the `.agents` root `FETCHPROOF_HOME`
selects (the folder that holds the folder it names, `agentsHome`), the OS profile's `.agents`.
doctor, `gate.mjs --posture`, the edit gate and `saveConfig` - which `install-hooks.mjs
--fail-closed` and `--fail-open` run - all go through it.

The commit hook's own posture reader - the one deliberate duplication of the module (ADR-0002),
which decides a commit when node or the kit is missing, when the watchdog kills the gate, and when
the gate cannot start (ADR-0214) - took its file from
`${FETCHPROOF_CONFIG:-$HOME/.agents/fetchproof.config.json}`. It skipped the third authority. With
`FETCHPROOF_HOME` set and `FETCHPROOF_CONFIG` unset:

- `FETCHPROOF_HOME=<dir>/fetchproof install-hooks.mjs --fail-closed` wrote `"failOpen": false` to
  `<dir>/fetchproof.config.json`, and the hook never read it;
- probed when found and again at 7a937ce: with no kit at `FETCHPROOF_HOME` and that file saying
  fail-closed, `gate.mjs --posture` printed `fail-closed (config readable)` and exited 1, and the
  hook printed "the kit is not deployed at ... - allowing this commit (fail-open)" and exited 0.
  doctor's posture line comes from the same `posture()` (`lib/doctor.mjs`), so it says fail-closed
  there too.

Every pin of the hook against the module - ADR-0020's table, the rows for a trailing separator and
a relative value (#367) - sets `FETCHPROOF_CONFIG`, so none could see it. The states the reader
reads in were pinned (absent, readable, unreadable: ADR-0020; ill-typed: ADR-0121); the file it
reads was not.

## Decision

1. **The hook names the file `configPath` names.** `FETCHPROOF_CONFIG` when it is set and not
   empty; else, when `FETCHPROOF_HOME` is set and not empty, `fetchproof.config.json` in the folder
   that holds the one it names; else `$HOME/.agents/fetchproof.config.json`, as before. An empty
   value counts as unset in both readers (`${VAR:-}` in sh, a falsy string in JavaScript).
2. **Resolved in sh as node resolves it.** `agents_config` is
   `path.dirname(path.resolve(FETCHPROOF_HOME))` joined to the file's name:
   - a relative value is made absolute against `pwd -P`. git runs the hook from the repository's
     top level, and the gate the hook starts - which reads `configPath` whenever it can run -
     starts there too;
   - `.`, `..` and repeated separators are resolved in the text, as `path.resolve` does and the
     file system would not: `kit/none/../fetchproof` names `kit`'s config whether `none` exists or
     not, and `..` above the root stays at the root;
   - in a Windows sh (`uname -s` says `*_NT*`: Git for Windows, MSYS2, Cygwin), node reads paths by
     its win32 rules, and so does the hook: a backslash is a separator, and a drive letter (`C:/`)
     or a leading `//` begins an absolute path. Anywhere else a backslash is part of a name, as
     `path.posix` reads it.
   `FETCHPROOF_CONFIG` keeps #367's rules: trailing separators of both kinds dropped, a relative
   value read from the top level.
3. **One resolution for every case the posture decides.** The same sh code runs whether node is
   missing, the kit is missing, the watchdog fired or the gate could not start, and resolving
   `FETCHPROOF_HOME` asks nothing of node (ADR-0072's call for a `HOME` that is unset or empty is
   unchanged).
4. **Pinned every way, and spelling by spelling** (`test/hook.test.mjs`). End to end: no kit at
   `FETCHPROOF_HOME`, the config beside its folder written by `saveConfig` (what `--fail-closed` and
   `--fail-open` run) and the profile's config saying the opposite; the hook's exit and
   `gate.mjs --posture`'s agree, fail-closed, then fail-open, then - with no config beside the
   folder at all and the profile's fail-closed - fail-open. And three tables, each run from a
   top level against the file a node started there names through `configPath`: written absolute
   (as `path.join` writes it; with `/` between folders and a final backslash; a trailing `/`; a
   trailing backslash; `..` through a folder that is not there; `.` and a doubled separator; beside
   an empty `FETCHPROOF_CONFIG`), written relative (`kit/fetchproof`, the same with a backslash,
   `./sub/../kit/fetchproof`, `.`, `..`), and `FETCHPROOF_HOME` empty or unset.

## Not mirrored

Three spellings node's win32 rules resolve and the hook does not: a share root itself
(`\\srv\share`, a folder `path.dirname` keeps as its own parent; a folder below a share is
mirrored), a drive-relative `C:kit` (node resolves it against that drive's working directory), and
a `\kit` rooted on the current drive (an MSYS sh reads `/kit` against its own root). None names a
place a kit is installed in practice, and the last two need the working directory's drive, which
POSIX sh does not give (`pwd -W` is MSYS bash's, not dash's).

## Rejected alternatives

- **Ask node for the path** (`node -e` over `configPath`, or `gate.mjs --posture`). The reader
  exists for the cases where that may fail: node missing (no node to ask), the kit missing (no
  module to import), a kit that cannot load (ADR-0214's exit 2), a gate the watchdog killed. The
  `node -e` one-liner ADR-0002 removed was that copy. Asking node where it can and resolving in sh
  where it cannot is two resolutions to keep in step, the one used least deciding when the other
  is unavailable.
- **Keep reading the profile's config, and say so** (what the README said from the finding to this
  change). A posture `install-hooks.mjs --fail-closed` saves and the hook never reads is the higher
  authority silently replaced that the contract forbids, and doctor reports fail-closed for a
  machine whose hook fails open.
- **Read both files and take the stricter.** The hook would block where doctor and
  `gate.mjs --posture` say fail-open: a split answer to the same question in the other direction,
  which neither file lets an operator predict.
- **Fall back to the profile's config when the one beside `FETCHPROOF_HOME`'s folder is absent.**
  A lower authority replacing a higher one whenever the higher one is a file that is not there -
  and the module reads an absent file as the fail-open default, not as a reason to look elsewhere.
- **Move the module to the hook's rule** (the profile's config whatever `FETCHPROOF_HOME` says). It
  reverses the path-precedence contract and its test ("with neither, the config sits under the
  FETCHPROOF_HOME agents root"), and what `FETCHPROOF_HOME` is for: describing another
  installation, its config with it.
- **Write the config's path, or the posture itself, into the deployed hook at install.** It would
  hold the posture against a committer's environment - the remedy of the independent audit of
  2026-11-04, FP-044 (D-2) - but it is hook content generated per machine, new surface under the
  freeze, and not this fix; the README states what a committer's environment can do meanwhile.
- **Resolve with `cd` and `pwd`.** It needs the folders to exist - the case the reader exists for
  is a kit that is not there - and follows symbolic links where `path.resolve` does not.
- **Tell Windows by the value** (a drive letter, a backslash) instead of by `uname`. A relative
  `kit\fetchproof` has no drive letter, and on Linux a backslash is a character of a name, as node
  reads it there.

## Consequences

- `install-hooks.mjs --fail-closed` run with `FETCHPROOF_HOME` set now holds for the hook too, and
  doctor's posture line is the hook's posture in the same environment.
- **A committer's `FETCHPROOF_HOME` alone can now let a commit through unjudged on a machine whose
  profile config is fail-closed:** a folder that holds no kit and has no config beside it leaves
  the hook with no kit and no posture file, so it fails open, where before this also took a
  `FETCHPROOF_CONFIG` naming no file. It is what doctor, `gate.mjs --posture` and the edit gate
  already answered in that environment, and the README now says so; like `--no-verify` and
  `FETCHPROOF_CONFIG`, it is the committer's to set. Holding the posture against the committer's
  environment is FP-044's remedy, not done here.
- Pointing `FETCHPROOF_HOME` at a checkout so that its own gate judges a commit (the procedure
  ADR-0142 used for its own commits) now points the hook's posture at the config beside that
  checkout's `fetchproof/` folder too - the file that gate already read for its `evidencePolicy`.
  To keep the machine's posture there, set `FETCHPROOF_CONFIG` as well.
- The hook runs `uname` once a commit, and only when `FETCHPROOF_HOME` is set and
  `FETCHPROOF_CONFIG` is not.

## Not decided here

With `FETCHPROOF_HOME` unset, the hook reads `$HOME`, and node on Windows reads `USERPROFILE` for
`os.homedir()`. Where the two name different folders - an operator who sets `HOME`, for one - the
hook and the modules look for the kit and the config in two places, as they did before this change
(probed 2026-11-09 with `HOME` and `USERPROFILE` apart and a fail-closed config under the second:
the hook said "the kit is not deployed" and allowed, `gate.mjs --posture` said fail-closed). Its
remedy also moves where the hook looks for the kit, so it is left to a change of its own.

## Revisit when

- `configPath` gains, drops or reorders an authority: the hook's choice follows it, and the tables
  gain the row.
- An operator reports a `FETCHPROOF_HOME` in one of the spellings not mirrored.
- The deployed hook carries the posture itself (FP-044's remedy): the file is then chosen at
  install, and this resolution goes.
