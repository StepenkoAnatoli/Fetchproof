# ADR-0225 — What the gate and its hooks say is what happened: an override says whether it was recorded, a hand-on to no folder is said, a builder's refusal names the collector machine only, and ADR-0008's claim of record is corrected

- **Date:** 2026-11-09
- **Status:** accepted; superseded in part by ADR-0303 (the remedy for a role that is not known)
- **Area:** `fetchproof/lib/gate.mjs` (`evaluate`'s `GATE_OFF` branch, `gateOffUse`, `suiteOwed`'s
  comment, the header), `fetchproof/lib/machine.mjs` (`collectionPolicy`'s builder remedy, the
  header), `fetchproof/githooks/hand-on.sh`; the preflight, gate, machine and githooks entries of
  `docs/ARCHITECTURE.md`, and its layering diagram
- **Prompted by:** the independent audit of 2026-11-04 - FP-083 (H-2), FP-032 (A-8), FP-086 (H-4),
  FP-024 (F-6) for the builder's refusal, FP-004 (A-5) and FP-005 (A-6) - and, for the first,
  F03's evidence notes in the other audit of that date (AR-1), which saw the same reason under
  `record: false`
- **Corrects:** ADR-0008, decision 4, its last sentence (below). ADR-0008 is in the archived
  bundle (`BUNDLE_INDEX.md`, ADR-0028) and is left unedited, in its own words.
- **Refines:** ADR-0010 (what a builder's refusal prints), ADR-0112 and ADR-0113 (the hand-on says
  one thing it did not), ADR-0120 (what `suiteOwed`'s unknown-list answer is for). None of their
  decisions is reversed.
- **Freeze (ADR-0117):** the hand-on's line is a new diagnostic in a hook; the freeze is lifted
  for that one item by the owner's instruction of 2026-11-06 to do every fix the audits found
  (`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the decisions of
  2026-11-08 (D4: keep the freeze, record each lift). The rest is wording, a comment and tests:
  no command, flag, configuration key, file format or verdict field is added.
- **Not decided here:** FP-024's other half. The block footer and the gate's fix texts name
  `git commit --no-verify`, as ADR-0007's decision 2 set ("a fix message naming the rule and the
  overrides"); dropping it reverses that decision, and waits for the owner.

## Context

Six findings, each a message, a comment or a header that said more than happened:

- **GATE_OFF (FP-083).** `evaluate` wrapped `recordOverride` in a try whose catch said nothing
  (`/* read-only checkout */`), skipped it under `record: false`, and ended the reason "and it is
  recorded" in every case. Probed on e5d445e: with `research/overrides.log` a directory, the commit
  gate and the edit gate both allowed with that reason and wrote nothing; under `record: false`,
  the same reason and no log.
- **`suiteOwed` (FP-032).** Its comment - "With the staged list unknown the gate judges the index
  as a whole, and runs the suite" - described a path `evaluate` has not taken since ADR-0154 put
  the map rule's block in front of it. Probed: a null list, no list, a reader that answers null
  and a reader that throws each end at the map rule, and an injected suite runner is never called.
- **The hand-on (FP-086).** `githooks/hand-on.sh` ran the recorded folder's hook when it was a
  file and executable, and otherwise exited 0 - also when the folder itself was not there. Probed:
  a commit with `fetchproof.previousHooksPath` naming a folder that does not exist printed nothing,
  so an operator who mistyped it, or removed the folder, took the old hooks to be running.
- **The builder's refusal (FP-024).** It ended `remedy: collect on the collector machine, or
  declare this one: node .../install-hooks.mjs --role collector`, ready to run. An agent takes a
  printed remedy for its next step, and the skill router and AGENTS.md tell a builder the
  opposite: it does not collect; it names the missing fact.
- **The headers and the map (FP-004, FP-005).** `lib/gate.mjs`'s header said the module holds no
  repository-specific path, and ADR-0008 that a test pinned it; `const KIT_DIR = 'fetchproof'`
  drives the suite rule (ADR-0120), and no test read the module's source. The map's preflight row
  gave `runPreflight` three callers; it has six. `lib/machine.mjs`'s header called it "the ONLY
  module that reaches past the project root"; core's `homeDir` and `tempBase` do too, and fourteen
  lib modules start a child process. ADR-0002 and ADR-0010 say the module owns the machine-scoped
  state and locations; the header's sentence went further than either, and is what is corrected.

## Decision

1. **A use of `research/GATE_OFF` says whether it was recorded.** `evaluate` hands the use to
   `gateOffUse`, which appends the override line as before, and the reason - printed by
   `bin/gate.mjs` after `research gate: OFF -`, and passed to the agent by the edit gate - ends:
   - `, and this use is recorded in research/overrides.log` when the line was written;
   - `; this use could NOT be recorded - research/overrides.log could not be written (...)`, the
     error in the parentheses, when the write threw: the log a directory, a read-only checkout;
   - `; this use is not recorded - this caller asked for no record` under `record: false`, which no
     caller in the kit passes and a library caller or a test may.
   The verdict is `override`, allowed, in all three, and gains no field.
2. **`suiteOwed` keeps its answer for an unknown list, as a defensive one.** ADR-0120 decided that
   with the staged list unknown the suite is run. `evaluate` does not meet that case: the map rule
   blocks an unknown list after a green preflight (ADR-0154), and the suite rule runs after it. The
   clause stays, its comment says why nothing reaches it, its unit tests stay, and a gate test pins
   the order: an unknown list in the kit's checkout is refused by the map rule, and the suite
   runner is never called.
3. **A recorded hooks folder that is not there is said, once a commit.** When
   `fetchproof.previousHooksPath` is set (read with `--type=path`, as before, so `~/` is expanded),
   is absolute (it begins with `/`, or with a drive letter), and is not a folder, the commit gate's
   call (`hand_on pre-commit`) writes one line on stderr: the folder, that the hooks the install
   replaced do not run, and `git config --global --unset fetchproof.previousHooksPath` for a folder
   gone for good. The hook's exit is unchanged; the commit goes on. Quiet, as before:
   - the 27 other hooks that share `hand-on.sh`. A commit runs twelve hook calls through it
     (pre-commit, prepare-commit-msg, commit-msg, post-commit, post-index-change, and
     reference-transaction seven times) and a `checkout -b` sixteen (counted 2026-11-09);
   - a relative value. It names a folder in each repository - a `.githooks` folder kept by the
     repositories that want one - and git, given it as `core.hooksPath`, runs nothing in a
     repository without one;
   - a folder that is there and holds no hook of that name, as git is about a hook it does not find.
4. **A builder's refusal names the collector machine only.** `collectionPolicy`'s remedy for
   `role: builder` is `collect on the collector machine - this machine's role is the operator's
   declaration, not a step of this task`. ADR-0010 stands: a builder refuses, naming the collector
   and a remedy, and the way to collect there is still the operator's deliberate declaration of the
   role, which `install-hooks.mjs --help`, AGENTS.md and the README name. An unknown role's remedy
   still declares one (ADR-0023): there the declaration is the repair.
5. **The claims of record say what is true.**
   - `lib/gate.mjs`'s header: the map rule's guarded paths are project configuration (ADR-0008),
     and one path of this repository's layout is named in the module, `KIT_DIR`, by which the suite
     rule knows the kit's own checkout. A test in `test/repo-hygiene.test.mjs` pins that it is named
     once outside comments, every other use going through it.
   - `lib/machine.mjs`'s header: it owns the machine's own state - the machine config, the install
     state, git's `core.hooksPath` and the folder the install replaced, the runtime anchors, and the
     role with its collection policy - and other modules reach past the project root too.
   - `docs/ARCHITECTURE.md`: `runPreflight`'s six callers, each with what it passes - gate's
     `evaluate` (both gates), `bin/preflight.mjs`, doctor, `bin/brief.mjs`, audit, artifact-state;
     the gate and machine rows, and the layering diagram, as above.

## What this corrects in ADR-0008

Decision 4 ends: "`lib/gate.mjs` contains no repo-specific path, pinned by test." It was true of the
map rule when written - the guarded paths left the module for `research/kit.json` - but it has not
been true of the module since ADR-0120 (2026-10-01), whose suite rule knows the kit's own checkout
by four markers under `fetchproof/` and so names that folder in `lib/gate.mjs`. No test pinned it:
none read the module's source. Read it as: the map rule's guarded paths are each project's
configuration, and `lib/gate.mjs` names this repository's own layout in one place, `KIT_DIR`, for
the suite rule, which a repo-hygiene test pins from this ADR on. ADR-0008's decision - guarded
paths are project configuration - is unchanged.

## Rejected alternatives

- **Refuse the override when its use cannot be recorded.** GATE_OFF is the operator's deliberate
  override, and a read-only checkout - the case the old catch named - would lose it to a log the
  gate cannot write. The record is accounting, not permission.
- **Keep the reason, and warn beside it.** The reason is what made the claim: the edit gate passes
  the reason alone to the agent, and `--json` carries it.
- **A `recorded` field on the verdict.** A field ADR-0154 took care not to add, for what every
  caller already prints.
- **Drop `suiteOwed`'s clause** (the audit's first remedy). An unknown list would then owe no suite:
  unreached today, the allow direction the day the order or the map rule's answer for an unknown
  list changed - in silence, against ADR-0120's "the suite is run".
- **Run the suite before the map rule, so the clause is reached.** The map rule is the cheap one,
  and ADR-0120 runs the suite last so that a commit refused for a cheaper reason never pays for it.
- **The line from every hook.** Twelve lines a commit and sixteen a `checkout -b` for one fact.
- **A line for a folder that lacks the hook.** A hooks folder need not hold every name - one that
  holds only a commit-msg check is ordinary - and git says nothing of a hook it does not find; the
  line would stand on every commit of such a machine.
- **A line for a relative value.** On a machine whose operator keeps `.githooks` folders in some
  repositories, every commit in the others would carry it.
- **A line for a hook that is there and not executable.** Not now: whether a file is executable is
  decided differently on Windows, where git keeps no executable bit (`core.filemode` off), and that
  is another question than the folder's. Trigger below.
- **Refuse the commit for a recorded folder that is not there.** The commit gate judges the corpus,
  and which hooks folder runs is the operator's: ADR-0134 has doctor report, and the operator decide.
- **doctor alone.** Its `gate-hand-on` warning (ADR-0134) is there, but doctor runs when someone
  thinks to run it; the silence was at the commit.
- **Keep the declaration in the builder's remedy** (ADR-0010's "the way to collect there"). It is
  still the way, for the operator; printed as the remedy, it is the next step an agent takes.
- **Point the builder's remedy at `install-hooks.mjs --help`.** The same step, one command further.
- **Move the kit-checkout detection into a module of its own** (the audit's other remedy for
  FP-004). One constant and one predicate, used by `lib/gate.mjs` alone and mirrored in
  `githooks/pre-commit`: a new module would move the path, not remove it.
- **A test listing the modules allowed to start a process or read the home folder** (the audit's
  optional item for FP-005). Fourteen lib modules start a child process today; such a list is an
  inventory each new transport edits, not a rule anyone decided.

## Consequences

- An operator who removed the old hooks folder and left the key sees the line on every commit, in
  every repository on the machine, until the key is unset or corrected; the line names the command,
  as doctor's `gate-hand-on` warning does.
- A machine whose override log cannot be written says so on every use of GATE_OFF - at edit time,
  on every edit - where it claimed a record.
- A builder's refusal no longer tells an agent how to make the machine collect. An operator who
  means the machine to collect declares the role as before; the README's troubleshooting row still
  names `install-hooks.mjs --role collector`, for the operator.

## Revisit when

- A hook in the recorded folder is reported skipped as not executable (decision 3 leaves it quiet).
- The commit-time line is reported as noise for a folder that comes and goes - a removable drive, a
  network share: then the line moves to doctor alone.
- `evaluate`'s order changes so that the suite rule can meet an unknown list: decision 2's clause
  is then the answer, and the test that pins the order has to be rewritten with the new one.
