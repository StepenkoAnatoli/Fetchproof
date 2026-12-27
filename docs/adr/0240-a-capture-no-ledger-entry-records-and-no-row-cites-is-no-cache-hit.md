# ADR-0240 — A capture no ledger entry records and no evidence row cites is no cache hit, and its page is fetched again

- **Date:** 2026-11-09
- **Status:** accepted; amended 2026-11-10, 2026-12-25 and 2026-12-26, below
- **Area:** `fetchproof/lib/corpus.mjs` (`cacheDecision`), `fetchproof/lib/collect.mjs` (`collectOne`,
  its dry run, `refreshCaptures`), `fetchproof/lib/research-run.mjs` (the budget's and a search's
  question to the cache), `fetchproof/lib/decompose.mjs` (phase 0's)
- **Prompted by:** the independent audit 2026-11-04, FP-019 (E-5, Medium; its skeptic review agrees):
  a capture written but never recorded in the ledger is a cache hit for `refreshDays`, and only a
  hygiene warning names it. The audit proposed two remedies - treat a capture no `scrape` entry names
  as not cached, fetching it again or recording it when the bytes match; or write the capture under a
  temporary name and rename it once `appendFetch` succeeds - either applied only when the ledger is
  present and not empty, so a corpus whose ledger was lost is not fetched again. Its roadmap names the
  same write-ahead ordering, with a pending marker as the other form.
- **Extends:** ADR-0025 (the decision is taken under the corpus lock, from disk; it now also asks the
  ledger read there), ADR-0122 (a ledger that cannot record refuses before a run spends and again at
  the append; the second refusal is one way a capture is left unrecorded), ADR-0140 (the source is
  written before the append too).
- **Freeze (ADR-0117):** a bug fix. No command, flag, check, refusal, configuration key or file format
  is added: `cacheDecision` takes two options and answers one more reason, and the collector's log
  line says why it fetched.

## Context

`collectOne` writes the capture (`writeRaw`), hashes it, writes the source beside it (`writeSource`),
and only then appends the ledger entry (`appendFetch`), all under the corpus lock. The cache is built
from the files under `research/raw/` (`readCaptures`), and `cacheDecision` asked only a capture's
date. So a collector stopped between the write and the append - killed, out of disk on the append, or
refused inside `appendFetch` by a ledger whose tail was torn or whose chain was broken - left a capture
no entry records, and every later run took it for a cache hit for `refreshDays`. Probed at cff901c: a
torn tail made the append refuse after the page was fetched and written; once the ledger was repaired
(`repairLedgerTail`, what `doctor --fix-arity` runs), the next `collectOne` of the page answered
`cached` and never asked the adapter. A plan URL whose capture had no entry was `cached` in a run and in its dry run, a search that
returned it held it as already captured and never picked it, and phase 0 counted it cached. Such a
capture is no evidence - a row citing it fails `fetch-entry-exists` - and only `hygiene/uncited-capture`
warned: "is under research/raw but no ledger entry records a fetch of it and no evidence row cites it".
`writeSource`'s own comment records an earlier way into the same state.

## Decision

1. `cacheDecision(captures, url, { ..., ledger, rows })`, asked with the record - `ledger` the ledger's
   entries, `rows` the evidence rows - takes a fresh capture for its page only when the capture is on
   record: a `scrape` entry names it, or a row cites it - by its Raw cell, or by the row's URL when the
   Raw cell is empty, as `hygiene/uncited-capture` reads a row. A capture with neither is a **stray**,
   and the answer is `{ hit: false, reason: 'unrecorded', entry }`. A forced, undated or stale capture
   is decided first, as before. Without both arrays nothing is known of the record, and the date
   decides as before.
2. Every caller asks with the record. `collectOne` asks with the ledger it reads under the lock - the
   same read now ranks its refresh - and the run's rows, `corpus.evidence`, to which it adds each row it
   writes. Its dry run, `runResearch`'s budget and its search's "already captured", and phase 0 ask with
   the ledger and the rows the run read. A capture the run itself writes is cited by the row added to
   `corpus.evidence`, so it is never a stray to the run's later questions.
3. A stray's page is fetched again, and its bytes are written as any capture's are. A capture's name is
   its date, title and URL digest, and `writeRaw` reuses a file holding the same bytes, so the same page
   on the same day lands on the stray's own name: the new entry records the file that was there, and
   nothing is left a stray. A page that changed is written beside it (`.r2.md`), recorded and current -
   on one day a capture a fetch recorded outranks one none did (`newer`) - and the stray stays on disk
   for `hygiene/uncited-capture` to name. The log says why the page was fetched: "refreshed: no ledger
   entry records the last capture, <file>".
4. A capture a row cites is no stray though no entry names it, and stays a hit. That is a ledger that
   lost entries - deleted, emptied, restored from an older commit, cut short - which handoff names
   (`handoff-ledger-missing`, `handoff-ledger-empty`, `handoff-capture-unledgered`) and preflight fails
   (`fetch-entry-exists`), with the remedy: restore the ledger from git, or re-collect with `--force`.
   The cache does not spend ahead of that choice.

## Rejected alternatives

- **Write the capture under a temporary name, and rename it once `appendFetch` succeeds** (the audit's
  second remedy). It moves the crash window to a worse state: a kill between the append and the rename
  leaves an entry naming a capture that is not on disk, which fails preflight (`raw-missing`) and
  handoff (the audit's own state B), where a stray only warns. On Windows a rename fails with EPERM or EBUSY while a scanner or
  the indexer holds a file it has just seen written, which is when this rename would run;
  `renameRetrying` waits about 0.6 s for it, and a rename still refused after the append is that
  worse state again. The temporary name is a new kind of file under `research/raw/` that the reader,
  the packager and the ignore rules would all have to learn, and it does nothing for a stray already
  on disk.
- **A pending marker**, written before the capture and removed after the append. It would name a
  crash's stray exactly, but it is a new file format under the freeze and a write that can fail in
  its own turn, and, like the rename, it says nothing of a stray already on disk or put there by hand,
  the state the audit reproduced.
- **Record the stray without fetching it again** (recording it "when the bytes match" with nothing to
  match them against). The ledger records fetches the collector made; an entry for bytes no fetch
  produced would vouch for a file the kit did not see arrive, and a file put under `research/raw/` by
  hand would become evidence. The bytes are matched the honest way: the page is fetched, and the stray's
  name is kept only when the fetch wrote the same bytes.
- **Apply the rule only when the ledger is present and not empty** (the audit's gate, so a corpus whose
  ledger was lost is not fetched again). The gate flips as soon as one new fetch starts a ledger: from
  then on, in the same run and under the lock, every capture the lost ledger had recorded would be a
  stray, and its page fetched again - the very case the gate was meant to spare (probed: with the
  ledger lost and one new page collected, the ledger alone answers `unrecorded` for an old page, its
  row `fresh`). A lost ledger's captures are the ones its evidence rows cite, so the citation spares
  them, in this run and every later one; beside it the gate would only have kept a first fetch's
  stray a cache hit.
- **Spare a capture by its date** (one retrieved before the ledger's first entry predates the ledger).
  It trusts a date the file states about itself; a ledger lost and started again on the day its pages
  were collected would still have them fetched again; and the evidence table already answers the
  question.
- **Fetch again a capture a row cites, too.** It would mend a lost entry only when the page is unchanged
  on the same day; on any other day it writes a new capture and a new row that supersedes the one
  cited (`cites-superseded-row`), where restoring the ledger from git costs nothing and restores every
  entry. Whether to spend is the operator's choice, and handoff and preflight name it.
- **Ask only in `collectOne`.** The budget, a search's "already captured" and phase 0 ask the cache
  before `collectOne` is reached: the budget would not have counted the fetch it paid for, and a search
  or phase 0 would never have reached a stray's page at all. The cache decision is one predicate, and
  every caller asks it the same question.
- **Fall back to the newest recorded capture of the URL** when the current one is a stray. Only a
  stray left by a forced refresh, inside the window, would gain by it, at the cost of a second index
  per URL; the page is fetched again instead, once.
- **Delete the capture when `appendFetch` refuses**, as `registerPrior` deletes its file. It covers the
  refusal, not a kill; deleting under `research/raw/` is something the collector never does; and a file
  `writeRaw` reused may be another fetch's recorded capture. A stray no longer stands in anyone's way -
  the next fetch of its page records it or writes beside it - where a `PRIOR.md` left behind blocked
  registering a prior.
- **Make the hygiene warning louder for a stray** (the audit's expected behaviour for E-5). A new check
  or a new severity, which is an improvement of its own; this fix makes a stray harmless to the cache,
  and the warning still names it.

## Consequences

- A collector killed, out of disk or refused between a capture and its record costs one fetch of
  that page in a later run. When the page has not changed that day, the stray is recorded under its
  own name; otherwise it is left beside the new capture, and hygiene names it.
- A run's budget counts a stray's page as the fetch it is, and `--dry-run` says "would collect
  (refreshed: no ledger entry records the last capture, <file>)".
- The run's own questions use the ledger it read at its start. A capture another collector recorded
  since, which the run's rows do not cite, reads as a stray there and takes a budget slot that
  `collectOne`, asking the ledger under the lock, then answers from the cache: a slot miscounted, never
  a second fetch.
- A first fetch killed before any ledger exists leaves a stray and no ledger: the next run that names
  the page fetches it again, where the gate set aside above would have kept it a hit.
- A stray dated later than the day its page is fetched again - a date in the future, which only a
  hand or a wrong clock writes - stays its page's current capture when the corpus is reopened, since
  `newer` compares dates first, so each run fetches that page once more until the stray is removed;
  hygiene names it. Before, such a capture was a hit for good, its age never above `refreshDays`.
- In a corpus whose ledger was lost, a capture no row cites is fetched again if a plan or a search
  names its page within the window; a capture a row cites is not.
- A Raw cell spelled otherwise than its file (a letter in another case, which the reader does not
  fold) does not cite the file here, as it does not for hygiene; such a capture is fetched again only
  when no entry names it either.
- Preflight, handoff and the commit gate are unchanged: no check, rule or reader of theirs changed.
- Tests: seven, six of them red on cff901c. `corpus.test.mjs`: `cacheDecision` asked with the record
  (a stray, an entry, a row, an empty Raw cell, the reasons decided first, no record). `collect.test.mjs`:
  a stray's page fetched again and recorded under the stray's name, with the dry run's words; a stray
  whose page changed left beside the new, current capture; a run's budget, dry run and search taking a
  stray's page for a fetch; and a guard, green on cff901c by design - a corpus whose ledger was lost
  keeps its cited pages after a new fetch starts a ledger, in that run and the next.
  `concurrency.test.mjs`: the page whose record a torn ledger refused is fetched again once the ledger
  is repaired, and recorded under the capture it left. `decompose.test.mjs`: phase 0 fetches a stray's
  page rather than counting it cached.

## Trigger to revisit

- A ledger entry written before the capture (an intent, then its confirmation), or any write-ahead
  record in the ledger's format: a stray could then be told by the ledger alone.
- A collector that writes a capture without its evidence row, or rows before the append: "a row cites
  it" would no longer mean that the collector finished with it.
- The owner deciding that a lost ledger's cited captures are to be fetched again without being asked.

## Amendment, 2026-11-10 - a capture no fetch recorded, dated after today, ranks as undated

The Consequences above left a stray dated in the future - which only a hand or a wrong clock writes -
its page's current capture on every reopen, since `newer` compared dates first: fetched again and
recorded, the page was the stray's again when the corpus was reopened, and was fetched once more on
every run (probed on 7c69524: a stray dated 2099-01-01 kept its page fetched on each of two runs).
`newer` now ranks a capture the ledger's rank does not hold - no fetch recorded it - that is dated
after today (UTC, the day the collector dates a capture by) as undated: below every dated capture of
its page, so the capture the fetch wrote and recorded is current on that day and on every later one.
The page is fetched once, and the stray stays for hygiene to name. One day is read for a whole read
of the capture folder. A capture a fetch recorded keeps its date as written, the date by which the
gate's supersession (`supersededRows`) orders rows. A bug fix under ADR-0117.

Rejected: ranking a date after today as today - today moves, so from the next day on the stray
outranked the capture recorded the day before and its page was fetched again once a day (probed: with
the page recorded the day before, the stray was current on reopen and the page fetched a second
time); ranking every capture dated after today as undated, recorded ones too, which would make the
reader hold an older capture current where the gate's supersession holds the later-dated row current;
naming the stray louder - a check or a severity of its own, set aside above as an improvement, while
the collector's log line already says why each fetch happened and the cost was the fetch; ranking a
recorded capture over an unrecorded one whatever their dates, which would change the capture a row
with an empty Raw cell cites, and so the gate's verdict, beyond this item; reading a future-dated
capture as undated in `cacheDecision`, which fetches its page again while the capture stays current -
the same defect under another reason.

Not covered: a capture a fetch recorded with a clock ahead is its page's current capture, and fresh,
until its date is a refresh period past (its age is below zero), as before and as the gate's
supersession reads it; with the ledger lost, no capture is recorded, so a future-dated capture a row
cites ranks below its page's other captures while the supersession orders its row by its date.
Tested in `collect.test.mjs`: a stray dated 2099-01-01 is not the current capture once its page is
recorded, on that day or with the page recorded the day before, and the page is fetched once.

## Amendment, 2026-12-25 - a capture on record that no row cites gets its row

The other window stands between the ledger entry and the rows. A collector stopped there left a page paid for with no row.
It is no stray, so for `refreshDays` each run said "cached", wrote no row and did not say so. Only `hygiene/uncited-capture`
named it (Fable's review, 2026-12-24, F-68).

1. **The row is written from the capture**, by the run that next names or finds its page while the capture is fresh.
   `cacheDecision` says `uncited` on such a hit, and `collectOne` writes the row the collection was to write: the capture's day,
   the ledger's source type, a Finding drafted from its text for an agent to rewrite. SOURCES.md gets its row where it has
   none. Nothing is fetched, the log and the summary say it, and a dry run says that a run would.
2. **A capture a row cites gets no second one**, whatever way a reader takes it: its Raw cell, another spelling of it, or the
   URL with the cell empty. The table is read again under the lock, as another collector may have written the row.
3. **No row takes an ID that the contract cites and no row holds**, a page just fetched included. Rows lost with an older
   copy of the table come back in the order of the plan, and a citation would have come to rest on another page, with the
   gate green.
4. A table refused after a page's fetch says that a later run writes the rows (ADR-0252), and a citation whose refresh has no
   row names such a run beside git and the hand (ADR-0193).

A row deleted on purpose comes back while its capture is fresh and the plan names or finds its page. One that nobody cites
does no harm. *(It did: the amendment of 2026-12-26 says what a run leaves out now.)*

A bug fix under ADR-0117: no command, flag, check, key or format is added.

Rejected:

- **Name it and write nothing.** The operator would copy by hand what the kit holds.
- **Write the rows of every such capture on any run.** A run touches the pages of its plan.

## Amendment, 2026-12-26 - a page that was left out stays out, and SOURCES.md keeps what somebody wrote

A row nobody cites does harm. The approval and the brief's stamp read every row, so a run that fetched nothing wrote a deleted
row back and put an approved project in review again. And where no check could read the table's header, a run wrote every row a
second time (the phase-2 review of the reader, 2026-12-26, finding 3).

1. **A run writes no row for a capture**, and says why, as a dry run does (`leftOut`):
   - that EVIDENCE.md names anywhere: below the table or in one of rejected pages, or in rows that no check reads;
   - whose text the page's newest row holds already, a refresh that found the page unchanged (ADR-0193, amended);
   - that the brief was answered without: an authored brief, over the corpus as it stands. Drafting it again takes the page in,
     and the run says so. Where a citation rests on an older text of the page the row is written all the same, as the gate fails
     that project and names a run as a way to put the row back.

   So no run ends the warning on a citation older than the limit whose page was captured again since, unchanged, and has no row for it.
   The warning had named such a run each time. It names the capture and the row to write by hand (the last review before the push,
   2026-12-27, finding 10).
2. **Any other deleted row comes back**, and the run says how to leave the page out: delete the row, and name its capture below
   the table.
3. **A fetch that reuses a capture lets its row stand**, however the Raw cell names it: a link, a code span, backslashes or
   blank. `--force` over an unchanged page had added a second row beside such a one.
4. **In SOURCES.md a refresh keeps a Type and a "Used for" that somebody wrote** (finding 14); it had put the plan's in their
   place. A Type is somebody's where it is not the one the ledger holds. A "Used for" is the kit's where it holds ids alone, a
   request, phase 0, or a reason or a search of the plan as it stands. A reason that the plan has changed since cannot be told
   from somebody's words, and stays.

Left as it was: a new page collected under a header in bold, or one that is lost, gets an id the table holds already. The gate
fails such a header.

A bug fix under ADR-0117: no command, flag, check, key or format is added.
