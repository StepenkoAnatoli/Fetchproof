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
   folder (in the platform default when that folder is inside this checkout; corrected in place, 2026-11-15), and the
   runner, finding that folder unusable - TEMP or TMPDIR naming a file, a read-only folder, a drive not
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

## Amendment, 2026-11-15 - the names git takes a config, a template or a home from

The phase-2 review of the tests and harness, round 4 (2026-11-15), findings 2 and 3. A bug fix under ADR-0117, done
under the owner's instruction of 2026-11-06 and decisions of 2026-11-08 (`fetchproof-audit-rest-brief-2026-11-06.md`,
`fetchproof-audit-rest-owner-decisions.md`): no flag, check, refusal, code, exit or file format is added - the runner
removes and moves more names, as the decision does.

The decision pointed HOME and USERPROFILE (and APPDATA, LOCALAPPDATA on Windows) at the scratch home, and git takes a
config by more names than node takes a home by. git's documentation names them (git(1), ENVIRONMENT VARIABLES;
git-config(1), FILES and ENVIRONMENT; git-init(1), TEMPLATE DIRECTORY - git-scm.com/docs, read 2026-11-15, git 2.56,
and the copies Git for Windows 2.55.0 ships): HOME, which on Windows, when it is unset, git sets to
`$HOMEDRIVE$HOMEPATH` if both exist, else to `$USERPROFILE`; `$XDG_CONFIG_HOME/git/config`, read beside
`~/.gitconfig`; GIT_CONFIG_GLOBAL and GIT_CONFIG_SYSTEM, read instead of the global and the system files;
GIT_CONFIG_NOSYSTEM, which skips the system file; GIT_CONFIG_COUNT with GIT_CONFIG_KEY_<n> and GIT_CONFIG_VALUE_<n>,
configuration given in the environment; GIT_CONFIG, which `git config` reads as its `--file`; and GIT_TEMPLATE_DIR,
which `git init` takes before `init.templateDir`. By run on Windows 11 (git 2.55.0.windows.5, Node 24.20.0, Git for
Windows' sh): git reads each of these names but USERPROFILE - not tried - in any letter case; that sh reads HOME by its
exact case and, finding none, takes it from HOMEDRIVE and HOMEPATH as git does; and Node keeps the spelling an
environment holds when it sets a value, so a `Home` the runner set stayed `Home`. So:

- a test child with HOME removed - hook.test's test of a commit with HOME unset - had git and its sh read the
  operator's `~/.gitconfig` through HOMEDRIVE and HOMEPATH, which the runner did not move, and every sh child did so
  where the environment spelled the name `Home`;
- the other names gave the tests' git a config or a template of the operator's: GIT_TEMPLATE_DIR outranks the
  fixtures' `-c init.templateDir=`, and with GIT_CONFIG exported a fixture's `git config user.email` was written into
  that file.

The kit's hook hands a commit on to the hooks folder `fetchproof.previousHooksPath` records in the global config, or
else to the repository's own hooks (ADR-0112, ADR-0113), so an operator's hook - the previous pre-commit, or a
template's - ran in the tests' scratch repositories, and a test went red wherever it failed in an empty repository:
shown for HOMEDRIVE and HOMEPATH, `Home`, XDG_CONFIG_HOME, GIT_CONFIG_GLOBAL and GIT_TEMPLATE_DIR, each with a
stand-in hook that exits 7. The runner's help ("none of this machine's settings"), this record's first Consequence and
CONTEXT.md's term were untrue on Windows.

1. **git's names are removed, in any letter case, on every platform**, as the keys are: XDG_CONFIG_HOME,
   GIT_CONFIG_GLOBAL, GIT_CONFIG_SYSTEM, GIT_CONFIG, GIT_CONFIG_COUNT and every GIT_CONFIG_KEY_<n> and
   GIT_CONFIG_VALUE_<n>, and GIT_TEMPLATE_DIR. git then reads the scratch home's files, the host's system config, and
   the template a config it reads names, or its own.
2. **The home's names are written in upper case**, every other spelling removed first: HOME and USERPROFILE, and on
   Windows APPDATA, LOCALAPPDATA and now HOMEDRIVE and HOMEPATH, which name the scratch home too.
3. **What stays, and what is not covered.** The system config and GIT_CONFIG_NOSYSTEM stay: the first is the host's
   git as installed, as PATH is the host's, and the second can only take a file away. A checkout git trusts only
   through a `safe.directory` these names gave it is now one git refuses under the runner - repo-hygiene reports it
   UNSUP, GIT-CANNOT-READ-CHECKOUT - as a checkout trusted only through `~/.gitconfig` already was. Not covered: the
   account's own folder, which node gives a child whose HOME - on Windows, USERPROFILE - is unset, empty or not
   absolute, and which the kit's `homeDir` and the commit hook then take (ADR-0072). On Linux and macOS hook.test's
   tests of an unset and an empty HOME run the hook with that folder as its home, so a kit deployed there is the one
   the hook runs; with HOME empty, which the hook's sh has exported, the hook sets HOME to that folder, and its
   hand-on's git reads that folder's `~/.gitconfig` - by reading; no such host was run. There the decision's "no ...
   deployed kit ... of the operator's is read", the first Consequence and "A test that needs the real home must say so
   by name; none does today" are untrue of those two tests, and only the second of them says so by name.
4. **Pinned as it runs** (`test/selftest-cli.test.mjs`): a scratch runner is given a stand-in behind each name - some
   spelled in other letter cases - HOMEDRIVE and HOMEPATH at a folder holding a `.gitconfig`, and HOME spelled `Home`;
   its one test asks git for the stand-ins' key with HOME and without, directly and under sh, and lets `git init` copy
   a template. git reads none of them, HOME is the only spelling of HOME, on Windows HOMEDRIVE and HOMEPATH name the
   scratch home, and none of git's names is left in any case. Each stand-in behind a git name, and on Windows the
   pair's, is first shown to be read by git under its own name.
5. **The words** (finding 3). The runner's comments said the scratch home is made in the folder the temp check tried,
   and that no test runs in the operator's own home. When the temp folder is inside this checkout the harness makes
   the run's scratch, the home included, in the platform default (`scratchBase`), which the check does not try, and a
   default that cannot be used stops the run at the home with a Node stack, exit 1; and item 3's folder is reached.
   The comments say so now; the refusal names the folder, its error and the fix, and no longer that the scratch home is
   made there; item 1 of the amendment of 2026-11-14 and the CHANGELOG's entry are corrected in place.

Rejected:

- **Delete HOMEDRIVE and HOMEPATH** (the review's other way). It works on Windows - libuv refills a child's missing
  pair from this process, finds none, and git and its sh then take USERPROFILE - but moved, the pair names the scratch
  home for every program that reads it, not only for those whose fallback is the right one.
- **The names in the harness's LEAKED_GIT_CONTEXT** (the review's other place). That list holds what redirects git to
  another repository, removed by its exact name and announced as such; these redirect its configuration, and the
  runner is where names are judged in any letter case and where the home is made.
- **GIT_CONFIG_NOSYSTEM=1 for the run.** It changes what every git in the suite reads - Git for Windows' system config
  sets `core.autocrlf` - and the system config describes the host, as PATH does.
- **A scratch account folder for the two hook tests.** Their premise is the hook finding a home without HOME
  (ADR-0072), which node takes from the account, and no variable moves.
