# ADR-0248 — A recorded path is joined as the kit opens it, and a spelling only some filesystems fold is named on every machine

- **Date:** 2026-11-10 (amended the same day, below)
- **Status:** accepted
- **Area:** `fetchproof/lib/corpus.mjs` (the new `rawPath`, `spellingKey`, `misspelledCapture`,
  `misspelledCitation`, `misspellingFix`, `spelledOnDisk` and `TWO_SPELLINGS`; `normalizeRawCell`,
  `traceOf`, `ledgerRank`, the cache's `strayCapture`, `readCorpus`'s `raw-dangling` and
  `source-unnamed`), `fetchproof/lib/checks.mjs` (`citations`, `provenance`, `hygiene`, the row a
  moved page landed on), `fetchproof/lib/provenance.mjs` (`verifyLedger`), `fetchproof/lib/handoff.mjs`
  (`verifyHandoff`, the new `misspelledRemedy`), `fetchproof/lib/artifact-validator.mjs`
  (`ledgerNamesSpelledAnotherWay`), `fetchproof/lib/warc.mjs`, `fetchproof/lib/measure.mjs`,
  `fetchproof/lib/artifact-state.mjs`
- **Prompted by:** the independent audit 2026-11-04, FP-035 (B-5, Low): `fetch-entry-exists` compared
  the Raw cell, its backslashes read as separators, with the ledger's `raw` as written; and FP-049
  (E-6, Low; its skeptic review agrees): the Raw cell, the capture index and the ledger were joined by
  exact string while a filesystem that folds case answered "present". The audit names them as one join
  with two fixes; this records one identity for every place the kit joins the three.
- **Extends:** ADR-0015 (the joins are functions on the reader, so the identity lives there), ADR-0197
  and ADR-0215 (one key, `pathKey`, for what a filesystem may take for one name; a name is named or
  refused, never translated, and judged by one spelling on every machine), ADR-0093 (which provenance
  failures are integrity failures), ADR-0240 (the cache's record), ADR-0220 (one look at each file
  the ledger names).
- **Freeze (ADR-0117):** the separator fold on the ledger's side, and every reader taking it, is a bug
  fix: the Raw cell has had it since 2026-09-27. The finding `raw-spelling` - in `citations`, in the
  chain check that `provenance` reports, and as `handoff-capture-misspelled` in handoff - is a new
  check: the freeze is lifted for this one item by the owner's instruction of 2026-11-06 to apply the
  audits' improvements (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words")
  and the owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the
  freeze, record the lift per item). No flag, configuration key, error code or file format is added; the
  handoff report gains a `misspelled` list beside `unledgered`.

## Context

Three sides name a capture. The Raw cell of an evidence row, read by `normalizeRawCell` with every
backslash a separator since 2026-09-27; the capture's own name, `research/raw/` and the file's name as
the folder lists it; and a ledger entry's `raw` (and `source`), read as written. The joins between
them were exact strings: `captureOf` looked the Raw cell up in the capture index, `traceOf` compared
it with each entry's `raw`, `ledgerRank` keyed the cache's and the supersession check's rank by `raw`,
hygiene and the cache's `strayCapture` asked whether a row or an entry names a capture, measure,
artifact-state and the row a moved page landed on compared names too. Two readers asked the
filesystem instead: `verifyLedger` and the WARC export open an entry's file by its name, and handoff
decided "on disk" with `exists`. Measured on 7c69524, on Windows:

1. **A ledger entry naming its capture with backslashes** (rewritten and chained again, as a hand or
   another tool would leave it): preflight `fail provenance/fetch-entry-exists`, "E-01 cites ... with
   no entry in the ledger - a hand-written capture is not evidence", beside an intact chain; handoff
   `handoff-capture-unledgered` with `ledgerLost: true` and the remedy to check the ledger out of git.
   `resolve` splits a name on `/` alone, so on Linux, where a backslash is a character of a name,
   `verifyLedger` would find no such file and the WARC export would skip it.
2. **A Raw cell naming its capture in another letter case:** `citations/raw-missing`, "with no cached
   page behind it", and `hygiene/uncited-capture` for the file; handoff `handoff-capture-unledgered`,
   `ledgerLost: true`, the same remedy. By reading the code, a Linux builder gets `raw-dangling` and
   `raw-missing`, and handoff's `handoff-capture-missing` with the push remedy: the two machines
   disagree about what went wrong, and neither names it.
3. **A capture renamed to another case than its entry and its Raw cell** (the audit's P3):
   `raw-missing` and `uncited-capture` from preflight, and handoff OK on Windows - the builder's first
   command passed what the gate failed.
4. **A ledger entry naming its capture in another case:** `fetch-entry-exists`, "hand-written", an
   integrity failure that blocks every commit (ADR-0093); handoff called the ledger lost.
5. **The cache:** a capture a row cites in another case is `unrecorded`, and its page is fetched again
   for a record that is there (ADR-0240's Consequences said so).
6. **A package** whose ledger names a capture with backslashes, packaged in another case: no refusal
   by name - ADR-0215 compared the name as written, and `research\raw\a.md` is no ZIP name - and the
   chain check on the written-out copy found the file on Windows: PASS here, missing on Linux.

None of the 44 corpora in this repository (the root and the 43 under `docs/decisions/`) records a path
with a backslash, a `.` segment or another case than its file, and none holds a capture dated after
today (a scan on 7c69524).

## Decision

1. **The identity is `rawPath`.** A Raw cell, a capture's name and a ledger entry's `raw` and `source`
   are compared as `rawPath` reads them: every backslash a `/`, then the `.`, `..` and empty segments
   resolved as `resolve` resolves them when it opens the file - the path the kit opens, the same on
   every machine. A value with a scheme or a drive (`https:`, `C:`) names no project path and is left
   as it is. Every join takes it: the Raw cell as the snapshot stores it (`normalizeRawCell`),
   `traceOf`, `ledgerRank`, `strayCapture`, hygiene's set of recorded captures, the row a moved page
   landed on, measure's working links, artifact-state's asked-for URLs, `verifyLedger`'s and the WARC
   export's open of an entry's file, and the validator's comparison of the ledger's names with the
   package's. `verifyLedger` still keys its one look at a file by the name as the entry writes it
   (ADR-0220): two spellings with one `rawPath` open one file on every machine, and each entry is
   still judged by its own hash.
2. **Letter case and Unicode form are not joined.** Whether `A.md` and `a.md` are one file is the
   filesystem's answer: NTFS and APFS fold case, APFS Unicode form too, Linux neither. The gate passes
   only the spelling that opens the file on every machine.
3. **A spelling one key apart is named, once, on every machine.** `spellingKey` is `pathKey` of the
   `rawPath`. When the join misses and the key finds the file:
   - a Raw cell: `citations/raw-spelling` (fail), naming the cited spelling and the capture's, in place
     of `raw-missing`; `readCorpus` records no `raw-dangling` for it, and hygiene counts the capture
     cited;
   - a ledger entry: `verifyLedger` asks each folder's listing, segment by segment, never a lookup by
     name - which answers for any spelling where case folds and for the one written where it does not
     - and an entry whose file is on disk only in another spelling is `raw-spelling`, with the name on
     disk, and is not read; `provenance` reports it as `provenance/raw-spelling`, adds no
     `fetch-entry-exists` for a row whose capture that entry names, hygiene counts the capture recorded,
     and a source sibling so named is not "a source no fetch names - remove the file";
   - handoff: `handoff-capture-misspelled` for the row and the chain's `raw-spelling`, neither "did not
     travel" nor "the ledger lost entries", and one remedy that lists each change (`misspelledRemedy`);
   - the cache: a capture a row cites or an entry names in another spelling is on record, not a stray;
     a name that is another capture as written - two files one key apart, which a filesystem that keeps
     case apart can hold - names that one;
   - the validator: ADR-0215's refusal, over the `rawPath` of the ledger's names.
4. **The ledger's spelling is the capture's name.** Each finding says what to change: write the Raw
   cell as, and rename the file to, the name the ledger records (`misspellingFix`), with `git mv` so
   that git records a change of case alone; the ledger is evidence and is not rewritten, as ADR-0215's
   producer refusal says. A capture no entry names keeps its own name.
5. **Not an integrity failure.** `raw-spelling` is not among the commit gate's `INTEGRITY_RULES`
   (ADR-0093): nothing shows the bytes altered, the fix is a rename inside `research/`, which a commit
   confined to `research/` must be able to carry, and on a machine that does not fold case the same
   corpus failed `raw-missing`, which is not one either. The gate's own check for a removed capture
   (#312) stays exact: renaming the file to the ledger's spelling stages a deletion of the other
   spelling, which a key-folded check would block.

## Rejected alternatives

- **Name a ledger entry written with backslashes instead of reading it** (the audit's second remedy
  for B-5). The ledger is evidence and is never edited, and no file can be renamed to a name holding a
  backslash on Windows: the finding would have no remedy. The Raw cell has read a backslash as a
  separator since 2026-09-27; the ledger's side now does the same.
- **Join by `pathKey`, folding case and Unicode form.** The kit's own verdict would agree on every
  machine, but the corpus would not mean one thing: the Raw cell is a path a builder opens by hand, and
  the ledger names a file a Linux checkout does not have under that name. It translates a name, which
  ADR-0215 refused for a package; and where case is kept apart two captures one key apart make the
  join ambiguous.
- **Fold case only where the filesystem folds it.** Two machines, two verdicts and two diagnoses for
  one corpus - the state the audit found, where a Linux builder failed a corpus differently from the
  collector. ADR-0215 judges by one spelling on every machine.
- **Fold separators and leave `.` segments as written.** `./research/raw/a.md` opens the same file on
  every machine; named, a Raw cell would fail for a spelling no machine reads differently, and in the
  ledger, which is not edited, the finding could never be cleared.
- **A rule per side, or the audit's `citation-case`.** One name, `raw-spelling`, in each check that
  meets it, so a reader greps one word; "case" would misname a Unicode-form difference.
- **Read a misspelled entry's file through its on-disk spelling and hash it.** The finding fails the
  corpus either way, and once the file has the ledger's name the next run verifies its bytes; read now,
  the chain would vouch for bytes under a name the ledger does not give.
- **Decide handoff's "on disk" by the capture index for every row.** It would change the words for a
  Raw cell naming a file outside `research/raw/`, which is not this defect; the index decides only the
  near miss.
- **Fold case in the commit gate's check for a removed capture.** It would block the rename that fixes
  `raw-spelling`.

## Consequences

- A ledger entry written with backslashes is its capture to every reader on every machine: the
  corpus of state 1 passes preflight and handoff, the WARC export and measure read it, and a name whose
  backslashes climb out of the project is `raw-outside` on Linux as on Windows.
- State 2 is one finding in preflight, `citations/raw-spelling`, and one in handoff,
  `handoff-capture-misspelled`, with `ledgerLost: false` and no push or ledger-checkout remedy (the
  audit's reviewer test). State 3 is `citations/raw-spelling` and `provenance/raw-spelling`, both
  naming the rename, and handoff fails it as preflight does. State 4 is `provenance/raw-spelling` alone:
  a commit confined to `research/` is allowed, where `fetch-entry-exists` blocked every commit. State 5
  is a cache hit. State 6 is refused by name, `ZIP-PATH`, and the same ledger with the packaged
  spelling passes on every machine.
- A project whose capture folder is spelled another way than `research/raw` - the kit always writes
  that one - on a filesystem that folds case has every entry named `raw-spelling` there; on Linux the
  folder the ledger names is not there at all. ADR-0215 already refuses to package it.
- The 44 corpora give the verdicts they gave: old lib and new give the same chain problems, traces,
  current captures, corpus problems and handoff findings for each, and the same preflight verdict,
  counts and findings by check and rule (probed 2026-11-10).
- Cost: `verifyLedger` lists each folder on a recorded path once per call (three for a capture);
  `traceOf` reads the ledger's names through `rawPath` once per ledger read, not once per row; a
  near-miss lookup runs only when the exact join misses.
- Not covered: evidence-context reads the file a Raw cell names through the filesystem (an excerpt for
  the agent, not a verdict); the timeline prints a ledger name as written; a Raw cell naming a file
  outside `research/raw/` is `raw-missing` as before.
- Tests: `corpus.test.mjs` (`rawPath` and the trace and rank through it; the cache's record in any
  spelling), `provenance.test.mjs` (every reader takes an entry written with backslashes; a capture on
  disk only in another case than its entry, either way round, is `raw-spelling`), `checks.test.mjs`
  (a re-cased Raw cell is one `citations/raw-spelling`), `handoff.test.mjs` (one finding and
  `ledgerLost: false`; a renamed capture fails handoff as it fails preflight),
  `artifact-validator.test.mjs` (a backslash ledger name is the packaged capture, and in another case
  is refused).

## Trigger to revisit

- A filesystem in use folds what `pathKey` does not, or keeps apart what it folds - a case-folding
  Linux directory (ext4 casefold), say - so that "on disk only in another spelling" and the machine's
  own answer part again.
- A real corpus holds two captures one key apart: the near-miss lookup takes the first in the folder's
  order.
- A new reader joins a recorded path - a Raw cell, a capture's name, a ledger name - without `rawPath`.

## Amendment, 2026-11-10 - the words for two spellings name each fold the key makes

`pathKey` drops the code points Mac OS Extended ignores before it folds case and Unicode form (ADR-0215, amended
2026-11-10), so `spellingKey` finds two spellings one such code point apart: `a`, a zero-width non-joiner and `b.md`
beside `ab.md`. The words every finding about two spellings uses (`TWO_SPELLINGS`: the citation check's and
provenance's `raw-spelling`) named letter case and Unicode form alone, and said Windows folds Unicode form, which NTFS
does not; the handoff's remedy (`misspelledRemedy`) named the same two. Found by the writer of that fix (the phase-2
review of the remote route, F1). Now both name each fold with the filesystems that make it - letter case (Windows,
macOS), Unicode form (macOS), and a code point Mac OS Extended ignores, such as a zero-width non-joiner - and so does
`spellingKey`'s comment. Words only: decision 2 stands, no fold is joined, and no finding or verdict moves.

Trigger to revisit: as above; or `pathKey` folds another kind of difference.
