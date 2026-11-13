# ADR-0241 — A package may not carry a folder git takes for a repository

- **Date:** 2026-11-09
- **Status:** accepted
- **Area:** `fetchproof/lib/artifact-zip.mjs` (the new `gitDirectoryNames` and `gitDirectories`),
  `fetchproof/lib/artifact-validator.mjs` (a new refusal in `validateArtifact`, and no chain check
  over a package that carries a repository), `fetchproof/lib/artifact.mjs` (`collectProjectFiles`)
- **Prompted by:** the shape ADR-0205 named and left in its "Not covered here", found 2026-11-08
  while fixing a candidate finding of #441 (a package may carry a `.git`), and reproduced
  2026-11-09: ADR-0205's trigger ("a package is found to carry a bare repository with no `.git`
  segment") fired
- **Extends:** ADR-0205 (what a package may never carry, and the producer skips what the validator
  refuses), ADR-0197 (one identity for a name, `pathKey`) and ADR-0032 (names are refused, not
  translated)
- **Freeze (ADR-0117):** a new refusal in the validator, a check. The freeze is lifted for this one
  item by the owner's instruction of 2026-11-06 to apply the audits' improvements (the brief
  `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of
  2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per
  item). Not writing a refused package out for the chain check is a bug fix. Unrelated work stays
  frozen.

## Context

git takes a folder for a repository when it holds `HEAD` beside `objects` and `refs` - or beside
`commondir`, a file naming the folder that holds those two - whether or not anything is named
`.git`. Such a folder found as git walks up from where it runs is a bare repository, and
`safe.bareRepository`, which would refuse one git was not pointed at, is `all` in Git 2.x: "This is
the default in Git 2.x", and `explicit` "will be the default in Git 3.0" (the page `git help config`
opens on git 2.55.0.windows.5, where `git config --show-origin --get-all safe.bareRepository` finds
it set in no scope). Its config is then the repository's config. A probe on 2026-11-09, whose only payload was a
script that wrote a marker file:

- An approved package built by the kit (`writeArtifact`), re-sealed with `project/HEAD`,
  `project/config`, `project/objects/...` and `project/refs/...`, validated PASS with
  `buildAuthorized: true`, in `validateArtifact` and in `artifact.mjs validate`.
- Extracted with Windows' own `tar`, `git rev-parse --git-dir` in `project/` answered `.` and
  `git config --show-origin` read the package's `config`. With `bare = true` alone, `status`, `add`
  and `commit` stopped at "this operation must be run in a work tree". With `bare = false` and
  `worktree = .`, `git status` in `project/` - and in `project/research/` - ran the fsmonitor the
  config named, every time; `git add -A` ran it and the `post-index-change` hook; `git commit` ran
  `pre-commit`, `prepare-commit-msg`, `commit-msg`, `reference-transaction` and `post-commit`. The
  same with no system or global config at all. With `safe.bareRepository=explicit` on the command
  line git refused the folder; a builder whose first command is `git init` gets a `.git`, which git
  finds first.
- The same at the package's own root, beside `manifest.json`: PASS, and git run in the extracted
  `project/` walked up to the folder the package was extracted into and ran the fsmonitor. So did a
  package giving `objects/` and `refs/` as bare folder entries. Written straight to disk, so did
  `objects` and `refs` as plain files, which git on Windows takes (it asks only that they exist),
  and the names spelled `head`, `CONFIG`, `Objects`, `REFS`, which a filesystem that folds case
  opens.
- The kit's producer never writes the shape at `project/`'s root - only `AGENTS.md`,
  `START_HERE.md`, `.gitattributes` and `.gitignore` travel from there, as since the format began -
  but it walks `research/` and `docs/` whole: an approved project holding it in `docs/vendored/` was
  packaged and validated PASS, and `git status` in the extracted `docs/vendored/` ran the fsmonitor.
- The validator writes `project/` out to run the chain check, and handoff's question there,
  `git rev-parse --is-inside-work-tree`, took the copy for a repository (trace2 reports
  `setup/implicit-bare-repository`). It started no process, but it read the config whole: an
  `include.path` naming an unparsable file in the probe's folder made it exit 128, "bad config
  line". The same for a `.git` that ADR-0205 already refused: the package failed, and git, asked
  about its copy, still read that repository's config.

A file merely named `config` or `HEAD` is nothing to git: `HEAD` and `config` with no `objects` and
`refs` beside them, research files named `config` and `HEAD`, and `HEAD` holding prose beside
`objects/` and `refs/` were each "not a git repository".

## Decision

1. **One test of a folder, `gitDirectoryNames(names, isFile)`,** in `artifact-zip.mjs` beside
   `forbiddenSegment`: a folder is a repository to git when it holds a file named `HEAD` beside
   `objects` and `refs` (each a file or a folder), or beside a file named `commondir`, each name
   compared by `pathKey` (ADR-0197). It answers the names that make it one, as spelled, or null.
   `gitDirectories(files, directories)` asks it of every folder of a package that holds a file named
   `HEAD` - the package's own root, `project/` or any folder below - comparing each segment of a path
   by `pathKey`, as `forbiddenSegment` does; a package with no `HEAD` costs one key per file entry.
2. **The validator refuses each such folder** as `FILE-UNDECLARED` "must never be packaged", naming
   the folder and the names that make it a repository, the problem's path being the `HEAD` entry,
   beside ADR-0205's refusal.
3. **The validator does not write out a package that carries a repository** - a `.git` segment or
   such a folder - so its chain check is not run over it: written out, the copy is that repository,
   and git, asked about it, reads its config. Such a package has already failed.
4. **The producer leaves such a folder out whole** while it walks `research/` and `docs/`, through
   the same `gitDirectoryNames`, as it leaves out a `.git` (ADR-0205, decision 3); the project's root
   carries only its four named files, as before. The package's read-back agrees with the walk.

## Rejected alternatives

- **Refuse the shape at `project/`'s root only.** The package's own root is above `project/`, and
  git run in `project/` walked up to it; a folder below is the same hazard one `cd` away, and the
  kit's own producer packaged one from `docs/`. ADR-0205 refuses a `.git` at any depth.
- **Refuse a file named `config` or `HEAD`.** Either alone is nothing to git, and a research corpus
  may well hold one. `config` is what makes a repository dangerous, not what makes it one: the shape
  with no config at all is still taken for a repository.
- **Let `project/`'s root hold only what the producer writes there.** No package the kit made would
  be refused, since every producer since the format began writes the same four files there; but it
  is a new rule about a package's shape, far wider than this finding, refusing any other producer's
  root files, and it leaves the package's own root and every folder below.
- **Read `HEAD` as git does** (a `ref: refs/` line or an object id) and refuse only what git would
  take. It ties the rule to git's reader of the day, needs the bytes before the names are judged
  (the validator judges names first, the producer during its walk), and spares only a folder
  holding a prose file named `HEAD` beside entries named `objects` and `refs`, which no corpus
  holds. Matching the names errs strict.
- **Count `objects` and `refs` only as folders.** git on Windows took them as files.
- **Ask git** whether a folder is a repository. The validator would have to write the package out
  first, which is the exposure itself, and the answer would depend on the machine's git and its
  `safe.bareRepository`; the names say the same thing everywhere.
- **Write the package out without the repository's entries,** so the chain check still runs. The
  rule would then pick which of a package's names reach the disk, shape by shape, and the package
  has failed already; what the chain check would find can wait for the package regenerated without
  the repository.
- **Leave the validator's copy as it was,** as ADR-0205 did. Its git started no process, but it read
  a config the package wrote, and the paths that config names: the validator promises no I/O but on
  the file it was given and a temporary folder of its own, and on Windows a path in a config can
  name another machine (inferred, not probed).
- **The producer refuses the folder instead of leaving it out.** A repository is not evidence
  (ADR-0205), and the producer already leaves a `.git` out without a word; refusing would stop a
  collection at its last step, after it was paid for, over a folder that was never going to travel.
- **A new error code.** For ADR-0205's reason: `FILE-UNDECLARED` already means "this is in the
  package and does not belong", and a new code would reach the MCP server and `collect-remote`.

## Consequences

- A package holding `HEAD` beside `objects` and `refs`, or beside `commondir`, in any folder - its
  own root included, however the names are spelled - is `FAIL`/`FILE-UNDECLARED` and authorizes
  nothing. A file named `config` or `HEAD`, `HEAD` beside only one of `objects` and `refs`, and a
  folder named `HEAD` still travel.
- A package carrying a repository, a `.git` included, is not written out by the validator, so it
  reports no chain-check findings until it is regenerated without it.
- The producer leaves out, with no word, a folder of `research/` or `docs/` holding the shape -
  everything in it, as with a `.git`. A `docs/` or `research/` that is itself such a folder goes
  whole, a corpus in it too. None of this repository's tracked files is named `HEAD`, `commondir`,
  `objects` or `refs`, so nothing it packages changes.
- Not covered: git run above the folder a package was extracted into, which the package cannot
  reach; and the other on-checkout paths ADR-0205 named (a `.gitmodules`, a `.githooks/` a project
  wires up, an npm lifecycle script in a packaged `package.json`), each left to a decision of its
  own.

## Trigger to revisit

- git takes a folder for a repository on other names than `HEAD`, `objects`, `refs` and
  `commondir` (a new reference or object format, Git 3.0): compare the list with git's own test of
  a git directory.
- A real project's package is refused, or loses a folder, for holding `HEAD` beside `objects` and
  `refs` that git does not take for a repository: read `HEAD` as git does, with the case in hand.
- The validator needs the chain check's findings on a package that carries a repository: write it
  out without the repository's entries.

## Amendment, 2026-11-10 - a HEAD spelled with a code point HFS+ ignores is a HEAD, and each name walks the folders once

Decision 1's names are compared by a `pathKey` that drops the sixteen code points HFS+ ignores now
(ADR-0215, amended): a file `HE`, U+200C, `AD` beside `objects` and `refs` is a repository on HFS+, and
a bare repository so spelled validated PASS and travelled (the phase-2 review of the remote route,
2026-11-10, F1). It is refused by the validator and left out by the producer, as `HEAD` is.
In `gitDirectories` each name, folded once, walks a tree of the keys of the folders holding a `HEAD`
along its own key and meets every such folder above it, where it joined a folder's key again for each
`objects`, `refs` or `commondir` segment below it - quadratic in a name's depth (F3). A scan of the
names sorted after each such folder, tried first, cost a name one step for every `HEAD` above it: 500
nested ones and 4,500 names took 22 s, where the old code took 3; a test times the two shapes against
each other. A package with no `HEAD` still costs one key per file entry. Rejected: the scan above. The
rest of this record stands.

## Amendment, 2026-11-13 - a HEAD spelled with any default-ignorable code point is a HEAD, and a folder is never keyed as the root

Prompted by the phase-2 review of the remote route, round 2, 2026-11-13, R2-F1 and R2-F5.

1. **Decision 1's names are compared by a `pathKey` that drops every default-ignorable code point** (ADR-0215,
   amended 2026-11-13): a file `HE`, a word joiner, `AD` beside `objects` and `refs` is a repository to a Linux
   folder that folds case, and is refused by the validator and left out by the producer, as `HEAD` is.
2. **`gitDirectories` keys a folder holding a `HEAD` apart from the package's root**: `/` and the folder's key, the
   root ''. A top-level folder whose name is nothing but code points the key drops - U+200C, since 2026-11-10 -
   has the key '', the root's, so the walk took it for the root and never met the `objects` and `refs` it holds:
   such a repository went unfound where the round before found it, though decision 1 says "wherever it sits"
   (reproduced 2026-11-13 on e7f6c80; nobody is known to meet it - it needs a git command run inside that
   invisibly named folder). The tree of folders is built from the key past its `/`, so a folder whose name folds
   to nothing is a step of its own below the root, where each name's own key - split where the name splits - meets
   it. Rejected: refusing a segment whose key is empty (`checkEntryName`), which the empty-segment rule does not
   cover since the name is not empty, and which is ADR-0215's rejected refusal of the code points in another form.

The rest of this record stands.
