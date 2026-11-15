# ADR-0273 — A printed command names a value only where every shell the kit names reads it as written, and every such command is on one list

- **Date:** 2026-11-14 (amended 2026-11-15, below)
- **Status:** accepted
- **Area:** `fetchproof/lib/render.mjs` (`printsInCommand` refuses a leading `~` and `+`), `fetchproof/lib/handoff.mjs`
  (`capturePath`; the altered and line-ending remedies restore a capture alone, `outsideNote`), `fetchproof/lib/gate.mjs`
  (`evidenceRemoval`'s restore), `fetchproof/bin/gate.mjs` (the Fix line's `cd` and the GATE_OFF line name the working
  folder they assume), `fetchproof/lib/provenance.mjs` (`removal` and the look-up name the shells they run in),
  `fetchproof/bin/audit.mjs` (the bundle hint's `--topic`), `fetchproof/lib/artifact.mjs` (`repackageArgs`,
  `repackageStep`), `fetchproof/test/render.test.mjs` (the list, pinned)
- **Prompted by:** the phase-2 review of the CLI output and escaping, round 3, 2026-11-14, findings 1, 2, 4, 7 and 8, and
  the sweep of every printed command its fix asked for, which found the package README's re-package command.
- **Extends:** ADR-0218 (its amendment of 2026-11-13, item 1, gave `printsInCommand` to the Fix line's `cd`, the restore
  fix and the lock refusals; this record gives it to every command that embeds a value, and lists them), ADR-0070 (the
  names file for a capture no command can name), ADR-0250 (the audit family's alphabet), ADR-0182 (the gate of a nested
  project) and ADR-0109 (the ledger may name any file of the project). Reverses nothing.
- **Freeze (ADR-0117):** a bug fix, done under the owner's instruction of 2026-11-06 to do every fix the audits and the
  reviews found and the owner's decisions of 2026-11-08 (D4: keep the freeze, record the lift per item). No flag, check,
  code, exit or file format is added. Words change: the commit gate's `fix` for a ledger naming a file outside
  research/raw/, handoff's remedies for such a file, the Fix and GATE_OFF lines of a nested project, the lock refusals'
  commands on Windows, audit's bundle hint for a key no command can name, and the package README's re-package step for
  an identity no command can name. Every other value a parser reads from a `--json` is unchanged.

## Context

The kit prints commands for an operator or an agent to paste, and many embed a value the kit did not write: a capture's
name from a ledger another machine wrote, a manifest's key a clone carried, a project's folder, a lock's path, a
workflow's ref. ADR-0218's amendment of 2026-11-13 decided that such a path is named in a command only where cmd.exe,
PowerShell and sh all read it in plain double quotes as written (`printsInCommand`), and gave the rule to the three
commands its review had found. The next round found five more that took it, a rule of their own, or none:

1. `git mv` of a capture's two spellings, and the bundle hint's `audit.mjs --zip --topic <key>`, named a value bare
   (finding 1). Closed since for `git mv` (`renameWords` takes `printsInCommand`) and for a key holding shell syntax
   (the audit family's alphabet, ADR-0250, amended 2026-11-13); left, a key of that alphabet beginning with `-`:
   `--zip --topic -rf`, which the kit's parser reads as a `--topic` with no value.
2. handoff's altered and line-ending remedies and the commit gate's restore checked out whatever file a ledger entry
   names (finding 2). A ledger may name any file of the project (ADR-0109): an entry naming `src/app.js` had the builder
   run `git checkout HEAD -- src/app.js` and lose the uncommitted work there, the remedy saying it "touches no other file".
3. `printsInCommand` passed a path beginning with `~` (finding 4). Windows PowerShell 5.1 read `cd "~/research/pricing"`
   as the home folder's (run here, 2026-11-14: `Test-Path './~/proj'` true, `'~/proj'` false; about_Providers: "The ~
   character can be used to represent the provider's home directory"), and a `+` is PowerShell 7's next location
   (Set-Location: "+ ... the next working location in history") and zsh's `cd +1` an entry of its directory stack (the
   zsh manual's `cd {+|-}n`). The GATE_OFF and override-log paths began with `~/` too.
4. The Fix line's `cd <project>` is relative to the repository's top level, where git runs the hook, and said so nowhere;
   from inside a nested project, as its AGENTS.md has an agent work, it fails (finding 7).
5. The lock refusals' look-up and delete did not run in Git Bash, the shell of an agent's tool on Windows: MSYS2 turns
   `tasklist /FI`'s `/FI` into a path (run here: "Invalid argument/option - 'C:/Program Files/Git/FI'"), and sh has no
   `del`; on POSIX `ps -o pid,lastcomm,args` names a keyword neither procps-ng's ps nor the BSDs' has (finding 8).
6. The package README's re-package command quoted a value outside letters, digits and `._/:@+-` in single quotes, which
   cmd.exe does not read and a quote ends in PowerShell and sh: a ref - git allows a quote in one - such as
   `a'$(...)'` ran what it held when the reviewer pasted the command (found by the sweep).

## Decision

1. **One rule for every command the kit prints that embeds a value it did not write.** The command is printed only where
   every shell the kit names reads each embedded value as written - `printsInCommand` holds for it and its name prints
   as typed - and where the working folder the command assumes is the one the reader is in or is named; otherwise the
   value is named escaped, and no command is printed. A value the kit wrote (a constant, a path of the corpus, the kit's
   folder, a number it counted) and a whole number it checked are no such value. Where the rule cannot hold for one
   value of a list, the rest keep their commands and that one is named.
2. **`printsInCommand` refuses a value beginning with `~` or `+`** (item 3); a `~` or a `+` past the first character is a
   name's own, and `./~/...` reached the folder in Windows PowerShell 5.1. The GATE_OFF and override-log paths, which
   are named and not commands, print with `./` before a leading `~`.
3. **A restore is a capture's alone** (item 2). `capturePath` holds for `research/raw/` and one name not beginning with
   `.`, where the collector writes every capture; handoff's remedies and the gate's restore print a command for the
   ledger and for such a name only. Any other file a ledger names is named - "Not restored, and no command is printed for
   it ... a checkout would discard uncommitted work there" in handoff, "leave src/app.js as it is" in the gate - and the
   ledger, which is evidence, is not edited.
4. **A command names the working folder it assumes** (item 4). The Fix line of a nested project reads `Fix: (from the
   repository's top level) cd <project> && ...`, and the GATE_OFF line says both paths are from the top level. A project
   at the top level prints no `cd`, as before.
5. **A command runs in the shells it is printed for** (item 5). The look-up is `tasklist -FI "PID eq <pid>"` - tasklist
   reads a switch after `-` as after `/`, and `-FI` ran in cmd.exe, Windows PowerShell 5.1 and Git Bash here - and
   `ps -p <pid> -o pid,comm,args`, whose `comm` procps-ng's and FreeBSD's ps(1) both list. On Windows the delete names its
   shells and gives sh its own: `del "<path>" in cmd.exe or PowerShell, or rm "<path with />" in sh (Git Bash)`, `rmdir`
   and `rm -r` for a folder.
6. **audit's bundle hint names a key in `--topic` only where `printsInCommand` holds for it** (item 1), on top of the
   alphabet; else it prints `--topic <key>` and a line naming the key escaped.
7. **The package README names an identity value bare where it holds letters, digits and `._/:@+-` and begins with none
   of `-`, `+` and `@`, in plain double quotes where `printsInCommand` holds, and otherwise prints no command** (item 6):
   the step says why, and lists the values no command names as `manifest.json` holds them, escaped.
8. **Every command the kit prints that embeds a value is on the list below, pinned by a test.** render.test's scan reads
   each line of the kit's lib, bin and hooks modules that is not a comment for a command - git, node, cd, rm, rmdir, del,
   tasklist, ps, sh, npm or npx, a `--flag`, or a template literal whose first word is a value - that embeds a `${...}`,
   and fails on one the list does not name, on a listed one that is gone, on a guarded file that never calls its guard,
   and on a file this record does not name. A command built across lines or from an array is listed by hand.

## The list

What makes every shell the kit names read the value as written, by file (the segments are render.test's `PRINTED`):

- **The rule (`printsInCommand`), else words and no command:** `git mv "<a>" "<b>"` of two spellings in
  `fetchproof/lib/corpus.mjs` (`renameWords`); the Fix line's `cd <project> && ...` in `fetchproof/bin/gate.mjs`; the
  lock refusals' `rm`, `rm -r`, `del` and `rmdir` in `fetchproof/lib/provenance.mjs` (`removal`); the bundle hint's
  `--topic <key>` in `fetchproof/bin/audit.mjs`; the README's `artifact.mjs create --<flag> <value>` in
  `fetchproof/lib/artifact.mjs` (`repackageArgs`).
- **A capture (`capturePath`) `safePathspec` passes, else the names file; any other path named, with no command:**
  `git status --porcelain`, `git checkout HEAD`, `git log --oneline` and `git rm --cached --quiet` of a capture in
  `fetchproof/lib/handoff.mjs`; the restore's `git checkout HEAD -- <ledger> <captures>` in `fetchproof/lib/gate.mjs`.
- **The audit family's alphabet:** `IMMUTABLE_AUDIT`'s `git ls-files --error-unmatch`, `git rm --cached` and `git checkout`
  of `research/audits/<name>` in `fetchproof/lib/audit.mjs`.
- **A whole number the kit checked:** the look-up's pid in `fetchproof/lib/provenance.mjs`; `--run-id` and
  `--run-attempt` in `fetchproof/lib/artifact.mjs`, `fetchproof/lib/dispatch.mjs` and `fetchproof/bin/collect-remote.mjs`.
- **The operator's own, checked:** collect-remote's way back, `--repository <owner/name> --run-id <n>`, in
  `fetchproof/bin/collect-remote.mjs` (`splitRepository` holds each side to letters, digits, `.`, `_` and `-`, and GitHub
  accepted it before the line prints).
- **The kit's own:** `kitCommand`, `homeCommand`, `documentCommand` and `spellCommand` in `fetchproof/lib/core.mjs` - the
  kit's folder, the owner's, which ADR-0218's amendment of 2026-11-14 names; `git add` of the discovery contract and the
  installer's line in `fetchproof/lib/doctor.mjs`; `git add` of the map, `git clean -f -d -x -- research/`, the names
  file's checkout and `node <kit>/bin/selftest.mjs` in `fetchproof/lib/gate.mjs`; the names file's commands and
  `git add -f <ledger>` in `fetchproof/lib/handoff.mjs`; the edit hook's command in `fetchproof/lib/installer.mjs`;
  `git config --global <key>` in `fetchproof/lib/machine.mjs`; `git checkout -- <ledger>` in `fetchproof/lib/prior.mjs`
  and `fetchproof/lib/provenance.mjs`; `--depth <n>` in `fetchproof/bin/research.mjs`; and `node $KIT_HOME/bin/doctor.mjs`
  in `fetchproof/githooks/pre-commit`, an sh script the scan does not read.
- **Arguments of a program the kit runs, printed in no command:** `--topic=` in `fetchproof/lib/auto-collect.mjs`, the
  browser's flags in `fetchproof/lib/browser-guard.mjs` and `fetchproof/lib/browser-transport.mjs`, `--object-format=`
  in `fetchproof/lib/gate.mjs`.
- **Sentences that name a program, no command:** in `fetchproof/lib/artifact-validator.mjs`,
  `fetchproof/lib/auto-collect.mjs`, `fetchproof/lib/corpus.mjs`, `fetchproof/lib/doctor.mjs`, `fetchproof/lib/gate.mjs`,
  `fetchproof/lib/handoff.mjs`, `fetchproof/lib/installer.mjs`, `fetchproof/lib/machine.mjs`, `fetchproof/lib/runtime.mjs`
  and `fetchproof/bin/new-project.mjs` (the operator's `--topic "<text>"`, named back).

## Rejected alternatives

- **A command for each shell, or for the shell the kit detects** - ADR-0218's amendment of 2026-11-13 gives the reason:
  the line is pasted into a shell the kit cannot see, and three commands per line read worse than none.
- **Single quotes for the README's values.** cmd.exe has none, a quote in the value ends them in PowerShell and sh, and
  PowerShell takes U+2018 to U+201B for quotes too: the defect.
- **`verifyLedger` refusing an entry outside research/raw/.** ADR-0109 lets a ledger name any file of the project, a
  refusal is a new check under the freeze, and the harm was the printed restore. Whether such an entry is evidence at
  all is the owner's to decide, and is named for the owner.
- **The project's absolute folder in the Fix line's `cd`.** A Windows path holds backslashes, which `printsInCommand`
  refuses, so the line would lose its command where it works today; the words say where it runs from.
- **`tasklist //FI` for Git Bash.** It is a second command; `-FI` runs in all three shells.
- **`cd ./~/<project>` for a project whose folder begins with `~`.** Not checked in cmd.exe and PowerShell 7; the folder
  is named, as one beginning with `-` is.
- **A list kept in this record alone, or a parser of the modules.** Four commands skipped the rule unseen while it lived
  in prose; the kit takes no dependency for a parser, and a line scan finds every command written on one line.

## Consequences

- No command the kit prints embeds a value one of cmd.exe, PowerShell and sh reads otherwise, and none restores a file
  outside research/raw/ or the ledger. A new command that embeds a value fails render.test until it is listed with what
  makes it so.
- An entry naming a file of the project outside research/raw/ is still reported altered or in another line ending, and
  its remedy names it with no command. The gate's restore leaves such a file and says so.
- A nested project's Fix line says it runs from the top level; one whose folder begins with `~` or `+` gets no `cd`.
- On Windows a lock refusal's delete is longer by the sh form.
- A package whose identity holds a value no command can name gets a README step with no command, and the values; one
  whose workflow name holds a space gets it in double quotes, which cmd.exe reads too.
- Preflight's verdicts do not move: printing only.
- Not covered, named so it is not taken as fixed: a command built across lines or from an array, which the scan does not
  see (none is printed today); the kit's own folder in a command, the owner's (ADR-0218, amended 2026-11-14).

## Trigger to revisit

A shell the kit names found reading a value `printsInCommand` passes as something else; a printed command found that the
scan does not see; a fourth shell named for the kit's commands; the owner deciding whether a ledger entry outside
research/raw/ is evidence, or that the kit's folder is always quoted.

## Tests

Red on 6295664 and green here, offline: the list (render), `printsInCommand` over `~` and `+` (render), a ledger entry
naming `src/app.js` in handoff's remedies (handoff) and in the gate's restore (gate), the Fix and GATE_OFF lines of a
project at `~/research/pricing`, `~` and `+1` and of a nested one (staged-scope), the look-up and the Windows delete with
the platform set (concurrency), the bundle hint for a key `-rf` (cli) and the README's identity values (artifact CLI).
Changed: the Fix line's pins in the staged-scope group, and LOCK_HELD's look-up in the auto-reservation group.

## Amendment, 2026-11-15 - the gate's ledger steps are on the list

The phase-2 review of the gates and hooks, round 3 (2026-11-15), findings 2 and 3 (ADR-0093, amended 2026-11-15): the
commit gate prints two more commands that embed a value, the ledger's path, which is the kit's own - `git add -f
<ledger>` (the ledger on disk staged as it is) and `git restore --staged <ledger>` (HEAD's put back in the index alone) in
`fetchproof/lib/gate.mjs`. They join the kit's own on the list, and render.test's `PRINTED` holds them. The general
integrity fix's `git restore --staged <file>` names a placeholder, no value. The decision is unchanged.
