# ADR-0084 — A project records how it spells the kit, and later files reuse it

- **Date:** 2026-09-28 (amended 2026-11-27, below)
- **Status:** accepted
- **Area:** `template/research/kit.json` (`kitPath`), `lib/core.mjs` (`projectKitPath`, `documentCommand`; by the
  amendment, `recordedInCommand`), `lib/brief.mjs`, `lib/timeline.mjs`

## Context

`new-project --kit` sets how a project's files spell the kit. A project that travels passes
`'$HOME/.agents/fetchproof'`, and every scaffolded file used that spelling (ADR-0050).
Files written *later* ignored the choice. `brief.mjs` and `timeline.mjs` spell their
commands with `documentCommand` (ADR-0051), which looks at the *running* kit: `$HOME` when
it is the standard install, its real path otherwise.

On 2026-09-28 the kit ran from a repository checkout to research MoonAliza's open gaps. The
project was scaffolded with the `$HOME` spelling, but the drafted `BRIEF.md` said
`node /home/user/Fetchproof/fetchproof/bin/brief.mjs`. That path exists only in that
container, and the brief is the one file phase 2 must read. It was corrected by hand
before the commit.

## Decision

- **Recording:** the scaffold writes the spelling into `research/kit.json` as `kitPath`,
  from the same `{{KIT}}` token as every other scaffolded file.
- **Reuse:** `documentCommand` takes the project root and prefers that recorded spelling,
  written as the templates write it: `node "<kitPath>/bin/<script>"`.
- **Fallback:** a project without `kitPath`, or with a value that cannot be quoted safely
  (a newline or a double quote), falls back to the running kit, exactly as before. That
  covers every project scaffolded before this ADR.

## Rejected alternatives

- **Read the spelling back out of the scaffolded `AGENTS.md` or `DISCOVERY.md`.** That
  makes a sentence of prose load-bearing (the same objection as ADR-0014), and an operator
  editing their own AGENTS.md would silently change what the brief prints.
- **Always write `$HOME/.agents/fetchproof` into project files.** On a machine where the
  kit lives elsewhere and the project never travels, the brief would name a path that does
  not exist there. The operator's `--kit` choice is the only thing that knows which case
  applies.
- **Leave it, and document "edit the brief's command by hand".** The brief is the handoff.
  A command that fails on the builder's machine is the defect, and this one was found in
  real use.

## Amendment, 2026-11-27 - the recorded spelling is named only where it runs no program the project ships

The phase-2 review of the CLI output and escaping, round 5 (2026-11-26), finding 2 (ADR-0273, amended the same day,
item 2). research/kit.json is a file a clone, a pull request's branch or a received package carries, and the spelling
it records is the program the brief's and the timeline's commands run. ADR-0273's amendment of 2026-11-15 named it
wherever every shell reads it as written, so a relative `kitPath` - `fetchproof`, `./kit`, `tools/kit`, `../kit` - was
read from the project folder, where the command is run, and the command ran the script the project ships beside it;
and `//host/share/kit` named a network share. A bug fix under ADR-0117, done under the owner's instruction of 2026-11-06
and decisions of 2026-11-08 (D4): no flag, check, code, exit or file format is added.

- **Reuse, narrowed:** the recorded spelling wins where it is `$HOME/...` (ADR-0050's travel spelling) or a path
  absolute on the machine that drafts the file and not beginning with `//` once backslashes read as `/` (a network
  share's, `\\host`, `\/host` and `/\host` among them, or a device namespace's, `//./` and `//?/`), and where it leads
  neither into the project by its spelling nor by its real path. `D:/Tools/Fetchproof kit` and
  `$HOME/.agents/fetchproof` still win.
- **Fallback, widened:** any other spelling falls back to the running kit's, as a newline or a double quote always did.
  On POSIX a Windows spelling such as `C:/Tools/kit` is relative, and falls back there.

Rejected: naming the recorded spelling only where its real path is the running kit's, the review's first fix - it
reverses this record's decision that the project's own spelling wins, which is the owner's to change. Consequence: a
project whose kit.json records a relative spelling gets the running kit's path in BRIEF.md and TIMELINE.md, which
runs on the drafting machine and may not on the next. Preflight's verdicts do not move. Test, red on f0e2fce: a
recorded `kitPath` that is relative, a share's, a device's or inside the project, beside one that is named (brief).
