# ADR-0220 — Ledger verification looks at each file once, and doctor warns when a project's verdict nears the commit hook's watchdog

- **Date:** 2026-11-08
- **Status:** accepted
- **Area:** `fetchproof/lib/provenance.mjs` (`verifyLedger`, `isLineEndingRewrite`),
  `fetchproof/lib/core.mjs` (`projectFile` and `realInside`, an optional `realRoot`),
  `fetchproof/lib/doctor.mjs` (`runDoctor`'s `clock`, the `gate-watchdog` finding, `gateWatchdog`)
- **Prompted by:** the independent audit of 2026-11-04 - FP-016 (E-2: about 7 ms an entry on NTFS,
  `verifyLedger` 75 s at 10,000 entries and 321 s at 50,000; its fix: memoise per exact `file`
  string, resolve the root once, no sketches when `verifyLedger` reads the corpus itself) and FP-082
  (H-1, its skeptic review: with 25,033 entries preflight took 131 s, the default 120 s watchdog
  killed the commit gate and the commit was allowed with one line on stderr; doctor neither
  measures nor warns); section 11, P1-5 (memoise; doctor warns near the watchdog budget; then a
  verified-prefix checkpoint)
- **Extends:** ADR-0076 (the real-path check: the root is resolved once for a caller that asks about
  many files), ADR-0142 (the hook's watchdog and the one grammar it is read in, which doctor now
  reads too). ADR-0020 and ADR-0214 are unchanged: a watchdog kill is still decided by the posture.
- **Freeze (ADR-0117):** the memo is a bug fix - a cost that grew with the entries where it belongs
  to the files - with one obvious remedy. The doctor finding `gate-watchdog` is a new check: the
  freeze is lifted for that one item by the owner's instruction of 2026-11-06 to do every fix the
  audits found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and
  the owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the
  freeze, record the lift per item). No flag, configuration key or format is added; `runDoctor`'s
  `clock` is a test seam. P1-5's checkpoint and FP-016's progress line are not part of this.
  Unrelated work stays frozen.

## Context

For every entry, and for the source sibling an entry names (ADR-0140), `verifyLedger` asked
`projectFile` where the file is - `access`, the real path of the project root, the real path of
the file, `stat` - and then read the file and hashed it. On Windows each real path is an `lstat` of
every folder above it. That is the cost of a FILE, paid once per ENTRY: a ledger names one file
many times when the collector reuses a capture (`writeRaw` names a capture by its date and digest,
so a same-day refetch that comes back byte-identical lands on the same file), and the audit's
synthetic ledgers reused the repository's 27 captures. Given no snapshot - `repairLedgerTail`,
`rebuildLedger`, the audit's own probe - it also called `readCorpus`, which read, parsed and
sketched every capture for the `corroboration` check, and then used the ledger alone.

The audit measured about 7 ms an entry. Its skeptic review drew the consequence: with 25,033 valid
entries `preflight` took 131 s, the hook's default watchdog (`githooks/pre-commit`, 120 s) killed
the gate, and on the default, fail-open posture the commit was allowed with one line on stderr -
from then on, for every commit, with no configuration changed. Under `failOpen: false` every
commit was blocked instead. Doctor timed nothing and said nothing. On this branch's host (Windows
11, NTFS, the commit hook's suite running beside it) 1,000 entries over 20 captures took 4.5 s
given no snapshot and 5.1 s given one, and each capture was read 51 times.

The production callers - preflight's `verdictContext`, `verifyHandoff`, `measure`, the artifact
state and the checks - all pass the snapshot they read, and doctor verifies once, in
`verdictContext`, and hands that chain to `verifyHandoff`. `appendFetch` does not call
`verifyLedger`: `assertAppendable` checks the chain's links only, reading no capture, so its cost
is the ledger's parse and one hash per entry, which this does not change.

## Decision

1. **One look at each file per call.** `verifyLedger` keeps a map from the name an entry spells to
   what `projectFile` found and - read on the first entry that carries a hash - the file's digest
   and its digest with CRLF folded back to LF (null when the bytes hold no CRLF). Every entry is
   still judged against the hash it recorded and reported under the name it spells; every problem,
   its order and its words are as before. The fold is `isLineEndingRewrite`'s, through one function,
   and bytes with no CRLF are not decoded.
2. **The key is the exact string an entry spells.** `research/raw/x.md` and `research/raw/./x.md`
   are each looked at and read; nothing is folded for case or separators.
3. **The root's real path once.** `projectFile` and `realInside` take an optional `realRoot`, the
   root's real path; `verifyLedger` resolves the root once and passes it. When the root cannot be
   resolved it passes nothing, and each file resolves the root and is judged as before. Every other
   caller is unchanged.
4. **Given no snapshot, `verifyLedger` reads the ledger alone** (`readLedger`): no capture index, no
   sketches. A snapshot a caller passes is used as given, so preflight's, read by `readCorpus`,
   keeps its sketches for `corroboration`.
5. **Doctor times the verdict and warns near the watchdog.** It times `verdictContext` and
   `runPreflight` - the corpus read, the ledger verified, the checks run: the work the commit gate
   does inside the watchdog - and for a gated project whose verdict took half the hook's budget or
   more it adds a warning, `gate-watchdog`. The budget is the hook's: `FETCHPROOF_GATE_TIMEOUT` when
   it is a duration the hook reads (`gateTimeoutSeconds`, ADR-0142), 0 meaning no watchdog and no
   warning; otherwise the hook's default, `GATE_REST_S`, 120 s. The warning says what was timed and
   against which budget, that the gate also copies the staged research/ out of the index and so
   takes longer, and what the posture does at the kill: on a fail-open machine the commit is allowed,
   unjudged, with one line on stderr; on a fail-closed one it is blocked. Its fix names
   `FETCHPROOF_GATE_TIMEOUT` for the commit at twice the time rounded up to a minute, and the suite's
   budget on top for a commit in the kit's own checkout that runs the suite. It is a warning, so
   doctor stays READY.

## Rejected alternatives

- **`readCorpus` with `sketches: false` for a `verifyLedger` given no snapshot** (the audit's and
  the plan's words). It needs a new option on `readCorpus`, and still reads, parses and counts the
  render failures of every capture, then reads each one again to hash it; the walk needs the ledger
  alone.
- **Key the memo on the resolved path, or on a name folded for case or separators.** A folded key
  lets one file's bytes answer for another's on a filesystem that keeps the two apart - `A.md` and
  `a.md` on Linux, where a backslash is also a character of a name; the resolved path needs the very
  walk the memo saves. The exact string is never ambiguous and costs nothing.
- **Memoise each file's verdict instead of its digest.** A second entry naming a verified file with
  another hash would pass unexamined: the comparison stays per entry.
- **Keep each file's bytes for a later mismatch.** In a checkout git rewrote with CRLF every capture
  mismatches, and the call would hold the whole corpus in memory; the fold's digest is taken once,
  when the bytes are read.
- **`fs.realpathSync.native`, one system call, for the per-file check.** It is another resolver than
  the one ADR-0076's check uses, and both sides of the comparison would have to move to it together:
  a change of that check, not of its cost.
- **Resolve each folder once and `lstat` only a file's last name.** A second real-path walk beside
  `projectFile`, the one helper kept so that no reader of a recorded path misses a step.
- **The verified-prefix checkpoint** (P1-5's third part). A cache with its own invalidation and its
  own ADR; phase 3. Until it lands a corpus of many distinct captures still costs time for each one,
  which is what decision 5 is for.
- **A watchdog kill that blocks on every machine.** The owner's decision of 2026-11-08, D3 a, keeps
  the watchdog's kill with the posture (ADR-0214, decision 2); this would reverse it.
- **Time `verifyLedger` alone in doctor** (the plan's "verify time"). The watchdog bounds the whole
  gate, and the corpus read - which sketches every capture - and the checks grow with the corpus too:
  with 1,000 entries naming 1,000 captures here, the corpus read took about 8 s of the 13 a call
  given no snapshot used to take. The work the gate does is the only figure its budget can be
  compared with.
- **Compare the ledger's entry count with a threshold** (the audit register's other reading). The
  cost differs by machine and filesystem by an order of magnitude, and after decision 1 it follows
  the files, not the entries: a count warns too early on one machine and too late on the next.
- **Spawn the commit gate from doctor and time it.** The gate judges the index, which doctor does
  not stage; in the kit's checkout it runs the suite; and it would double doctor's run on exactly the
  corpora where it is slow, when doctor computes the same verdict already.
- **Warn only past the budget, or at 80 or 90% of it.** Past it every commit is already allowed.
  Doctor's figure leaves out node's start, the staged list, the index copy and its removal, and the
  load a commit is made under; half leaves room for those and for a corpus that grows between two
  runs of doctor.
- **A `pass` line carrying the time on every run.** Every report would then hold a figure that
  changes from run to run; the finding is for the state that needs action.
- **Fail doctor on it.** Nothing is wrong with the corpus; the remedy is the operator's budget.
- **A progress line past a few thousand entries** (FP-016's second half, an improvement): its own
  item.

## Consequences

- On this host, given no snapshot and given one: 5,000 entries over 20 captures 0.28 s and 0.22 s,
  where 1,000 had taken 4.5 s and 5.1 s; 25,000 entries 1.0 s and 0.65 s. With every entry naming a
  capture of its own (1,000 of each) a call given no snapshot fell from 12.9 s to 3.6 s, the
  captures no longer read and sketched; given a snapshot it took 4.4 s against 4.7 s, inside this
  loaded host's noise. Timed apart, resolving the root once saved about 40% of `projectFile` (1.0 to
  1.7 s for 1,000 files, the root six folders below the drive); reading and hashing is the rest. A corpus of
  many distinct captures is still linear in them, and doctor now says when that nears the budget.
- A capture whose bytes change while one call runs is judged by one read, where each entry read it
  anew.
- `verifyHandoff` given no snapshot - `handoff.mjs` - still reads the corpus with its sketches,
  through `readCorpus`, which takes no option: its own read, not `verifyLedger`'s, left to its own
  item.
- Doctor takes no longer than before: it times the verdict it already computed.
- In the kit's own checkout the hook's watchdog, unset, is the suite's budget plus `GATE_REST_S`,
  and a commit that touches fetchproof/ runs the suite inside it; the 120 s doctor compares with is
  the share `lib/gate.mjs` keeps beside the suite. With `FETCHPROOF_GATE_TIMEOUT` set there, that
  share is the smaller of 120 s and half the watchdog, which doctor does not model; the kit's own
  corpora are far below both.
- Where neither `timeout` nor `gtimeout` is on PATH the hook runs the gate unwatched; doctor does not
  ask which, and warns as if it were watched.
- Tests: two, both red on 68ebed0. In `provenance.test.mjs`, a 5,000-entry chain over 20 files:
  each file read once and its real path resolved once, the root once; then an entry naming a
  verified file with another hash, and one naming a file a second way, each reported under its own
  name. In `doctor.test.mjs`, the warning under an injected clock, its words for each posture, the
  hook's grammar, an ungated folder, and the real clock. No test asserts a time.

## Trigger to revisit

- A commit gate killed by the watchdog on a project doctor did not warn about: the share, or what
  doctor times, is wrong.
- A real corpus past about 10,000 distinct captures (the audit's open question, section 14, item 25):
  the checkpoint is then due, with its ADR.
- The hook's watchdog rule changes (ADR-0142), or the edit hook gets a timeout of its own (D3's other
  half): the budget doctor compares with follows it.

## Amendment, 2026-11-10 - handoff reads the corpus without sketches

The Consequences above left `verifyHandoff`, given no snapshot - `handoff.mjs`, a builder's first
command - reading the corpus through `readCorpus`, which took no option and sketched every capture for
the `corroboration` check that handoff never runs: probed on 7c69524, one capture of 1,200 words cost
6,214,272 hashing steps in handoff's read, as many as in a full one. `readCorpus(root, { sketches })`
now hands the option to `readCaptures`, and `verifyHandoff` reads with `sketches: false`; a snapshot a
caller passes is used as given, so doctor's and the validator's keep theirs. The alternative set aside
above - `sketches: false` for `verifyLedger` - stays set aside: that walk reads the ledger alone. A bug
fix under ADR-0117, tested in `handoff.test.mjs` by counting, never by timing.
