# ADR-0214 — An error while the commit gate judges a gated project blocks on every machine; a gate marker it cannot look at is not "not gated"

- **Date:** 2026-11-08 (amended 2026-11-09, 2026-11-10, 2026-11-13, 2026-11-15, 2026-11-26, 2026-11-27 and 2026-12-23, below)
- **Status:** accepted
- **Area:** `fetchproof/bin/gate.mjs` (how it loads the kit, what it judges, its exit codes),
  `fetchproof/lib/gate.mjs` (`isGated`, `gatedState`, `unreadableMarker`, `evaluate`,
  `materializeIndex`), `fetchproof/lib/core.mjs` (`presence`), `fetchproof/hooks/edit-gate.mjs`, a
  comment in `fetchproof/githooks/pre-commit`; `README.md`'s three statements of what fail-open
  covers, and the "fail open" term in `CONTEXT.md`; by the amendment of 2026-11-13, the printer of `cannotStart`,
  the test for a repository in `projectsToJudge` and the line for an older lib/ in `bin/gate.mjs`, and `unnamed`
  and `projectsOf` in the edit hook
- **Prompted by:** the independent audit of 2026-11-04 - FP-001 (A-1), the part #441 left (a throw
  from `materialize`, and two bare `fs.rmSync` calls, could still leave `evaluate`); FP-033 (A-9)
  and its open question 6 (section 14: is an unreadable marker reachable on the supported
  platforms?); P0-1 (sections 1 and 11: an error after the gate has started is a FAIL, exit 1) -
  and the review of #441 (2026-11-06), its A-1 note on the two `rmSync` calls
- **Decided by the owner:** 2026-11-08, D3, option a, among the recommended answers the owner
  accepted (`fetchproof-audit-rest-owner-decisions.md`; the question and its options in
  `fetchproof-audit-rest-owner-questions.md`, "D3"): an error thrown while judging a gated project
  exits 1 (blocks) on every machine; an error before the gate has found a gated project, a missing
  node or kit, and the watchdog's kill still go to the posture. D3's other half - the edit hook's
  `onFailure` and timeout - is a separate change, and a FAIL at edit time keeps `ask`.
- **Supersedes in part:** ADR-0020's rule 4, for one case. "An internal error is named, then
  decided by the posture" no longer holds for an error thrown while the commit gate judges a gated
  project: that error is a block. The rule's other half - "never absorbed into a permissive answer"
  - is what this applies. ADR-0020 is left unedited, in its own words. ADR-0002's reason, that a
  broken gate must not brick every commit on a machine, still decides every case the posture keeps.
  ADR-0154 rejected treating an unread staged list as an internal error because the posture may
  allow exit 2; that reason holds of exit 2 as narrowed here.
- **Freeze (ADR-0117):** no new command, flag, configuration key or format. The exit code of an
  existing outcome changes, and a gate that could not look at a marker no longer allows in silence.
  Decided by the owner (D3), and, read either way, lifted for these items by the owner's
  instruction of 2026-11-06 to do every fix the audits found (`fetchproof-audit-rest-brief-2026-11-06.md`,
  "The owner's words") and the decisions of 2026-11-08 (D4: keep the freeze, record each lift).

## Context

`bin/gate.mjs` exited 2 for any error `evaluate` threw, and the pre-commit hook hands exit 2 to the
machine's posture (`decide_without_gate`), which on a default machine (`failOpen: true`) allows the
commit with one line on stderr. A failure while the gate judged a gated project therefore let
through a commit the gate had not judged. #441 closed the case the audit reproduced - a temp folder
that cannot be made is now the `scratch-failed` block - but `evaluate` still called `materialize`
with no try around it, and `materializeIndex`'s two git-failed branches removed their scratch with a
bare `fs.rmSync`, which `force` keeps quiet for ENOENT only: EPERM or EBUSY, a file held open in the
scratch on Windows, would throw out past the block the branch was returning. ADR-0020's rule 4 sent
every internal error to the posture, and the default posture gave the permissive answer the same
rule forbids.

Before a project was found it was the reverse. Node exits 1 itself for an uncaught error and for a
module that fails to load, and the hook reads 1 as a block. An error while the gate looked for the
projects a commit touches, or a kit whose install was cut short, therefore blocked every commit in
every repository on the machine - gated or not, since the machine-wide hook runs in all of them -
against ADR-0002, against the README's "a broken installation lets a commit through with one line
on stderr", and against D3's reason for keeping the posture there. Probed on 7f7037c with a copy of
the kit made to fail: an `evaluate` that throws exited 2; a `stagedProjects` that throws, a module
that throws when it loads, and a missing module each exited 1.

Separately, `exists` and `isDirectory` swallow every error, so `isGated` read a marker it could not
look at as no marker. A research/ this user may not search - mode 000, or another user's folder at
0700, where access(2) and stat(2) fail with EACCES on every path inside it - answered "not gated",
the allow direction: the commit gate allowed without a word, on a fail-closed machine too, and the
edit gate answered "not a gated project". Open question 6 asked whether that is reachable on the
supported platforms: by POSIX semantics, yes on Linux and macOS, for any user but root. It is not
staged here: this Windows host has no such folder mode.

## Decision

1. **An error thrown while the commit gate judges a gated project is a block: exit 1, on every
   machine, whatever `failOpen` says.** `bin/gate.mjs` turns it into a `block` verdict,
   `judged: 'nothing'`, whose reason names the error ("the gate failed while it judged this project
   (TypeError: ...)") and whose fix names the overrides; any other project the commit touches is
   still judged. Inside `evaluate`, a throw from `materialize` is the unread-index block a git
   failure already was (reason `read-error`, carrying the error's words), and the two cleanup
   removals are best effort, as `evaluate`'s own cleanup is. A `judged: 'nothing'` block no longer
   closes with "Phase 1 is not done until preflight prints PASS" - nothing was judged - but with
   the rule: a gated project the gate cannot judge is blocked on every machine.
2. **What the posture still decides,** through exit 2 from `bin/gate.mjs` or the hook's own checks:
   - node missing, or no `bin/gate.mjs` at the kit home - the hook, as before;
   - a kit whose own modules do not load: `bin/gate.mjs` loads them by dynamic import inside a try,
     and exits 2 naming the error;
   - an error before the gate has found a gated project: reading the staged list at an ungated top
     level, asking what of HEAD's evidence the commit takes there, finding the projects below it;
   - the watchdog's kill - the hook, as before (ADR-0142).
   The CLI's refusals of its own input keep exit 2 as ADR-0020 set them (a `--staged-stdin` that is
   a terminal or cannot be read, an unknown flag); the kit's hook passes neither. `--gate edit`
   keeps exit 2 for an error in its verdict: the edit gate's own hook answers that case by the
   posture (FP-006).
3. **A gate marker the filesystem will not show is unknown, not absent.** `presence` in
   `lib/core.mjs` asks with the syscall `exists` or `isDirectory` uses, reads ENOENT and ENOTDIR as
   absent and any other error (EACCES, EPERM, EIO, ELOOP) as unknown. `isGated` answers true, false
   or null, and `gatedState` names the marker and the error. Every caller that asks only "is this a
   research project" - seven commands and doctor - reads null as no, as before. `exists` and
   `isDirectory` are unchanged.
4. **Unknown is decided where it is met:**
   - at the commit gate's top level, before any project is found: exit 2, the posture decides, and
     the line names the marker and the error;
   - for the folder that would judge an edit - the cwd's project, or the repository top level of the
     file an edit names: the posture decides, as for every call the edit gate cannot judge - a
     fail-open machine allows with a note, a fail-closed one answers in `editGate.mode`. A folder
     above the repository decides nothing;
   - by `evaluate`, for a project a caller found another way - one below the top level whose
     contract the index tracks: a block, `judged: 'nothing'`, whose fix asks for research/ to be
     made readable and names `--no-verify`, since research/GATE_OFF is in the folder that cannot be
     read.
5. **README.md says one thing in its three places** - the backstop paragraph, the enforcement
   paragraph and the `failOpen` row: fail-open covers a gate that cannot start (node or the kit
   missing, a kit that cannot load), an error before it has found a gated project (a gate marker it
   cannot look at among them), and its watchdog's kill; an error while it judges a gated project
   blocks the commit on every machine.

## Rejected alternatives

- **D3's option b: all four rows as the audit asked,** adding `onFailure: "block"` and a timeout to
  the edit hook on every machine and `deny` for a FAIL. The owner chose a: a crashed or slow edit
  hook would stop every edit, and an operator could no longer approve a failing edit from the
  prompt. That half is not this ADR's.
- **D3's option c: keep ADR-0020's rule 4 and make the docs agree.** The A-1 class stays open on
  default machines: an error mid-judgement lets the commit through with one line on stderr.
- **Exit 1 for every error after the gate has started, before a project is found too** (P0-1 as
  worded). A kit defect or a broken install would block every commit in every repository on the
  machine, since the hook runs in all of them: ADR-0002's reason, which D3 keeps.
- **Leave a kit that cannot load to node's own exit 1.** A half-deployed kit blocked every
  repository on the machine, and "a missing kit goes to the posture" would hold only for a missing
  `bin/gate.mjs`.
- **A process-wide `uncaughtException` handler instead of the tries.** It cannot see a module that
  fails to load - that happens before any line of `bin/gate.mjs` runs - and which side of "a
  project was found" an error fell on would be a flag flipped somewhere in the file.
- **An unreadable marker blocks the commit on every machine** (the audit's "block/ask"). It is met
  before any project is found, in a repository that may not use the kit at all - a research/ folder
  another user owns - and research/GATE_OFF cannot be written into a folder that cannot be searched,
  so `--no-verify` on every commit would be the only way through. D3 puts every error met before a
  gated project is found with the posture.
- **An unreadable marker counts as gated, and the index is judged.** A repository that does not use
  the kit tracks no research/, and the commit gate would block it with "no part of research/ is
  tracked".
- **Judge the projects below a top level whose markers cannot be looked at.** A research/ at the top
  level is most likely the top level's own project, and a gated top level is judged alone
  (ADR-0182): judging the projects below it could block a commit the top level would allow. The
  posture decides, and those projects are not judged in that case.
- **`isGated` throws on an unreadable marker.** Seven commands and doctor ask it whether this is a
  research project, and each would print a stack where it refuses by name today.
- **`exists` returns null for an error it cannot classify** (the audit's remedy as written). Its 68
  calls in 22 modules would each face a third value, for a question only the gate asks.

## Consequences

- On a default machine a disk fault or a kit defect mid-judgement now blocks that project's commits
  until it is fixed or overridden: `git commit --no-verify` (recorded nowhere, so say so) or a
  recorded research/GATE_OFF. The block names the error. This is the cost D3 accepted.
- A kit that cannot load, and an error before any gated project is found, exit 2 where node exited
  1: a default machine now allows the commit with a line naming the error, in every repository, where
  it blocked; a fail-closed machine still blocks. This is the direction ADR-0002 and D3 set, and what
  the README said.
- A top-level research/ the gate cannot look at is named and decided by the posture, where it was
  "not gated" without a word: a fail-closed machine now blocks such a commit, and asks for such an
  edit; a default machine allows both with a line.
- `doctor` still reports such a project as "no gate marker here", and it is the command the hook's
  fail-open line names. Not changed here: doctor decides nothing.
- `isProjectBelowTop` still reads an unreadable research/ as absent, so below the top level the edit
  gate - and the commit gate when git cannot list the tracked contracts - does not find such a
  project. The commit gate's usual path finds it through the index, and blocks (decision 4).
- `bin/gate.mjs` has no static import of the kit's modules, so a scan of import lines, such as the
  writeFailure check, finds nothing to judge there; it imports no writer.
- An unsearchable research/ is staged for real only where a platform has the mode bit and the user
  is not root - the ubuntu CI jobs, not this Windows host. Everywhere, the tests also make access(2)
  and stat(2) fail, in process and, for the hooks, through a preload in the child.
- Tests: ten. Nine are red on 7f7037c; the tenth, the CLI's exit 1 for a missing temp folder, is
  green since #441 and red on 532c696, the suite's first check of that exit code. One of them also
  makes a research/ unsearchable for real (mode 000) where the platform can, on the ubuntu CI jobs.

## Trigger to revisit

- A block from decision 1 reported where nothing was wrong but the kit - a defect blocking commits
  on a machine with no fault - more than once in a release: whether the gate should retry, or narrow
  the rule.
- The edit hook's `onFailure` registration lands (D3's other half): the edit gate's "cannot judge"
  then has a platform side, and decision 4's edit-gate line is to be read again with it.
- A marker error other than permission, I/O or a link loop met in practice (EBUSY on Windows for a
  marker held open, say): whether it is unknown or absent.

## Amendment, 2026-11-09 - below the top level, doctor and the commands (ADR-0235)

Decision 3's last sentence - the seven commands and doctor read null as no, as before - and two
Consequences - doctor's "no gate marker here", and `isProjectBelowTop` reading an unreadable
research/ as absent - no longer hold. ADR-0235 makes `isProjectBelowTop` answer null too, with
`projectBelowTopState` naming the marker and the error; below the top level a project the gates
judged keeps its block or ask, and when nothing judged answers other than allow, the posture
decides, naming the folder, as decision 4 does at the top level. doctor fails its project-gated
finding for such a folder, and the seven commands refuse it, exit 2, through `isGatedOrRefuse`.
And the Context's "it is not staged here: this Windows host has no such folder mode" holds of
mode bits only: an inheritable deny of list and read-attributes on research/ stages it on Windows,
EPERM inside the folder (ADR-0235, Context).

## Amendment, 2026-11-10 - decisions 2 and 4 as built: a staged list git cannot give, an older lib/, the guards below a top level the edit gate cannot look at, and a payload it cannot use

The phase-2 review of the gates and hooks (2026-11-10, F1, F2, F3 and F8) found four places where
the code did not do what decisions 2 and 4 say. Each is brought to the decision; no decision is
reversed. The owner's decision D3 (a) puts every error met before a gated project is found with the
machine's posture.

1. **A staged list git cannot give at an ungated top level is the posture's** (F1). Decision 2 names
   "reading the staged list at an ungated top level" among the errors the posture decides, and the
   README's three statements of fail-open and CONTEXT.md's **fail open** say a fail-closed machine
   blocks such a case. `projectsToJudge` answered a list `readStagedPaths` could not give "not
   gated", exit 0, so the hook allowed the commit on every machine, a fail-closed one included,
   while the same commit with a readable list is blocked by the failing project below the top level.
   It exits 2 now, naming it ("git could not list the staged paths, so no project below this top
   level was judged"): a fail-open machine allows the commit with that line and the hook's, as
   before, and a fail-closed one blocks it. Outside a repository - no `.git` in the folder, as
   `isGitRepo` and `materializeIndex` read it - there is no staged list to read, and the folder stays
   ungated, exit 0. This takes the place of ADR-0182's "If git cannot list the staged paths at an
   ungated top level, the commit is not judged, as before, and the gate says so": not judged, and
   decided by the posture. ADR-0154's block for an unread list in a gated project is unchanged; there
   a project has been found.
2. **A lib/ that loads and lacks a name bin/gate.mjs takes is a kit that cannot load** (F2). Decision
   2's second item held for a module that does not load or link. An older lib/gate.mjs beside this
   bin/gate.mjs - an install cut short, since `deploy` copies the kit file by file, bin/ before lib/ -
   loads and links, and the name it lacks (`gatedState`) read `undefined`: the first call to it threw
   outside every try, and node's own exit 1 blocked every commit in every repository on the machine,
   on a fail-open one too - the state this ADR's Context set out to end. Each module's namespace is
   now wrapped as the destructuring takes its names, and a name it does not export ends the run with
   exit 2: "the kit could not load (its lib/ has no export gatedState, which bin/gate.mjs takes from
   it - bin/ and lib/ are from two versions, as an install cut short leaves them; run the kit's
   install.mjs again)". The names checked are the names destructured, a module added to the loader
   included.
3. **Below a top level the edit gate cannot look at, the guards of the projects it can see still
   hold** (F3). Decision 4 leaves such a top level to the posture, and the rejected alternative "judge
   the projects below a top level whose markers cannot be looked at" stays rejected for the verdict.
   But the edit gate asked the posture as soon as it met the top level, before the research/raw/ and
   GATE_OFF guards, which ADR-0182 makes hold for every project above the file whatever the verdict:
   a capture typed into packages/a/research/raw/ below such a top level was allowed with a note on a
   fail-open machine, where 74b9885 denied it. `projectsOf` reads the bound with `gatedState`; when it
   is unknown, the readable kit projects below it guard the file, the bound is carried as `unsure` -
   ADR-0235's mechanism - and no project judges it. A write into their research/raw/, or of their
   GATE_OFF, is denied under every posture; any other call is the posture's, as before. Outside a
   repository the cwd's project is the bound, and a cwd whose markers cannot be looked at is that
   bound, unknown, in the same way. A file outside such a cwd, in a gated folder outside every
   repository, stays the posture's, as before: the cwd's project could not bound it, but calling it
   no project's would be a loosening this amendment does not make.
4. **A payload the edit gate cannot use is answered as one it cannot read** (F8). d76e696 (FP-006)
   sent a payload that does not parse to the posture and set aside judging it by the cwd: with no
   payload the hook cannot tell which file the call edits, and research/raw/ and GATE_OFF are denied
   whatever the verdict. A payload that parses to something other than an object - `null`, an array,
   a string, a number - was made `{}` and judged by the cwd, the answer d76e696 set aside; it takes
   the same branch now ("it parses to JSON null, not to an object"). A call of a tool the kit
   registers the hook for (`MATCHER`: Edit, Write, MultiEdit, NotebookEdit) that names neither
   `file_path` nor `notebook_path` is still judged by the cwd (ADR-0182), and what the cwd's project
   does not allow stands; what it allows is the posture's, with a reason saying the call names no
   file. Another tool's call names no file of its own and is judged by the cwd as before.

Rejected alternatives:

- **For F1, correct the claims instead** - say a staged list git cannot give at an ungated top level
  is allowed on every machine. Decision 2 names the case, D3 (a) gives the posture every error met
  before a gated project is found, and a fail-closed operator chose to block what the gate cannot
  judge.
- **For F1, exit 2 outside a repository too.** A folder with no `.git` has no index to read, which is
  not a failure to read one (`materializeIndex` judges such a project's working tree for that reason),
  and the CLI run by hand there would report an internal error over a folder with nothing staged.
- **For F2, list the names bin/gate.mjs needs and check them after the import** (the review's first
  remedy). A list beside the destructuring is a second copy that goes stale when a name is added.
- **For F2, move the flags, the posture and the first `gatedState` into the try that ends in
  `cannotStart`** (its second remedy). A throw there for any other reason would be called a kit that
  could not load, and the file's top-level declarations would move into a block. This ADR's rejection
  of a process-wide `uncaughtException` handler stands, for the reason it gives.
- **For F2, a version stamp the installer writes and bin/gate.mjs compares.** A new file format under
  the freeze, and two commits of one version would compare equal.
- **For F3, judge the projects below an unknown top level** - rejected above for the verdict, for the
  reason given there.
- **For F8, send a file tool's call that names no file to the posture before the cwd is judged** (the
  review's remedy, as for an unread payload). On a fail-open machine it would allow a call that a
  failing project at the cwd asks about today; judged by the cwd first, nothing the cwd does not allow
  becomes an allow.
- **For F8, every tool's call that names no file.** A tool that names no file of its own - a
  registration widened to Bash by hand - would be asked about on every call on a fail-closed machine.

Consequences:

- A fail-closed machine blocks a commit at an ungated top level when git cannot list the staged
  paths, until git can (an index git cannot read, or a list past the 64 MiB a git read may return) or
  the commit is made with `--no-verify`; a default machine allows it with a line, as before.
- An install cut short is decided by the posture in every repository, with a line that names the
  missing name and the remedy, where node's stack blocked every commit on every machine.
- A research/raw/ or GATE_OFF write below a top level the edit gate cannot look at is denied on every
  machine, as it was at 74b9885; what else such a call does is the posture's, as decision 4 says.
- On a fail-closed machine a payload that is not an object, and a file tool's call naming no file
  that the cwd allows, are asked about (denied under hard-block, allowed under `off`); a default
  machine allows both with a note. By the hooks reference Claude Code sends neither for these tools;
  the case is an upstream change of the payload's shape.
- Tests: five, each red on 3211302 for its own reason - in the hook group, the older lib/ and the
  staged list git cannot give; in the gate group, the guards below an unknown top level, a payload
  that is not an object, and a file tool's call that names no file.

Trigger to revisit: Claude Code renames the path fields of a tool the hook is registered for (the
hook's list of tools and fields follows); an older lib/ met in practice that has every name and other
semantics (a version check, through its own ADR).

## Amendment, 2026-11-13 - the posture branch's words, a work tree GIT_DIR names, a payload that names no tool, the bound's own guards, and the remedy for an install cut short

The phase-2 review of the CLI output and escaping (2026-11-10), F2, and the phase-2 review of the gates and hooks, round 2
(2026-11-13), R1, R2, R4 and R5; its R3 is ADR-0234's, amended the same day, and its R6 ADR-0182's Status. Each brings the
code to decisions 2 and 4 and to the amendment of 2026-11-10; no decision is reversed.

1. **The posture branch's words are escaped once the kit has loaded** (the CLI output review, F2; ADR-0218, amended
   2026-11-13, item 1). Decision 2's errors reach the operator beside the hook's line, and `cannotStart` printed them as
   they stood - a folder below the top level and Node's error for its research/ among them. It prints through
   `printableLine` once the kit's modules have loaded, and raw before: the loader's catch and the trap for a name the
   lib/ does not export run when render.mjs may be what did not load.
2. **A work tree git keeps apart from its repository is a repository** (R1). The 2026-11-10 amendment's item 1 left a
   folder with no `.git` ungated. git exports GIT_DIR to its hooks where the repository is kept apart from the work tree
   - a bare repository with a work tree, as dotfiles setups and `git --git-dir=... --work-tree=...` keep one - and there
   the gate had read the staged list through it: a list git could not give was "not gated", exit 0 with no word, and a
   fail-closed machine allowed the commit. A folder with GIT_DIR set is a repository too: exit 2, naming the list, for
   the posture. Where git can give the list, it is read through GIT_DIR, as before.
3. **A payload that names no tool is answered as a file tool's call that names no file** (R2). Item 4 left "another
   tool's call" to the cwd, and a payload whose `tool_name` is absent, empty, null or under another key - an upstream
   rename of the payload's keys, an empty stdin - was one: "allow - not a gated project" under hard-block on a
   fail-closed machine, for a Write that the same call under Claude Code's keys is denied. Such a payload cannot say that
   it edits no file, so it takes item 4's branch: judged by the cwd, what that does not allow stands, and what it allows
   is the posture's, the reason saying the call names no tool and no file. A call that names another tool - a
   registration widened to Bash by hand still sends "Bash" - is judged by the cwd as before.
4. **The bound's own research/raw/ and research/GATE_OFF are guarded too** (R4). Item 3 kept the guards of the readable
   projects below a bound the edit gate cannot look at, and not the bound's own: a write of `<top>/research/raw/typed.md`
   or of `<top>/research/GATE_OFF` was the posture's, allowed with a note on a fail-open machine, and such a GATE_OFF
   turns both gates off once research/ is readable again. The path places the file in the bound's research/raw/ or
   research/, itself a gate marker, so the bound is a gated project or becomes one: it is among the guards now, and both
   writes are denied under every posture, outside a repository too, where the cwd is the bound. Any other file there is
   the posture's, and `editGate.mode=off` still lets a guarded one through (ADR-0182: the refusals hold for every
   project above the file).
5. **The remedy for an install cut short names the copy the kit was installed from** (R5). Item 2's line said "run the
   kit's install.mjs again", and in that state the deployed kit's own install.mjs and doctor.mjs may not load beside the
   older lib/ either - both exited 1 with a SyntaxError in the review's probe - while `deploy` copies from the kit it runs
   from. The line now says "run install.mjs again from the copy of the kit you installed it from, as the deployed kit's
   own install.mjs and doctor.mjs may not load beside this lib/ either". The hook's doctor line belongs to every exit 2
   and stays.

Rejected alternatives:

- **For R1, ask git whether the folder is in a work tree** (`git rev-parse`, the review's other remedy). A second call
  of git where git has just failed to give the list, to learn what git told the hook in GIT_DIR.
- **For R2, judge such a payload by the cwd and narrow the claim instead.** It cannot say that it edits no file, and
  research/raw/ and GATE_OFF are denied whatever the verdict: d76e696's reason.
- **For R4, deny every write below a bound the gate cannot look at.** Decision 4 leaves the verdict there to the
  posture; the guard needs no verdict only where the path itself makes the folder a gated project.
- **For R5, name the path of the copy the kit was installed from.** bin/gate.mjs reads the install state through lib/,
  which is the part out of step in this case.

Consequences:

- In a work tree GIT_DIR names, a staged list git cannot give is decided by the posture: a fail-closed machine blocks
  the commit, and a fail-open one allows it with the gate's line and the hook's.
- A payload that names no tool and no file is asked about on a fail-closed machine, denied under hard-block and allowed
  with a note on a fail-open one; what the cwd's project does not allow stands.
- research/raw/ and research/GATE_OFF of a top level, or of a cwd, the edit gate cannot look at are denied under every
  posture.
- Not covered, named so it is not taken as fixed: in a work tree GIT_DIR names, the other readers of the index ask for
  a `.git` (`isGitRepo`), so `materializeIndex` judges the working tree and the contract is read from disk, as before.
- Preflight's verdicts do not move.
- Tests: four, each red on f9f98d2 - in the hook group, the GIT_DIR work tree, and the older lib/'s remedy (one assertion
  added to its test); in the gate group, the payload that names no tool and no file, and the bound's own guards.

Trigger to revisit, added: git found running a hook in a work tree kept apart from its repository without GIT_DIR in the
hook's environment; Claude Code sending the tool's name under another key (the hook reads it there).

## Amendment, 2026-11-15 - a node that cannot start and a kit node cannot find go to the posture; a repository git will not name; an entry git keeps out of the working tree

The phase-2 review of the gates and hooks, round 3 (2026-11-15), findings 6 (its kit half), 7, 9 and 11. A bug fix under
ADR-0117: no flag, check, code, exit or file format is added.

1. **The hook asks node, before the gate, whether it runs and finds the gate** (findings 9 and 6). A node on `PATH` that
   cannot start - a version manager's shim with no version set (asdf exits 126), a `NODE_OPTIONS` this node refuses
   (exit 9) - and, in a Windows sh, a kit folder that is a link the MSYS or Cygwin runtime made, which that shell follows
   and node does not (node finds no `bin/gate.mjs` and exits 1), each stopped before the gate ran, and the hook passed
   the exit on: every commit on the machine refused, a fail-open one's too, against decisions 2 and 5 ("fail-open
   covers a gate that cannot start"). The hook now runs `node -e` under the watchdog first; it prints a word only a node
   that ran prints, and says whether node found `bin/gate.mjs` where the shell did. Anything else goes to the posture,
   with node's exit named. Asked before the gate and never after it: a node that dies while it judges a gated project is
   a block (decision 1), and the gate's own exit is read as before. It costs one node start a commit: a median of 255 ms
   in nine runs here, with a run of the suite beside it.
2. **A repository git will not name is not "outside every repository" to the edit gate** (finding 7). `repositoryTop`
   read every git failure as no repository, so a file in a repository git refuses - "detected dubious ownership" on a
   share, a configuration git cannot parse - outside the cwd's project belonged to no project and was allowed as "not a
   gated project", a capture typed into its research/raw/ among them. git is asked in the C locale, and a failure that
   does not say "not a git repository" is a refusal: every project above the file guards it, so research/raw/ and
   GATE_OFF are denied, and what the file would be is the posture's, as for a bound that cannot be looked at (decision
   4), in words of its own. A file the cwd's project bounds is judged by it, as before; no git on `PATH`, and a git
   that times out, are "no repository" as before.
3. **`checkout-index` is asked again with `--ignore-skip-worktree-bits`** (finding 11; `materializeIndex`, in this
   record's Area). git refuses an entry named on its command line whose skip-worktree bit is set, and a checkout that
   keeps a project's marker on disk beside such an entry - a non-cone sparse pattern, a hand-set bit - was blocked on
   every commit as an index the gate could not read. A batch that fails is asked once more with the flag, which checks
   out "all files, including those with the skip-worktree bit set" (git-checkout-index(1)), and one that fails again - a
   git too old to know the flag among them - is the block it was. In a partial clone git fetches a blob it does not
   hold, as any read of one does.

Rejected: asking node after the gate, for a death the gate's exit cannot tell from a verdict (the review's caution: a
gated project's error would reach the posture); `command -v node` alone (it finds the shim); reading git's words in the
operator's language (translated); `safe.directory=*` for the edit gate's one question (it lifts git's guard for a
repository git refuses to trust); the flag on every `checkout-index` (an older git refuses an option it does not know,
and every commit there would block).

Consequences: a shim with no version set, or a `NODE_OPTIONS` node refuses, is decided by the posture with one line on
stderr; in a Windows sh a kit behind an MSYS link is too; a write into a repository git will not name is guarded and then
the posture's; a sparse checkout that keeps a skip-worktree entry under research/ is judged from its index.

Tests: red on 62dda1b and green here, offline: a `NODE_OPTIONS` node refuses and a shim that exits 126, fail-open and
fail-closed (hook); a kit folder that is an MSYS link, with the POSIX branch a link node follows (hook); a file in a
repository git will not name - research/raw/ and GATE_OFF denied under every posture, code decided by it (hook); a
research/ entry with the skip-worktree bit set judged from the index (gate).

## Amendment, 2026-11-26 - node is asked to start the gate as a file, and a folder with no work tree is no refusal

The phase-2 review of the gates and hooks, round 4 (2026-11-15), findings 12 (low, a false red; older than item 1 of the
amendment above) and 6 (low, a false red; a regression of its item 2). A bug fix under ADR-0117: no flag, check, code,
exit or file format is added.

1. **node is asked to start `bin/gate.mjs` as the gate is started** (finding 12). The probe of item 1 above ran code given
   to `-e`, which a `NODE_OPTIONS` of `--input-type` governs, and node refuses that option for a file (ERR_INPUT_TYPE_NOT_ALLOWED,
   exit 1, run here on node 24.20.0): under `--input-type=commonjs` the probe passed and the
   gate's start then exited 1, read as a block - every commit in every repository on the machine refused, a fail-open
   one's too, against decisions 2 and 5; under `--input-type=module` the probe's `require` was not there, and the hook
   said node did not find bin/gate.mjs. The probe imports what it asks, which code given to `-e` can under either input
   type, and then `node --check bin/gate.mjs` - a file, as the gate is started, parsed and not run - must succeed too;
   anything else is a gate that cannot start, for the posture, with node's exit named. A bin/gate.mjs that does not parse
   is one as well. The hook's other `-e`, `node_home`, imports its modules too (ADR-0234, amended the same day). The cost
   is one more node start where the gate runs: about 300 ms here for `--check`, against about 230 ms for the probe.
2. **A folder with no work tree is no refusal** (finding 6). Item 2 above read every git failure that did not say "not a
   git repository" as a refusal, and in a repository's `.git`, or in a bare repository, `git rev-parse --show-toplevel`
   says "this operation must be run in a work tree" (builtin/rev-parse.c): git names the repository there and has no top
   level to give. On a fail-closed machine a Write into another repository's `.git`, or into a bare mirror below a passing
   gated project, was denied from outside it - "the repository ... is one git would not name" - and allowed from inside
   it. That answer is read as no work tree, as before item 2: the cwd's project bounds the file where it holds it, and
   otherwise the file is no project's. What git says when it refuses a repository it found - "detected dubious
   ownership", a configuration it cannot parse - is a refusal still.

Rejected: the review's `node bin/gate.mjs --help` (it loads the kit's modules, about 1.2 s here, on every commit, where
`--check` reads one file); `--check` alone (its failure does not tell a node that cannot start from a kit it does not
find, which item 1 above names apart); clearing `NODE_OPTIONS` for the probe or the gate (the operator's options are
theirs, and the gate runs under them); the review's list of git's refusals ("detected dubious ownership",
"safe.directory") as the only ones (a configuration git cannot parse, or a `.git` this user may not read, would be "no
repository" again, round 3's finding 7).

Tests: red on 9249599 and green here, offline: `NODE_OPTIONS=--input-type=commonjs` and `=module`, fail-open and
fail-closed, decided by the posture with the probe's words (hook); a Write into a repository's `.git` and into a bare
repository below a passing gated project, from outside it and from inside it, under hard-block (hook).

## Amendment, 2026-11-27 - "must be run in a work tree" is no work tree inside the repository's own folder alone, and a bare repository explicit refuses is none

The phase-2 review of the gates and hooks, round 5 (2026-11-27), findings 2 (low, a false green; a regression of the
amendment above, item 2) and 6 (low, a false red; a gap the amendment of 2026-11-15, item 2, left). The area's last round
by the owner's cap of 2026-11-26. A bug fix under ADR-0117: no flag, check, code, exit or file format is added.

1. **"Must be run in a work tree" is no work tree only inside the repository's own folder** (finding 2). Item 2 above read
   that answer as no work tree everywhere, and git gives it in the work tree of a repository whose config says
   `core.bare=true` too: from a cwd outside such a failing gated project - neither inside nor above it - a Write of its
   code, of a capture, of the ledger and of `research/GATE_OFF` was allowed as no project's, under hard-block on a
   fail-closed machine, and the ledger and GATE_OFF on the default machine; before item 2 all four were denied. The edit
   gate now asks `git rev-parse --is-inside-git-dir` in the same folder, in the same environment and locale and within 5 s,
   and reads the answer as no work tree only where it prints `true` - a repository's `.git`, a bare repository - and
   otherwise as a repository git would not name, as before item 2: the projects above the file guard it, and the rest is
   the posture's.
2. **A bare repository git will not use is no work tree either** (finding 6). Under `safe.bareRepository=explicit` - which
   git's documentation recommends where no bare repository is used, and which "will be the default in Git 3.0"
   (git-config(1) and BreakingChanges, as Git for Windows 2.55.0 ships them): git then works only with a bare repository
   that `--git-dir` or `GIT_DIR` names - git says "cannot use bare repository '<P>' (safe.bareRepository is 'explicit')" in
   a bare repository it finds, and the amendment of 2026-11-15, item 2, read that as a refusal: a Write into a bare mirror below
   a passing gated project was denied from outside it on a fail-closed machine again, as one git would not name. That
   answer is no work tree where `git config --file <P>/config --get core.worktree` finds no value (exit 1). A gitdir that
   names its work tree there - not named `.git`, as vcsh and yadm lay one out - stays refused: under git's default setting
   git names that work tree, and the project there judges the file. "Detected dubious ownership" and a configuration git
   cannot parse stay refusals.

Rejected: the review's one-line fix for finding 6, reading every "cannot use bare repository" as no work tree (a gitdir
that names its work tree would then be no project's from outside it, looser than under git's default setting: the
verifier's run); asking git again with `-c safe.bareRepository=all` (a protection the operator chose, which git honours
from the command line, set aside for the gate's own question).

Trigger to revisit, added: git changing the words of either answer, or saying `--is-inside-git-dir` true in a work tree.

Tests: red on 9fe4cbc and green here, offline: a failing gated project whose repository says `core.bare=true` - a Write
of a capture, the ledger and GATE_OFF from a cwd outside it under hard-block and on the default machine, of code under
hard-block and on the default machine, of code from inside, and of its `.git/info/exclude`, still allowed (hook); a bare
mirror below a passing gated project under `safe.bareRepository=explicit`, from outside it and from inside, and a gitdir
that names its work tree there, still refused (hook).

## Amendment, 2026-12-23 - the edit gate reads git's reason where git writes it

The phase-2 review of the tests and harness, round 7 (2026-12-23), finding 8 (low, a false red; older). A bug fix under
ADR-0117, done under the owner's instruction of 2026-11-06 and decisions of 2026-11-08: no flag, check, code, exit or file
format is added.

The edit gate tells "not a git repository" from a repository git would not name by git's words on standard error. Git for
Windows writes them where GIT_REDIRECT_STDERR says, and `2>&1` is the usual advice to a PowerShell that shows a program's
standard error as errors. Under it the gate read no reason, took the folder for one git would not name, and on a fail-closed
machine denied a file of a gated project in no repository, asked about from outside it, that it allows without the variable.
[Its `research/raw/` and `research/GATE_OFF` were denied on every machine: the phase-2 review of the docs, round 4,
2026-12-24, finding 8.]
git is asked without that name and its kin, and without its traces, in any letter case (`askingGit`, ADR-0296).

Pinned in `test/gate.test.mjs`.
