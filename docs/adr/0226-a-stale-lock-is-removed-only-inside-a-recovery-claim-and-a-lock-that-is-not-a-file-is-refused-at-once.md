# ADR-0226 — A stale lock is removed only inside a recovery claim of its own, and a lock path that is not a file is refused at once

- **Date:** 2026-11-09
- **Status:** accepted
- **Area:** `fetchproof/lib/provenance.mjs` (`acquire`, and `recoverStaleLock`, `lockKind` and
  `recoveryClaimPrefix`, new), `fetchproof/lib/artifact.mjs` (`EXCLUDED_PREFIXES`),
  `fetchproof/lib/artifact-validator.mjs` (`FORBIDDEN_PREFIX`), `fetchproof/template/.gitignore` and
  the `.gitignore` of this repository's root and of every project under `docs/decisions/`
- **Prompted by:** the independent audits of 2026-11-04 - U01 (section 6.3: a contender reads a
  holder, decides it is recoverable and unlinks the pathname, so two contenders can both classify
  one stale holder, and "a second read/nonce check alone still leaves a check/delete window"), with
  R08 and E3 (settle it with deterministic barriers; a stress loop alone is insufficient) and
  remaining unknown 3; and FP-051 (E-8: a `.fetches.lock` that is a directory is waited on for the
  whole 120 s as "a holder with no pid, possibly mid-write", and once 30 s old is refused
  `LOCK_STUCK` with a `del` hint that cannot remove a directory; its fix: `lstat` the lock on EEXIST
  and refuse a non-file at once with an `rmdir` / `rm -r` hint). Decision 6 closes the item this
  ADR's first draft left open (2026-11-09): a claim left behind was neither ignored by git nor kept
  out of a package, where the lock beside it is both.
- **Extends:** ADR-0025 (liveness, not age: its four rules judge a holder as before, and now judge a
  recovery claim too; neither a live holder nor a live claim is ever broken) and ADR-0020, C2 (one
  lock, one flag, staleness judged only after EEXIST - and now acted on only inside a second
  exclusive step, never by check-then-act).
- **Freeze (ADR-0117):** both are bug fixes. The recovery claim is a new machine-local file beside
  the lock, read by the lock code alone; read as a new file format, the freeze is lifted for that
  one item by the owner's instruction of 2026-11-06 to do every fix the audits found (the brief
  `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of
  2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per
  item). The directory refusal is `LOCK_STUCK`, a code the kit already has; a claim in a package is
  refused with the code and words the lock is, and the template's new ignore line is the kit's own
  scaffolding, both read either way under the same lift. No flag, configuration key or command is
  added. Unrelated work stays frozen.

## Context

`acquire` creates the lock with `wx`. On EEXIST it read the holder, asked `lockRecoverable` whether
it may be broken and, when it may, unlinked the path and tried again - with nothing held between the
judgement and the unlink. Two contenders that judged one dead holder: the first unlinks it and takes
a fresh lock, then the second's unlink, decided before that lock existed, deletes it, and both are
inside the section. The section is what makes the cache decision, the capture write, the `E-##`
allocation, the ledger append and the row updates one operation (ADR-0025); two writers inside it
pay twice for one cache miss, give one `E-##` twice, interleave their row updates and append onto
competing ledger tails. The audit found this by reading and did not reproduce it; its security review
asked for the schedule - pause two processes after both classify the same dead holder, let one
acquire and enter, resume the other, and assert that it can neither remove the fresh owner nor
enter. Driven by barriers on the operator's host (Windows 11, NTFS, Node 24.20.0) against dd7248a,
that schedule broke the section in every run: the paused contender deleted the new owner's live lock
and entered beside it, with the barrier at the end of its judgement and with it just before its
unlink alike.

A `.fetches.lock` that is a directory: `openSync(dir, 'wx')` is EEXIST, and `readText` reads only a
regular file, so the holder named no pid and the stub rule applied. Fresh, the directory was waited
on for the whole 120 s as "possibly mid-write" and the run ended `LOCK_HELD`; past 30 s it was judged
recoverable, its removal failed (EPERM on this host, EISDIR on Linux) and the run ended `LOCK_STUCK`
with `del "<file>"` or `rm <file>`, neither of which removes a directory. Both reproduced on dd7248a.

The fix's own pre-mortem: whatever makes the recovery exclusive can itself be left behind by a crash,
and then needs a bounded recovery of its own; a live holder is never broken (ADR-0025); and Windows
refuses to remove a file another program holds open without sharing its deletion - EBUSY, measured
on this host against a .NET handle, where a handle Node opened shares deletion and the name goes at
once.

## Decision

1. **The removal of a stale holder is a second exclusive step: a recovery claim.** A contender that
   judges the holder recoverable calls `recoverStaleLock(file)`, which:
   - writes a claim of its own beside the lock, `<lock>.recover-<nonce>`, with `wx`, naming its pid,
     host, thread, nonce and time as a lock does;
   - lists the folder for every other claim and judges each by `lockRecoverable`, ADR-0025's four
     rules. A claim that may be alive - a live pid, another host inside 15 minutes, one naming no
     pid inside 30 seconds - is a recovery under way, and the contender stands back and waits as for
     a held lock. A dead one is removed;
   - alone, looks at the lock again, reads its holder again and judges it again, and unlinks it only
     when it is still recoverable; then it removes its claim.

   The exclusion is the claims' order: of two contenders, the second to write its claim lists the
   folder after the first has written, so the two cannot both miss each other. Two that wrote before
   either listed both stand back, and a random pause of 10 to 99 ms (the plain wait is 50 ms) parts
   them. Under its claim nothing else can remove the lock: a gone holder does not release, and every
   other recovery stands back.
2. **A claim's own crash recovery holds no check-then-act.** A claim's name is its writer's alone and
   is never made again, so removing a dead one can never remove a live one; a claim left by a process
   that died is judged by the same rules - at once when its pid is gone, past the stub bound when it
   names none - and removed by the next recovery. A claim this thread left itself, when its removal
   failed, is removed too: one thread never has two recoveries under way. A contender's own claim is
   removed with up to five tries over about 80 ms on EBUSY and EPERM, Windows' answers for a file
   another program holds open.
3. **What cannot be done safely is refused, as a failed removal was.** A claim that cannot be
   written, a folder that cannot be listed and a lock that cannot be removed end `LOCK_STUCK` at once,
   with the system's code and the remedy, as a failed removal did. A recovery waited on until the
   deadline ends `LOCK_HELD` naming the claim, its pid and the pid-reuse check, and the remedy it
   names is the claim, never the lock: a live recovery that resumed after the lock had been deleted
   by hand and taken again would remove the new one.
4. **Reusable.** `recoverStaleLock(file)` is a function of the lock file alone, exported for any lock
   the kit takes with `wx`, with `lockRecoverable` and `lockKind`: the daily page meter's lock (the
   independent audit 2026-11-04, FP-052 (E-9)) is expected to reuse it. It returns `{ freed: true }`
   when the path is to be tried again, or `{ freed: false, why, blocker }` when the caller is to wait,
   and throws the system's error; the caller words its own refusals.
5. **A lock path that is not a file is refused at once.** On EEXIST `acquire` looks at the path with
   `lstat` (`lockKind`) before it reads it. A directory, a symbolic link, a named pipe, a socket or a
   device is `LOCK_STUCK` at once - "the collector's lock is a directory, not a lock file" - with the
   command that removes what it is: for a directory `rmdir "<file>"` on Windows and `rm -r "<file>"`
   elsewhere, otherwise `del` or `rm` (on Windows `rmdir` for a link to a folder). A path gone since
   the open is tried again at once.
6. **A recovery claim is machine-local state, as the lock is.** A claim exists for the few system
   calls of a recovery, and one is left behind only by a process killed inside them or a removal
   refused five times - but then it sat in `research/raw/` as an ordinary dotfile: the printed
   `git add research/` committed it, the producer packaged it, and an approved package carrying one
   validated PASS. Now every claim's name starts with `recoveryClaimPrefix(lock)` - the lock's name,
   then `.recover-` - and by that one prefix:
   - git ignores it beside the lock: `research/raw/.fetches.lock.recover-*` in the template's
     `.gitignore` (so a new project gets it, and `new-project` run again in an older one appends it,
     as it appends every kit rule a project lacks), in the root's and every nested project's
     `.gitignore` here, and `**/research/raw/.fetches.lock.recover-*` among the root's any-depth rules;
   - the producer never packages one (`EXCLUDED_PREFIXES`, beside `EXCLUDED`);
   - the validator refuses one as it refuses the lock (`FORBIDDEN_PREFIX`, beside
     `FORBIDDEN_PAYLOAD`): `FILE-UNDECLARED`, "must never be packaged - it is machine-local state".
   Both match by `pathKey` (ADR-0197), as a file and as a folder, as the never-packaged paths are
   (ADR-0215). A name without the dash, or a claim's name away from the lock's folder, is not one.

## Rejected alternatives

- **Fail closed on a stale lock, with a manual remedy** (the audit's "immediate option", the plan's
  second branch). It is free of the race, and it reverses ADR-0025's "a holder whose process is gone
  is recovered at once": after every crash, kill or Ctrl-C of a collection the next run would stop
  until a person deleted the file, where the F13 tests pin the recovery. Reversing an accepted ADR is
  the owner's call; the claim keeps the decision and takes the race away.
- **One recovery lock at one name, taken with `wx`** (the plan's first wording). Exclusive while its
  holder lives; but a recovery lock left by a crash is broken by unlinking that name, the same
  check-then-act one level down - two contenders that judge one dead recoverer both unlink the name,
  the second deleting the new recovery lock - narrower, not closed (ADR-0020, C2: every added
  condition narrows a window that stays open). Never breaking it automatically instead makes the
  rare crash inside a recovery a manual step.
- **A second read, or a nonce check, before the unlink.** In the audit's words it "still leaves a
  check/delete window": both contenders can read the dead holder again before either unlinks it.
- **Rename the stale lock aside, then check what was moved.** A rename moves a live lock as readily as
  a dead one, and putting it back leaves the name empty for a moment a third contender can take;
  `link`, the one way back that refuses an existing name, is missing on FAT and exFAT.
- **Generation-numbered recovery locks** (break a dead one by creating the next). Exclusive only while
  no generation is ever removed; removing them leaves holes a slow contender can fill beside a live
  higher one.
- **An operating-system lock** (`flock`, `LockFileEx`, an exclusive share mode). Plain Node has none
  of them on every host the kit supports; ADR-0025 set advisory `flock` aside for the same reason.
- **Mark the claim inside the stale lock** (append to it). It changes the format `release` and every
  reader of the lock parse, and a holder still in its create/write window would write over it.
- **For a directory, wait or remove it.** The kit never writes a directory there; waiting cannot
  change it, and removing it removes what someone else put there.
- **`rmdir /s` in the Windows remedy.** In PowerShell `rmdir` is `Remove-Item`, which reads the `/s`
  as a path.
- **Leave a claim out of the ignore rules and the never-packaged list** (this ADR's first draft,
  because a new template line makes every older project warn `kit-rules-missing`). A claim is rare
  and harmless to read, but it names a host and a pid, and committed or packaged it travels as if it
  were part of the corpus; the warning is the kit's own way to bring an older project's rules up to
  date, as it did for the override log (ADR-0081).
- **One glob for the lock and its claims** (`research/raw/.fetches.lock*`). It would also ignore any
  file a person names beginning so, and it is a new line all the same.

## Consequences

- Measured on this host with barriers, against dd7248a and against this change: before, the paused
  contender deleted the new owner's live lock and entered beside it in both schedules; after, paused
  at the end of its judgement it judges the new owner again, waits and ends `LOCK_HELD` with the
  owner's lock untouched, and paused before its removal it removes the dead holder alone and enters,
  while the other waits on its claim and ends `LOCK_HELD` naming it. Twelve rounds of two contenders
  released together on one dead holder: twelve serialised, never one beside the other, no file left.
- A recovery costs a claim's create, write and removal and one listing of `research/raw/`; only a
  stale lock pays it. A plain acquisition is unchanged but for one `lstat` on EEXIST.
- A claim is left behind only by a process killed inside the few system calls of a recovery, or by a
  removal refused five times. It is a dotfile, which the corpus reader skips; the next recovery
  removes it, and until then git ignores it and no package carries it (decision 6).
- A project scaffolded before this change lacks the claim's ignore line, and doctor warns
  `shape-kit-rules-missing` there until `new-project` is run in it again, which appends the line;
  preflight does not read the shape, so no gate verdict changes. In this repository the root and all
  43 nested projects carry it, and the hygiene test that every project carries the template's rules
  holds.
- A collector of an earlier version takes no claim, so two versions collecting one project at once
  keep the old window between them.
- A claim from another host is waited on for the foreign bound, 15 minutes, as a foreign holder is;
  a network filesystem stays unpromised (ADR-0020's `wx` caveat).
- The exclusion is complete for a holder whose pid is gone, the case a crash leaves. A holder judged
  stale by age alone - another host's after 15 minutes, one naming no pid after 30 seconds - may still
  be alive and release the lock at any moment, as ADR-0025 accepted when it set those bounds; this
  change neither widens nor narrows that.
- Two recoveries that kept seeing each other's claims would stand back until the wait ran out; the
  random pause makes that rare, and the deadline bounds it.
- The directory refusal is `LOCK_STUCK`, which every collecting entrypoint already prints with exit 2
  and no stack.
- Tests: nine new, each red on dd7248a, and changes to seven more. In `concurrency.test.mjs`, two
  contenders in processes of their own, scheduled by flag files - one paused in its liveness probe of
  the dead pid, or just before its removal, by a stub in its own process; a claim left by a dead
  process; a claim naming no pid, fresh and then past the stub bound; the recovery on a lock file
  outside `research/raw/`; and a fresh directory refused with the full wait while any pause throws.
  For decision 6: the printed corpus commit leaves a claim out under the template's rules alone
  (`handoff.test.mjs`), git ignores one at the root and in every nested project here
  (`repo-hygiene.test.mjs`), and an approved package carrying one is refused as a file, another
  spelling or a folder, beside two near misses that travel (`artifact-validator.test.mjs`). Changed:
  the 60 s old directory test and `cli.test.mjs`'s check of research.mjs's named refusals assert the
  new words; the producer's two never-packaged tests carry a claim, and its other spelling (both red
  on dd7248a); the two printed-commit tests and the tracked-byproduct check count a claim too. No new
  test asserts a time.

## Trigger to revisit

- A second machine-local file beside the lock: named in decision 6's three places together, or the
  three read from one list.
- Node gains a portable advisory lock, or the kit takes a native dependency: an operating-system lock
  would make the claim unnecessary.
- A second lock adopts `recoverStaleLock` (the page meter's): its holders and claims judged by these
  rules, or the reason they differ recorded.
- Two recoveries seen standing back from each other until the wait ran out.
