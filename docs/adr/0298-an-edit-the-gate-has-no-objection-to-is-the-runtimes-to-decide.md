# ADR-0298 — An edit the gate has no objection to is the runtime's to decide, and the gate approves one only where the machine's config says so

- **Date:** 2026-12-24
- **Status:** accepted; amended 2026-12-25 and 2026-12-27, below
- **Area:** `hooks/edit-gate.mjs` (`noObjection`, `approves`), `lib/machine.mjs` (`editGate.approve`, `editApproval`,
  `approvalCovers`), `bin/install-hooks.mjs` (`--approve`), `lib/doctor.mjs` (`gate-edit-approve`),
  `test/harness.mjs` (`editGateAnswer`)
- **Amends:** ADR-0222 (decisions 2 and 3). Where that or another record says that the edit gate allows an edit, it has no
  objection to it; which edits those are does not change
- **Prompted by:** the review from six points of view, 2026-12-24, F-1
- **Decided by the owner:** 2026-12-24, on "the edit gate will only ask or block, never approve": "I want it to be more
  automatic"; of the options given, "Automatic, as a setting" (`fetchproof-audit-rest-owner-decisions.md`, "the edit
  gate's answers (F-1)"). Decision 3, how far an approval reaches, is not the owner's: the lead of these fixes set it

The freeze (ADR-0117) is lifted by that decision for one configuration key, `editGate.approve`, one flag,
`install-hooks.mjs --approve`, and the line of doctor that says it is on, beside the owner's instruction of 2026-11-06 to
do every fix the audits and the reviews found (`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the
decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item).

## Context

The edit gate answered `permissionDecision: "allow"` wherever it had no objection: in no project, for phase-1 work, on a
passing gate, where it was off, and on a fail-open machine where it could not judge. In Claude Code an `allow` skips the
permission prompt (the hooks reference as captured in `docs/decisions/2026-11-09-edit-hook-on-failure`, :2437), and the hook
runs for every Edit, Write, MultiEdit and NotebookEdit on the machine. So with the kit installed Claude Code asked about no
edit the gate let pass, in any folder: not of `~/.claude/settings.json`, which registers the hook, not of the kit's own
config, which can turn the gate off, not of a git hook. Nothing said so.

The same page: "Exit code 0 with no output means the hook has no decision to report, so the tool call continues through the
normal permission flow" (:460). It is a success (:1104), so ADR-0245's `onFailure: "block"` does not meet it. The live page,
`https://code.claude.com/docs/en/hooks`, said the same on 2026-12-24. No live run was made.

## Decision

1. **No objection is no output.** The gate prints nothing on stdout and exits 0, and the operator's own permission mode,
   rules and prompt decide. What it said on stderr it still says. An ask and a deny are the same bytes as before.
2. **With `editGate.approve: true` in the machine config it answers `allow` there,** but only where it judged every file the
   call names: not where it could not judge, is off, or no file is named. The default is false, any value but `true` is
   false, and one of another type is named as every ill-typed key is.
3. **An approval covers a project's files alone:** the write lands, every link followed, below the folder the session works in
   (the payload's `cwd`) or in the work tree of a git repository. Where that folder is the user's home, by the environment or
   by the account, one above it, or the root of a drive or filesystem, it counts as neither: a session can start in a home,
   and a home can be a dotfiles repository. Of any other file the gate says nothing.
4. **Nor does it cover a file that decides permissions or the gates,** as the path is spelled or where the write lands, in
   any letter case. For one of those the gate prints nothing. They are:
   - by name, in any folder, Claude Code's own protected paths (`https://code.claude.com/docs/en/permission-modes`,
     "Protected paths", read 2026-12-24): `.claude`, `.git`, `.mcp.json`, and the settings of git, shells, package managers,
     build tools and editors that can run something. Claude Code asks before a write to one even where it accepts edits,
     and by the reference a hook's `allow` skips that question. As on that page, a worktree below `.claude/worktrees` is a
     project. Beside them stand an organisation's managed settings and `research/GATE_OFF`;
   - by place, what those names do not reach: the user's and this project's `.claude` under another name
     (`CLAUDE_CONFIG_DIR`, a link) and the file a settings file is a link to; the kit that runs and the one deployed, their
     config with its snapshot, the install record, the settings file the hook is registered in and the skill roots; and, by
     git's own answer for the file's repository and the session's, the hooks folder, every config file, and the folders
     those name for hooks, for a new repository's hooks and for more config;
   - what cannot be told: a link that names nothing, a folder this user may not search, a file with a second name, a
     repository git will not name, and on Windows a path on no drive letter, or one with a colon in a name or a dot or a
     space at its end.
5. **The key counts in the config beside the kit whose hook runs, and in no other.** `FETCHPROOF_CONFIG`,
   `FETCHPROOF_HOME` and `HOME` can name another, and a project's settings can set all three, so no file of a project turns
   it on. Where another is named, doctor and `install-hooks` say that the key approves nothing.
6. **`install-hooks.mjs --approve on` or `off` sets it,** in every run that names it, as the role and the posture are set, and
   doctor says when it is on. It moves no other key: an `editGate` that is no object holds the gate at `hard-block`
   (ADR-0180), and that mode is written down.

## Consequences

- An operator who updates may be asked again about edits the gate had approved unasked. The CHANGELOG says so and names the
  key.
- With the key on, the operator's own ask and deny rules still hold, by the reference. An edit in another repository is
  approved as one in the session's folder is, where Claude Code's mode that accepts edits would ask; and in auto mode its
  classifier does not see an edit that is approved.
- What is below a folder that counts is covered whatever reads it: a shell's startup file in a repository at `~/.config`, or
  in a session started in the folder that holds it, is approved. An agent that may run `git init` can make such a folder
  itself.
- With the key on, some healthy edits are still Claude Code's to ask about: a loose file in another folder, a file of a home
  that is a repository, a project on a network share on Windows, one whose repository git refuses to read, a file with a
  second name, and all of them where `FETCHPROOF_CONFIG` names a config that is not the one beside the kit.
- A hook is not told of a folder given to `--plugin-dir`, a plugin used in place, or a file given to `--settings`,
  `--mcp-config` or `--agents`. Under a name of its own, such a file is approved.
- With the key on, an edit costs up to four more questions to git: about 0.15 s on the operator's PC, 0.03 s in its Ubuntu.
  With it off, none.

Pinned in `test/hook.test.mjs`, `test/machine.test.mjs`, `test/doctor.test.mjs` and `test/cli.test.mjs`.

## Rejected alternatives

- **Keep `allow` for every edit.** It is the finding: a kit that says it asks and blocks had turned the operator's own prompt
  off.
- **Never approve.** The owner wants fewer questions, and says so by the key.
- **`defer`.** It ends the turn for another program to resume, and needs a non-interactive run (:2437).
- **A key in the project,** or the config a relative `FETCHPROOF_CONFIG` names. A repository cloned from anyone would then
  turn the prompt off.
- **The names alone, or the places alone.** The names miss a `.claude` called otherwise and a hooks folder git is pointed at;
  the places miss every other project's `.claude` and `.git`.
- **Approve wherever the gate judged the file.** It judges every file on the machine, and `~/.ssh/authorized_keys`, a
  PowerShell profile and a startup folder are on no list of protected paths.
- **Approve only below the folder the session works in.** The owner starts sessions in one folder and edits repositories
  elsewhere on the disk, and would still be asked about most of those edits.

## Trigger to revisit

- An edit approved in another repository, or in a folder of the home, that did harm; or an operator asked too often about
  files in no project.
- The hooks reference changes what no output or an `allow` does, or the list of protected paths changes. The kit holds a copy
  of the list, which nothing compares with the page.
- An operator whose config is not beside the kit wants the key.

## Amendment, 2026-12-25 - an approval needs the file's own project to have been judged, and a Windows profile is a home under WSL

The phase-2 review of the gates, the config and the install, round 6 (2026-12-25), findings 5, 28 and 37.

1. **Decision 2: a file is judged where a write to it lands.** The project that judged it is asked for again, by that place, and the gate
   approves only where it is the same one. It had approved four files whose project was never asked: one in a project `new-project` made,
   before `git init`, from a session in its `src/`; one a link leads to in another repository, as `npm link` makes; one of the code by a
   link in `research/`; and one in a repository git took too long to name the first time. No ask and no deny changes. Where
   `research/` is itself a link, its files are asked about again, as without the key. A file in a project costs one question to git
   more: up to five with the key on, where the Consequences say four.
2. **Decision 3: under WSL a mounted Windows drive, its `Users` folder and each profile in that are homes too.** `wsl` typed at a Windows
   prompt starts in the Windows profile, which is no home of the Linux account, so an approval covered its `.ssh` and its Startup folder,
   and from `/mnt/c` the whole drive. Such a mount is known by the machine's mount table: its source begins with a drive letter, or its
   options hold `aname=drvfs`. A folder or a repository below them counts as before. The root of any other mounted filesystem, a disk at
   `/data` or a container's volume, is a folder like another, and "the root of a drive or filesystem" in decision 3 is `/` or a
   drive's.
3. **Decision 4: `research/kit.json` is protected by name,** beside `research/GATE_OFF`. It says which code the map rule guards, and an
   edit of it was approved as phase-1 work.

## Amendment, 2026-12-27 - a session at another name of its project's folder is in that project, and what an install used is protected

The phase-2 review of the pages, the skills and the tests (2026-12-27), findings 1 and 4.

1. **Decision 2: a file named by the real name of its folder is in the project of a session that reached the folder by another.** A link, a
   `subst` drive and a short name, `C:\Users\RUNNER~1`, are such names. Of a project in no git repository the gate found none for that
   file. With the key on it approved nothing there. Without the key it had nothing to say of code that it asks about, or refuses, under
   the session's own name for the same folder: that answer is new. In a repository git names the folder, and nothing changes.
2. **Decision 4: the settings files and skill roots an install used are protected, by its record** (ADR-0063, amended that day), beside
   those that the hook's own environment names. Claude Code can start a hook without `CLAUDE_CONFIG_DIR`, and the gate approved a hook
   script, a skill and an agent in the folder that variable names. The folder of a `settings.json` in the record counts as a `.claude` one.
   Both the record that the environment names and the default one are read, as a project's settings can set the environment. Where one is
   there and cannot be read, nothing is approved, and `doctor` and `install-hooks` say so: what an install used is not known.
