# ADR-0235 — A research/ the kit cannot look at is named, not read as no project: below the top level, in doctor, and in the commands that need a project

- **Date:** 2026-11-09 (amended 2026-12-25, twice, below)
- **Status:** accepted
- **Area:** `fetchproof/lib/gate.mjs` (`isProjectBelowTop`, `projectBelowTopState`,
  `stagedProjects`, `isGatedOrRefuse`), `fetchproof/bin/gate.mjs` (`projectsToJudge`, and what
  follows the verdicts), `fetchproof/hooks/edit-gate.mjs` (`projectsOf`, `cannotTell`, the allows
  after them), `fetchproof/lib/doctor.mjs` (`runDoctor`'s project-gated, overrides and handoff
  findings; `gateHealth`'s gate-commit finding), and the seven commands that ask whether their
  folder is a research project: `bin/preflight.mjs`, `bin/audit.mjs`, `bin/brief.mjs`,
  `bin/export-warc.mjs`, `bin/measure.mjs`, `bin/prior.mjs`, `bin/timeline.mjs`; README.md's
  "Reading a verdict" and fetchproof/README.md's paragraph on preflight's ungated scope
- **Prompted by:** two findings of fixing FP-033 (A-9) of the independent audit 2026-11-04, which
  ADR-0214's Consequences name as not changed there - `isProjectBelowTop` read a research/ it could
  not look at as absent, and doctor said "no gate marker here" of one - and a finding of
  documenting FP-014 (C-4, B-8) of the same audit: preflight and six other commands read a gate
  marker they cannot look at as none
- **Extends:** ADR-0214, decisions 3 and 4, below the top level and to the commands; its decision
  3's last sentence and two of its Consequences no longer hold (an amendment there says so).
  Keeps the owner's decision of 2026-11-08, D3 a (`fetchproof-audit-rest-owner-decisions.md`): an
  error met before a gated project is found goes to the posture.
- **Freeze (ADR-0117):** no new command, flag, configuration key or format. The exit codes of
  existing outcomes change - preflight, `brief --state` and `audit --list` exit 2 where they exited
  0 for a folder whose gate markers they cannot look at, and doctor is not READY there - and an
  allow from either gate below the top level becomes the posture's when a folder there cannot be
  looked at. Lifted for these items by the owner's instruction of 2026-11-06 to do every fix the
  audits found (`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the decisions
  of 2026-11-08 (D3 a; D4: keep the freeze, record each lift).

## Context

ADR-0214 made a gate marker the filesystem will not show unknown, not absent, at the top level:
`presence` keeps ENOENT and ENOTDIR as absent and any other error as unknown, `isGated` answers
true, false or null, the commit gate hands an unknown top level to the posture, the edit gate the
folder that would judge a call, and `evaluate` blocks a project a caller found another way. Three
readers were left as they were:

- **Below the top level.** A project there is a folder holding research/DISCOVERY.md and
  research/raw/ or a contract new-project rendered (ADR-0182), asked by `isProjectBelowTop`, which
  read through `exists`, `isDirectory` and `readText`, and each swallows every error. A research/
  there that this user may not search was no project: the edit gate answered "not a gated project"
  for a file in it, on a fail-closed machine too. The commit gate finds such a project by the
  contracts git lists, reads a rendered one from the index, and so found it and blocked (ADR-0214,
  decision 4); it read it as no project when git could not list the contracts, and when the
  contract git lists is not one new-project rendered and research/raw/ cannot be looked at.
- **doctor** said "no gate marker here - this project is not gated", READY, of such a folder, with
  "none recorded" for its overrides and "does not exist yet" for its ledger. It is the command the
  commit hook's fail-open line names.
- **The commands that need a research project.** preflight said "not gated - this project holds
  none of the four gate markers" and exited 0, in both output modes; `brief --state` said
  "template (not a research project - no gate)" and `audit --list` "no audits yet", both exit 0;
  audit, brief, export-warc, measure, prior and timeline refused, exit 2, but said the folder held
  none of the markers and offered new-project as the fix.

Each was probed on 545851b with the real thing on the operator's Windows host: an inheritable deny
of list and read-attributes on research/ (icacls, `(OI)(CI)(RD,RA)`) makes access(2) and stat(2)
inside it fail with EPERM while research/ itself still stats - the shape chmod 000 gives on POSIX.
A deny of the list right alone changes nothing there: a file's own entry decides. ADR-0214's "this
Windows host has no such folder mode" holds of mode bits, not of access-control entries.

## Decision

1. **Below the top level, unknown is not absent.** `isProjectBelowTop` answers true, false or null,
   and `projectBelowTopState` names the marker and the error: the contract, research/raw/, or a
   contract that is there and cannot be read. `stagedProjects` returns a folder it cannot tell about
   as a group of its own carrying `unreadable`, with the staged paths it may be the project of, and
   those paths still go on to any project above it.
2. **What can be judged is judged; the posture decides only what cannot be.** A project above such
   a folder still judges a file or path below it, and its block, ask or deny stands. When every
   project judged allows, or none was found, nothing gated has been found for those paths, and the
   machine's posture decides, by D3 a, as ADR-0214 decided for the top level: the commit gate exits
   2 naming the folder, the marker and the error; the edit gate allows with that note on a fail-open
   machine and answers in `editGate.mode` on a fail-closed one. Beside a block, the commit gate
   names the folder it did not judge. A path names one folder, the farthest below the project it
   belongs to. Below a gated top level, which judges alone (ADR-0182), such a folder decides
   nothing.
3. **doctor says it could not look.** Its project-gated finding is a fail naming the marker and the
   error, with a fix; it claims nothing of research/ - no overrides or handoff finding - and doctor
   is not READY. From a project below a root the commit gate cannot look at, its gate-commit
   finding warns that every commit there goes to the posture and this project's gate is not asked.
4. **A command that needs a research project refuses a folder it cannot tell is one: exit 2,**
   naming the folder, the marker and the error on stderr, with nothing on stdout - preflight in
   both output modes, audit on every path (`--list`, `--show` and `--zip` read research/ too), brief
   (`--state` included), export-warc, measure, prior and timeline - through one function,
   `isGatedOrRefuse` in `lib/gate.mjs`, beside `gatedState`. For the six, 2 is the code of their
   refusal outside a project already. For preflight, 2 joins "called wrongly": no verdict was formed.

## Rejected alternatives

- **preflight exits 1, FAIL.** 1 says a verdict was formed and failed, and preflight's FAIL says
  each failing line names what is unproven, where nothing was read. Under `--json` it would need a
  verdict to print, and so a finding with a new rule - a format ADR-0153 kept closed for the
  ungated scope. The cost of 2 is a script that reads 2 as its own mistake; the stderr line says
  otherwise.
- **preflight exits 0 with true words,** a notice like the ungated scope's. `preflight && build`
  would pass in silence over a project it could not read. ADR-0153's exit 0 is for a folder that
  never opted in, and this one may have.
- **A JSON envelope for the unknown scope** (`pass: false` and a `gate/unreadable` finding). A new
  rule in the JSON, as above, for a case in which no verdict exists.
- **Below the top level, the posture as soon as an unknown folder is met,** as at the top level
  (ADR-0214). On a fail-open machine it would allow a file or a commit that a readable project above
  the folder blocks or asks about today: a loosening. At the top level the unknown is most likely
  the project, which judges alone; below it, it is one candidate among a path's folders.
- **An unknown folder below the top level counts as a project, and `evaluate` blocks it**
  (`judged: nothing`). A folder another user owns, in a repository that does not use the kit, would
  block every commit staging a path under it on every machine, and research/GATE_OFF cannot be
  written into it: ADR-0214's reason for the top level.
- **Name every unknown folder above a path.** For a path inside a research/ that cannot be read,
  every folder between is unreadable because that one is, and each would be named.
- **doctor warns, as it does for "not gated".** READY over a project doctor could not read is a
  clean report about a folder nobody looked at.
- **audit refuses on its render path only,** where it asked before: `--list` said "no audits yet",
  exit 0, over audits it could not see.
- **Each command words its own refusal.** Seven copies of one sentence, in seven files.

## Consequences

- On a fail-open machine a file or commit below the top level that only an unreadable folder could
  judge is allowed with a line naming it, where it was allowed in silence; on a fail-closed machine
  it is blocked or asked about.
- A folder another user owns below the top level of a repository that does not use the kit, with a
  research/ in it: on a fail-closed machine the commit gate blocks a commit staging a path under it
  when git cannot list the contracts, and the edit gate asks about a file in it; a default machine
  allows both with a line. In the usual path git lists the contracts, and a folder with no tracked
  or staged contract is never asked.
- `isGatedOrRefuse` writes and exits, as `refuseUnknownFlags` in `lib/core.mjs` does; its callers
  are commands, not libraries.
- preflight's exit 2 has two causes now, called wrongly and a folder it could not look at; the two
  READMEs say so.
- Other readers of research/ still read an error as absent (`readText`, `listFiles`): handoff,
  evidence-context, `research --status`. The commands above stop before theirs; those commands do
  not ask the gate's question. Not changed here.
- Tests: six, red on 545851b for their own reasons - the predicates below the top level, in
  process; the edit gate below the top level; the commit CLI when git cannot list the contracts and
  for a listed contract that is not the kit's; the seven commands, ten invocations; doctor's
  project-gated finding; doctor's gate-commit below such a root. Each makes research/ unreadable
  through a preload or an in-process patch, which every platform can, and the first also with
  chmod 000 where the platform has it (the ubuntu CI jobs), as ADR-0214's test does.

## Trigger to revisit

- A commit or edit blocked or asked about on a fail-closed machine because of a folder below the
  top level that is not a project and that the committer cannot read: whether such a folder should
  decide nothing unless the index tracks its contract.
- D3's edit-hook half (`onFailure`) lands: the edit gate's "cannot judge" gains a platform side, as
  ADR-0214's trigger says.
- Another reader of research/ found passing in silence over a folder it could not read.

## Amendment, 2026-12-25 - doctor asks whether the folder is a project before it blocks, records or names a git command

Fable's review, 2026-12-24, F-88 and F-89. On a builder doctor reported two blockers in an empty folder, for a corpus that
nobody had promised it. In any repository that sets its own `core.hooksPath`, as husky does, it wrote
`research/overrides.log` and printed the command that turns that repository's hooks off.

A folder is a project for doctor (`isProject`) where a gate marker is there or cannot be looked at, or where its AGENTS.md
is the one new-project writes: a clone whose `research/` did not travel has no marker, and that is what the handoff check
is for. Elsewhere each of the two is one line of information, with no record and no command. This narrows ADR-0236's
decision 1. Rejected: any `research/` folder as the sign, since the name is common.

## Amendment, 2026-12-25, the second - a project with an AGENTS.md of its own is one too

The phase-2 review of the install, 2026-12-25, finding 23. new-project leaves an AGENTS.md that is there, so a clone of such
a project whose `research/` did not travel had no sign left, and doctor said READY to a builder with no corpus. `isProject`
also asks for the line that new-project puts in every project's `.gitignore`, `!research/raw/.fetches.jsonl`. The command that
changes git is given below a project's folder too (ADR-0131, amended that day).
