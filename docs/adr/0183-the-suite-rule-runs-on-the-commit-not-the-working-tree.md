# ADR-0183 - The suite rule runs on the commit, not the working tree

- **Date:** 2026-10-19
- **Status:** accepted; amended 2026-10-19 by the review of PR #430 (a sparse checkout's
  skip-worktree entries stay skipped in the scratch, LFS pointers are not smudged there, and the
  block quotes git's `fatal:` or `error:` line, not its first) and by its check (c) (only the
  skip-worktree entries absent from the working tree stay skipped; a file the user hid and has
  on disk is checked out)
- **Area:** `fetchproof/lib/gate.mjs` (`runSuiteOnCommit`, `suiteBreach`)
- **Supersedes in part:** ADR-0120, which ran "the checkout's `bin/selftest.mjs`": the runner is
  now the commit's own, run in a scratch repository built from the index being committed. The
  rest of ADR-0120 and ADR-0142 (scope, result file, budget, overrides) stands.
- **Fires:** ADR-0024's deferred trigger. Its rejected "materialise the whole index" said: "If a
  future check needs a path outside `research/`, this scope widens with it." ADR-0120 was that
  check, and the scope did not widen.
- **Freeze (ADR-0117):** a bug fix. The check judged the wrong bytes; no command, flag, config
  key or check is added.

## Context

ADR-0024 decided that the commit gate judges the index - the bytes that become the commit -
and every other caller judges the working tree. `materializeIndex` reproduces the index's
`research/` in a scratch directory, and the corpus verdict runs over that.

ADR-0120 added the suite rule on 2026-10-01: in the kit's own checkout, a commit staging a path
under `fetchproof/` needs a green suite. `runSuiteHere(root)` spawned
`<root>/fetchproof/bin/selftest.mjs` with `root` as its cwd. That is the working tree: the
runner, the tests and the library they load all came from disk, not from the index.

Reproduced on 2026-10-19 with the shipped `suiteBreach`, on a repository holding the kit's four
markers and a stand-in runner whose colour is in its own bytes:

- **False block.** Staged: a green runner. Unstaged: a red edit to it. The gate blocked: "the
  suite is red: 1 failed". An unstaged work-in-progress test, a half-made edit or a README count
  bumped ahead blocks a green commit, and on the operator's PC each run costs 25-40 minutes.
- **False pass.** Staged: a red runner. Fixed on disk only. The gate allowed it, and the commit
  carried the red file. A partial commit (`git commit <paths>`, `git commit -a`), whose index is
  a temporary `GIT_INDEX_FILE`, was judged by the working tree as well.

The issue sweep that found this worked around it by committing kit changes only with the working
tree equal to the index - a rule kept in a script, which is where ADR-0120 said such rules fail.

## Decision

The suite runs in a scratch repository built from the index being committed
(`runSuiteOnCommit`, the default run of `suiteBreach`):

1. In the hook's environment - so a partial commit's temporary `GIT_INDEX_FILE` is the index
   read - `git ls-files --stage -z` lists the index's entries, `git rev-parse --git-path objects`
   names the object store, `--show-object-format` its format, and
   `git rev-parse --verify -q HEAD^{commit}` the parent (none on a first commit). An entry added
   with `git add -N` (intent-to-add) is listed by `ls-files` as the empty blob and left out of
   the commit, so the paths the commit holds are read with `git diff-index --cached
   --ita-invisible-in-index` against the empty tree, and only those entries are kept. The index
   is only read. An index with unmerged entries blocks: `git commit` refuses one before its hook
   runs, and `checkout-index` would skip the conflicted paths without an error.
2. Under `tempBase()`, in a folder named `fetchproof-commit-` and six characters, addressed by
   its long name (Windows hands a temp folder over as an 8.3 short name - `RUNNER~1` on CI - and
   git reports the long one, so repo-hygiene's tests would not know their repository and would
   return early), with the repository-location variables stripped (`GIT_DIR`, `GIT_INDEX_FILE`
   and kin, the list ADR-0120 strips from the suite): `git init` without templates and in the
   commit's object format (the machine's default may differ, and a sha256 scratch refuses a sha1
   index); the real object store, as an absolute path, in `objects/info/alternates`;
   `git update-index -z --index-info` with the entries; `git checkout-index --all --force -u`
   with `core.longpaths`; and `git update-ref HEAD <parent>` when there is one. Amended
   2026-10-19 (review of PR #430): the entries `git ls-files -t` tags `S` (skip-worktree) whose
   file is absent from the working tree - a sparse checkout's - are marked so in the scratch with
   `update-index --skip-worktree` before the checkout, which skips them - `--index-info` drops
   the bit, and the checkout had asked for every blob outside the cone, which a partial clone
   never fetched, so every kit commit there blocked. An `S` entry whose file is on disk is checked
   out as the commit holds it (amended again the same day, check (c) of the review fixes, F3):
   the bit has a second writer, the user's `git update-index --skip-worktree <file>`, which keeps
   local edits out of `git status` in a full clone, and marking every `S` entry left such a file
   out of the scratch - a test that read it failed, and the commit blocked on a file it holds.
   Marking `S` only when `core.sparseCheckout` is true was set aside: a file the user hid inside
   the cone of a sparse checkout is the same case, and the disk is what the scratch mirrors.
   The build runs with `GIT_LFS_SKIP_SMUDGE=1`: git-lfs's smudge filter, which the
   machine's config runs at checkout, had gone to the network from the commit hook for an
   object the clone did not hold, and then blocked. The suite's own environment is unchanged.
3. The runner is the scratch's `fetchproof/bin/selftest.mjs`, with the scratch - or the
   project's place in it, for a project below the top level (#309) - as its cwd. The result-file
   contract, the stripped environment and the budget are ADR-0120's and ADR-0142's.
4. After the run the index is listed again. A plain `git commit` holds no lock on the index
   while its hook runs and commits what the index holds when the hook returns, so a `git add`
   during the run would reach the commit untested: a changed index blocks, green or not.
5. The scratch is removed afterwards. A gate killed mid-run (Ctrl-C, the hook's watchdog) never
   reaches that step, so each run first removes the folders of step 2's name that hold a `.git`
   and are more than a day old - its own leftovers. (Amended 2026-12-24, below: one that old can
   still be in use, and is left; and a run's two files and an emptied scratch go too.)

The scratch is a repository of its own, at the real HEAD, holding the commit: its
`git rev-parse --show-toplevel` is itself, so repo-hygiene's tests run instead of returning early,
and its `git status` shows what the commit stages and nothing else.

A scratch that cannot be built is a block that names the failed step and git's own line of
error - its first `fatal:` line, else its first `error:` line, else its first line (amended
2026-10-19: a filter's progress line, `Downloading assets.bin (2.0 KB)`, came first and was
quoted as git's words) - as an index the gate cannot read blocks (ADR-0024). It never falls
back to the working tree: that fallback is the defect. Where the project has no `.git` there is
no index, and the files there are judged, as before: a fixture or a copy. The one hook that
meets this is a repository whose `.git` lives elsewhere (`--git-dir`, `core.worktree`), where
the suite still runs in place; the kit's checkouts do not use that layout.

Measured on 2026-10-19 on this repository's tree (1743 tracked files, Windows 11): the scratch
built in 9.3 to 10.8 s over three runs and was removed in under a second. The full suite, run in
such a scratch on this change before review: 2052 passed, 0 failed, 16 unsupported, in 1653 s -
inside the 1409 to 1825 s measured in the working tree (ADR-0142). Built under a 110-character
temp root without `core.longpaths`, 98 captures failed with "Filename too long" (the longest
tracked path is 172 characters) - so the scratch sits directly under `tempBase()`, sets
`core.longpaths`, and a checkout that fails blocks.

## Alternatives rejected

- **Materialise `fetchproof/` only, as `materializeIndex` does `research/`.** The tests read
  outside it (the README count, the docs, the ADR index), and without a `.git` repo-hygiene's
  tests return early - a silent green.
- **A plain `checkout-index` copy, no repository.** The same silent skip.
- **`git write-tree`, then `read-tree` in the scratch.** One step shorter, and it leaves
  intent-to-add entries out by itself, but `write-tree` may write the cache-tree back
  into the index being committed: the gate would modify the commit's index to form an opinion
  of it. `ls-files` only reads.
- **`git stash --keep-index`, or any other step through the working tree.** It mutates the
  operator's files; ADR-0024 rejected it outright.
- **Refuse, or warn, when the index and the working tree differ.** ADR-0024 rejected both: the
  divergence is a normal workflow, and a gate that forbids it is removed.
- **Pass `GIT_INDEX_FILE` through to the suite.** The suite builds scratch repositories of its
  own, and every one of their `git add`s would act on the commit's index (ADR-0120).
- **`git worktree add --detach`.** It writes the real repository's administrative files from a
  hook, leaves them behind when interrupted, and checks out HEAD, not the index, so the index
  would still have to be read in.
- **Fall back to the working tree when the scratch cannot be built.** A gate that answers a
  question it could not ask is the defect this decision removes.
- **Remove a leftover scratch on a signal.** `spawnSync` blocks the gate's event loop for the
  whole run, so no handler runs while the suite does, and the watchdog's kill cannot be caught.

## Consequences

- A commit owing the suite pays for the scratch (about 10 s on this tree) before the run. The
  build is not counted in the suite's budget; it fits in the rest of the gate's allowance
  (`GATE_REST_S`, 120 s, ADR-0142).
- Untracked files no longer reach the suite. A test that passed only because of a file nobody
  committed now fails at the commit, as it would on CI.
- Staging while a commit's suite runs blocks that commit; commit again.
- A run stopped at its budget can leave its scratch when a child still holds a file (Windows),
  as a stopped runner already leaves its own (ADR-0142), and a killed gate leaves all of it -
  a copy of the checkout. A later run removes either once it is a day old and nobody uses it
  (corrected 2026-12-24).
- An intent-to-add path is not in the tested tree, as it is not in the commit. `git status` and
  `diff-files` were not used to find one: they report it as added, or as a rename or a deletion
  once its file is gone, and `diff-index` without `--ita-invisible-in-index` lists it as held.
- The corpus verdict is unchanged: `materializeIndex` still reproduces `research/` only. The
  whole-index scratch is built only when the suite is owed.
- The edit gate, and `bin/selftest.mjs` run by hand, still judge the working tree - ADR-0024's
  "every other caller".
- In a sparse checkout the files outside the cone are not in the scratch, as they are not in the
  working tree, and its `git status` does not list them; an LFS-tracked file is its pointer there
  (amended 2026-10-19), as in a clone made with `GIT_LFS_SKIP_SMUDGE=1`. A test that reads a
  file outside the cone, or an LFS file's content, fails at the commit as it would in that clone.
  A file hidden with `git update-index --skip-worktree` and present on disk is in the scratch as
  the commit holds it, without the local edit the bit hides.
- The hook runs the deployed kit's gate (ADR-0120): until `~/.agents/fetchproof` carries this
  `lib/gate.mjs`, the deployed gate still runs the working tree, and kit changes are committed
  with the working tree equal to the index.

## Amendment, 2026-11-13 - repo-hygiene asks git whether its folder is the top, and a checkout git cannot read is UNSUP

The phase-2 review of the tests and harness, round 2 (2026-11-13), finding 3. Test mechanics: nothing the kit does or
promises changes.

Step 2 addresses the scratch by its long name so that repo-hygiene's tests know their repository. They decided it by
comparing git's top level with the checkout's folder through `fs.realpathSync`, which on Windows keeps the spelling it
is given - a drive letter typed in lower case after `cd /d`, a folder typed in another case in PowerShell - where git
answers the disk's; and they read any git failure as "not a repository". So a run by hand from such a path, or in a
checkout git refuses under the run's scratch home (one trusted only through the user's global `safe.directory`: an
exFAT or network drive, another account's clone), printed nine of those tests ok having run no git check. This record's
runs were not met: its scratch is long-named and owned by the committer.

1. **No `.git` beside `fetchproof/` is the one answer that skips**: an archive tree, the ZIP download, a scaffolded copy.
2. **Where there is one, git is asked whether that folder is the top of its work tree** (`rev-parse
   --is-inside-work-tree --show-prefix`: the empty prefix there), so no spelling is compared; and a git that cannot
   answer - a refusal, a timeout, a `.git` it reads as no repository or as a folder of another work tree - is UNSUP
   `GIT-CANNOT-READ-CHECKOUT`, naming git's own line, never a pass (ADR-0108: it blocks a full run and CI, and a local
   run may waive it).
3. **hook.test's check that every hook is tracked executable reads the index by the same rule**: in a checkout git must
   list the hooks, or the test is UNSUP; an empty list fails. It had skipped whenever git failed.
4. Pinned in repo-hygiene with a scratch repository: known from its folder and from another spelling of it (the drive
   letter in another case on Windows, a link elsewhere), a folder with no `.git` skips, and the repository under
   `GIT_TEST_ASSUME_DIFFERENT_OWNER=1` with no config trusting it is UNSUP naming "dubious ownership". Step 2's long
   name stays: the paths the tests print still meet it.

Rejected:

- **Compare `realpathSync.native` of both, without case on Windows** (the review's smallest fix, the edit gate's
  rule). It needs two resolvers, Node's and git's, to spell one folder alike - an 8.3 name, a subst drive, a mapped
  share - where the prefix is git's own answer about the folder git was run in.
- **FAIL rather than UNSUP for a git that cannot read the checkout.** Ownership and a timeout describe the host, not the
  kit (ADR-0123); UNSUP says what could not be checked and still blocks a full run and CI.

## Amendment, 2026-12-24 - a sweep leaves a scratch that is in use, and takes a run's two files and an emptied scratch too

The phase-2 review of the tests and harness, round 8 (2026-12-24), finding 10. A bug fix under ADR-0117: no command, flag,
config key or check is added.

Decision 5 took a scratch's age for a sign that nobody uses it. A machine that sleeps during a run has a scratch of more than
a day in use: a kit commit in another checkout emptied it, and the first commit, green, was refused as red. And some of what
a stopped run leaves was never swept: the file of its result, the file of the runner's words (ADR-0120, amended 2026-12-23),
and the folder that stayed where a program stood in the scratch, as its `.git` had gone first.

1. **A scratch in use is left whole,** and that is asked before anything in it is removed. The gate writes the number of its
   process into the scratch's `.git` (`gate-process`), and a scratch whose process runs is in use. On Windows so is one that
   a program stands in or holds a file in, which can outlive its gate: Windows refuses to rename the folder then, to its own
   name too, and where it does not, that rename changes nothing. Elsewhere a program whose gate has ended keeps no scratch.
2. **The `.git` is removed last,** once the rest is gone, by the gate as by a sweep. What a held file or folder leaves is known
   by it to a later sweep.
3. **A sweep takes, past a day, only what has the gate's own names:** a scratch that holds a `.git`, an empty folder of a
   scratch's name, and the two files of a suite run, `fp-suite-<process>-<time>.json` and the same with `.stderr`, once that
   process has ended. A link with a scratch's name goes as a link, and what it leads to stays: a junction whose target is
   spelled by its volume, a folder to `lstat`, was read before it was asked to go, and the project it led to was emptied (the
   same review, round 9, 2026-12-24, finding 5). A link put in a scratch's place while the sweep runs is not guarded against.

A number the system has since given to another process keeps a leftover until that process ends. A scratch made by an older
kit's gate has no number, and off Windows its age alone decides, as before. The folder the corpus verdict is read from,
`fetchproof-index-`, is still not swept where the gate is killed while it reads.

Rejected:

- **Leave a scratch whose `rmdir` answers EBUSY** (suggested in the review). A folder goes after what it holds, so by then
  the files the suite needs are gone.
- **A longer age than a day.** A machine can sleep for any time.
