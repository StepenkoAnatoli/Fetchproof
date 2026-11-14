# ADR-0123: The suite describes the kit, not the machine it runs on

Date: 2026-10-02
Status: accepted

## Context

Every test runs offline, with no key and no credits. Until now that sentence was about
what the suite *spends*; it said nothing about what the suite *reads*. A test that spawns a
kit command inherited the operator's environment, and the kit reads that environment the
way it is meant to: the machine config under `~/.agents/fetchproof.config.json`, a
deployed kit beside it, the Firecrawl CLI's own login under `~/.config`, every
`FETCHPROOF_*` variable, the vendor keys.

So the suite's verdict depended on the machine. Measured on 2026-10-02 (break-test), with
the suite run under a scratch home holding one machine config at a time:

| config in the scratch home | red tests |
|---|---|
| `{}` (none) | 2 - `cli`: the FR-5 "no key, one provider" tests |
| `{ "role": "builder" }` | 7 |
| `{ "evidencePolicy": "strict", "failOpen": false, "editGate": { "mode": "hard-block" } }` | 18 - `gate`, `preflight`, `cli`, `artifact-cli`, `index-gate` |
| `{ "searchTransport": "searxng", ... }` | 10 |
| not JSON | 7 |

And with `FETCHPROOF_HOME`, `FETCHPROOF_CONFIG`, `FETCHPROOF_INSTALL_STATE` and
`FETCHPROOF_EDIT_GATE_SETTINGS` exported and pointing nowhere: 18 red in `doctor` and
`machine`.

The two FR-5 failures are the sharpest case. The container this was found in carries
`{ "transport": "http-keyless" }` in its real home, which made both tests pass; without
it, the Firecrawl CLI installed here and not logged in selects `firecrawl-cli-anonymous`
for fetching and `http-keyless` for searching - two providers, two meters - and the tests
that say "with no key there is one" go red. They had been green here for weeks for a
reason that had nothing to do with the kit, and they are red on every machine whose
operator installed the CLI and has not yet logged in.

## Decision

`bin/selftest.mjs` isolates the run before the first test:

- every `FETCHPROOF_*` variable is removed, except the ones that describe the host or
  this run rather than the operator's setup - `FETCHPROOF_RESULT_FILE` and
  `FETCHPROOF_ALLOW_UNSUP` (this runner's own), `FETCHPROOF_BROWSER` (where the
  operator's Chromium is), `FETCHPROOF_GATE_TIMEOUT`, the live-test opt-ins
  (`FETCHPROOF_LIVE*`, `FETCHPROOF_COLLECTION_ENV`) and the harness's own
  `FETCHPROOF_TEST_*` seams;
- `FIRECRAWL_API_KEY`, `SERPAPI_API_KEY` and `TAVILY_API_KEY` are removed;
- `HOME` and `USERPROFILE` (and `APPDATA`, `LOCALAPPDATA` on Windows) point at a scratch
  folder made for the run, so no machine config, deployed kit, CLI login or browser
  profile of the operator's is read.

A test that wants a machine config, a deployed kit or a key makes its own, as the install
and doctor tests already do. A test whose premise is a host *without* a program builds the
`PATH` it needs: the FR-5 tests run under the folder git lives in and nothing else
(`pathWithoutFirecrawl`), and say so as unsupported where the CLI shares that folder.

`PATH`, `TMPDIR` and the proxy variables stay: they are how the host is found, and the
suite is meant to run on the host it is given.

## Rejected

- **Per-test isolation only.** Every spawning helper would carry the same five lines, and
  the next test written without them would read the machine again; the measured leak was
  already across six files. The runner is the one place every test passes through.
- **`FETCHPROOF_CONFIG` pointed at an absent file for the whole run.** It wins over the
  home-derived path, so a test that sets `HOME` to a scratch folder and expects the config
  under it would be overridden; a scratch home isolates the same thing without a
  precedence trap.
- **Documenting the host requirements instead** ("run the suite with no machine config").
  A requirement nobody checks is the false green this kit exists to prevent.
- **Stripping `FETCHPROOF_BROWSER` too.** It names where the operator's Chromium is; the
  LIVE browser tests would become unsupported on exactly the machines that set it.

## Consequences

- The suite's verdict is the same on a collector with a logged-in CLI, a builder, and a
  fresh machine. CI, which has no config, no key and no CLI, is unchanged.
- The FR-5 tests describe the "no CLI" state explicitly; the "installed, not logged in"
  state is the kit's documented behaviour (ADR-0040, T1), not a test premise.
- A test that needs the real home must say so by name; none does today.

## Amendment, 2026-11-13 - a name is removed in any letter case

The phase-2 review of the tests and harness, round 2 (2026-11-13), finding 1. A bug fix under ADR-0117, done under the
owner's instruction of 2026-11-06 and decisions of 2026-11-08 (`fetchproof-audit-rest-brief-2026-11-06.md`,
`fetchproof-audit-rest-owner-decisions.md`): no flag, check, code, exit or file format is added.

The decision's names were compared exactly, and Windows reads an environment variable's name in any letter case: there
`serpapi_api_key` is SERPAPI_API_KEY - `process.env.SERPAPI_API_KEY` reads it, and every child inherits it - so a
vendor key or a kit variable spelled so stayed for every test. Since 064f61f a selftest-cli test sets `FETCHPROOF_LIVE=1`
for a child run of the live-collect group, and it deleted the keys by their exact names too, so the live collect turned
on there: a false red at every full run, or with the Firecrawl key spelled so as well and its CLI on PATH, a real
collection - one SerpAPI search and Firecrawl credits - at every full run, the commit gate's included (ADR-0120). This
decision's own pin in support-policy already failed on such a machine ("SERPAPI_API_KEY reached the suite"): the false
red was older than the spend.

1. **Each name is judged in upper case.** A name whose upper case is a vendor key, or begins `FETCHPROOF_` and is not
   one that describes the run, is removed in whatever case it is spelled; one that describes the run is kept in
   whatever case. On every platform: elsewhere such a name is a variable nothing reads, and removing it costs nothing.
2. **Pinned as it runs** (`test/selftest-cli.test.mjs`): a scratch repository holding the runner, its harness, `lib/`
   and one test file that lists the names it was given, run whole with stand-ins - not keys - under lower- and
   mixed-case names: none of the removed names is left in any case, and the names that describe the run are. The
   test that asks for the live collect gives its child none of these names in any case (ADR-0247, amended the same
   day).

Rejected:

- **Fold on Windows only** (the review's smallest fix). Two rules where one does, and the pin would be red on the
  Windows leg alone; a POSIX variable spelled so is one nothing reads either way.
- **Delete each canonical name** (`delete process.env.SERPAPI_API_KEY` removes it in any case on Windows, the
  verifier's way). It covers a list, and the operator's kit variables are a prefix: `fetchproof_config` is
  FETCHPROOF_CONFIG there.
- **Keep only a list of named variables.** The host's own - PATH, the proxies, TMPDIR - are what this decision keeps on
  purpose, and a list would have to name every one a platform needs.

## Amendment, 2026-11-14 - a run whose temp folder cannot be used is refused, and a child runner loses the run's names in any case

The phase-2 review of the tests and harness, round 3 (2026-11-14), findings 3 and 2. **Freeze (ADR-0117):** refusing a
run the runner used to go on with is a new refusal, so the freeze is lifted for this one item by the owner's instruction
of 2026-11-06 to do every fix the audits and the reviews found (`fetchproof-audit-rest-brief-2026-11-06.md`, "The
owner's words") and the owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the
freeze, record the lift per item). No flag, code or file format is added, and the exit is the runner's own 2. The child
environments are test mechanics.

1. **A run whose temp folder cannot be used is refused** (finding 3). The decision's scratch home is made in the temp
   folder, and the runner, finding that folder unusable - TEMP or TMPDIR naming a file, a read-only folder, a drive not
   mounted - said so and ran on with the operator's own HOME, USERPROFILE and APPDATA. The tests read the machine config,
   its SerpAPI key included, and repo-hygiene's version test ran doctor, which runs the Firecrawl CLI's `--status`
   under the operator's profile: with the CLI logged in, two read-only calls on the operator's account. The run
   was red, so its verdict held; what was untrue is this decision's "no machine config, deployed kit, CLI login or
   browser profile of the operator's is read", the runner's help, live-collect's UNSUP text and the kit README. The run
   is refused now, before any test, exit 2 - misuse, not a red suite, as for the runner's other refusals - naming the
   folder, the error's code and the fix. The commit gate never meets it (its scratch is made in the same folder, and it
   blocks unbuilt before the runner), and a CI run that met it would fail either way. The runner's comment of
   2026-09-28, "The run still happens, so the count and the result file stay honest", goes with it: a refused run
   writes no count and no result file, as none of the runner's other refusals does.
   Rejected:
   - **A home that cannot exist** (HOME and the rest moved under the folder that failed; the review's other fix). The
     run would go on to report hundreds of failures with one cause, "cannot exist" holds for some ways a temp folder
     fails and not for a read-only one, and "a scratch home" would still be untrue of it.
   - **Run on, and say the exception in the words.** A run that reads the operator's config and calls the operator's
     account, to report a failure it has already named.
2. **A child runner's environment loses the run's own names in any letter case** (finding 2). Item 1 of the amendment
   of 2026-11-13 keeps a name that describes the run in whatever case it is spelled, and Windows reads
   `fetchproof_allow_unsup` as FETCHPROOF_ALLOW_UNSUP; the tests that start a child runner left CI, the opt-in and the
   result file out by their exact names. So on Windows a hand run with the opt-in spelled so passed it to support-policy's
   child, which waived its unsupported tests and exited 0, and the test failed - a false red; and a result file spelled
   so reached selftest-cli's children, which wrote their reports over the parent's until it wrote its own at the end.
   They are left out in any letter case now (support-policy's `runnerEnv`, selftest-cli's `runGroups`). The commit gate
   gives the runner the upper-case spelling, which Node's spawn on Windows keeps of two, and CI writes them so.
   Rejected:
   - **The runner rewriting such a name in upper case**, one place for every child. Off Windows `fetchproof_allow_unsup`
     is a variable nothing reads, and the rewrite would make it the opt-in.
   - **A hygiene scan for a test that drops a run's name by its exact case.** The tests' other exact deletes feed an
     in-process object or a `sh` child, which read names by their exact case, so the scan would need exceptions it
     cannot judge.
3. **Pinned.** selftest-cli runs a scratch repository's runner whole with TEMP, TMP and TMPDIR naming a file and a home
   holding a machine config: exit 2, the folder named, no test run - the old runner ran its test in that home and said
   "all tests passed". support-policy pins that its child runners' environment has none of the three names in any
   case; selftest-cli's result-file test passes the name in lower case too, and that file is not written.
