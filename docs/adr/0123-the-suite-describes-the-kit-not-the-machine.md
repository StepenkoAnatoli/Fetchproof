# ADR-0123: The suite describes the kit, not the machine it runs on

Date: 2026-10-02
Status: accepted; amended by ADR-0120 on 2026-12-25 (the runner takes the result file's name out too, once it has read it)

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
   folder, the error's code and the fix. The commit gate meets it only under a folder git works in and the kit refuses,
   such as one named COM0: its scratch is made in the same folder, and where git does not work there it blocks unbuilt
   before the runner. The runner then refuses, and the gate blocks (corrected in place, 2026-12-23: this said it never
   does). A CI run that met it would fail either way. The runner's comment of 2026-09-28, "The run still happens, so the
   count and the result file stay honest", goes with it: a refused run writes no count and no result file, as none of
   the runner's other refusals does.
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
   default that cannot be used stops the run at the home with a Node stack, exit 1 (it is the folder the check judges
   and tries since the amendment of 2026-12-23); and item 3's folder is reached. The comments say so now; the refusal
   names the folder, its error and the fix, and no longer that the scratch home is made there; item 1 of the amendment
   of 2026-11-14 and the CHANGELOG's entry are corrected in place.

Rejected:

- **Delete HOMEDRIVE and HOMEPATH** (the review's other way). It works on Windows - libuv refills a child's missing
  pair from this process, finds none, and git and its sh then take USERPROFILE - but moved, the pair names the scratch
  home for every program that reads it, not only for those whose fallback is the right one.
- **The names in the harness's LEAKED_GIT_CONTEXT** (the review's other place). That list holds what redirects git to
  another repository, removed by its exact name and announced as such; these redirect its configuration, and the
  runner is where names are judged in any letter case and where the home is made. (It lacked GIT_COMMON_DIR, a
  redirect of the config and the hooks among them, until the amendment of 2026-11-27; corrected in place.)
- **GIT_CONFIG_NOSYSTEM=1 for the run.** It changes what every git in the suite reads - Git for Windows' system config
  sets `core.autocrlf` - and the system config describes the host, as PATH does.
- **A scratch account folder for the two hook tests.** Their premise is the hook finding a home without HOME
  (ADR-0072), which node takes from the account, and no variable moves.

## Amendment, 2026-11-27 - the names git ties to a repository, and a temp folder Windows reads under another name

The phase-2 review of the tests and harness, round 5 (2026-11-27), findings 1, 2 and 4. Items 1 and 2 are a bug fix
under ADR-0117, done under the owner's instruction of 2026-11-06 and decisions of 2026-11-08
(`fetchproof-audit-rest-brief-2026-11-06.md`, `fetchproof-audit-rest-owner-decisions.md`): the harness removes more
names, as it did. Item 3 refuses a run in one more case of the refusal the amendment of 2026-11-14 lifted the freeze
for - a run whose temp folder cannot be used - and the freeze is lifted for that case by the same instruction and
decisions (D4: keep the freeze, record the lift per item). No flag, code or file format is added; the exit is the
runner's own 2.

The harness's LEAKED_GIT_CONTEXT, which the Rejected list of 2026-11-15 calls "what redirects git to another
repository", held eight names, and GIT_COMMON_DIR was not one. git(1) documents it under "The Git Repository":
"non-worktree files that are normally in $GIT_DIR will be taken from this path instead", and gitrepository-layout(5)
names the config, the hooks and the objects among them (the copies Git for Windows 2.55.0 ships, read 2026-11-27).
Exported where the suite was started - the commit gate removes it, and git hands it to no hook - it reached every test:
a fixture's `git init` rewrote the `[core]` of the repository it names (a bare one's `core.bare` became false, and it
then refused a push to its HEAD branch), a fixture's `git config user.email` its identity, a `core.hooksPath` a test
sets left it naming a folder the run deletes, so git ran no hook there afterwards, and a fixture commit ran its
pre-commit and left its objects there; refs stayed in the fixture. The run said "all tests passed": hook.test's "a
passing project allows the commit", run alone, rewrote the named repository's identity under it. The runner's help
("none of the variables that give git a config or a template of their own"), the CHANGELOG's headline of 2026-11-15,
that amendment's item 1 and its Rejected bullet, CONTEXT.md's term, the map, the index row and selftest-cli's test title
were untrue in that state (finding 2, words only, new with the amendment of 2026-11-15).

1. **The harness removes every name git ties to a repository.** Its list is git's own: what `git rev-parse
   --local-env-vars` prints - "the GIT_* environment variables that are local to the repository" (git-rev-parse(1)),
   the ones git clears itself when it runs in another repository - but GIT_CONFIG and GIT_CONFIG_COUNT, which the
   runner removes with git's config names (item 1 of 2026-11-15); with GIT_REFERENCE_BACKEND, which git(1) documents in
   the same section and git 2.55 does not print, and GIT_CEILING_DIRECTORIES, as before. Added: GIT_COMMON_DIR,
   GIT_REFERENCE_BACKEND, GIT_GRAFT_FILE, GIT_SHALLOW_FILE, GIT_REPLACE_REF_BASE, GIT_NO_REPLACE_OBJECTS and
   GIT_IMPLICIT_WORK_TREE. By run (git 2.55.0.windows.5): under GIT_REFERENCE_BACKEND a fixture's `git init` wrote
   `extensions.refStorage` naming the folder it names, and a fixture commit on a branch that repository lacked made the
   branch there and wrote its reflog, after which git fsck there reported an invalid pointer; GIT_GRAFT_FILE, where the
   file is there, made every git that parses a commit print git's grafts hint (corrected in place, 2026-12-23);
   GIT_SHALLOW_FILE made a fresh fixture read as shallow and its gc and prune fail; GIT_REPLACE_REF_BASE at
   `refs/heads/` made git warn "bad replace ref name" for every branch. GIT_NO_REPLACE_OBJECTS and
   GIT_IMPLICIT_WORK_TREE change only how a repository is read - the second only beside an explicit GIT_DIR, which goes
   too - and go because git lists them. They are removed by their exact names, as before (in any letter case on Windows,
   where `process.env` reads a name so, though only one of two spellings held at once until the amendment of
   2026-12-23), and announced; the announcement says what they are. The words finding 2 named hold as written now; the
   CHANGELOG's entry of 2026-11-15 and the Rejected bullet of that day say so in place.
2. **Pinned against git's own list** (`test/selftest-cli.test.mjs`): a scratch runner is given every name git lists on
   the host and GIT_REFERENCE_BACKEND, with GIT_COMMON_DIR and GIT_REFERENCE_BACKEND naming a stand-in repository whose
   config holds a key and whose pre-commit leaves a marker; its one test makes a fixture as the kit's tests make one and
   commits in it with hooks on. None of the names reaches the test, the fixture reads no stand-in key, no marker is
   written, and the stand-in's `.git` is byte for byte as it was; GIT_COMMON_DIR is first shown, on a copy, to be one
   git honours. A name on the host's list that this one lacks fails the test until the harness or the runner removes it:
   one a later git adds, and one git 2.11 to 2.39 list, until the amendment of 2026-12-23. harness.test's strip test
   holds the two names; its comment no longer says it pins the list against a name git adds.
3. **A temp folder Windows reads under another name is refused** (finding 4). On Windows a temp folder named for a
   device - NUL, CON, COM1, CONOUT$, `aux.d` - or whose name ends in a space (cmd's `set TEMP=E:\Temp & ...` keeps the
   space) passed the check of 2026-11-14: Node makes such a folder through its long-path spelling, and mkdtemp and rm
   work in it, while git refuses every path through it (core.protectNTFS, on by default there), so each test that made
   a repository in the scratch failed - with git's "Invalid argument" in its text, or with none - and
   `dominantFailureCause`, which reads a leading error code, named no cause. Each folder name of the temp folder is
   judged first, by the kit's own rule for a name Windows reads as another (ADR-0267: `WINDOWS_DEVICE_NAME`, or a name
   that ends in a dot or a space - the rule `writeBytes` asks of a last name, asked of every name after the root), and
   the run is refused, exit 2, before anything is made, naming the folder, the name and why. By run, git 2.55 refuses
   NUL, CON, PRN, AUX, COM1 to COM9, LPT0 to LPT9, CONIN$ and CONOUT$, with an extension or trailing spaces too, and a
   name that ends in a dot or a space; it takes COM0 and the forms with a superscript digit, which are refused with the
   rest, as the kit's writers refuse them - the words say "most such names". A name ending in a dot was mostly refused
   already, by mkdtemp's ENOENT, in words that sent the operator to the folder's permissions; it is named now. Off
   Windows nothing changes. Pinned: selftest-cli runs a scratch runner with TEMP, TMP and TMPDIR at `<scratch>/NUL` and
   at `<scratch>/x ` - on Windows exit 2, the reason named, no test run; elsewhere the run goes on; on both no folder of
   that name left - and harness.test asks the rule as Windows on every platform and holds it to `writeBytes`' answer
   for a last name.

Rejected:

- **GIT_COMMON_DIR alone** (the review's smallest fix). The next name on git's list a test meets is the same defect, and
  GIT_REFERENCE_BACKEND was shown to write into the repository it names; git's own list is the rule, and a name a later
  git adds is caught by the test that asks git for it.
- **The commit gate's REPOSITORY_LOCATION as the list to match** (the review's other pin). It lacks
  GIT_CEILING_DIRECTORIES and GIT_CONFIG_PARAMETERS, which the suite drops and the gate must not, and what git added
  since; the gate's list serves the repository being committed, the harness's the suite's own repositories.
- **These names in the runner's scrub, in any letter case.** The runner judges the names that give git a config or a
  template and makes the home; the repository context is removed by the harness at import, before any test file
  loads, and the runner is not the only entry that loads the harness - harness.test's child scripts do.
- **Judging only the folder names the check would create** (the review's "at least"). A folder of such a name that is
  already there - one a stopped run left, or one made by hand - is one git refuses just the same.
- **core.protectNTFS=false for the run.** It changes what every git in the suite does, and Windows' own tools - cmd's
  `rd`, PowerShell's `Remove-Item` - still cannot remove a folder named NUL that a stopped run leaves.
- **Refusing only the names git refuses.** A second device set beside ADR-0267's, and one a git release can move; the
  kit's one set is refused, and the words say "most such names".
- **Asking git whether it can make a repository in the temp folder.** A git process the runner would start before its
  scrub, reading the operator's config, and a refusal that could come from anything git refuses. (Asked since the
  amendment of 2026-12-23: after the scrub, in the run's own home, and a refusal only where git's line names the folder.)

## Amendment, 2026-12-23 - Python is found before the home moves, the scratch folder is judged by its real name and by git, and more of git's names go

The phase-2 review of the tests and harness, round 6 (2026-12-23), findings 2 to 5 and 7 to 10. **Freeze (ADR-0117):**
item 4 refuses a run in two more cases of the refusal the amendment of 2026-11-14 lifted the freeze for - a run whose
temp folder cannot be used - and the freeze is lifted for those two by the owner's instruction of 2026-11-06 to do every
fix the audits and the reviews found (`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's
decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item). The
rest is a bug fix under ADR-0117. No flag, code or file format is added, and the exit is the runner's own 2.

1. **Python is looked for once, before the home moves, and no look in a run may install one** (finding 2). The decision
   moves LOCALAPPDATA, and python.org's install manager, what its download page gives Windows, finds the Pythons it
   installed under `%LocalAppData%\Python` (docs.python.org/3/using/windows.html, read 2026-12-23): under the scratch
   home its `python3` found none. At its default it then installed one - from the network, in a suite that says
   "offline, no key and no network" - into the scratch home, with Start menu and registry entries for a folder the run
   deletes, and the entries of the operator's other versions gone (the review's run of the manager's own source, tag
   26.5, on a stand-in registry and Start menu). With automatic installs off, every test that needs Python was UNSUP "no
   python on PATH", which was untrue and which the commit gate waives, so a commit with a red Python test was allowed.
   The runner now sets PYTHON_MANAGER_AUTOMATIC_INSTALL to false and asks the harness's `findPython` once, before the
   home moves, when a test file it is about to load names it; the harness gives each test that interpreter's own path
   (`sys.executable`), so nothing looks again through a command that reads the home. Pinned: selftest-cli runs a scratch
   runner whose `python3` is a stand-in that answers only under the home the run was started with - one look, its path
   given to both tests, automatic installs off.
2. **A repository name goes in every spelling of it, and the list is git's own at every release** (findings 3 and 4). An
   MSYS sh can hand on `git_dir` and GIT_DIR both, and node's delete took one of the two: the run said GIT_DIR was
   removed, git read the other, and a hook test that passed left a commit and an identity in the repository it named. The
   strip deletes until the name is gone. And git 2.11 to 2.39 list GIT_INTERNAL_SUPER_PREFIX, which the harness's list
   lacked, so there - Debian 12, Ubuntu 22.04 - the test of 2026-11-27 was red and the commit gate refused every kit
   commit. The name is added; read in git's source (environment.c) at sixteen releases, 2.9.0 to 2.55.0, the harness's
   list with the runner's two names holds every name git lists. Pinned: harness.test's strip, over a stand-in for such an
   environment too; selftest-cli starts a scratch run from a sh that exports both spellings, and gives the run the
   older name on every host.
3. **git's four pathspec switches go with the names that give it a config** (finding 5), in any letter case:
   GIT_LITERAL_PATHSPECS, GIT_GLOB_PATHSPECS, GIT_NOGLOB_PATHSPECS and GIT_ICASE_PATHSPECS (git(1)). `git
   --literal-pathspecs commit`, as Magit commits, hands the first to the hook, and the gate's run kept it: `git
   check-ignore` died, exit 128, `:(exclude)` was read as a file's name, and a kit commit that is green by hand was
   refused, some of its red tests saying that the kit's .gitignore is broken.
4. **The temp folder judged is the one the scratch goes in, by its spelling, by its real name and by git** (findings 7
   and 8):
   - It is the folder the harness makes the scratch in (`scratchBase`): the platform default when the temp folder is
     inside this checkout. The check had judged, and made, the folder nothing uses, so `set TEMP=. & ...` at the
     checkout's root, which had run, was refused for the space cmd keeps; and a default that could not be used stopped
     the run at the home with a Node stack, where it is refused now as any other folder is.
   - Its real name is judged with its spelling (`systemName`: the real path of the folder, or of the nearest folder above
     it that is there). git takes the folder it works in from the system by that name, so through a junction to `con.d`,
     or the short name CON~1.OLE of an account folder `con.oleary`, each fixture's git step failed, and the red summary
     named no cause.
   - And git is asked, once the home is the run's: to make a repository in a scratch folder by its path, as the fixtures
     name one, and to read it. On a network share git refuses the repository it has just made ("detected dubious
     ownership"), and by a path with the `\\?\` prefix it makes none; the folder's names show neither. Only a failure
     whose line names that folder refuses the run, exit 2, before any test, in git's own line; a git that is missing, or
     broken for a cause of its own, is the tests' to report, as before. On every platform: git's own switch for another
     account's repository (GIT_TEST_ASSUME_DIFFERENT_OWNER) lets each of them test the rule.
5. **The words** (findings 9 and 10). The refusal had said that Windows drops a trailing space, which it does in the last
   name of a path and not in one on the way, and that Microsoft reserves `COM0.d` and `CON .txt`, which it does not. It
   says that the name is a device's on Windows, or one the kit refuses with those, or that it ends in a space or a dot,
   and that git refuses a path through it. Corrected in place: item 1 of 2026-11-14, item 5 of 2026-11-15, and items 1
   and 2 and the last Rejected bullet of 2026-11-27.

Rejected:

- **The interpreter's folder first on the run's PATH** (the review's smallest fix for finding 2). On Linux and macOS that
  is often `/usr/bin`, which would change the node and the git the tests find by name; and a runtime folder of the
  manager holds `python.exe` and no `python3.exe`, so `python3` would still go to the manager's command.
- **LOCALAPPDATA left at the operator's.** It is one of the folders the decision moves so that no test reads what the
  operator keeps there.
- **A look at every start.** The suite starts this runner some thirty times for tests that do not ask for Python.
- **GIT_TRACE and its kin in the scrub.** In a run by hand a trace is what the operator asked git for, and they read it;
  the commit gate, which reads nothing the run prints, drops it (ADR-0120, amended the same day).
- **Refusing whenever git fails in the folder.** git fails for causes of its own, and the refusal would name the wrong
  setting.
- **Asking git on Windows only**, where the two cases were seen. A folder of another account's is refused on every
  platform, and the rule would have no test on the others.

## Amendment, 2026-12-23 - a temp folder Git for Windows' shell misreads is refused, git is asked in its own words, and no test looks for Python by itself

The phase-2 review of the tests and harness, round 7 (2026-12-23), findings 3, 6 to 13 and 15. **Freeze (ADR-0117):** item
1 refuses a run in one more case of the refusal the amendment of 2026-11-14 lifted the freeze for - a run whose temp folder
cannot be used - and the freeze is lifted for it by the owner's instruction of 2026-11-06 to do every fix the audits and the
reviews found (`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4). The rest is a bug fix under ADR-0117.

1. **On Windows, a temp folder whose path holds an apostrophe is refused before any test** (finding 6), exit 2, saying why
   and to point TEMP and TMP elsewhere. Git for Windows' runtime drops the apostrophe from an argument that came without
   quotes, as Node gives it a path with no space, and it hands a Windows program such a path in the shell's own spelling. So
   under `C:\Users\O'Brien\AppData\Local\Temp` 86 of the commit hook's 146 tests and four others were red on a healthy kit
   (the review's runs), and the commit gate refused every kit commit. The gate now shows the runner's reason (ADR-0120,
   amended the same day). The folder's spelling is judged, not its real name: that is what the tests hand the shell, and
   under a junction to such a folder twenty tests that start it pass, run by hand (in the commit gate's run they were red:
   the amendment of 2026-12-24, item 3). Off Windows nothing is refused.
2. **git is asked without a trace or a redirect** (findings 7 and 8; `askingGit`, ADR-0296). Item 4 of the amendment above
   reads the line of git's that names the folder. A trace names it too, so with GIT_TRACE=1 a git broken for a cause of its
   own stopped the run, and a right refusal quoted the trace. With GIT_REDIRECT_STDERR set no line came, and no folder was
   refused; that name, and its kin, go in the scrub as well, as the tests that read git's errors were red under it. The
   commit gate's list of git's repository names, which the amendment of 2026-11-27 declined to match, is the kit's one list
   now, `REPOSITORY_NAMES`; the harness keeps its own, and a test holds that it has every name of that one.
3. **A folder with no room is the tests' to report** (finding 10). git's line there names the folder and not the cause, so
   the run was refused as one git will not work in, where it had gone on and ended with ENOSPC and the room there is. A file
   is written first, larger than the repository, and where that fails git is not asked. git's reason can stand on the line
   after the one that names the folder, and is quoted with it.
4. **git's file monitor stays off for that question** (finding 11). With `core.fsmonitor` on in the system config, which a
   run keeps, `git status` started the monitor, which then stood in the scratch home, and each start of the runner left
   that folder behind.
5. **A test's stand-in or shell is the one it means** (findings 3, 9 and 12). Git's `bin\sh.exe`, the shell found where Git's
   `cmd` folder alone is on PATH, puts Git's own folders before the PATH it is given: started from PowerShell, a hook test
   asked the real git and was red. The script it runs puts the stand-in first. A bash is Git's own before the one on PATH,
   which on Windows may be WSL's (`gitsOwnShell`). Two tests that send a child's temp folder into the checkout take its
   refusal of the platform's default for an answer, where that default cannot be used. And five tests could not have seen
   the fault their names speak of - another exit than 3 for a missing prerequisite, an unsafe argument let through, a shell
   started - and see it now.
6. **No test looks for Python by itself** (finding 13). Item 1 of the amendment above says that nothing looks again once
   the home has moved. One test did, by name, in every full run; it takes a stand-in now, and repo-hygiene reads every test
   file for such a look.
7. **The notice of a temp folder inside the checkout names TEMP and TMP** (finding 15), as Node on Windows reads no TMPDIR.

Rejected:

- **Hand the shell each path in its environment** (the review's fix for finding 6). It works, and it is a change to some
  ninety tests, for an account whose TEMP can be pointed elsewhere.
- **Judge the real name for an apostrophe too.** It would refuse a run by hand whose tests pass (item 1).

## Amendment, 2026-12-24 - a temp folder in a git repository, or below a brace, is refused, and the commit gate names one whose real path holds an apostrophe or a brace

The phase-2 review of the tests and harness, round 8 (2026-12-24), findings 4, 5 and 9. **Freeze (ADR-0117):** items 1 and 2
each refuse a run in one more case of the refusal the amendment of 2026-11-14 lifted the freeze for - a run whose temp folder
cannot be used - and the freeze is lifted for both by the owner's instruction of 2026-11-06 to do every fix the audits and the
reviews found (`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4). Item 3 is a bug fix under ADR-0117.

1. **A temp folder in a git repository is refused before any test** (finding 9), exit 2, naming the repository. A test that
   needs a folder in no repository makes one in the run's scratch, and there git finds the one around it: at least five tests
   of the panel and of auto-collect were red on a healthy kit, with no cause named. On Windows the temp folder is in the
   profile folder, which some keep in git. A repository git refuses for its owner is named from that refusal, as the run's own
   home hides the config that trusts it. A git that says anything else stops no run. The commit gate's own run is no such run:
   its scratch repository is in the temp folder, not the temp folder in it. Nor is one whose temp folder is inside the
   checkout under test: its scratch goes to the platform's default. At a commit that checkout is the gate's scratch
   (ADR-0183), so there a temp folder in the committer's own checkout is refused.
2. **On Windows, a temp folder whose path holds a brace and no space is refused as one with an apostrophe is** (finding 5). Git
   for Windows' shell reads `{x}` as `x` in an argument that came without quotes, as Node gives it a path with no space. In
   one with a space it reads the brace as it is. One rule in `lib/core.mjs` (`gitsShellMisreads`) serves this refusal, the
   one for an apostrophe and item 3.
3. **The commit gate names a temp folder whose real path holds an apostrophe or a brace** (finding 4). The runner judges the
   folder as TEMP spells it, and a junction, or Windows' short name for a folder - `PATRIC~1` for `Patrick O'Brien` - shows no
   apostrophe. By hand the tests pass there. The gate's scratch checkout stands in the folder under its real name (ADR-0183),
   so the tests that hand that shell a file of the kit, or write its path into a script of their own, were red in it, and the
   block named them and no cause. The suite is still run there, and a red one still blocks. The block now says where it ran,
   what such a path does, and to point TEMP and TMP elsewhere.

Rejected:

- **Refuse the run of item 3,** in the runner, by the path of its own checkout (a fix first suggested for finding 4). A run by
  hand under such a junction, green today, would be red: by the review's run.
- **Make the five tests of item 1 independent of a repository around them.** They hold what the kit does with a folder in no
  repository, and below such a temp folder there is none: the panel asks git without the ceiling that would hide the
  repository (ADR-0296).

## Amendment, 2026-12-25 - `CLAUDE_CONFIG_DIR` goes too

The kit looks for Claude Code's settings and the personal skill root where that variable says (ADR-0063, amended). It names a folder of
the operator's own whatever the run's home is, so with it kept a test that installs would write there. The run removes it with the names
above, in any letter case.
