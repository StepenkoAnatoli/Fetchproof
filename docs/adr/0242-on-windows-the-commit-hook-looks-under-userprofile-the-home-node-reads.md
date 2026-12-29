# ADR-0242 — On Windows the commit hook looks for the kit and its config under `USERPROFILE`, the home node reads, not under `HOME`

- **Date:** 2026-11-09
- **Status:** accepted; superseded in part by [ADR-0312](0312-a-machine-set-to-fail-closed-is-marked-by-a-file-the-commit-hook-looks-for.md) (2026-12-29): the hook reads no config any more, and takes the kit's folder and the mark beside it from this home
- **Area:** `fetchproof/githooks/pre-commit` (the folder `KIT_HOME` and the profile's `CONFIG` join
  `.agents` to when `FETCHPROOF_HOME` is unset: `PROFILE_HOME`, `node_home`, `windows_sh`, `slashed`;
  `agents_config` now uses the last two); `README.md` ("When the commit gate cannot judge"); the
  githooks entry and the machine seam of `docs/ARCHITECTURE.md`
- **Prompted by:** the question [ADR-0234](0234-the-commit-hook-reads-its-posture-from-the-file-configpath-names.md)
  left open ("Not decided here"), probed when that ADR was written and again for this change
- **Refines:** [ADR-0072](0072-the-commit-hook-finds-home-without-home.md) (its call to node also answers
  for a `USERPROFILE` node does not keep, and now keeps an answer only when it is absolute, as
  `homeDir()` does) and ADR-0234 (decides what it left open). No decision of theirs is reversed.
- **Freeze (ADR-0117):** a bug fix. No command, flag, configuration key, file format or check is
  added: the hook looks where the kit's modules already look.

## Context

With `FETCHPROOF_HOME` unset, `lib/machine.mjs` joins `.agents` to `homeDir()` (`lib/core.mjs`) for
the kit (`kitHome`), the machine config (`configPath`) and the install record: `os.homedir()` when that
is absolute, else the account's own folder. `os.homedir()` reads `HOME` on Linux and macOS; on Windows
it reads `USERPROFILE` and never `HOME`. Probed 2026-11-09 with Node 24.20.0 on Windows 11: a
`USERPROFILE` of three characters or more is returned as it is (`C:x` and `abc` too, which `homeDir()`
then declines as not absolute), a shorter one throws, and an unset one gives the account's profile
folder. So on Windows `install.mjs`, `install-hooks.mjs` (and the `core.hooksPath` it sets), doctor,
the edit gate and `gate.mjs --posture` all use `USERPROFILE`'s `.agents`. The commit hook spelled the same two places
`$HOME/.agents/fetchproof` and `$HOME/.agents/fetchproof.config.json`, and asked node only for a `HOME`
that is unset or empty (ADR-0072, which assumed `HOME` is node's home - true outside Windows).

In a Windows sh the two can name two folders, and not only because an operator set `HOME` for another
tool: Git for Windows hands its hooks `HOMEDRIVE` and `HOMEPATH` as `HOME` when the Windows environment
has no `HOME` and that folder exists - a domain's home share - and `USERPROFILE` only when it does not
(probed 2026-11-09 with git 2.55.0.windows.5: a hook saw `HOME` at the share folder and `USERPROFILE`
at the profile; with the share folder removed, both at the profile).

Probed at 5c0e852, with `HOME` and `USERPROFILE` two scratch folders, a fail-closed config under
`USERPROFILE`'s `.agents` and `FETCHPROOF_*` unset:

- with a kit deployed under `USERPROFILE`'s `.agents`, the hook said "the kit is not deployed at
  `$HOME`/.agents/fetchproof - allowing this commit (fail-open)" and exited 0, under sh and dash: the
  gate the install had put there judged no commit, on any posture;
- with no kit, the hook read `HOME`'s config (absent: fail-open) and exited 0, where `gate.mjs
  --posture` said `fail-closed (config readable)` and exited 1 - and doctor's posture line comes from
  the same `posture()`;
- a real `git commit` with `HOME` absent from the Windows environment and `HOMEDRIVE` and `HOMEPATH`
  naming an existing folder was allowed the same way.

## Decision

1. **With `FETCHPROOF_HOME` unset or empty, the hook joins `.agents` to the folder `homeDir()`
   names** (`PROFILE_HOME`), for the kit it runs (`KIT_HOME`) and for the posture file it reads
   (`CONFIG`, when `FETCHPROOF_CONFIG` is unset too).
2. **In a Windows sh that folder is `USERPROFILE`** - a Windows sh as ADR-0234 tells it, `uname -s`
   saying `*_NT*` - with each backslash a slash (the separator a win32 node reads either way, and no
   escape to dash's `echo`, which prints it in the hook's messages), when it is one `os.homedir()`
   returns and `homeDir()` keeps: three characters or more, and absolute by win32's rules (a drive
   letter, a colon and a separator, or a leading separator). Else it is node's own answer
   (`node_home`: ADR-0072's one-liner, which now keeps `os.homedir()` only when it is absolute and
   otherwise prints `os.userInfo().homedir`, as `homeDir()` does), and with no node, `HOME`.
3. **Anywhere else it is `HOME`, as before** - ADR-0072's call for a `HOME` that is unset or empty
   is unchanged.
4. **`HOME` itself is not changed.** git reads it in a Windows sh as well - the global config the
   hand-on's `git config --global` reads `fetchproof.previousHooksPath` from (ADR-0113) - and the
   gate's own git calls inherit it.
5. **One definition of a Windows sh, and of the backslash rule.** `windows_sh` and `slashed` serve
   `agents_config` too; its rules are unchanged (probed: seventeen `FETCHPROOF_HOME` spellings under
   sh and dash, and its POSIX branch under a `uname` that says Linux, agree before and after).
6. **Pinned** (`test/hook.test.mjs`), each test with `HOME` and `USERPROFILE` two folders under its
   own, and each held to what a node started in that environment answers - `USERPROFILE`'s folder on
   Windows, `HOME`'s elsewhere, so every test asserts on every platform: end to end (the config under
   the home node reads fail-closed and the other fail-open, then the other way round, against
   `gate.mjs --posture`; then a kit there, which the hook must run); spelling by spelling against
   `configPath` (as `path.join` writes it, with `/` between folders, with a trailing separator, with
   a doubled one); and, by name alone, a `USERPROFILE` `os.homedir()` does not keep (empty, two
   characters, relative), where node's answer is the account's own folder and nothing there may be
   read or written.

## Not mirrored

- A `USERPROFILE` rooted on the current drive without a letter: node reads it on its working
  directory's drive, an MSYS sh against its own root - ADR-0234's rooted `FETCHPROOF_HOME` again.
- A `USERPROFILE` node does not keep, with no node on `PATH`: the account's folder is node's to ask
  Windows for, so the hook falls back to `HOME`. It takes an environment built without a usable
  `USERPROFILE` and without node at once.

## Rejected alternatives

- **Ask node for the home on every commit** (`node -e` over `os.homedir()`, or over `kitHome` and
  `configPath`; the finding named it as one remedy). The hook needs the folder most when node may be
  missing - "node is not on PATH" is one of the cases its posture decides - and then there is no node
  to ask; ADR-0234 refused the same for the config's path. It would also start node once more on every commit, in every
  repository, to read a variable sh can read. Node is asked only where that variable holds no home
  node keeps.
- **Set `HOME` to `USERPROFILE` in the hook.** It moves git's own home under it: the hand-on's
  `git config --global` and the gate's git calls would read another global config than the git that
  ran the hook, and `fetchproof.previousHooksPath` with the operator's settings could vanish mid-commit.
- **Take the kit from the hook's own path** (the folder above the one git ran it from). It answers
  where this copy of the hook lies, not where the modules look: a hook run from a checkout (the tests,
  the kit's own repository) or from an older deployment would run that copy's gate, a rule no module
  shares - and the config would still need a home.
- **Look under both homes: the kit wherever one is, the stricter posture of the two files.** The
  hook would answer from a kit or a file the modules do not read - the split answer ADR-0234 refused
  for the stricter of two files, in either direction.
- **Fall back to `HOME` wherever `USERPROFILE` is not a home node keeps**, sparing the node call.
  `homeDir()` then takes the account's own folder, not `HOME` - which git built from the home share,
  or from that same `USERPROFILE` - so the split would stay, in a rarer environment.
- **Say it instead:** doctor naming a `HOME` that differs from `os.homedir()`. A line in doctor's
  report does not make the hook find the kit, and every commit would still go unjudged.

## Consequences

- On a Windows machine whose `HOME` is not its `USERPROFILE` - a home share, an operator's `HOME` -
  the hook now runs the kit the install put under `USERPROFILE` and reads the posture there. Commits it
  allowed with "the kit is not deployed" are judged again, and the gate may block some of them, as
  it does everywhere else. A kit copied by hand under `HOME`'s `.agents` is no longer the one the hook
  runs there: no module ever read it, and `FETCHPROOF_HOME` names such a kit for both.
- In a Windows sh the hook's messages name that folder as `C:/Users/<you>/.agents/fetchproof`, where
  they named Git Bash's `$HOME` form (`/c/Users/<you>/...`): a path node and every Windows shell read.
- The hook runs `uname` once a commit unless both `FETCHPROOF_HOME` and `FETCHPROOF_CONFIG` are set
  (it ran when only the first was), and node once more only for a `USERPROFILE` node does not keep.
- Not changed here: the kit's commands are spelled `node "$HOME/.agents/fetchproof/bin/..."` for
  every shell (ADR-0050), and in Git Bash that `$HOME` is git's - on such a machine those commands name
  a folder with no kit, while PowerShell's `$HOME` is `USERPROFILE`. That spelling is ADR-0050's.

## Revisit when

- `os.homedir()` reads another variable on Windows, or `homeDir()` stops using it: the hook follows
  (ADR-0072's trigger, widened).
- The deployed hook carries the kit's and the config's paths itself (the remedy of the independent
  audit of 2026-11-04, FP-044 (D-2)): they are then chosen at install, and this resolution goes.
- An operator reports a `USERPROFILE` spelling the hook does not mirror.
