# ADR-0247 — A live collect asked for under the suite's runner is reported as not run, and the runner still removes the keys

- **Date:** 2026-11-09
- **Status:** accepted
- **Area:** `fetchproof/test/live-collect.test.mjs` (the test it registers when it does not run the
  live collect, and its header); `fetchproof/test/selftest-cli.test.mjs` (a run asked for it);
  `fetchproof/README.md` (Tests); `docs/validation-2026-09-20-search-fetch-seam.md` (a dated note
  under the command it gave); the `serpapi.mjs` row of `docs/ARCHITECTURE.md`
- **Prompted by:** the fresh-eyes review of the test-runner fixes (2026-11-09), finding 6
- **Keeps:** [ADR-0123](0123-the-suite-describes-the-kit-not-the-machine.md) as it is - the runner
  removes the vendor keys and gives the run a scratch home - and applies
  [ADR-0108](0108-a-local-run-may-waive-unsupported-tests.md) to one more case. No decision of
  either is reversed.
- **Freeze (ADR-0117):** a test and its words. No command, flag, configuration key, file format or
  check is added to the kit.

## Context

`test/live-collect.test.mjs` drives `bin/research.mjs` through a real collecting run, against the
real providers, and asserts that the search came off its own meter and not the fetch budget - the
one claim of ADR-0027 that no stand-in can prove. It is opted into: with `FETCHPROOF_LIVE=1` and a
SerpAPI key it can read, it registers the two live tests; otherwise it registers one test that
asserts its gate is shut for the right reasons. Its header gave the way to run it,
`FETCHPROOF_LIVE=1 SERPAPI_API_KEY=... node fetchproof/bin/selftest.mjs`, and so did the validation
record of 2026-09-20, which ran it for real that day.

Since 2026-10-02 the runner removes `FIRECRAWL_API_KEY`, `SERPAPI_API_KEY` and `TAVILY_API_KEY`
before the first test, and points `HOME` and `USERPROFILE` at a scratch folder, so no machine
config and no Firecrawl CLI login is read (ADR-0123). It keeps the live-test opt-ins
(`FETCHPROOF_LIVE*`). So under the runner the opt-in arrives and the key never does: the file
registered its OFF test, which passed, and an operator who asked for the live run read
`all tests passed`, exit 0, having run nothing live. No other route ran it: a test file run on its
own queued its tests and ran none, and since the fixes for the independent audit of 2026-11-04
(FP-013) it refuses. So nothing has run the live branch since the scrub. Reproduced at 296e3e7 with the runner's own scrub, evaluated from `bin/selftest.mjs`'s
text, and a stand-in key: `FETCHPROOF_LIVE` kept, the key removed, "ok live-collect > LIVE COLLECT
is opt-in, and is currently OFF", nothing blocking.

## Decision

1. **Asked for and not able, the test says so.** When `FETCHPROOF_LIVE` is `1` and no SerpAPI key
   reaches the file, the one test it registers - "LIVE COLLECT was asked for, and cannot run without
   a SerpAPI key" - still asserts the gate's logic, then reports UNSUP `NO-LIVE-KEY`, naming the
   runner's scrub and this ADR. An UNSUP is not a pass: the run exits 1, `FETCHPROOF_ALLOW_UNSUP=1`
   waives it on a local run and lists it (ADR-0108), and at the commit gate it is not red
   ([ADR-0120](0120-a-red-suite-blocks-a-commit-in-the-kits-own-checkout.md)).
2. **Not asked for, nothing changes.** The OFF test keeps its name and passes; CI, which sets no
   opt-in, runs what it ran, and the suite's count is the same.
3. **The runner still removes the keys and gives the run its scratch home**, an opted-in run
   included. The live branch is kept as written, for whichever route the owner decides on.
4. **The words say it.** The file's header, the kit README's Tests section and the `serpapi.mjs`
   row of the map say that the opt-in cannot turn on under the runner; the validation record keeps
   the command it ran with on 2026-09-20 and gains a dated note under it.
5. **Pinned** (`test/selftest-cli.test.mjs`): `selftest.mjs live-collect` with `FETCHPROOF_LIVE=1`,
   no vendor key and a home of its own exits 1, prints the UNSUP line with `NO-LIVE-KEY` and the
   scrub, and never `all tests passed`. The child is given no key, so a runner whose scrub had
   broken still could not reach a vendor from this test.

## Rejected alternatives

- **Pass the keys through when `FETCHPROOF_LIVE=1`** (keep `SERPAPI_API_KEY`, or the real home,
  for a run that opted in). It reverses ADR-0123's decision for every run that sets the variable,
  which is the owner's call and not a test fix's. The commit gate runs the suite with the
  committer's environment (ADR-0120), so an operator who once exported `FETCHPROOF_LIVE=1` and a
  key would spend credits on every commit that stages `fetchproof/`. And the key alone does not
  reach the live run: it reads the Firecrawl CLI's login, which lives in the home the runner
  replaces - passing that is passing the whole of what ADR-0123 isolates.
- **Correct the header and leave the OFF test passing.** An operator who asked for the live run
  would still read `all tests passed`: the false green ADR-0021 and ADR-0108 exist to prevent.
- **FAIL instead of UNSUP.** Nothing in the kit was found wrong; and a committer with the opt-in
  exported would be blocked at every commit by a setting, where an UNSUP is reported at the gate
  and blocks a full run and CI.
- **A route of its own for the live run** - a script beside the runner that loads this one file
  with the keys. A new command under the freeze, and a decision about how keys reach a test: the
  owner's.
- **Remove the live branch, or the file.** It is the only check that the two meters are separate.
  That no route runs it now is a reason to say so, not to delete what the owner may want to run.

## Consequences

- An opted-in run under the runner ends `No test failed. 1 test could not run on this host, and
  an incomplete run is not a pass`, with `NO-LIVE-KEY` and its reason, where it ended
  `all tests passed`. Without the opt-in, nothing a run prints changes.
- The separate-meters claim stays unproven by any route the repository offers until the trigger
  below fires; the validation record of 2026-09-20 remains its last live measurement.

## Trigger that would reopen this

The owner decides that a live run may carry keys - through the runner, or by a route of its own -
or ADR-0123 is superseded. The live branch then runs again, and this UNSUP becomes the case of an
opt-in with no key, which is what it says.

## Amendment, 2026-11-13 - the keys go in any letter case, and the pin's child can spend nothing

The phase-2 review of the tests and harness, round 2 (2026-11-13), finding 1. A bug fix under ADR-0117, done under the
owner's instruction of 2026-11-06 and decisions of 2026-11-08: no flag, check, code, exit or file format is added.

"Under the runner the opt-in arrives and the key never does", and decision 5's "a runner whose scrub had broken still
could not reach a vendor from this test", were untrue on Windows. The runner (ADR-0123) and decision 5's test removed the
keys by their exact names, and Windows reads `serpapi_api_key` as SERPAPI_API_KEY: the key reached the child,
`liveEnabled()` read it, the two live tests registered, and the first failed "the fetch provider is not authenticated" -
or, with the Firecrawl key spelled so as well and its CLI on PATH, ran a real collection at every full run. Reproduced
with a stand-in under the lower-case name and a PATH holding nothing: the old runner registered the live tests and
failed that way, and no CLI was run.

1. ADR-0123's runner removes a key or a kit variable in any letter case (amended the same day).
2. Decision 5's child is given none of the parent's names whose upper case ends `_API_KEY` or begins `FETCHPROOF_`, a
   home of its own, and a PATH holding nothing, so no vendor CLI can run from it whatever the parent holds or the
   runner does; and a stand-in, not a key, under the lower-case name, which the runner must remove as Windows reads it.
   The UNSUP line it asserts is unchanged.
3. The header of `live-collect.test.mjs` and the kit README's Tests say the keys go in any letter case.

Rejected: **a list of the variables the child keeps** (what a node child needs, and nothing else). Stronger only against
a key name the kit does not read; and a list that leaves out a variable some platform's node needs fails the test on
that CI leg, which no run here can show.

## Amendment, 2026-11-14 - every run the runner lets start has its scratch home

The phase-2 review of the tests and harness, round 3 (2026-11-14), finding 3. A test's words are made true by ADR-0123's
amendment of the same day, which lifts the freeze for the runner's refusal; nothing in this record's test changes.

Decision 3's "the runner still removes the keys and gives the run its scratch home", and the UNSUP text that says so -
"gives the run a scratch home, so no machine config or Firecrawl login is read either" - were untrue when the temp
folder could not be used: the runner went on with the operator's own home, where the Firecrawl CLI keeps its login. Such
a run is refused now, before any test (ADR-0123, amended 2026-11-14), so the text is true of every run that prints it.

## Amendment, 2026-11-15 - two tests no longer turn a host without Python red under the opt-in

The phase-2 review of the tests and harness, round 4 (2026-11-15), finding 1. Test mechanics under ADR-0117: nothing in
this record's test, the runner or the opt-in changes.

Decision 1 says the UNSUP an opted-in live run reports is waived by `FETCHPROOF_ALLOW_UNSUP=1` on a local run and is
not red at the commit gate. On a host without Python 3.11+ the run was red there all the same, with two failures:
support-policy's Node-floor and result-file tests ran canonical-float-policy, which needs Python, in a child runner
whose environment leaves out the opt-in, so each child blocked on its unsupported tests and exited 1 - under the
opt-in, and at the commit gate, which sets it - and the two failures named the runner, not the missing Python. They run
`ordering` now, a group with no host prerequisite; the opt-in test keeps canonical-float-policy, which it needs.
selftest-cli runs support-policy as such a host does, under the harness's no-Python seam and the opt-in: exit 0,
0 failed, "all tests passed" - support-policy has no unsupported test of its own, so nothing is waived. ADR-0108 is
unchanged.

## Amendment, 2026-11-27 - the gate's run loses the harness's seams, not the live opt-in

The phase-2 review of the tests and harness, round 5 (2026-11-27), finding 3, read against this record. Nothing in this
record's test or decision changes.

The first rejected alternative says that the commit gate runs the suite with the committer's environment (ADR-0120). It
runs it now without the harness's `FETCHPROOF_TEST_*` seams but the watchdog (ADR-0120, amended 2026-11-27): a seam left
in the committer's shell made the gate waive tests that host can run. `FETCHPROOF_LIVE` is not a seam and still reaches
the gate's run, so what that alternative says of an operator who exported it holds; and decision 1 stands - asked for
with no key, this record's test asserts the gate's logic before it reports UNSUP, so the waiver the gate gives it hides
nothing the test would assert.
