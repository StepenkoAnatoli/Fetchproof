# ADR-0182 - The gates judge a path by the project it belongs to in its repository

- **Date:** 2026-10-17 (revised 2026-10-18, after review; amended 2026-12-25, below)
- **Status:** accepted; superseded in part by ADR-0214 (its amendment of 2026-11-10: a staged list git cannot give at an ungated top level is decided by the posture, exit 2; and so is what the cwd allows of a file tool's call that names no file, item 4 there, or, by the amendment of 2026-11-13, of a call that names neither tool nor file)
- **Area:** `bin/gate.mjs`, `lib/gate.mjs`, `hooks/edit-gate.mjs`, `lib/doctor.mjs`
- **Supersedes:** ADR-0053's rejection of "take the root from the target file's location"
- **Defect:** #309

## Context

git runs `pre-commit` with the repository's top level as its cwd, and `bin/gate.mjs` took that
cwd as the project. A project scaffolded below the top level - a monorepo's `packages/a`, or the
README's own `docs/research/...` example - was never judged: the top level carried no marker, so
the gate answered `not-gated` before it read a staged path, and code committed while that
project's preflight failed. `doctor`, run inside the project, said `gate-commit pass`.

The edit gate judged by the agent's cwd (ADR-0053): the cwd if gated, else its repository's top
level. From the top level a `Write` to `packages/a/src/app.js` was "not a gated project"; from
inside `packages/a` it asked. From inside a failing project, a `Write` to `~/.bashrc` asked "the
build is not ready" too. Whether the build was guarded depended on where the agent stood.

Both hooks run machine-wide, in every repository on the machine, most of which never heard of
the kit. The first version of this decision took any one of the four gate markers as a project
below the top level; review found that a data folder's `research/raw/survey.csv`, an
experiment's `research/plan.json` or a vendored copy of the kit's own `template/` then blocked
unrelated commits, and the gate wrote `research/raw/.diagnostics.jsonl` into them.

## Decision

- **What a project is below the top level.** A folder holding `research/DISCOVERY.md` and a
  second signal the kit's `template/` lacks (`isProjectBelowTop`): `research/raw/`, or a contract
  `new-project` rendered - the kit's heading with the template's `{{TOPIC}}` token filled in
  (`isKitContract`). The rendered contract is the signal that travels: a repository that ignores
  `raw/` folders never carries `research/raw/` to a clone, and with raw/ as the only second
  signal the project escaped both gates on a builder's machine. For the commit gate the contract
  must be tracked in the index (`trackedContracts`, one `git ls-files` per commit, with
  `GIT_LITERAL_PATHSPECS`/`GIT_NOGLOB_PATHSPECS` removed so its glob is a glob) or named by the
  staged list, so a deletion staged in the same commit still counts; its text is read from the
  index (HEAD's for a deletion) only when no `research/raw/` is on disk or staged. The top level
  keeps the four markers (ADR-0002) unchanged.
- **Commit gate.** When the cwd is gated, nothing changes. When it is not, each staged path is
  assigned to its nearest project below the cwd (`stagedProjects`), and each such project is
  judged by `evaluate` with its own staged paths, relative to it, and with `top` set to the cwd:
  git runs there, so the index is read there. Any project that blocks blocks the commit, and the
  message names it ("BLOCKED in packages/a"), with the fix run from the project and the
  project's own `research/GATE_OFF` as the override. No staged path under a project is
  `not-gated`, as before. If git cannot list the staged paths at an ungated top level, the commit
  is not judged, as before, and the gate says so. The gate writes its diagnostics only into a
  `research/raw/` that already exists.
- **Edit gate.** A named file is judged by its repository's top level when that is gated - the
  commit gate then asks the top level's verdict alone - and otherwise by its nearest project
  below the top. Outside a repository the cwd's project is the bound. The `research/raw/` and
  `GATE_OFF` refusals hold for every project above the file within the bound, not only the one
  that judges: a decoy `research/research/` must not move them. A file under no project is not
  gated. A call that names no file is judged by the cwd, as ADR-0053 decided.
- **doctor.** From a project below its repository's top level, `gate-commit` says where git runs
  the gate: a pass saying it judges this project's staged paths; a warn when the folder is not a
  project by the rule above; a warn when its contract is not tracked or staged, naming
  `git add research/DISCOVERY.md`; a warn when the top level is itself gated, because then that
  root's verdict is the only one asked.

This is not the search ADR-0017 forbids. The directories asked about are the staged path's or
the edited file's own ancestors, and the repository bounds them.

## Rejected alternatives

- **Keep judging by the cwd** (ADR-0053's choice for the edit gate). The verdict then depends on
  where the agent `cd`s, and the commit gate never judges a project below the top level at all,
  which breaks AGENTS.md Rule 1's promise for every monorepo.
- **Any one of the four markers below the top level** (this ADR's first version). It judged data
  folders and vendored templates in repositories without the kit, machine-wide.
- **`research/DISCOVERY.md` or `research/kit.json` alone.** The kit's `template/` carries both, so
  every repository vendoring the kit would be judged on it.
- **`research/raw/` on disk as the only second signal** (this ADR's second version). It does not
  travel where a repository ignores `raw/`; nor would tracked `plan.json` or `EVIDENCE.md`, which
  the template carries too.
- **Disk markers only, for the commit gate.** Each folder of every staged path then costs a
  stat: 30,000 staged paths in 9,060 folders took 25 s on a loaded host, near the hook's 120 s
  watchdog, in a repository with no project. One `git ls-files` replaces them. The cost is that
  a project whose `research/DISCOVERY.md` was never committed or staged is not judged until it
  is - the corpus must be tracked to travel anyway.
- **Walk up from the file without a bound.** It could reach a gated folder above the file's
  repository - another project the commit gate would never consult.
- **Judge nested projects even when the top level is gated.** Every commit in a gated root that
  holds nested projects - this repository and its `docs/decisions/*` - would change verdict.
  Deferred; doctor's warning makes that case visible instead, and the edit gate follows the
  commit gate.
- **Only make doctor warn** (the issue's fallback). It shows the gap and leaves it open.

## Consequences

- At an ungated top level, every commit now pays one `git diff --cached` and one `git ls-files`;
  folders are then string lookups. A gated top level pays nothing new.
- An edit naming a file with a gated ancestor spawns `git rev-parse` once to find the file's
  repository; an edit naming a file with none spawns nothing.
- `bin/gate.mjs --json` carries `project` when the verdict is about a project below the cwd.

## Trigger that would reopen this

A gated root holding a nested project with code of its own - the deferred alternative above -
or the runtime's payload carrying a project root distinct from the cwd.

## Amendment, 2026-12-25 - below a gated top level the evidence is judged too, and a write is judged by where it lands

Fable's review (2026-12-24), F-14, F-81 and F-82. The first is what the owner had decided on 2026-11-08 (D5 b): "close the
nested-project integrity hole". The freeze (ADR-0117) is lifted for all three by the owner's decision of 2026-12-24 that
everything the review found is fixed. Both are in `fetchproof-audit-rest-owner-decisions.md`.

1. **The commit gate, at a gated top level.** The deferred alternative above left an altered capture of `docs/decisions/x`
   committable under "the gate passes". Each project below the top level that a staged path belongs to is now asked, before the
   top level and from the same index, whether its evidence is whole: ADR-0093's rules, and what ADR-0184 says of evidence a commit
   removes. The first that fails blocks the commit and is named. Nothing else of such a project is asked, a pass says nothing of
   it, and one that no staged path belongs to is not asked. The commit's verdict is the top level's.
   - Its own `research/GATE_OFF` turns this off for it, and is named and recorded. The top level's turns the gate off for the whole
     repository, as before.
   - An error met while the gate looks for these projects is a block: the top level is a gated project found (ADR-0214). A folder
     below whose `research/` cannot be looked at is the posture's, as under an ungated top level (ADR-0235).
   - A capture whose staged text is the one fetched, and which only this checkout's `core.autocrlf` writes with CRLF line ends, is
     whole. A project without the template's `.gitattributes` has such captures. Under an ungated top level it is blocked as before
     (ADR-0184).
2. **The edit gate, by where a write lands.** Its refusals for `research/raw/` and `research/GATE_OFF` compared the path as it was
   spelled. A link in the project, which a clone can carry, or a name that Windows reads as another - `GATE_OFF.`,
   `GATE_OFF::$DATA` - led past them. They hold now for the path and for the place a write to it reaches (`landsAt`, ADR-0298), and
   for every project above either.
3. **A project in no repository guards the two** from a session in any folder. `new-project` makes a project without git, and from
   beside it a capture typed into its `research/raw/` was no project's. Nothing else changes for it: its code is judged for a session
   in it or above it, and the folders asked about are those above the file, so no project is searched for (ADR-0017).

Consequences:

- A commit that touches a project whose evidence is altered in HEAD already is refused, whatever it changes there, until the
  evidence is put right or the project's `GATE_OFF` is there.
- Each project below the top level that a commit touches costs one more reading of its corpus, about half a second on the
  operator's Windows PC: 0.6 s for the largest here (62 files), and 25 to 28 s in place of 3 to 4 for a commit that touches all
  44. The reading makes no similarity sketch: two thirds of its time went to them, and they serve the corroboration check alone.
- Where `research/raw` is a link to another folder of the project, that folder is guarded by its own name too. One outside the
  project is not: finding it would take a search. Nor is a second name of a file (a hard link).

Rejected: **judge such a project whole**, the alternative deferred above. Its unfinished research would refuse commits that the top
level allows. **Judge every project of the repository.** This one has 44, and a commit that touches none of them would pay for all.

## Amendment, 2026-12-25 - the edit gate's two refusals hold in any letter case

The phase-2 review of the gates, the config and the install, round 6 (2026-12-25), finding 30. The refusals for
`research/raw/` and `research/GATE_OFF` compared names without letter case on Windows and macOS alone. On a Windows drive under WSL
`research/gate_off` is `research/GATE_OFF` too, and a Write of it turned both gates off. They compare without letter case everywhere now.
On a disk that tells `research/RAW/` from `research/raw/`, the first is refused as well: a file there is no capture, and its name says it is.
