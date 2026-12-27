# ADR-0227 — The tail repair ends a whole last ledger entry that lacks only its newline, and the append still refuses until it does

- **Date:** 2026-11-09 (amended 2026-11-13, below)
- **Status:** accepted
- **Area:** `fetchproof/lib/provenance.mjs` (`repairLedgerTail`), `fetchproof/bin/doctor.mjs`
  (`--fix-arity`: its help and its repaired line; by the amendment, where its lines go beside `--json`)
- **Prompted by:** found 2026-11-09 while fixing the independent audit 2026-11-04's FP-017 (E-3),
  whose loop - the collector refuses and names `doctor --fix-arity`, which then does nothing - it
  repeats by another door: a ledger whose last line is a whole entry with no newline after it.
- **Extends:** ADR-0025 (an append refuses a ledger that does not end in a newline, naming the
  repair: unchanged, and the repair it names now repairs that ledger), ADR-0079 (the repair writes
  the ledger whole, or not at all), ADR-0122 (`assertAppendable` is unchanged, and what it asks is
  what a repair's result is held to).
- **Freeze (ADR-0117):** a bug fix. The kit's own refusal names `doctor --fix-arity` as the remedy
  for this state, and the remedy did nothing. No command, flag, check, refusal, configuration key
  or file format is added.

## Context

`appendLine` writes an entry and its newline in one `appendFileSync`. A write cut at its last byte -
a full disk, a killed process - leaves the entry whole and the newline missing, and so does an editor
that strips a file's final newline. `assertAppendable` then refuses every append with
`LEDGER_TORN_TAIL`: "does not end with a newline - its last line was never finished. Repair it
first: doctor --fix-arity" - before the first fetch of a run, and again under the lock (ADR-0122).
`repairLedgerTail` dropped a last line only when it does not parse. This one parses, so the repair
answered `{ repaired: false, reason: 'tail-parses' }` and changed nothing, and `doctor --fix-arity`
printed "no repair made: tail-parses". Preflight, handoff and doctor's report all pass that ledger:
every entry parses and the chain links. So nothing else named the state, and the collector was left
between a refusal and a remedy that did nothing, with a hand edit of the evidence as the only way on.

What the chain covers bounds any remedy. `entrySha256` is the sha256 of the entry's canonical JSON
with `entrySha256` and `line` left out (`entryHash`), and `prev` is the previous entry's
`entrySha256`. The parsed entry is hashed; the bytes of its line are not, and neither is the file.

## Decision

1. `repairLedgerTail` finishes the ledger's last line in one of two ways, and does nothing else. A
   last line that does not parse is dropped, as before. A last line that parses, in a ledger that
   does not end with a newline, gets one newline (LF) written after it. Every byte before that
   newline is kept, so no entry changes, and with it no `entrySha256`, `prev` or `seq`.
2. Both are held to one rule (FP-017): the repair is kept only when, once it is made, every line
   parses and the chain links (`chainProblems`), which is what `assertAppendable` asks before an
   append. Otherwise the ledger is written back as it was *(since 2026-12-26 it is not written at all: ADR-0252, amended)*, and the refusal,
   `chain-broken-before-tail`, names the break (`problems`). A kept repair reports what verification
   still finds as `remaining`. So `repaired: true` means the ledger's end and links no longer stand
   between it and the next append.
3. The result says which repair was made: `reason: 'tail-dropped'` or `reason: 'newline-added'`,
   with `line`, the last entry's line. `doctor --fix-arity` prints "repaired: added the newline the
   ledger lacked after its last entry, line N" for the second, and its help says it finishes the
   ledger's last line and only that.
4. `assertAppendable` is unchanged. It still refuses a ledger that does not end with a newline,
   before anything is paid for, and the remedy it names now repairs both states that refusal covers.

## Rejected alternatives

- **The append writes the newline first when the last entry parses whole.** This would narrow the
  rule ADR-0025 records - a file that does not end in a newline is refused, with the repair named -
  inside the one writer every paid-for fetch goes through, and reversing part of a recorded decision
  is the owner's to make. It would also change the end of an entry already recorded as a side effect
  of recording the next one, where every other change to the ledger's existing lines is a repair an
  operator runs by name, under the lock (`repairLedgerTail`, `rebuildLedger`). The refusal and its
  remedy were both right; the remedy did not do its job.
- **Name a hand edit in the refusal for this state** (add the newline in an editor). The ledger is
  evidence the kit never asks a person to edit, and an editor can write more than a newline - a
  byte-order mark, CRLF line endings, a reformatted line - where the repair writes one byte under the
  lock, through the same whole-file rewrite as the drop.
- **Drop the line as a torn tail.** It is a whole entry recording a fetch. Dropping it loses that
  record, and the fetch's capture would then be on disk with no entry naming it.
- **Add the newline whatever the chain says.** The newline invents no link, but a chain that does not
  link cannot be appended to either (`LEDGER_CHAIN_BROKEN`, ADR-0122), and a `repaired` that the next
  append refuses would send the operator round once more. With one rule for both repairs, the refusal
  names the break, as it does when a torn tail cannot be dropped.
- **Rewrite the kept lines as the drop does** (joined with LF, so a CRLF ledger loses its CRs). The
  entries would hash the same, but nothing about a missing newline needs any other byte to change.
- **Have preflight, handoff or doctor's report name the missing newline.** Nothing is wrong with the
  evidence; only an append needs the newline, and the append already says so. A new finding would be
  a new check under the freeze.

## Consequences

- The loop is gone: `LEDGER_TORN_TAIL`, then `doctor --fix-arity`, then the newline, then the append
  records. A run cut at the last byte of an entry keeps that entry and the fetch it records.
- A ledger checked out with CRLF keeps its lines as they are; the newline added is LF, the newline
  `appendLine` writes after every entry, and readers split on either. Whitespace after the last entry,
  if any, is kept and the newline follows it; readers skip a blank line.
- A cut-short repair leaves the ledger as it was and the error reaches the caller, as for the drop
  (ADR-0079).
- A ledger whose chain does not link and whose last entry lacks its newline is still refused by
  `assertAppendable` as a torn tail first; `doctor --fix-arity` then refuses too and names the break,
  and the remedy is ADR-0122's: restore the ledger that verified.
- Tests: two, both red on dd7248a. In `provenance.test.mjs`, a two-entry ledger cut at its final
  byte refuses an append, is ended by the repair with exactly that byte, verifies and records the
  next fetch; the same ledger with its first entry edited is refused, naming `entry-hash` at line 1,
  and left as it was. In `doctor.test.mjs`, `doctor --fix-arity` prints the repaired line and
  writes the newline and nothing else.

## Trigger to revisit

- A ledger format whose hash covers a line's bytes or the file's (a digest of the raw line, a
  checkpoint over the file): the newline would then be part of what was recorded, and adding it
  would change the evidence.
- A writer of the ledger that writes an entry and its newline in separate calls: a missing newline
  would then no longer mean that a write was cut at its last byte.

## Amendment, 2026-11-13 - beside `--json`, the repair's lines go to stderr and stdout is the report alone

The phase-2 review of the CLI output and escaping (2026-11-10), F3 (low; the same at 74b9885, and the independent audit
2026-11-04's FP-017 fix added a second line on that path): `doctor --fix-arity --json` wrote the repair's lines - this
record's "repaired: ...", "no repair made: ..." and "remaining, not repaired here: ..." - on stdout before the JSON
report, so stdout did not parse (`Unexpected token 'r', "repaired: "... is not valid JSON`); and over a chain broken
before its tail it exited 1 with "no repair made: chain-broken-before-tail" alone on stdout and no report. The help lists
the two flags together. A bug fix under ADR-0117, done under the owner's instruction of 2026-11-06 to do every fix the
reviews found (the brief, "The owner's words") and the owner's decisions of 2026-11-08 (D4): no flag, check, refusal,
code, exit or file format is added.

1. **With `--json`, the repair's lines go to stderr, word for word, and stdout is the JSON report alone** - the report
   `doctor --json` writes, after the repair as before.
2. **A chain broken before its tail is refused as before**, its line on stderr; with `--json` the report follows on
   stdout, and the exit is 1, as it was. Without `--json` nothing changes: the lines on stdout, the refusal on stderr, no
   report after a refusal.
3. **A refusal the repair cannot get past** - a named refusal (`FILE_UNREADABLE`, `LOCK_HELD`, `LOCK_STUCK`) or a write
   the system refused - stays exit 2 with its words on stderr and nothing on stdout, as ADR-0252's amendment decides; its
   words print through `printableLines` now (ADR-0218's amendment of 2026-11-13).

Rejected alternatives:

- **Refusing `--fix-arity` beside `--json`, exit 2.** A refusal of its own under the freeze, and a script that passes
  both - the help names them together - would lose the repair it gets today.
- **The repair's result in the JSON report**, a field of its own. A change to doctor's `--json` format under the freeze,
  for what the repair's lines already say.
- **The repair's lines dropped under `--json`.** An operator who runs it by hand would not learn what the repair did;
  on stderr they still read it, and a script parses stdout.
- **Exit 1 with stdout empty over a broken chain.** stdout would still not be JSON for a script that asked for it, and
  the report holds the chain's finding.

Consequences:

- `doctor --fix-arity --json`'s stdout parses: the report alone. A script that read "repaired:" from stdout with
  `--json` beside it reads it on stderr; without `--json` the lines are where they were.
- Over a chain broken before its tail, `--json` gives the report and exit 1, where it gave one line and exit 1.
- Tests: one new, offline, red on 8657276, in `doctor.test.mjs`: `doctor --fix-arity --json` over a torn tail - stdout
  parses, the repaired line on stderr, the exit the report's - and over a chain broken before its tail - stdout parses,
  `ok` false, both lines on stderr, exit 1.

Trigger to revisit, added: a consumer found needing the repair's result inside the JSON - decide a field, with that
consumer in hand.
