# ADR-0063 — Uninstall restores core.hooksPath only while it is still the kit's

- **Date:** 2026-09-27
- **Status:** accepted; amended 2026-12-25 (the installer takes out the kit's own edit hook alone, and `install-hooks` refuses two
  flags of which one would not be done), and again that day (a registration is known by the program it runs, and stands where Claude
  Code reads its settings), and 2026-12-27 (the install record names each folder an install used, and the uninstall names each gate it
  leaves); which recorded folder it restores is ADR-0112's rule, amended 2026-12-25
- **Area:** `lib/installer.mjs` (`removeCommitGate`, `installEditGate`, `removeEditGate`), `bin/install-hooks.mjs`

## Context

`install-hooks` records the global `core.hooksPath` it replaces, and `--uninstall` puts
that value back. On 2026-09-27 a machine had `core.hooksPath=/opt/myhooks`. The install
refused the commit gate, because the kit was not deployed, and never touched the setting.
`--uninstall` then "restored" it to unset, deleting a setting the kit had never changed.
The same would happen to a value the operator set after installing.

## Decision

`removeCommitGate` restores the recorded value only when the current global
`core.hooksPath` is exactly the folder the kit set. Otherwise it leaves the setting as it
is and says so: "left as /opt/myhooks - the kit did not set it, or it was changed since".
Either way the install state forgets both values, so a later install records a fresh
"previous" value.

## Rejected alternatives

- **Always restore the recorded value.** That is the old behaviour, and it overwrites
  whatever the operator has now.
- **Refuse to uninstall when the value differs.** The edit-gate half of the uninstall is
  still wanted, and nothing about the commit gate needs undoing in that case.

## Trigger that would reopen this

The kit installing a per-repository hooks path, where "the kit's own" would need a
different test.

## Amendment, 2026-12-25 - the installer takes out the kit's own edit hook alone, and refuses flags of which one would not be done

Fable's review (2026-12-24), F-84 and F-90. The freeze (ADR-0117) is lifted for the refusal of item 3 by the owner's decision of
2026-12-24 that everything the review found is fixed (`fetchproof-audit-rest-owner-decisions.md`).

What this record says of `core.hooksPath` did not hold for the edit gate. By ADR-0012 every hook named `hooks/edit-gate.mjs`, or
by a retired name, was the kit's. An operator's own hook of that name, in `~/.claude/hooks`, was taken out by each install and each
uninstall with nothing said, and so was an entry that lists no hook.

1. **A registration is the kit's** where the hook it runs is at the deployed kit's path, whatever version stands there, or in a
   folder named `fetchproof`, in any letter case, or says in its first lines that it is the kit's edit hook, as every version of
   it has. An install replaces those and an uninstall removes them, and each one at another path or by a retired name is named.
2. **Any other is left**, and a line names it and the settings file it stands in. `settingsState` counts it as no registration of
   this gate.
3. **`install-hooks.mjs` refuses two flags of which one would not be done**, with exit 2, as it refuses an unknown flag:
   `--git-only` beside `--edit-only` or `--mode`, `--fail-open` beside `--fail-closed`, and `--uninstall` beside `--git-only`,
   `--edit-only` or `--mode`. One of each pair was dropped without a word, and `--uninstall --git-only` removed both gates.

Rejected: **the file's own words alone.** A registration whose file is gone would never be taken out. **The folder's name alone.** A
checkout can have any name.

## Amendment, 2026-12-25 - a registration is known by the program it runs, and stands where Claude Code reads its settings

The phase-2 review of the gates, the config and the install, round 6 (2026-12-25), findings 10, 16, 31, 32 and 39.
The freeze (ADR-0117) is lifted for doctor's new findings and for item 3 by the owner's decision of
2026-12-24 that everything the review found is fixed (`fetchproof-audit-rest-owner-decisions.md`).

1. **A registration is the kit's by the program its command runs,** and not by a path the command names. A guard of the operator's own,
   `node guard.mjs --protect <the gate's hook>`, was replaced by an install, taken out by an uninstall and passed by doctor. The hook
   counts where an interpreter, its options, or nothing stands before it. Any other command that names it is left, and a line names the
   program.
2. **The kit's homes are the deployed one and those the install record names,** and a folder named `research-kit`, what the kit was called
   before ADR-0186, counts as one named `fetchproof` does. A kit whose folder was moved had left its registration beside the new one,
   which on a fail-closed machine blocked every edit while doctor said pass. One whose file is gone and that no record knows is left,
   as it may be somebody's own, and doctor fails it by its path. On Windows it asks for the file with `.exe` too, and does not judge a path
   that begins with one slash: Claude Code runs a hook with Git Bash where that is installed (the capture item 4 names), and there
   `/c/Users/...` names a file, while `/protect` may be an option. Doctor had said of a guard that ran that it is not there, and to take it out (the last review before the push, 2026-12-27, finding 7).
3. **Where `CLAUDE_CONFIG_DIR` is a full path, the settings file and the personal skill root are looked for there by default.** Claude Code
   stores "all settings, session history, and plugins" under it in place of `~/.claude` (`https://code.claude.com/docs/en/env-vars`,
   read 2026-12-25), so a gate registered in `~/.claude/settings.json` was registered where nothing read it, and doctor passed it. The page
   does not name skills. That they move too is read from its first words, "Override the configuration directory", and was not run. A
   setting of the kit's own comes first, as before. What an older install left in `~/.claude` is named by doctor and stays: a Claude Code
   started without the variable reads it.
4. **`"disableAllHooks": true` in that settings file turns every hook in it off,** by the hooks reference as captured in
   `docs/decisions/2026-11-09-edit-hook-on-failure`. Doctor warns there in place of a pass, and an install says so in a line of its own.
5. **`editGate.approve` approves nothing where no edit gate of this kit is registered,** and doctor and `install-hooks` say that.

Rejected: **take out every registration whose file is gone.** A drive may be away, and the hook may be the operator's. **Remove what stands
in `~/.claude` when the variable is set.** Two accounts of Claude Code on one machine are what the variable is for.

## Amendment, 2026-12-27 - the install record names each folder an install used, and the uninstall names each gate it leaves

The phase-2 review of the pages, the skills and the tests (2026-12-27), findings 4, 9 and 16. The freeze (ADR-0117) is lifted for the
record's new field and for doctor's warning by the owner's decision of 2026-12-24 that everything the review found is fixed
(`fetchproof-audit-rest-owner-decisions.md`).

1. **The install record has one field more, `installedInto`:** each settings file and each skill root that an install on this machine used.
   Entries are added and never taken out. A record without the field, which is every one of an older kit, reads as before. An install of
   the edit gate writes the record now too, so it refuses one that cannot be read or does not parse, in the words the other installs have,
   with nothing written. Those words offer to move the record aside, and name these folders among what that forgets, with the two commands
   that record them again: an approval covered the other folder's settings and hooks until then, and nothing said so (the last review before the push, 2026-12-27, finding 2).
2. **`--uninstall` names each settings file it leaves the kit's edit gate in:** of those the record names, and of `~/.claude/settings.json`,
   each with the environment in which the same command takes it out. By item 3 above it reads one file, the one `CLAUDE_CONFIG_DIR` leads
   to. The registration in another stayed with nothing said, and README has the operator delete the hook it names, which on a fail-closed
   machine blocked every edit of that account. It still takes nothing out of another folder, for the reason above.
3. **Where the settings file's own `env` sets `CLAUDE_CONFIG_DIR` to another folder, doctor warns in place of a pass, and `install-hooks`
   says so,** both with the folder to install for. Claude Code 2.1.331 takes hooks and skills from that folder alone: an edit went
   through that the same gate, installed there, refused (run 2026-12-26). The kit does not follow the file by itself. It would then write
   into a folder that neither the command's environment nor the machine config names.

Rejected: **an uninstall of every folder the record names.** The other account may want its gate.
