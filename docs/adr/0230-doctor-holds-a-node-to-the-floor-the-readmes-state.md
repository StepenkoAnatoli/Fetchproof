# ADR-0230 — Doctor holds a Node to the floor the READMEs state; four commands, not every one, refuse below 22

- **Date:** 2026-11-09 (amended the same day, on 2026-11-14, 2026-11-15 and 2026-12-24, below)
- **Status:** accepted
- **Area:** `fetchproof/lib/runtime.mjs` (`nodeLine`, `belowStatedFloor`, `STATED_NODE_FLOOR`), the
  `node` finding in `doctor`; the comment above selftest's own refusal (`fetchproof/bin/selftest.mjs`);
  the comment on the ZIP reader's CRC table (`fetchproof/lib/artifact-zip.mjs`)
- **Prompted by:** the review of #442, finding 1 - its doctor half (its `zlib.crc32` half was fixed by
  the ZIP reader's table, ADR-0200 decision 3); the independent audit of 2026-11-04, section 14, item 30
  ("which code path enforces the Node floor the README states")
- **Refines:** ADR-0159 (doctor follows the floor it set), and corrects its "the hard floor every
  command refuses below" by a dated section there
- **Freeze (ADR-0117):** a bug fix: doctor's `node` finding exists, and it now fails where the READMEs
  already say the kit is not supported; no new command, flag, configuration key, file format or check.
  Read either way, lifted for this item by the owner's instruction of 2026-11-06 to do every fix the
  audits found (`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the decisions of
  2026-11-08 (D4: keep the freeze, record each lift).

## Context

ADR-0159 put the floor the README states at "Node 22.22.1+ or 24+", because 22.13.0 to 22.22.0 read
`windows-1252` as Latin-1, and made doctor fail those builds. Both READMEs and CONTRIBUTING.md state that
floor. Doctor's `nodeLine` failed a Node below major 22 and, on the 22 line, only the builds with the
defect (`nodeDecodesWindows1252`): probed on the library at 81b35c5, 22.0.0, 22.1.0, 22.2.0 and 22.12.0
passed. So doctor said READY on a Node the READMEs call too old, and below 22 its finding said "this kit
needs 22 or newer", not the floor they state.

The review of #442 found what that costs. Node added `zlib.crc32` in 22.2.0, and the ZIP reader had
started to call it, so on 22.0 and 22.1 every package read would throw (simulated there by deleting the
function, not run on such a build), with neither doctor nor `checkNode` saying a word. The reader now
carries a table where zlib has none (ADR-0200), and that review's grep found nothing else newer than
22.0 in `lib/` or `bin/`. CI runs the suite on the newest 22 only (`node-version: '22'`), and on 24 and
26: no older 22 build is tested.

The audit asked which code path enforces the floor the README states, and its greps found none (section
14, item 30). `checkNode` (major 22) runs in `requireRuntime`, which four of the 28 entrypoints besides
selftest call - `artifact`, `collect-remote`, `disclosure` and `mcp-server`, exit 3 - and selftest calls
it itself, exit 2. None of the other 24 refuses: doctor reports the Node line, and the rest -
`preflight`, `gate`, `research`, `decompose` and `handoff` among them - do not check it. Yet the comment
above selftest's refusal said "the kit's commands refuse below it by name", and ADR-0159 called
`checkNode` "the hard floor every command refuses below" and rejected raising it because it "would
refuse `doctor` too, and the gate, the handoff and the builder commands" - none of which calls it.

## Decision

1. **`nodeLine` fails any Node below 22.22.1 and names the floor the READMEs state.** The rule is
   `belowStatedFloor` - below 22, or a 22 before 22.22.1 - and the words are `STATED_NODE_FLOOR`, "Node
   22.22.1+ or 24+", as the READMEs write them. A build from 22.13.0 to 22.22.0 keeps the defect as its
   reason (ADR-0159). A 22 before 22.13.0 is named as below the stated floor, a build CI does not test,
   with ADR-0159's fix: 22.22.1 or newer on the 22 line, or 24. Below 22 the finding names the same floor:
   it said "22 or newer", and a reader who installed 22.0 on those words would be failed by the next run
   of doctor. A support-policy test holds both READMEs, CONTRIBUTING.md and doctor to one floor.
2. **An odd line keeps ADR-0046's warning.** 23 sits between the two halves of "22.22.1+ or 24+", but it
   is not below 22.22.1, and failing it would reverse ADR-0046's choice to report an odd line as
   short-lived rather than fail it; 25 gets the same warning. Nothing about the odd lines changes here.
3. **`checkNode` stays at major 22.** It is the floor `requireRuntime` and selftest refuse below, and
   raising it is the alternative ADR-0159 rejected: the owner's question, below.
4. **The selftest comment says what is true:** below major 22 four commands refuse by name, exit 3,
   through `requireRuntime` - artifact, collect-remote, disclosure and mcp-server; doctor fails any Node
   below the stated floor; the other commands do not check. A selftest-cli test reads that list and the
   entrypoints that call `requireRuntime`, and fails when they differ either way. ADR-0159 is corrected
   by a dated section; it is outside the archive ADR-0028 records, so it may change.

This does not reopen ADR-0046's rejected "raise the floor to 22.21". That alternative would have refused
every older 22, for the proxy's sake, on machines that have no proxy. This refuses nothing - every
command still starts - and the floor doctor reports is the one the READMEs have stated since ADR-0159,
not a new one. The proxy finding stays a warning, as ADR-0046 decided.

## Rejected alternatives

- **Raise `checkNode` to 22.22.1 as well** (the review's smallest fix named both checks). The
  alternative ADR-0159 rejected; reversing it is the owner's to decide, so it is the open question
  below, not taken here.
- **Every entrypoint calls `requireRuntime`, so that "the kit's commands refuse" is true** (the other
  way to make the comment true). A refusal added to 24 commands, `preflight`, `gate` and `research`
  among them: a change in each, against the per-command rule `runtime.mjs` was written to (each
  entrypoint asks for what it uses). At major 22 it would not touch the builds this is about either; at
  22.22.1 it is the owner's question below.
- **Warn, not fail, on 22.0.0 to 22.12.0**, which decode `windows-1252` right. A warning leaves doctor
  READY on a Node the READMEs say the kit needs for everything, the gap the review found; 22.0 and 22.1
  lacked an API the kit called, with nothing to say so. The stated floor is one number to a reader, and
  a doctor that passes below it makes two.
- **Fail only below 22.2** (the review's smallest fix). It closes the `zlib.crc32` gap, which the table
  has closed already, and leaves 22.2 to 22.12 passing below the stated floor.
- **State the floor the code enforced instead** ("22.0 to 22.12, 22.22.1+ or 24+"). It promises builds
  nothing tests, and makes the floor three ranges.
- **Keep "22 or newer" below 22.** It takes in builds doctor now fails.

## The owner's open question

Should `checkNode` rise to 22.22.1? ADR-0159 rejected that because it would refuse doctor, the gate, the
handoff and the builder commands; none of them calls `checkNode` (the amendment there). Raised, it would
refuse `artifact`, `collect-remote`, `disclosure`, `mcp-server` and selftest on 22.0.0 to 22.22.0, and
nothing else. It would not stop a capture on an affected build: `research` and `decompose`, which decode
fetched pages on this machine, do not call it. The choices: (a) leave it at 22 - doctor reports the
stated floor, and only those four commands and selftest refuse, below 22 (this ADR); (b) raise it in the
four and selftest; (c) raise it and add `requireRuntime` to the collecting commands, so no capture is
taken on an affected build - ADR-0159's own reopening condition, taken before it is met; (d) every
entrypoint refuses below the stated floor. Until the owner answers, (a).

## Consequences

- On 22.0.0 to 22.12.0 doctor reports one blocker, `node`, and exits 1 where it said READY. Every
  command still starts there.
- The ZIP reader's table (ADR-0200 decision 3) stays: `checkNode`, and every command that does not call
  it, still start on 22.0 and 22.1. ADR-0200 called the gap between the documented and the enforced floor
  a follow-up; this is its doctor half.
- CI's Node lines, and this machine's 24.20.0, are at or above the stated floor: no test that runs doctor
  on the Node it runs on changes its verdict.
- Tests: three added, each failing on 81b35c5 - in the runtime group (`nodeLine` below 22.22.1, at it, on
  24 and on 23), the selftest-cli group (the comment's list against the callers of `requireRuntime`) and
  the support-policy group (the floor the documents state against doctor) - and one changed in the doctor
  group, where 22.12.0 had to pass and now has to fail.

## Trigger to revisit

- The owner answers the question above: (b), (c) or (d) supersedes decision 3, and the selftest comment's
  list moves with the callers of `requireRuntime` (its test fails until it does).
- A defect found on a build at or above the stated floor: the floor moves, and the support-policy test
  moves the READMEs and doctor together.
- Node 22 reaching end of life (2027-04-30, ADR-0046's trigger): the stated floor becomes 24, and
  `belowStatedFloor` and `STATED_NODE_FLOOR` with it.

## Amendment, 2026-11-09 - `checkNode`'s advice names the floor doctor holds

The fresh-eyes review of the transport fixes (2026-11-09), F4, found decision 1's words left in the other
message. `checkNode` stayed at major 22, as decision 3 says, and its advice to a Node below it stayed
"install Node 22+ from nodejs.org, then reopen the terminal", which artifact, collect-remote, disclosure,
mcp-server and selftest's refusal print. Since decision 1 doctor fails 22.0 to 22.22.0, so a reader who
followed that advice was failed by the next run of doctor: the alternative this ADR rejected for doctor's
own finding, keeping "22 or newer" below 22, left in place in `checkNode`. The advice is now
`INSTALL_STATED_FLOOR`, the words `nodeLine` gives a 22 below the stated floor: "install Node 22.22.1 or
newer on the 22 line, or Node 24 (Active LTS) from nodejs.org, then reopen the terminal". Its reason,
"this kit needs 22 or newer", still names the floor the command enforces. Decision 3 and the owner's open
question stand: the words changed, not the floor. A support-policy test holds the advice to the floor
doctor passes.

## Amendment, 2026-11-14 - the advice names no release phase, and the proxy advice names the stated floor

The phase-2 review of the transports, round 2 (2026-11-14, read at `83db928`), F11 (a regression of
`83db928`, words) and F12 (words), each checked again at `6295664`.

1. **No phase in the advice** (F11). The amendment above put "Node 24 (Active LTS)" into `checkNode`'s
   advice, beside the copies `nodeLine` already had. Node 24 entered maintenance on 2026-10-20 and Node 26
   has been the Active LTS since 2026-10-28 (nodejs/Release, `schedule.json`, read 2026-11-14), so the
   advice stated a false phase and left out the line CI runs beside 24. `INSTALL_STATED_FLOOR` is now
   "install Node 22.22.1 or newer on the 22 line, or Node 24 or 26, from nodejs.org", and an odd line is told
   to "move to Node 24 or 26". A phase changes on the schedule's dates, and a message the kit prints for
   years would be wrong again on the next one.
2. **The proxy advice names the stated floor** (F12). Doctor's warning for a Node that cannot use the
   configured proxy, and `honourEnvProxy`'s line in `collect-remote`, `disclosure` and `mcp-server`, said
   "upgrade to Node 22.21 or later on the 22 line, or to 24 or 26" - the floor of the proxy switch, which
   takes in 22.21.0 to 22.22.0, builds decision 1 fails and that capture windows-1252 pages as control
   characters (ADR-0159). Both now give `INSTALL_STATED_FLOOR`. `nodeHonoursEnvProxy` still judges the
   switch from 22.21: a fact about Node, not advice.

A support-policy test holds every version a kit message advises to `nodeLine`, and refuses a phase in any
of them.

Rejected:

- **"Node 24 or 26 (LTS)".** Both are LTS lines today; "LTS" alone is a phase as well, and a line ends its
  LTS on the schedule's dates too.
- **The phase read from the schedule at run time.** The kit does not reach the network to print advice, and
  a copy of the schedule would go stale the same way.
- **Keep "22.21" for the proxy line, as the switch's floor.** The reader is told what to install; a build
  that honours the proxy and fails doctor is not one to install.

## Amendment, 2026-11-15 - the floor's second half is 24.13.1, not 24

The phase-2 review of the transports, round 3 (2026-11-15, read at `ca9b960`), F2 (medium): doctor passed Node
24.0.0 to 24.13.0, whose `TextDecoder` reads windows-1252 as Latin-1 - the defect ADR-0159 names on the 22 line -
and the floor every document states, "Node 22.22.1+ or 24+", took them in. This ADR's second trigger fired: a
defect on builds at or above the stated floor.

Node's changelogs: the Latin-1 fast path (#55275) landed in 23.4.0 (2024-12-10) and 22.13.0 (2025-01-07), so the
24 line had it from 24.0.0; the windows-1252 decoder that replaced it (#60893) landed in 25.4.0 (2026-01-19),
24.13.1 (2026-02-10) and 22.22.1 (2026-03-05). `lib/internal/encoding.js` holds the fast path at v24.0.0, v24.6.0
and v24.13.0 and not at v24.13.1 or v24.20.0 (read 2026-11-15), and Node's issue #59515 measured the wrong
decoding on 24.0.0 to 24.6.0. So:

- the floor is "Node 22.22.1+ or 24.13.1+" (`STATED_NODE_FLOOR`), in both READMEs, CONTRIBUTING and doctor's
  finding, and the support-policy test reads its second half as a build, the build below each half failing;
- `nodeDecodesWindows1252` is wrong for 22.13.0 to 22.22.0, 23.4.0 on, 24.0.0 to 24.13.0 and 25.0 to 25.3, and
  `nodeLine` fails those builds for the defect (ADR-0159, amended the same day);
- `INSTALL_STATED_FLOOR` reads "install Node 22.22.1 or newer on the 22 line, Node 24.13.1 or newer on the 24
  line, or Node 26, from nodejs.org", and an odd line is told "move to Node 24.13.1 or newer on the 24 line, or
  Node 26": "Node 24" in the advice took in the builds doctor now fails.

Decision 3 and the owner's open question stand: `checkNode` refuses below major 22 only.

Rejected:

- **State 24.13.1 in doctor alone, and keep "24+" in the documents.** The rule of this ADR is one floor, stated
  where it is read and held by doctor.
- **Name the 24 line's floor without a patch number ("24.14+").** 24.13.1 is the first good build, and a floor
  that leaves it out fails a Node the kit can use.

## Amendment, 2026-12-24 - a Node that cannot run the kit is told which one it needs, by every command

On Node 18 every command ended in `SyntaxError: Invalid regular expression flags` and a stack. Node reads every module a
command imports before it runs the first of them, and `render.mjs` wrote out two regular expressions with the `v` flag, new
in Node 20. `artifact-zip.mjs` imported `hash` from `node:crypto` by its name, which ends a command the same way before
20.12, and on 21.0 to 21.6 (Fable's review, 2026-12-24, F-105).

1. **`lib/require-node.mjs` is the first import of every file in `bin/` and of the edit hook.** Where Node lacks what the kit
   calls, `crypto.hash`, it says `node X; this kit needs 22 or newer` and what to install, and exits 3, as `requireRuntime`
   does. `lib/node-floor.mjs`, which imports nothing, holds the rule (`nodeCannotRun`) with `checkNode` and its words.
2. **`bin/gate.mjs` asks before it loads the kit, and exits 2**, so the machine's posture decides, as for a kit that cannot
   load (ADR-0214). The edit hook had ended with an error, and still does: only its words are new.
3. **From 20.12 up to 22 nothing changes.** The commands start there as they did. Doctor, selftest and the four commands
   name the floor, and the owner's open question stays open.
4. **No module of the kit holds what ended a command on Node 18:** a regular expression with the `v` flag written out, or a
   builtin's export imported by a name that Node lacks. The two expressions are built as the module runs, and
   `crypto.hash` is taken from the module's default export. A test in the runtime group holds this, and the first import
   of each command. A Node before 16 cannot read the kit's syntax at all (`??=`), and still ends in a syntax error.

The freeze (ADR-0117) is lifted for it by the owner's decision of 2026-12-24: everything the review found is fixed
(`fetchproof-audit-rest-owner-decisions.md`).

Rejected:

- **Every command calls `requireRuntime`.** It would refuse 20.12 to 21, where the commands work: the owner's question.
- **A CI leg on Node 18.** A whole leg for one message. The test reads the sources instead.
