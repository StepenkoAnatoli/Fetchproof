# ADR-0120 — A red suite blocks a commit in the kit's own checkout

- **Date:** 2026-10-01
- **Status:** accepted; amended, the last time 2026-12-25 (a result counts where the run ended as it
  says, a run ends as its verdict says, and what could not run is said); amended by ADR-0142 (the suite's budget is 185 minutes, the hook's
  watchdog in the kit's checkout is 11220 s, and `FETCHPROOF_GATE_TIMEOUT` governs both);
  superseded in part by ADR-0183 (the runner is the commit's, run in a scratch repository built
  from the index being committed, not the checkout's working tree)
- **Area:** `lib/gate.mjs` (the suite rule), `bin/gate.mjs` (the block's wording),
  `githooks/pre-commit` (the watchdog in the kit's checkout)
- **Lifts the freeze (ADR-0117)** for one item: this check.

## Context

"A red suite stops work" is rule 5 of the standing protocol, and it was prose: no check
judged it, on the principle that a gate that judges prose is a gate that will be wrong.

On 2026-10-01 an agent working in this repository committed twice while the suite was red,
in one afternoon. The first time, the chain that ran the suite read its result through a
pipe (`selftest.mjs | grep | tail`), which reports the last stage's exit code, so a red run
read as green and the commit was pushed. The second time, a helper printed "SUITE RED" and
the chain's `set -e` did not stop on it. Both commits were caught afterwards by the agent
reading its own output, not by anything in the repository. The rule was followed in spirit
both times - the suite was run - and failed in the one place that mattered: the decision to
commit was taken on a reading of the result, not on the result.

The gate already decides commits here. Preflight, the architecture-map rule and the
integrity rules all run from the pre-commit hook, and the suite reports its result as data
(`FETCHPROOF_RESULT_FILE`, written for CI) precisely so no reader has to scrape it.

## Decision

In the kit's **own checkout**, a commit that touches `fetchproof/` is allowed only when
the suite is green. The commit gate runs the checkout's `bin/selftest.mjs` and reads its
result file:

- the rule fires only where all four markers of the kit's checkout exist
  (`fetchproof/lib/core.mjs`, `bin/gate.mjs`, `bin/selftest.mjs`, `test/`). A scaffolded
  project has none of them, so no project built on the kit pays for a suite it does not
  own;
- only a commit staging a path under `fetchproof/` owes the suite. A docs-only commit, an
  ADR, a corpus commit, pass as before. With the staged list unknown (git could not list
  it) the suite is run, as the index is judged as a whole;
- the result is read from the file, not from stdout: an unsupported test (no Chromium, no
  Python - ADR-0108) is not red, so the run is given `FETCHPROOF_ALLOW_UNSUP=1`; a runner
  that produced no result is a block, never a pass, and so is one that did not finish in
  20 minutes, and so is a green run whose runner still exited non-zero (the README's test
  count is checked by the runner, after the tests);
- the suite does not inherit git's hook environment: `GIT_INDEX_FILE`, `GIT_DIR`,
  `GIT_PREFIX` and their kin are stripped, as the edit hook strips them, because a suite
  that inherited the index being committed would run every scratch repository's `git add`
  against it;
- the gate says on stderr that the suite is about to run, before the minutes of silence;
- the rule runs last, after preflight and the map rule, because it is the expensive one: a
  commit that would be refused for a cheaper reason never pays for the suite;
- the hook widens its watchdog to 1500 s in the kit's checkout, unless the operator set
  `FETCHPROOF_GATE_TIMEOUT`, which is theirs;
- the three overrides stay the three overrides. `git commit --no-verify` goes through and is
  recorded in `research/overrides.log`, as for every other block.

## Alternatives rejected

- **Keep it prose.** It was prose, and it held for the agent's judgment but not for the
  agent's shell: both bad commits came from a chain that misread an exit code, and prose
  cannot read an exit code. The principle behind "no check judges prose" is intact - this
  check judges a result file, not a sentence.
- **CI only.** CI did catch both; after the push, on a branch, with the bad commit already in
  history and one of them already force-replaced. The rule says a red suite stops work, not
  that it stops a merge.
- **Run the suite in every gated project.** No other project has this suite, and a gate
  that ran an arbitrary project's test command would be a new configuration key and a
  new way to run code from a commit hook. The scope is the four markers, and nothing
  configurable.
- **Every commit in the checkout, docs included.** A changelog line does not break a test,
  and a hundred seconds per ADR is the cost that gets a gate turned off.
- **A separate hook or script, outside the gate.** The gate is where this repository
  decides commits, and its overrides are the ones that are recorded.

## Consequences

- A commit touching `fetchproof/` in this checkout costs the suite's run (about 100 s on
  a laptop, longer on a slow runner) before it is allowed. That is the price, and it is
  paid only by the commits that can break the suite.
- The block names the count: "the suite is red: N failed, M passed", and the fix is the
  suite's own command. `--no-verify` still works and is still recorded, so a deliberate
  commit on a red suite (pinning a defect, say) is possible and visible.
- The deployed kit (`~/.agents/fetchproof`) must carry this version of `lib/gate.mjs`
  for the hook to enforce it: the hook runs the deployed gate against the checkout.
- `template/AGENTS.md` does not change: scaffolded projects carry rule 5 as prose, as
  before, because the check does not apply to them.

## Amendment, 2026-11-09 - `--no-verify` records nothing

The decision's last item says that `git commit --no-verify` "goes through and is recorded in
`research/overrides.log`, as for every other block", and the consequences that it "still works and
is still recorded". It records nothing: `--no-verify` skips the hook, and a hook git did not run
writes no line, so the log holds nothing for such a commit. The suite rule's own block says so - its
fix ends "git commit --no-verify overrides, and records nothing - say so in your reply" - as
AGENTS.md and preflight's `gate-integrity` pass do. A deliberate commit on a red suite is still
possible; what makes it visible is its author's reply and commit report, not the log. The rest of
this decision stands.

Found while fixing the GATE_OFF reason's claim of a record (independent audit 2026-11-04, FP-083
(H-2); ADR-0225), by reading the other claims of what is recorded; ADR-0081 and ADR-0093 carry the
same correction.

## Amendment, 2026-11-13 - a README with no count line fails the full run

The phase-2 review of the tests and harness, round 2 (2026-11-13), finding 5. A bug fix under ADR-0117, done under the
owner's instruction of 2026-11-06 and decisions of 2026-11-08: no flag, check, code, exit or file format is added - the
check is the runner's own, and it now fails where it turned itself off.

The README's test count is checked by the runner, after the tests (the decision's third item). It read the claim from a
line that begins "<count> tests, offline" and checked only when it found one, so a line made bold, led by a sentence,
without its comma, with a spaced number, or deleted turned the check off, and a green full run exited 0 - which this
decision's gate reads as green - over a count nothing checked any more.

1. On a full run with the README there, no line in that form fails as a stale count does: exit 1, the result file
   written, the line it reads named with the run's count ("begin the line that states the count with ..."). Every line
   in that form is checked, not the first alone. A README that is there and cannot be read fails too; one that is not
   there, a partial copy, is still nothing to check.
2. Pinned as it runs (`test/selftest-cli.test.mjs`): a scratch repository holding the runner, its harness, `lib/` and
   one test, run whole with the line in its form (exit 0), made bold (exit 1, naming the line) and gone (exit 1).

Rejected:

- **A lenient pattern** (a bold count, a sentence before it, no comma, a spaced number). Each form it reads leaves
  another the next rewording escapes, and the gate's message and AGENTS.md name one line.
- **A test that pins the line's form, with the pattern exported to it** (the review's test). It catches the same
  rewording in the same full run, through a second reader of the line, while the runner's check would still pass in
  silence on a README the test does not read; failing closed in the one reader is the smaller change.

## Amendment, 2026-11-27 - the harness's seams do not reach the gate's suite run

The phase-2 review of the tests and harness, round 5 (2026-11-27), finding 3. A bug fix under ADR-0117, done under the
owner's instruction of 2026-11-06 and decisions of 2026-11-08: no flag, check, code, exit or file format is added - the
suite's environment loses more names, as it loses git's.

The decision gives the suite the committer's environment, less git's hook variables, with the result file and the
unsupported opt-in. The harness's seams rode along: `FETCHPROOF_TEST_NO_PYTHON=1` makes `findPython` report none
(ADR-0108's "harness-only switch"), `FETCHPROOF_TEST_NO_SYMLINK=1` makes a host refuse a file symlink, and
`FETCHPROOF_TEST_NODE_VERSION` names another Node, and the runner keeps them for a run that asks (ADR-0123). A
contributor who exported one to reproduce such a host, and committed from that shell, got the gate's run under it: each
Python, or file-symlink, test was UNSUP for an untrue reason, the opt-in waived them, the result read no failure, and
the commit was allowed - shown with a Python test made red, which the gate blocked without the seam. The gate discards
the runner's output and its allow names no unsupported count, so nothing said so. CI carries no seam, and its merge
check still blocked.

1. **The gate's run drops every name whose upper case begins `FETCHPROOF_TEST_`**, in whatever letter case it is
   spelled - Windows reads `fetchproof_test_no_python` as the seam - but `FETCHPROOF_TEST_TIMEOUT`, the watchdog the
   kit README names, the operator's setting for how long a test may take on this host. A test that needs a seam sets it
   for its own child, as support-policy's opt-in test and selftest-cli's run of support-policy do. ADR-0108's switch
   stays harness-only. The live opt-in of ADR-0247 is not a seam and still reaches the run; its test asserts the gate's
   logic before it reports UNSUP, so nothing it would assert goes unrun.
2. **Pinned** (`test/gate.test.mjs`): `runSuiteHere` with a stand-in runner that records the names it was given, the
   process holding `FETCHPROOF_TEST_NO_PYTHON`, `fetchproof_test_no_symlink`, `Fetchproof_Test_Node_Version` and
   `FETCHPROOF_TEST_TIMEOUT`: none of the first three reaches it in any letter case, and the watchdog does.

Rejected:

- **The three seams by name** (the review's smallest fix). A seam added to the harness later would reach the gate's run
  as these did; the watchdog is the one name with the prefix an operator sets for the host.
- **The watchdog too.** An operator who raised it for a slow host would meet timeouts at the gate that a hand run does
  not; one set too short fails the tests it cuts, which blocks, and one set too long waives no assertion (corrected in
  place, 2026-12-23: this said that both fail closed; see that day's amendment, item 4).
- **The runner ignoring the opt-in under a seam.** support-policy's test of the opt-in runs under the no-Python seam,
  and a hand run that reproduces a host without Python is what the seam is for.
- **The runner writing the seams into the result file, and the gate blocking on them.** A new field in a format and a
  new block, where dropping the names leaves the gate's run describing this host.
- **The hook removing them.** `bin/gate.mjs` is run by hand too, and `runSuiteHere` is where the suite's environment is
  built.

## Amendment, 2026-12-23 - what the gate's suite run and its scratch are given, and what the gate says of a run that is no pass

The phase-2 review of the tests and harness, round 6 (2026-12-23), findings 1, 3, 5 and 9, and what was found beside them.
A bug fix under ADR-0117, done under the owner's instruction of 2026-11-06 and decisions of 2026-11-08: no flag, check,
code, exit or file format is added.

1. **A git trace the committer asked for does not reach the suite** (finding 5). `runSuiteHere` drops every name whose
   upper case begins `GIT_TRACE`: the gate reads nothing the run prints. On Windows, with GIT_TRACE=1 in the committer's
   shell, one of auto-collect's tests ended the runner on a read error nothing heard, and the gate refused the commit,
   saying the runner had crashed. That cause is fixed too (ADR-0151, amended the same day).
2. **git's repository names go in any letter case, from the suite's run and from its scratch** (found beside finding 3).
   They were taken out of a copy of the environment by their exact names. A copy is a plain object, whose `delete` takes
   the one spelling it is given, and git on Windows reads a `git_dir` left in it as GIT_DIR; git hands a hook the name as
   the shell spelled it. With `git_dir` in the committer's shell the scratch's `git init` and `update-index` (ADR-0183)
   worked on the committer's own repository: it was left with `core.bare` true, so git would not work in it, and its
   index was written over. The pathspec switches the listing of nested projects drops (ADR-0182) stayed the same way, so
   under `git_literal_pathspecs` no project below the top level was judged; and so did the names the edit hook drops, so
   a file was judged by the repository they named and allowed. One function, `envWithout` in `lib/core.mjs`, takes a list
   of names out in any letter case for each of them - on every platform, as the runner judges a name (ADR-0123, amended
   2026-11-13).
3. **The gate's words for a run that is no pass** (findings 1 and 9). With CI set in the committer's shell the runner
   ignores the opt-in, and a run with unsupported tests and no failure was refused as "every test passed and the runner
   still exited 1", naming the README's count. The gate says how many tests could not run here, that this is no pass while
   CI is set, and to unset CI for the commit. Of a runner that gave no result it says that it refused to start, or
   crashed before reporting: the runner refuses a temp folder it cannot use (ADR-0123), and the gate said "crashed" of
   that too.
4. **The watchdog, corrected in place.** The Rejected list of 2026-11-27 said that a watchdog set too short or too long
   fails closed either way. One set too short fails the tests it cuts, which blocks. One set too long waives no
   assertion, and a hang still ends at the gate's budget (ADR-0142); but what a test bounds by time alone - a search in a
   child process given half a watchdog - may take longer than at the default and pass. The name still reaches the gate's
   run: it is the operator's setting for this host, a run by hand reads it too, and CI runs the suite at the default.

Pinned in `test/gate.test.mjs` - the trace beside the seams; a kit commit with `git_dir` naming its own repository, whose
config, index and HEAD stay as they are; the edit hook under both spellings; the words - and in
`test/gate-staged-scope.test.mjs`, a nested project judged, and a move below the top level read as one, under a switch in
lower case. No host but Windows reads such a name; elsewhere the same tests pass as they did.

Rejected:

- **Folding names on Windows alone.** Two rules where one does: elsewhere such a name is one nothing reads.
- **Leaving the trace, its one known cause fixed.** The gate discards the run's output, so the trace serves nobody there,
  and the next program that reads a child's stderr would meet it again.
- **The gate's own watchdog for the suite's tests, whatever the operator set.** What the Rejected list of 2026-11-27 says
  of dropping the name stands: a slow host would meet timeouts at the gate that a run by hand does not.

## Amendment, 2026-12-23 - the scratch keeps its own refs, and the block says what the runner said

The phase-2 review of the tests and harness, round 7 (2026-12-23), findings 4 and 6. A bug fix under ADR-0117, done under
the owner's instruction of 2026-11-06 and decisions of 2026-11-08: no flag, check, code, exit or file format is added.

1. **GIT_REFERENCE_BACKEND is one of the names that go** (finding 4). Item 2 of the amendment above took git's repository
   names out in any letter case, and the list lacked this one, by which git keeps a repository's refs in another folder.
   With it exported, the scratch's `git init` and `git update-ref` wrote the committer's own refs: HEAD went to git's
   default branch, that branch to the commit's parent, and the commit landed there. The list is one for the kit now,
   `REPOSITORY_NAMES` (ADR-0296).
2. **The block quotes a runner that gave no result** (finding 6). It said that the runner's own output says why, and that
   output went nowhere. The run's standard error goes to a file beside its result file, and the last line of it that is the
   runner's refusal, or the error it ended on, stands in the block. Without such a line the words are as before. A file and
   not a pipe: a program a test left running would hold a pipe open, and the gate would wait for its end.

## Amendment, 2026-12-25 - a result counts where the run ended as it says, a run ends as its verdict says, and what could not run is said

Fable's review (2026-12-24), F-61, F-125 and F-126. The freeze (ADR-0117) is lifted for it by the owner's decision of 2026-12-24
that everything the review found is fixed (`fetchproof-audit-rest-owner-decisions.md`).

1. **The gate reads how the run ended beside its result file.** It read the file alone, so a runner that wrote a green one and was
   then killed was green, and so were `{}`, `[]`, counts written as text and `passed: 0`. A result is green now only where `passed` and
   `failures` are whole numbers that count at least one test, and the process ended with the exit code the file names.
2. **The runner alone has the file's name.** It stayed in the environment of every test, and of every program a test starts. The
   runner reads it and takes it out, in any letter case, before a test file loads.
3. **A run ends as its verdict says**, which goes beyond ADR-0021. A run in which no test was registered said "all tests passed".
   `process.exit(0)` in a test, or in the kit's code it calls, ended the run green, with the later tests unrun and nothing said. An
   error that came after the last test was never seen, and a promise a test left behind to reject, a throw in its timer, or a
   `throw null` ended the run with Node's stack, no test named and no result file.
   - No test ran: exit 2, naming the files.
   - The process ends before the verdict: exit 1, or the code it ended with, and a line that names the test under way.
   - An error no test awaited fails the test under way, by name, and after the last test it fails the run as "after the last test".
     A test is judged one turn of the event loop after it ends, and the run 50 ms after its last test. Such an error can come from
     an earlier test than the one it is counted against, and its words say so. One that comes later is not seen.
4. **What could not run is said.** The gate's run waives the tests this host cannot run (ADR-0108), so a commit passed with any
   number of them unrun and nothing said. On a pass the gate now prints how many, and that CI runs them. The commit is allowed as
   before, and `--quiet` leaves the line out.
