# ADR-0297 — Files are removed by unlink and rmdir, not by fs.rmSync

- **Date:** 2026-12-23
- **Status:** accepted; amended 2026-12-24 (what the test on `fs.rmSync` reads; what is said of a link, decision 2)
- **Area:** `lib/core.mjs` (`removeTree`, `removeFile`), every module of `lib/` and `bin/` that removes a file, and
  `test/harness.mjs`
- **Amends:** ADR-0185 (decision 4: what `removeRetrying` removes by)
- **Prompted by:** the phase-2 review of the tests and harness, round 7, 2026-12-23, finding 5

A bug fix under ADR-0117, done under the owner's instruction of 2026-11-06 and decisions of 2026-11-08: no flag, key,
check or file format is added.

## Context

On Windows, when `fs.rmSync` is refused a path, Node 24 before 24.22.0 turns the path into the system's ANSI code page
to word the error. A character that page lacks makes this throw inside Node: a Cyrillic account name on an English
Windows, or an emoji. The process ends, 3221226505, with no message, past every `catch` and exit handler. That is by
Node's source at 24.0.0, 24.13.1, 24.20.0 and 24.21.0; 25.9.0 has the same code there, and Node 22 has not.

By run on 24.20.0, with no kit code, it ends so for a folder another program stands in, and for a single file another
program holds open. Where the page has the characters, the same calls throw EPERM, which a caller can catch.

The test harness removes its scratch as the process exits, and says that a folder that will not go must not fail the
run. Under such a path one program a test had left standing in its folder made a green run exit 3221226505. The commit
gate removes its scratch by the same call, and would have ended with no verdict.

## Decision

1. **`removeTree` and `removeFile` in `lib/core.mjs` take the place of `fs.rmSync`** in the kit and in the harness. As
   before, nothing there is no failure, a read-only file goes, and a refusal is thrown with its code, after as many more
   tries as the caller asks for.
2. **A link that stands there is removed as a link.** What a folder holds is read from its listing, in which Node marks
   every reparse point of Windows as a link. `lstat` calls a junction whose target is spelled by its volume a folder, and
   walked into, that is its target emptied. A plain folder with such a mark is one `rmdir` refuses as not empty, and it is
   walked into. (Corrected 2026-12-24: "no link is followed" was more than is held. One put in a folder's place between its
   listing and its removal is not guarded against.)
3. **A refused entry keeps the folders above it, and the rest goes.**

Pinned in `test/hardening.test.mjs` and `test/selftest-cli.test.mjs`. A test holds that no module of `lib/`, `bin/` or
`hooks/`, nor the harness, names `fs.rmSync` (corrected 2026-12-24), and `test/corpus.test.mjs` lists each call of the two
functions, as it listed each `rmSync`.

## Consequences

- A tree of 411 entries took 256 to 260 ms, where `rmSync` took 219 to 221 ms.
- The tests' own removals still call `fs.rmSync`. One that is refused under such a path still ends the run.

## Rejected alternatives

- **Require Node 24.22.** Node 24.0 to 24.21 are installed on operators' machines, and the fault is met in one state
  only.
- **Call `rmSync` where the path is safe.** Which characters are is the system code page's to say, and Node has no way
  to ask it.
- **`fs.promises.rm`.** The harness removes its scratch in an exit handler, which cannot wait.
- **Remove in a child process,** so that the crash ends only the child. A node start for each removal, and a program
  more that stands in a folder.

## Trigger to revisit

The oldest Node the kit takes has the fix, and so has every later one.

## Amendment, 2026-12-24 - the test reads for the name, in the folders it says

The phase-2 review of the tests and harness, round 8 (2026-12-24), finding 11. A test and words; the kit does what it did.

The test looked for a call of `rmSync`. `removeRetrying` had held it as the default of a parameter, `rm = fs.rmSync`, and
with that put back the test stayed green, and so did the lists of `test/corpus.test.mjs`. It looks for the name now. The
words said "the kit", and the test reads `lib/`, `bin/`, `hooks/` and the harness. `examples/`, which is deployed too, it does
not read: a maintainer's script there, `release-evidence/build.mjs`, calls `fs.rmSync` twice.
