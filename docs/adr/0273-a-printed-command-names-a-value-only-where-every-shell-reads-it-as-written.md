# ADR-0273 — A printed command names a value only where every shell the kit names reads it as written, and every such command is on one list

- **Date:** 2026-11-14 (amended three times 2026-11-15 and once 2026-11-27, below)
- **Status:** accepted
- **Area:** `fetchproof/lib/render.mjs` (`printsInCommand` refuses a leading `~` and `+`), `fetchproof/lib/handoff.mjs`
  (`capturePath`, and by the 2026-11-15 amendment `writtenByKit`: the altered and line-ending remedies restore a file the
  kit wrote alone - a capture or the registered prior - and `outsideNote` names any other; by the 2026-11-27 amendment,
  `pinLine`), `fetchproof/lib/gate.mjs` (`evidenceRemoval`'s restore; by the 2026-11-27 amendment, `headHolds`),
  `fetchproof/lib/core.mjs` (by the amendments, `recordedInCommand`), `fetchproof/bin/gate.mjs` (the Fix line's `cd`
  and the GATE_OFF line name the working folder they assume), `fetchproof/lib/provenance.mjs` (`removal` and the
  look-up name the shells they run in), `fetchproof/bin/audit.mjs` (the bundle hint's `--topic`),
  `fetchproof/lib/artifact.mjs` (`repackageArgs`, `repackageStep`; by the amendments, `gitBashKeeps`),
  `fetchproof/test/render.test.mjs` (the list, pinned)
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
- **The audit family's alphabet:** `IMMUTABLE_AUDIT`'s `git ls-tree HEAD --`, `git ls-files --error-unmatch`, `git rm
  --cached --ignore-unmatch` and `git checkout` of `research/audits/<name>` in `fetchproof/lib/audit.mjs`.
- **A whole number the kit checked:** the look-up's pid in `fetchproof/lib/provenance.mjs`; `--run-id` and
  `--run-attempt` in `fetchproof/lib/artifact.mjs`, `fetchproof/lib/dispatch.mjs` and `fetchproof/bin/collect-remote.mjs`
  [and since 2026-12-24 `--refresh-days <n>` in `fetchproof/lib/checks.mjs`: the phase-2 review of the docs, round 4,
  finding 1].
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
  `fetchproof/lib/handoff.mjs`, `fetchproof/lib/installer.mjs`, `fetchproof/lib/machine.mjs`, `fetchproof/lib/runtime.mjs`,
  `fetchproof/lib/node-floor.mjs` [since 2026-12-24, for the words runtime.mjs handed it] and
  `fetchproof/bin/new-project.mjs` (the operator's `--topic "<text>"`, named back).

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

## Amendment, 2026-11-15 - a value read from a project's files is not the kit's own, every restore ends its block, and the scan sees each shape and counts it

The phase-2 review of the CLI output and escaping, round 4 (2026-11-15), findings 1, 2, 3, 4, 6, 11 and 12; findings 5,
7, 8, 9 and 10 amend ADR-0218 the same day. Findings 2, 3, 4 and 6 are regressions of this record's decisions 3 and 8 and
their words; finding 1 is a value decision 1 and the list called the kit's own; finding 12 fired the trigger "a shell the
kit names found reading a value `printsInCommand` passes as something else". A bug fix under ADR-0117, done under the
instruction and decisions this record cites: no flag, check, code, exit or file format is added. Words change: the
commands BRIEF.md and the timeline name where research/kit.json holds a path no command can name, the commit gate's
`fix` and handoff's remedies for the registered prior and for a file the commit deletes that the kit did not write,
handoff's line-ending and altered remedies for a file of the project, a nested project's BLOCKED lines, and the package
README's step for an identity value Git Bash would rewrite. Every other value a parser reads from a `--json` is unchanged.

1. **A value read from a project's files is not the kit's own** (finding 1). Decision 1 counts the kit's folder among
   the values the kit wrote, and the list put `documentCommand` among the kit's own; but `documentCommand` names the kit
   path research/kit.json records (`projectKitPath`, ADR-0084), a file a clone, a pull request's branch or a package
   carries, and brief.mjs and timeline.mjs wrote it into BRIEF.md's and TIMELINE.md's commands as it stood: a `kitPath`
   holding `$(...)` and a backtick part ran both when the command was pasted into Git Bash, and the `$(...)` in Windows
   PowerShell 5.1. The kit's own is what the kit computes in this process - a constant, a path of the corpus, the running
   kit's folder, the machine config's path, a number it counted - never a value read from a project's files.
   `documentCommand` names the recorded path only where `printsInCommand` holds for it, which its caller hands in, as
   core.mjs imports no module above it: a leading `$HOME/`, ADR-0050's spelling of the standard install, is asked
   without it, and a Windows path with its backslashes read as `/`, refused where two stand together, which sh reads as
   one inside double quotes. Any other recorded path falls back to the running kit's spelling, as ADR-0084 decided for one
   holding a newline or a double quote; brief.mjs and timeline.mjs hand in render.mjs's.
2. **The registered prior is restored as a capture is** (finding 2). Decision 3's `capturePath` holds for one name
   directly in research/raw/, not beginning with a dot, so research/PRIOR.md - the prior prior.mjs writes and chains into
   the ledger - was no capture: handoff named it with no command and sent the builder to the collector machine, where
   nothing restores a local edit or this checkout's line endings, and the gate's fix said to leave it as it is, after
   which the gate blocked on the edited file. `writtenByKit` (handoff.mjs) holds for a capture and for research/PRIOR.md;
   handoff's remedies and the gate's restore print a command for either, and the line-ending remedy asks for the
   template's `research/*.md text eol=lf` where .gitattributes holds no line pinning the prior.
3. **A file a commit deletes is put back by what stands on disk** (finding 3). For a staged deletion of a ledgered file
   below research/raw/ that is no capture - a hand-made or received ledger's file in a subfolder, or a dot file - the
   gate's fix said to leave it as it is, as a checkout would discard uncommitted work there, where nothing stood, and the
   commit stayed blocked. Such a file is checked out with the rest where nothing stands on disk at it; where its copy
   does (`git rm --cached`), `git restore --staged -- <file>` puts HEAD's back in the index alone and leaves the copy as
   it is, or `git --literal-pathspecs restore --staged --pathspec-from-file=restore-names.txt` where no command can name
   it. A file is still left as it is where an entry the commit drops names it and its copy stands on disk: restoring the
   ledger brings the entry back and ends that block (decision 3's src/app.js). The freeze line's "a ledger naming a file
   outside research/raw/" reads "a ledger naming a file the kit did not write".
4. **A remedy for a file of the project says only what holds for it** (finding 4). With no file the kit wrote among the
   files whose line endings changed, handoff's line-ending remedy printed "fix it here", a pin that reaches no file
   outside research/, a closing paragraph about a checkout it did not print and "Going to the collector fixes nothing
   here", around a note that sent the entry to the collector; the altered remedy said "a capture was changed AFTER its
   fetch" above "it is no capture". The line-ending remedy prints its head and the note alone there; the note says the
   file's text is the one the ledger recorded and this checkout changed its line endings, so a pin and a checkout of the
   file again give back the recorded bytes, and for an edit that a checkout would discard the work there and the
   recorded bytes come back from the last commit that holds them once that work is kept elsewhere. Neither sends the
   file to the collector. The altered remedy's head speaks of "a file the ledger records" where the prior or such a file
   is among those affected.
5. **The scan sees each shape a printed command takes, and counts it** (finding 6). Decision 8's scan began a command
   only at git and a word, at node, cd, rm, rmdir, del, tasklist, ps, sh, npm or npx before a quote or a value, at a
   `--flag`, or at a template literal whose first word is a value, and took a value only after the words it matched, so
   `npm install -g <the CLI's version>` in `fetchproof/lib/doctor.mjs` and `fetchproof/lib/transport.mjs`, `chmod +x
   <hook>` in `fetchproof/lib/scaffold.mjs`, doctor's `FETCHPROOF_GATE_TIMEOUT=<seconds> git commit` and the sh form of
   the lock refusals' delete in `fetchproof/lib/provenance.mjs` were printed unseen, and a segment a file printed twice
   was counted once. The scan now begins a command at a program's name and a space (git, node, npm, npx, cd, rm, rmdir,
   del, mv, cp, mkdir, chmod, kill, taskkill, tasklist, ps, sh, bash, Remove-Item), at a `--flag` before a value, at a
   value before a quoted value anywhere in a line, or at an environment assignment; it follows a concatenation on one
   line past its `+`, and counts every occurrence. A test runs it over a line of each shape. The four join the list as
   the kit's own - the CLI's tested version, the kit's own hook, a number the kit counted - and the sh form with
   `removal`'s rule; doctor's and the gate's words call the FETCHPROOF_GATE_TIMEOUT form sh's, and chmod's path is in
   double quotes where it holds white space (ADR-0218, amended 2026-11-15). The guard is still asked of the file: one
   listed for a guard must call it somewhere. Not seen still, and named: a command built across lines or from an array,
   and one whose first word is a value printed bare, which a line scan cannot tell from a sentence. The package README's
   command is both; render.test holds its bare `${flag} ${text}` by hand (`BY_HAND`).
6. **A nested project's BLOCKED lines say where the findings' commands run** (finding 11). Decision 4 named the working
   folder on the Fix and GATE_OFF lines and not in the findings above them, so a raw-spelling finding's `git mv
   "research/raw/..."`, under "Fix: (from the repository's top level) cd <project> && ...", was run from the top level
   and found no such file. A line under BLOCKED says each command a finding names runs from the project's folder, named
   as the Fix line names it, and not from the top level.
7. **The README names no value Git Bash would hand node rewritten** (finding 12). Decision 7 printed a value bare or in
   double quotes where every shell read it as written; Git Bash, the shell of an agent's tool on Windows, reads
   `--workflow /collect` as written and then rewrites the value as a path before node sees it (MSYS2's path conversion:
   `/collect` reached node as `C:/Program Files/Git/collect`, `a=/b` as `a=B:/`, `_/x` as `_X:/`), and the package made
   named another workflow. `gitBashKeeps` (artifact.mjs) keeps a value with no `:` before a single `/`, none of whose
   parts - its start, and the text after each `=` - holds a `/` and begins with `-` or holds no ASCII letter or digit
   before its first `/`. Any other gets the step with no command, which says why for each kind of value it lists. Over
   5,031 values run through Git for Windows 2.55.0's bash (MSYS runtime 3.6.10) on 2026-11-15, it kept none of the 824
   Git Bash rewrote and refuses 521 it left alone.

The list, changed:

- **The kit path research/kit.json records:** `documentCommand`'s recorded spelling in `fetchproof/lib/core.mjs` -
  `printsInCommand`, which the caller hands in, else the running kit's spelling (ADR-0084). It leaves the kit's own.
- **The rule (`printsInCommand`), added:** the lock refusals' sh form on Windows, `rm` or `rm -r` of the path with its
  names joined by `/`, in `fetchproof/lib/provenance.mjs` (`removal`), which the scan now sees.
- **The rule and Git Bash's (`gitBashKeeps`), else words and no command:** the README's `artifact.mjs create --<flag>
  <value>` in `fetchproof/lib/artifact.mjs`, which leaves the rule's line; its bare value is held by hand.
- **A file the kit wrote (`writtenByKit`: a capture or the registered prior) `safePathspec` passes, else the names file;
  any other path named, with no command:** handoff's `git status --porcelain`, `git checkout HEAD`, `git log --oneline`
  and `git rm --cached --quiet` in `fetchproof/lib/handoff.mjs`. The restore in `fetchproof/lib/gate.mjs` checks out the
  ledger, such files and a file the commit deletes with nothing on disk there, and puts one the commit deletes whose
  copy stands on disk back in the index alone (`git restore --staged -- <files>`), each where `safePathspec` passes it,
  else through the names file.
- **The kit's own, added:** `npm install -g <the CLI's tested version>` in `fetchproof/lib/doctor.mjs` and
  `fetchproof/lib/transport.mjs`; `FETCHPROOF_GATE_TIMEOUT=<twice the time> git commit` in doctor.mjs; `chmod +x <the
  kit's hook>` in `fetchproof/lib/scaffold.mjs`; the names file's `git --literal-pathspecs restore --staged` in gate.mjs.
  The installer's line in doctor.mjs is `kitCommand`'s now, and the hook's Run line in `fetchproof/githooks/pre-commit`
  names the kit's path in double quotes where it holds white space.
- **Sentences that name a program, added:** auto-collect's "git index:" lines, in `fetchproof/lib/auto-collect.mjs`.

render.test lists 90 occurrences of 74 segments in 24 files, where it listed 66 segments in 22.

Rejected alternatives:

- **`documentCommand` importing `printsInCommand`.** core.mjs is the layer below every other ("No module below this one
  decides anything"), and render.mjs imports corpus.mjs, which imports core.mjs: a cycle. The caller hands the rule in.
- **A recorded path no command can name refused where kit.json is read, or the brief written with no command.**
  kit.json is a file the kit did not write here; the brief and the timeline still need a command to run, and ADR-0084's
  fallback names one that runs on this machine.
- **The prior pinned by its own name (`research/PRIOR.md text eol=lf`) alone.** The template's `research/*.md text
  eol=lf` is the line a scaffolded project carries; either is taken as pinning it.
- **`git checkout HEAD -- <file>` for every file a commit deletes.** It discards the copy on disk of a file deleted from
  the index alone, edits and all, as the review's verifier found; `git restore --staged` keeps it.
- **The scan widened to a value before a bare value** (`${a} ${b}`). Tried, it found 22 segments, 21 of them sentences
  or lists (`${file} ${why}`, `${n} ${word}`); a list of sentences hides the one command among them, which is held by
  hand.
- **`printsInCommand` refusing a leading `/`, or `=/`.** It names absolute POSIX paths in the lock refusals, to `rm`,
  which Git Bash does not rewrite for; Git Bash rewrites a native program's arguments, and of the values the list holds
  only the README's reach one - node - in a form that may begin so.
- **A leading `/` refused alone** (the review's first fix). `a=/b`, `_/x`, `-x/y` and `.:/x` were rewritten too.
- **`MSYS2_ARG_CONV_EXCL=*` or `MSYS_NO_PATHCONV=1` before the README's command.** An assignment before a command is
  sh's alone; cmd.exe and PowerShell read it otherwise, and the command is for every shell.

Consequences:

- BRIEF.md and the timeline name the recorded kit path only where every shell reads it as written; for a clone whose
  kit.json holds `$(...)`, a backtick, `%` or two backslashes together they name the running kit's path, which runs on
  this machine and may not on the next.
- A registered prior that is edited or in another line ending gets the capture's commands; a file a commit deletes that
  no capture is gets a command that ends the block.
- A ledger entry naming a file of the project gets no command and no step to the collector.
- A nested project's BLOCKED output is longer by a line.
- A package whose workflow or ref Git Bash would rewrite - a leading `/`, or `/` after an `=` - gets the README step
  with no command.
- Preflight's verdicts do not move: printing only.

Trigger to revisit, added: Git Bash found rewriting a value `gitBashKeeps` keeps; a value another listed command names
to a native program found that may begin with `/`; a printed command found in a shape the scan does not see.

Tests, offline, each red on 12f2d2c: a kitPath no command can name in the brief and the timeline (brief); the prior's
restore in handoff's remedies (handoff) and the gate's (gate), a deleted file that is no capture restored by what stands
on disk (gate), the line-ending remedy for a file of the project alone (handoff), the BLOCKED line of a nested project
(staged-scope), the README step for a value Git Bash rewrites (artifact CLI), and the scan over each shape (render).
Changed: the list (render), and the words "it is no capture" in the handoff and gate groups.

## Amendment, 2026-11-15 - the audit family's restore names each case's check

The phase-2 review of the locks, round 9 (2026-11-15), F10, and the peer's re-review of 4b2f412, C75-F2 (ADR-0250,
amended 2026-11-15): `IMMUTABLE_AUDIT`'s remedy names the check that finds each case's copy - `git ls-tree HEAD -- <name>`
for a committed audit, beside `git ls-files --error-unmatch <name>` for one only staged - and the committed case's first
step is `git rm --cached --ignore-unmatch <name>`, which ends at 0 over a restore half done. Each embeds a name of the
audit family's alphabet, as the commands beside it do, and render.test's `PRINTED` holds them. The decision is unchanged.

## Amendment, 2026-11-27 - a step for a file of the project reads its name as written, a received kit path runs no program the project ships, every restore names each file and only what HEAD holds, and the Git Bash rule and the scan are checked against a run

The phase-2 review of the CLI output and escaping, round 5 (2026-11-26), findings 1, 2, 3, 4, 5, 8, 9 and 10; findings
6 and 7 amend ADR-0218 the same day, and finding 2 amends ADR-0084. The output area's last round by the owner's cap of
2026-11-26: every finding that holds is fixed. Findings 1, 3, 4, 8, 9 and 10 are regressions of the second 2026-11-15
amendment - finding 1 of its item 4, finding 3 of its item 3, finding 4 of item 7's words, findings 8 and 9 of its
heading's claims, finding 10 of its edit of the map - and findings 2 and 5 are older gaps that amendment's items 1 and 7
left open; finding 5 fired its trigger "Git Bash found rewriting a value `gitBashKeeps` keeps". A bug fix under ADR-0117,
done under the instruction and decisions this record cites: no flag, check, code, exit or file format is added. Words
change - handoff's steps for a file of the project and the altered remedy's committed case, the commit gate's restore,
the package README's step for a value Git Bash rewrites - and a command BRIEF.md and the timeline name; a value a parser
reads from a `--json` changes only where it carries those words.

1. **A step for a file of the project reads its name as written** (finding 1). Item 4's note (`outsideNote`, handoff.mjs)
   gave the steps for a file of the project a ledger entry names as `git rm --cached --quiet -- <file>`, `git checkout
   HEAD -- <file>`, `git log --oneline -- <file>` and `git checkout <that commit> -- <file>`, which read the name as a
   pattern: for `src/a[1].js` they matched `src/a1.js` beside it, and followed with the name typed bare or quoted, in Git
   Bash, cmd.exe and Windows PowerShell 5.1 alike, they took that file out of the index and wrote HEAD's copy over its
   uncommitted work, after which handoff said OK. And the .gitattributes line they asked for, `<file> text eol=lf`,
   pinned `src/a1.js` for `src/a[1].js`, and for `src/my file.js` was the pattern `src/my`. Each step is `git
   --literal-pathspecs ...`; a name `safePathspec` refuses is given to git from the names file, with
   `--pathspec-from-file=handoff-names.txt` in place of `-- <file>`, as `unsafeNote` gives one, since no spelling of it
   is read as written by every shell - Git Bash itself reads a bare `[1]` as a pattern. `git log` takes no names file
   (git 2.55.0 here: "unrecognized argument"), and the note says it only lists. The line is `pinLine`'s: `[ ] * ? \`
   escaped for git's wildmatch, a name holding no `/` anchored with one before it (alone, it names that file in every
   folder), a leading `!` or `#` escaped, and a pattern holding white space, a quote or a character outside printable
   ASCII in C's quotes, `\` and `"` escaped and any other such byte in octal, which `git check-attr` read as the file's
   alone for each of `src/my file.js`, `src/a[1].js`, `café.md`, `README.md`, `#notes/a.md` and `!x/y.js`. Decision 3
   holds: the note prints no command for such a file, its steps are words with `<file>`. The altered remedy's committed
   case for a capture, `git checkout <that commit> -- <file>`, is `git --literal-pathspecs ...` too, and names the names
   file for a name listed as one no command can name - typed, such a name's `[1]` matched a neighbour, which was restored
   from that commit with it.
2. **A kit path a project records is named only where it runs no program the project ships** (finding 2; ADR-0084,
   amended the same day). Item 1 named research/kit.json's `kitPath` wherever every shell reads it as written, so a
   received package's or a clone's `kitPath` chose the program the commands BRIEF.md and the timeline carry run - brief.mjs,
   timeline.mjs, and preflight.mjs where the gate fails:
   `fetchproof`, `./fetchproof`, `tools/kit` and `../kit` are read from the folder the command is run in, the
   project's, and pasted into cmd.exe, PowerShell 5.1 and Git Bash the reviewers' commands ran the project's own
   `fetchproof/bin/brief.mjs` each time; `//host/share/kit` - and `\/host/...` and `/\host/...`, which item 1's
   backslashes read as `//` - is a network share node opens. `recordedInCommand` (core.mjs) names the recorded spelling
   only where it is `$HOME/...`, ADR-0050's travel spelling, or a path absolute on this machine that does not begin with
   `//` - a share's, or a device namespace's (`//./`, `//?/`) - and in neither case one that leads into the project, by
   its spelling or its real path, `..kit` counted inside; any other falls back to the running kit's spelling, ADR-0084's
   fallback. Not "only where its real path is the running kit's", the review's first fix: ADR-0084 decided that the
   project's own spelling wins over the running kit's - its test keeps `D:/Tools/Fetchproof kit` - and a fix reversing
   that is the owner's.
3. **A restore checks out only what HEAD holds** (finding 3). Item 3's restore put every file an entry the commit drops
   names into the ledger's `git checkout HEAD --`, and git refuses such a checkout whole for one name it cannot match:
   for a registered prior HEAD lacks - the ledger committed alone after `registerPrior`, as the gate allows (ADR-0093) -
   the fix `git checkout HEAD -- research/raw/.fetches.jsonl research/PRIOR.md` exited 1 ("pathspec ... did not match
   any file(s) known to git"), restored nothing, and the commit stayed blocked; so for a ledgered file in a subfolder
   gone from disk, and for a capture never committed. For an entry the commit drops, HEAD is asked which of the files
   the checkout would name it holds (`headHolds`, gate.mjs: one literal `git ls-tree -z --name-only HEAD --` per part of
   the list, from where `stagedRawDeletions` runs, as Windows starts no program whose command line passes 32,767
   characters - 700 capture names, 46,789 characters, failed here with ENAMETOOLONG); one it does not is left out of the
   checkout and named: "leave research/PRIOR.md as it is: HEAD does not hold it, so no checkout puts it back (a checkout
   naming it is refused whole, and restores nothing), and the ledger's restore keeps its entry". A staged deletion is of
   a file HEAD holds, so a commit that deletes asks nothing; where git cannot say, the checkout names the files as
   before.
4. **The README's step for a value Git Bash rewrites says where to take it** (finding 4). Item 7's step said to run
   `artifact.mjs create` with each value "quoted as your shell reads it", but Git Bash rewrites `/collect` in double
   quotes, in single quotes, after `=` and after a backslash alike: typed so, the package recorded `"workflow":
   "C:/Program Files/Git/collect"` and validated. The step says that quoting does not stop Git Bash rewriting such a
   value, and to take the step in PowerShell or cmd.exe on Windows, not in Git Bash.
5. **`gitBashKeeps` keeps only shapes a Git Bash run kept** (finding 5). Item 7's rule kept values Git Bash still
   rewrote: past a run of punctuation MSYS skips, `-x` and a `/` - `_-x/collect.yml` reached node as `_-xC:/Program
   Files/Git/collect.yml`, `@-x/y` as `@-xY:/`, `(-w/collect.yml` as `(-wC:/...`, and `_-x/feature` is a branch GitHub
   names - and a `:` before a `.` past a `/`, which made a path list: `refs/heads/x:.` reached node as
   `refs\heads\x;.`, `.github/workflows/a:.yml` and `w/x:.y` likewise. It keeps a value that begins with an ASCII letter
   or digit, or a dot before one, and holds none of `=`, `;`, `,`, `:`, a quote or a backslash; or an `https://` URL
   holding no `:` past its scheme. Over 49,962 values run through Git for Windows 2.55.0's bash 5.3 (MSYS runtime
   3.6.10) for item 7 and by round 5's reviewers, 1,454 of them rewritten, and 24,563 more values this rule keeps, run so
   on 2026-11-27, it kept none Git Bash rewrote, and it keeps no value the rule before it refused. It refuses some Git
   Bash leaves alone - `_wip`, `#12-fix`, `@scope/x`, a URL with a port - which get the step with no command, as a value
   a shell reads otherwise does; `Collect research`, `.github/workflows/collect.yml`, `feature/ABC-123-thing`,
   `user@feature` and `dependabot/npm_and_yarn/lodash-4.17.21` keep their command.
6. **Every restore names each file it puts back** (finding 8). The restore named five files, `rest.slice(0, 5)`, so a
   commit deleting six ledgered captures was blocked again on the sixth after its fix was followed, under the second
   2026-11-15 amendment's heading, "every restore ends its block". It names every file, in as many commands as the names
   need: a line cmd.exe runs holds at most 8,191 characters (Microsoft's limit; here `cmd.exe /d /s /c` ran a command
   line of 8,191 characters and refused one of 8,192, "The command line is too long."), so one command names files in at
   most 8,000 characters of names, and the words say "in N commands, as one line cmd.exe runs would not hold them all".
   The reason still names three and counts the rest.
7. **The scan follows a concatenation in double quotes** (finding 9). Item 5's scan read a double quote after a space as
   one that opens a quoted value in the command, so for a literal in double quotes ending in a space - `say("git add " +
   file)` - it never saw the literal's end, and found nothing, where the amendment and the CHANGELOG said it follows a
   concatenation. It reads the quote that opened the literal holding the match (`literalAt`, render.test), and a double
   quote no backslash escapes ends a literal that opened with one; four rows of the shapes test say so. The kit prints
   no command from such a literal today.
8. **The map and this record say what the remedies restore** (finding 10). The architecture map's handoff row said the
   remedies "print a restore for a capture alone" two sentences before it said they restore the registered prior, and
   this record's Area line said "restore a capture alone": the row and the line name `writtenByKit`.

The list, changed:

- **A file the kit wrote, else the names file; any other path named, with no command:** handoff's steps for a file of
  the project and the altered remedy's committed case name `--pathspec-from-file=handoff-names.txt` in words, the kit's
  own constant. The restore in `fetchproof/lib/gate.mjs` prints `git checkout HEAD -- <part>` and `git restore --staged
  -- <part>`, a command per part of its names, each part as `safePathspec` passes it, and checks out only what HEAD
  holds for an entry the commit drops.

render.test lists each occurrence. (This gave their number, which was one short; the number is dropped, 2026-12-23.)

Rejected alternatives:

- **The recorded kit path named only where its real path is the running kit's.** It reverses ADR-0084's "the project's
  own spelling wins", which the owner decided; the refusal of a relative, network or device spelling, and of one inside
  the project, closes the finding without it.
- **`MSYS_NO_PATHCONV=1` before node, in the README's words** (the review's fix). Run here, it also kept Git Bash from
  rewriting the script's own path, `$HOME/.agents/fetchproof/bin/artifact.mjs`, which Git Bash spells `/c/Users/...`:
  node found no module there.
- **`gitBashKeeps` judging each part past the punctuation MSYS skips, refusing `-` and a letter before a `/` there and
  a `:` after a `/`** (the review's first fix for finding 5). A model of MSYS's rules built from the shapes found, where
  the verifier found more (`;-w/x`, `ci/x:.y`, `.:.@9/9 =`); the rule taken keeps only shapes a run kept.
- **`gitBashKeeps` keeping only `[A-Za-z0-9][A-Za-z0-9._-]*` names joined by single slashes, plus URLs** (the review's
  second fix). It refuses `.github/workflows/collect.yml` and `Collect research`, which decision 7 names in double
  quotes and the README of every real package carries.
- **The ledger's checkout printed alone, apart from the files** (the review's first fix for finding 3). The command
  naming the files would still name the one HEAD lacks, exit 1, and restore nothing.
- **Every file named in one command.** Past 8,191 characters cmd.exe refuses the line, and past 32,767 Windows starts
  no program.
- **The names file always, for every file of the project.** A name `safePathspec` passes is read as written by every
  shell and, under `--literal-pathspecs`, by git; the file is an editor's step more.

Consequences:

- A note for a file of the project names its exact .gitattributes line, and its steps are literal; one whose name holds
  what a shell reads otherwise is longer by the names file's lines.
- BRIEF.md and the timeline name the running kit's spelling for a recorded kit path that is relative, a share's or a
  device's, or inside the project - which runs on this machine and may not on the next - and on POSIX for a recorded
  Windows path, which is relative there.
- The commit gate's restore after a commit deleting many ledgered files is as long as their names, in commands of at
  most 8,000 characters of names each; one for an entry naming a file HEAD lacks says so and checks out the rest.
- The package README prints no command for more values, among them branch names Git Bash would not rewrite.
- Preflight's verdicts do not move: printing only.

Trigger to revisit, added: Git Bash found rewriting a value the new `gitBashKeeps` keeps; a shell found reading a
pattern `pinLine` writes as another file's; a git whose `ls-tree` reads a pattern; the owner deciding whether a recorded
kit path must be the running kit's.

Tests, offline, each red on f0e2fce: the steps for a file of the project whose name holds a glob character, followed as
printed, and the .gitattributes line for six names, read by `git check-attr` (handoff); a recorded `kitPath` that is
relative, a share's, a device's or inside the project, beside one that is named (brief); a commit dropping the entry of
a file HEAD lacks, for the prior, a gone file and a capture, six ledgered captures deleted, and a restore of 150 names
in parts (gate); the README for values Git Bash rewrites past punctuation and before `:.`, and the step's words for
`/collect` and `a=/b` (artifact CLI); the scan over four double-quoted lines (render). Changed: the list (render), the
MoonAliza test's absolute kit path and the round-4 kit path test's kept list, per platform (brief).
