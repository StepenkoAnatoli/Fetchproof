# ADR-0108 — A local run may waive unsupported tests; CI never does

- **Date:** 2026-09-30
- **Status:** accepted
- **Area:** `bin/selftest.mjs`, `test/harness.mjs` (`findPython`)
- **Refines:** the UNSUP rule (a missing prerequisite is reported and blocks)

## Context

A prerequisite the host cannot provide - no Python, no git, no POSIX shell - is reported as
`UNSUP` with its reason and **blocks** the run. That rule exists because a test that returns
early on a missing prerequisite prints `ok` having asserted nothing.

A break-test on 2026-09-30 named the cost: a contributor without Python sees 18 unsupported
tests and exit 1 - what looks like a red build - on a change that has nothing to do with the
cross-language runners. The operator asked for an opt-in.

## Decision

- **`FETCHPROOF_ALLOW_UNSUP=1`** lets a run exit 0 when its only blockers are unsupported
  tests. A failed test is never waived.
- **It says so.** Each unsupported test is still listed, the last line reads
  `NOT a full pass: ... could not run on this host` instead of `all tests passed`, and the
  result file carries `unsupportedWaived: true`.
- **CI ignores it.** When `CI` is set (and not `false`), the opt-in has no effect and the run
  says `FETCHPROOF_ALLOW_UNSUP is ignored in CI`, so the merge check still blocks on a
  missing interpreter.
- **Tested on every platform** with a harness-only switch, `FETCHPROOF_TEST_NO_PYTHON=1`,
  which makes `findPython` report none. It lives in test code, not in the kit.

## Rejected alternatives

- **Make UNSUP non-blocking by default.** It would bring back the silent green the rule was
  written to stop.
- **Skip the Python tests when Python is missing.** Same false green, and nothing would say
  which checks did not run.
- **Honour the opt-in in CI too.** A runner image that lost Python would then pass the merge
  check without the cross-language agreement that CI exists to prove.

## Amendment, 2026-12-23 - an unsupported test names what a host lacks, never which platform it is

The phase-2 review of the tests and harness, round 6 (2026-12-23), finding 1. A bug fix in tests, under ADR-0117, done
under the owner's instruction of 2026-11-06 and decisions of 2026-11-08: no check, code or exit of the kit's changes.

The decision is about a prerequisite this host cannot provide and another host of its platform can: a Python, a git, a
browser. Seven tests asked for the platform itself - a Windows sh, a file system with mode bits - so each was UNSUP on
every host of the other one. CI runs both, and never waives (the decision), so no leg of it could have passed; by hand no
host got a full pass, which left the opt-in as the way to a green run, and the opt-in waives a Python that is really
missing too.

1. **A test whose case one platform alone can make asserts what the other one does**, and returns after that. Each of the
   seven does now: the commit hook's reader and `lib/machine.mjs` are held to one answer on each platform for a share, an
   unlisted drive and a device's prefix, and doctor and the hook's home are read on Windows as they are there.
2. **Pinned** (`test/repo-hygiene.test.mjs`): no test file asks which platform this is, itself or through a name it gives
   the question, as the condition of an UNSUP.

Rejected:

- **CI waiving an UNSUP whose reason is a platform.** A reason code any test could take, and the leg would pass with the
  test unrun: what the decision refuses.
- **Leaving such a test out on the other platform.** The same false green, and nothing would say which tests did not run
  (ADR-0021).
