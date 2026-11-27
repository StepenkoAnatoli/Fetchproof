# ADR-0159 — The 22 line starts at 22.22.1, because 22.13.0 to 22.22.0 lose windows-1252

- **Date:** 2026-10-11
- **Status:** accepted
- **Area:** `lib/runtime.mjs` (`nodeDecodesWindows1252`, `nodeLine`), the `node` finding in
  `doctor`, the README's Node requirement.
- **Refines:** docs/decisions/2026-09-27-node-support (the floor is 22, the proxy flag needs
  22.21). Those decisions stand; this one adds a later floor on the 22 line for a different
  reason.

## Context

The kit decodes a fetched page by its declared charset (G7, 2026-10-03): a `windows-1252`
page keeps its euro sign, curly quotes and dashes, where every body had been read as UTF-8.
That reading is Node's `TextDecoder`. On Node 22.13.0 through 22.22.0 `TextDecoder` reads
`windows-1252` as plain Latin-1 (nodejs/node#60888, a regression that shipped after the 22
line went LTS; fixed by nodejs/node#60893 and backported), so bytes 0x80-0x9F come back as C1
control characters. A page captured on such a build loses those characters with no warning,
the capture is hashed into the ledger as fetched, and the suite's two G7 decoding tests go
red (found 2026-10-11, #282, on a container's Node 22.22.0: 1785 passed, 2 failed, the same
on an untouched `main`).

Measured on 2026-10-11, byte 0x80 under the `windows-1252` label: 22.12.0 right; 22.13.0,
22.21.0 and 22.22.0 wrong; 22.22.1, 22.22.3, 22.23.0, 22.23.3 and 24.21.0 right; 20.20.0
wrong and below the floor anyway.

The kit's floor admitted those builds. `REQUIRED_NODE_MAJOR` is 22, `nodeHonoursEnvProxy`
asks for 22.21 and reports the proxy flag separately, and `nodeLine` reported 22.21 and
22.22.0 as `pass`. CI never met the defect: `setup-node` resolves `'22'` to the newest 22.x,
which was 22.23.3 that day. So `doctor` said READY on a machine that cannot keep a euro sign.

## Decision

`nodeLine` reports a 22 from 22.13.0 up to and including 22.22.0 as `fail`, naming the defect
(the upstream issue) and the first good build (22.22.1 or newer on the 22 line, or 24). The
rule is `nodeDecodesWindows1252`, a version rule like `nodeHonoursEnvProxy`, documented with
the measurements above. The README's requirement reads "Node 22.22.1+ or 24+". The G7 tests
stay as they are: they are right to fail on those builds.

The hard floor every command refuses below (`checkNode`, major 22) does not move: it would
refuse `doctor`, the command that explains the finding, and the kit's commands other than
collection are unaffected by the defect. A Node release update, which the freeze admits
(ADR-0117); no new command, flag, key, format or check.

## Rejected alternatives

- **Decode 0x80-0x9F by a table when the label is windows-1252 and the decoder returns a C1
  control for 0x80.** Works on every Node, but it is a transport change behind a runtime
  probe - a second decoder beside the one the kit trusts, and under the freeze it reads as
  a feature. If the kit ever needs to run on such a build it is the remedy to take, as a
  new ADR.
- **Refuse those builds in `checkNode`, so every command exits 3 up front.** It would refuse
  `doctor` too, and the gate, the handoff and the builder commands, which do not decode a
  fetched page. The finding belongs where the reader can see it.
- **Document only.** A README line and nothing in `doctor`: the kit would still say READY on
  a machine whose captures are silently wrong, the failure this kit exists to prevent.

## Reopens when

A capture is found on the ledger that was taken on an affected build - then the transport
has to refuse to fetch on one, not only `doctor` to report it. Or Node ships the same
regression on another line, when the rule gains that line's range.

## Amendment, 2026-11-09 - doctor holds a Node to the floor this ADR set, and four commands, not every one, refuse below 22

The review of #442 (finding 1, its doctor half) and the independent audit of 2026-11-04 (section 14,
item 30) found two gaps in this decision as written. ADR-0230 closes the first and records the second.

1. **Doctor passed a 22 older than the floor this ADR set.** `nodeLine` failed 22.13.0 to 22.22.0
   only, so 22.0.0 to 22.12.0 passed below the "Node 22.22.1+ or 24+" the README states - 22.0 and
   22.1 among them, which lack `zlib.crc32`, so that every package read would throw there until the
   ZIP reader carried a table (ADR-0200). The decision now reads: `nodeLine` fails any Node below
   22.22.1 and names that floor; a build from 22.13.0 to 22.22.0 keeps the defect as its reason.
2. **"The hard floor every command refuses below" is the floor four commands refuse below.**
   `checkNode` runs in `requireRuntime`, which four of the 28 entrypoints besides selftest call -
   `artifact`, `collect-remote`, `disclosure` and `mcp-server`, exit 3 - and in selftest, exit 2.
   None of the other 24 entrypoints refuses: doctor reports the Node line, and the rest do not check
   it. So the second rejected alternative's reason does not hold as written: raising `checkNode` would
   not refuse doctor, the gate, the handoff or the builder commands, since none of them calls it. It
   would refuse those four commands and selftest. Whether to raise it is the owner's question
   (ADR-0230); `checkNode` stays at major 22 until it is answered.

## Amendment, 2026-11-15 - the defect is on the 24 line too, 24.0.0 to 24.13.0, and on the odd lines

This ADR's second reopening fired: Node shipped the same defect on another line. The phase-2 review of the
transports, round 3 (2026-11-15), F2 (medium), found doctor passing Node 24.0.0 to 24.13.0, whose `TextDecoder`
reads windows-1252 as Latin-1. The defect is one change, not a regression of the 22 line alone: the Latin-1 fast
path (#55275) landed in 23.4.0 and 22.13.0, so every 24.x had it, and the decoder that replaced it (#60893, the fix
the Context names) landed in 25.4.0, 24.13.1 and 22.22.1 (Node's CHANGELOG_V22 to CHANGELOG_V25, and
`lib/internal/encoding.js` at those tags, read 2026-11-15). The Context's measurement of 24.21.0 was of a build
after the fix. `nodeDecodesWindows1252` is wrong for 22.13.0 to 22.22.0, 23.4.0 on, 24.0.0 to 24.13.0 and 25.0.0 to
25.3.x, and `nodeLine` fails each by the defect, its fix naming the builds that keep a euro sign
(`INSTALL_STATED_FLOOR`); the README requirement reads "Node 22.22.1+ or 24.13.1+" (ADR-0230, amended the same
day). The first reopening - a capture taken on an
affected build - is not met, and the transport still does not refuse to fetch on one.

## Amendment, 2026-11-26 - on a build that loses windows-1252, a capture that holds the lost bytes is graded partial

The phase-2 review of the transports, round 4 (2026-11-26, read at `9249599`), F2 (low, pre-existing): on a Node that
reads windows-1252 as Latin-1 - the builds the amendment above names, which doctor fails - the keyless route still
captured a windows-1252 page with C1 control characters where its bytes 0x80 to 0x9F, its euro signs, curly quotes and
dashes, stood, graded it full and hash-chained it. Only doctor asks the Node version; research, decompose,
research-run and auto-collect do not, and the ledger records no Node version, so such a capture cannot be told from
another afterwards. The review asked whether a standing deferral should be acted on; the owner's decision of
2026-11-26 - every finding that holds in the transports' last round is fixed - answers it.

`decoderFor` takes the version of the Node whose `TextDecoder` decodes - the fetch child's own - and, when the decoder
is windows-1252 (declared so, or by a label WHATWG reads as it, such as iso-8859-1 or latin1), the body holds a byte
from 0x80 to 0x9F and `nodeDecodesWindows1252` is false for that version, names a fallback: "the page declares
charset "windows-1252" and node 24.6.0 decodes windows-1252 as Latin-1 (nodejs/node#60888) - its bytes 0x80 to 0x9F,
where the euro sign, the curly quotes and the dashes stand, read as control characters". The keyless route grades a
capture with a named fallback partial, as it grades every other (ADR-0274, rule 1). The rule is the one doctor's
`nodeLine` reads, so the two cannot disagree about a build. A body without such a byte decodes alike on every build,
and is judged as before.

This does not reverse the Decision: the transport still fetches on such a build, with the decoder the kit trusts; the
first rejected alternative, a table for 0x80 to 0x9F, stays rejected; and the first reopening, refusing to fetch on
an affected build, is not taken.

Rejected:

- **Refuse to fetch on an affected build** (the first reopening's remedy). Its trigger, a capture found on the ledger
  from such a build, has not fired; a refusal would fail every page of a run on a machine whose operator did not run
  doctor, where partial keeps what arrived and says what it lacks.
- **Decode by the table** (the first rejected alternative), for the reason given there.
- **Name the fallback for every windows-1252 body on such a build.** A body with no byte from 0x80 to 0x9F reads the
  same in Latin-1 and in windows-1252: it is the page.

Consequences: on an affected build a windows-1252 page holding any of those bytes is captured partial and says why,
where it was full; on every other build nothing changes. Captures already collected keep their grade, and
preflight's verdicts do not move. Not covered: the browser route, which decodes in Chromium, not Node. Not checked: an
affected Node build - the test stands in its version, as the review's probe stood in its decoder.
