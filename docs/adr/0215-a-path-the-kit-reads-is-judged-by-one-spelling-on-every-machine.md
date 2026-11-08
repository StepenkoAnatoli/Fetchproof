# ADR-0215 — A path the kit reads is judged by one spelling on every machine, and a name's key folds to itself

- **Date:** 2026-11-08
- **Status:** accepted
- **Area:** `fetchproof/lib/artifact-zip.mjs` (`pathKey`), `fetchproof/lib/artifact-validator.mjs`
  (the new `spelledAnotherWay` and `ledgerNamesSpelledAnotherWay`, two refusals in
  `validateArtifact`, and no copy written out after either), `fetchproof/lib/artifact.mjs`
  (`collectProjectFiles`: the never-packaged paths compared by `pathKey`, and the same refusal;
  `createArtifact`: the names the ledger gives)
- **Prompted by:** the independent audit of `532c696` (Codex, 2026-11-04), finding F03 - its fix
  asks for one identity for every entry, and ADR-0197's Consequences left one part of it open; the
  review of #441 (2026-11-06), finding 6 (the capital sharp s); #441's follow-up "the producer's
  EXCLUDED list is compared by exact spelling"
- **Extends:** ADR-0197 (one identity for a name, `pathKey`, wider than any one filesystem) and
  ADR-0032 (a name is refused, never translated). Supersedes in part ADR-0197: its decision 2's key
  (one round of upper and lower case, said to fold "as Unicode case folding does"), and the
  Consequences item that left a gate-input path spelled only in another case to the validating
  machine's filesystem.
- **Freeze (ADR-0117):** the key's second round and the producer's `pathKey` comparison are bug
  fixes: ADR-0197 promised one identity, wider than any filesystem, and a producer that leaves out
  what its reader refuses. The refusal of a path the kit reads, spelled another way, in the validator
  and in the producer, is a new check: the freeze is lifted for this one item by the owner's
  instruction of 2026-11-06 to apply the audits' fixes and improvements (the brief
  `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of
  2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per
  item). No new error code, flag, configuration key or format. Unrelated work stays frozen.

## Context

ADR-0197 gave every name one identity, `pathKey`, and three gaps were left in it.

1. **One letter kept a key of its own.** `pathKey` was NFC, then upper-cased, then lower-cased. The
   capital sharp s, U+1E9E, has no upper case of its own and lower-cases to ß, so its key was "ß";
   ß upper-cases to "SS", so its key was "ss". Unicode case folding joins all three (CaseFolding.txt
   folds U+1E9E to U+00DF, and in full to "ss"), so ADR-0197's "as Unicode case folding does" was
   untrue for this letter, and a package could carry `docs/STRAẞE.md` beside `docs/straße.md` as two
   files. A scan of every code point on Node 24.20.0: U+1E9E is the only one whose key changes when
   folded again, and the only pair that `/iu` matching joins and the key kept apart. No path the
   kit reads holds it. Whether a filesystem in use merges the pair was not checked: on NTFS, the
   review found, ß.txt and ẞ.txt are two files.
2. **A path the kit reads, spelled another way, was judged by the validating machine.** The
   validator writes the package out and runs the gate on that copy, and the copy answers lookups as
   the host's filesystem does. Measured 2026-11-08 on `ff2218f`, on Windows: an approved package
   holding its brief only as `project/Research/brief.md`, or as `project/research/brief.md`,
   validated PASS with `buildAuthorized: true`, and the same package without the brief - what a
   filesystem that does not fold case sees - was FAIL, `AUTHORIZATION-INCONSISTENT`. The contract,
   the evidence table, the map, the plan and the kit config spelled another way each validated PASS
   and authorized there too. The producer, run on Windows over a project holding `research/brief.md`,
   derived `APPROVED_BRIEF` from it and re-validated the package PASS; a builder on Linux who
   extracts that package has no `research/BRIEF.md`. A ledger, a capture folder, a `research/` or a
   `project/` folder spelled another way was FAIL on every machine already, through the exact-name
   ledger check, with a message saying the ledger is absent. And by a second road: the chain check
   reads a capture by the name its ledger entry gives, so a collected package holding a capture in
   another case than its ledger entry was PASS on Windows, while the same package without that
   capture - what a filesystem that does not fold case finds - was FAIL, the capture not on disk.
3. **The producer matched its never-packaged paths by exact spelling,** while the walk lists names as
   they are stored. `research/gate_off`, `research/Overrides.log`, `research/raw/.USAGE.jsonl` and a
   folder `research/Gate_Off/` were packaged, and the package's own read-back refused each,
   `FILE-UNDECLARED` (measured on Windows, where `research/gate_off` is the gate override itself;
   #441's follow-up said "on a case-sensitive filesystem", and it happens on every one).

## Decision

1. **`pathKey` folds twice:** NFC, then upper- and lower-cased, twice. The second round folds the ß
   that U+1E9E lower-cases to and changes no other key: of all 1,112,064 code points, U+1E9E's is
   the only key that differs from the old one. Every key is a fixed point of `pathKey` now, tested
   over every code point on the Node running the suite.
2. **A path the kit reads by name, spelled another way, is refused, not read as that path.** The
   paths: `project/`, `project/research/`, and `project/` joined to every path in `PATHS`
   (`core.mjs`) but the never-packaged ones, whose every spelling is refused already - the contract,
   the map, the evidence table, the source list, the timeline, the brief, the plan, the witness log,
   the kit config, the capture and audit folders, the ledger, and `AGENTS.md`,
   `docs/ARCHITECTURE.md` and `.gitattributes`. An entry that is one of them by `pathKey` but not by
   spelling, or that sits in a folder that is, is `ZIP-PATH`, naming the path it stands for
   (`spelledAnotherWay`, which returns the deepest such prefix). So is a packaged file the ledger
   names under another spelling (`ledgerNamesSpelledAnotherWay`: an entry's `raw` and `source`, for
   the entries `verifyLedger` reads). Both are judged from names alone, before anything is written
   out, and after either refusal the validator writes no copy out: nothing the host's filesystem
   decided reaches the report, so the report is the same on every machine.
3. **The producer asks the same questions before it writes.** `collectProjectFiles` skips the
   never-packaged paths by `pathKey`, as a file and as a folder, and refuses a path the kit reads,
   spelled another way (`UNPACKAGEABLE_NAME`, naming the path it stands for); `createArtifact`
   refuses a capture the ledger names under another spelling (`UNPACKAGEABLE_NAME`, saying to give
   the file back the name the ledger records, since the ledger is evidence and is not rewritten).

## Rejected alternatives

- **Write a variant out under the spelling it stands for** (`project/Research/brief.md` as
  `research/BRIEF.md`). The phase-1 plan left this choice to this decision. It translates a name,
  which ADR-0032 and ADR-0197 refuse; and the verdict would then describe the project a case-folding
  extractor produces. On a filesystem that does not fold case the extracted project has no
  `research/BRIEF.md`, so a builder there opens an approved package whose own preflight finds no
  brief: the package would still mean two things, between the validator and its consumer now
  instead of between two validators.
- **Judge every package as a case-sensitive filesystem would** (leave a variant out of the copy, or
  make the kit's reads exact-case). One verdict everywhere, the case-sensitive one; but a consumer on
  Windows or macOS who extracts the package gets the brief the verdict says is absent, and exact-case
  reads would reach every reader in the kit (`exists` and `readText` in `core.mjs`, the corpus
  reader), far outside this item.
- **Refuse the brief only,** the audit's example. The contract, the evidence table, the map, the plan
  and the kit config each changed what a case-folding validator read; a list naming the brief alone
  would be the next finding.
- **Refuse any two folders one key apart, anywhere** (`docs/A/x.md` beside `docs/a/y.md`). Wider than
  the defect: such a pair changes no verdict, and a Linux project holding both is legitimate there.
  Only the folders the kit reads by name are judged.
- **Map ß to "ss" after one round,** the review's smallest fix. The same keys today; folding twice
  also folds a letter of the same shape a later Unicode version adds, and the fixed-point test would
  name it.
- **Skip a variant of a path the kit reads in the producer,** as it skips the never-packaged paths. A
  brief saved as `brief.md` would be left out, silently, of a package whose approval the producer's
  own machine derived from it. The producer refuses rather than substitutes; a variant of a
  never-packaged path is skipped because that path does not travel under any spelling.
- **A new error code.** `ZIP-PATH` already means a name another platform reads as a different name
  (ADR-0197), and a code reaches the MCP server's output and `collect-remote --json` (ADR-0205).

## Consequences

- A package that spells a path the kit reads another way - written by hand or by another producer,
  or packaged from a project saved with `brief.md` on a machine that folds case - is FAIL `ZIP-PATH`
  on every machine, naming the path, and the producer refuses such a project before it writes,
  naming the file. Checked 2026-11-08: none of the 1861 files tracked in this repository, across the
  root project and 44 nested ones, is a path the kit reads spelled another way, and no name holds
  U+1E9E.
- A variant of a never-packaged path is skipped silently, as the canonical spelling always was. On a
  filesystem that does not fold case, a file named `research/gate_off` - not the override there - no
  longer travels; the change only ever leaves out what a prior build packaged.
- The Codex audit's F03 packages give the same verdicts as before: its approved baseline is PASS with
  `buildAuthorized: true`, and the brief alias and every name probe beside it are FAIL.
- Not covered here: a Raw cell spelled in another case than its capture, which fails on every
  machine already (`captureOf` joins by exact string) and whose wording is the independent audit's
  FP-049 (E-6); a ledger name written with backslashes, FP-035 (B-5); writing the copy out with
  exclusive create, ADR-0197's deferred defence in depth; whether a filesystem in use merges
  `STRAẞE.md` and `straße.md`.
- The fixed-point test reads every code point, about a second on the machine this was written on.

## Trigger to revisit

- A real project's package is refused for a spelling of a path the kit reads that no filesystem in
  use would alias: narrow the key or the list, with the case in hand.
- The kit starts reading a path by name that is not in `PATHS`: add it there or to the list, since a
  path left out is judged by the validating machine again.
- A Node release's Unicode data gives the fixed-point test a code point: fold until the key stops
  changing, rather than twice.
