# ADR-0236 — An override is recorded and counted once, and a line of the override log that is no record is named; the claim that preflight logs a local hooksPath is corrected

- **Date:** 2026-11-09 (amended 2026-11-10, below)
- **Status:** accepted; amended 2026-12-25 by ADR-0235 (decision 1 holds in a project alone: elsewhere doctor records nothing)
- **Area:** `fetchproof/lib/doctor.mjs` (`gateHealth`'s record of a repository-local
  `core.hooksPath`, `runDoctor`'s `overrides-malformed` line, the header),
  `fetchproof/lib/corpus.mjs` (`readOverrides`, the snapshot's `overridesMalformed`,
  `malformedOverridesDetail`), `fetchproof/lib/checks.mjs` (`gate-integrity`'s
  `overrides-recorded` and `overrides-malformed`); `AGENTS.md` (Rule 1, the three overrides),
  `CONTEXT.md` (**override**), and the doctor, corpus and checks entries of `docs/ARCHITECTURE.md`
- **Prompted by:** the independent audit of 2026-11-04 - FP-018 (E-4) and FP-050 (E-7) - and a
  finding of 2026-11-09, made while the override log's wording was corrected after FP-083 (H-2):
  AGENTS.md, CONTEXT.md, ADR-0007 and ADR-0131 say preflight logs a repository-local
  `core.hooksPath`
- **Corrects:** ADR-0007, decision 3, its last clause (below). ADR-0007 is in the archived bundle
  (`BUNDLE_INDEX.md`, ADR-0028) and is left unedited, in its own words. ADR-0131's context says
  the same and carries a dated amendment.
- **Refines:** ADR-0081 (what reads the log, and that nothing rewrites it) and ADR-0131 (doctor
  keeps recording the override). Neither decision is reversed.
- **Freeze (ADR-0117):** `gate-integrity/overrides-malformed`, and doctor's line of the same name,
  are a new check; the freeze is lifted for that one item by the owner's instruction of
  2026-11-06 to do every fix the audits found (`fetchproof-audit-rest-brief-2026-11-06.md`, "The
  owner's words") and the decisions of 2026-11-08 (D4: keep the freeze, record each lift). The
  record rule and the count are bug fixes. No command, flag, configuration key or file format is
  added: a line of the log is written as before.

## Context

`research/overrides.log` gets one line per record - when, the kind, and a detail, separated by
tabs - from two writers: the gates, for each use of `research/GATE_OFF` (`GATE_OFF`, with
`commit gate` or `edit gate`), and doctor, for a repository-local `core.hooksPath`
(`local-hooks-path`, with its value). Preflight's `gate-integrity` reads it, and so does doctor.
Three things were wrong, each probed on a638fba:

- **Doctor recorded a standing configuration on every run (FP-018).** `gateHealth` appended a
  `local-hooks-path` line whenever it found a local hooksPath, without a look at the log. Three
  runs over one `.githooks` left three lines, and preflight said `1`, `2`, then `3 overrides
  recorded`; doctor's own line said `local-hooks-path x2` on the third run, as it counts before it
  records. The edit gate has the same shape: it appends a GATE_OFF line for every edit it judges
  while that file is there - each edit outside research/ and the scaffolding phase 1 may change
  (ADR-0048) - so one deliberate override makes a line per edit.
- **The count was of lines (FP-018).** `gate-integrity` warned `N overrides recorded`, N the
  number of lines. It grew with runs of doctor and with edits, and said nothing about how many
  overrides were taken.
- **Any line counted (FP-050).** `readOverrides` split each line on tabs with no shape check, so
  `garbage` was an override of kind `undefined`: preflight said `2 overrides recorded` for one
  record and one garbage line, doctor printed `GATE_OFF x1, undefined x1`, and a line with an empty
  kind printed ` x1`. A line holding a time that is not one, or two fields, counted as well.

`preflight --strict` turns every warning into a failure, so it blocked from the first line, and on
`gate-integrity/local-hooks-path` alone while the hooksPath was set: the growth changed the number
in the warning, not the verdict.

The fourth finding is in the docs. AGENTS.md said "`doctor.mjs` and preflight detect it and log
it to `research/overrides.log`"; CONTEXT.md said "doctor and preflight detect it and log it";
ADR-0007 that the third override is "detected and logged by doctor and preflight"; ADR-0131's
context that `doctor` and preflight "record it in `research/overrides.log`". Only `gateHealth`, in
doctor, calls `recordOverride` with `local-hooks-path`. Preflight warns,
`gate-integrity/local-hooks-path`, and writes nothing: a check is a pure function of the snapshot
(ADR-0004).

## Decision

1. **Doctor records a local hooksPath once, and again at each change.** `gateHealth` appends a
   `local-hooks-path` line only when the log's last `local-hooks-path` record names another value,
   or there is none. A value set and kept is one line, however often doctor runs; `.husky`, then
   `.lefthook`, then `.husky` again is three. The line is written as before, and doctor still
   warns, `gate-local-override`, on every run.
2. **A line is a record when it has a record's shape.** Three tab-separated fields, as
   `recordOverride` writes them: `at`, an ISO 8601 UTC time - a date, `T`, hours, minutes and
   seconds, a fraction or none, `Z` - on a day that exists (`Date.parse` alone reads 2026-02-30 as
   2 March); `kind`, not empty; and `detail`, the rest of the line, tabs included, empty or not. A
   leading byte-order mark is read past, as the ledger's is. Every other line that is not blank is
   malformed: the snapshot carries it in `overridesMalformed`, `{ line, text }`, and `overrides`
   holds the records alone, so no reader counts it as an override.
3. **Preflight counts each override once.** `gate-integrity/overrides-recorded` counts the
   distinct pairs of kind and detail, and names each with the number of lines that record it:
   `2 overrides recorded in research/overrides.log: GATE_OFF commit gate (40 lines),
   local-hooks-path .husky (1 line)`. It is still a warning.
4. **A malformed line is named.** Preflight warns `gate-integrity/overrides-malformed` and doctor
   `overrides-malformed`, in one sentence (`malformedOverridesDetail`): how many lines, what a
   record is, the first five line numbers, and that the log is the operator's record, which the
   kit never rewrites. Doctor's `overrides` line keeps its count by kind - how many times each was
   recorded - over the records alone.
5. **Nothing rewrites the log.** The lines already in it - the duplicates earlier runs of doctor
   wrote, a malformed line - stay as they are (ADR-0081).
6. **The docs say what the code does.** AGENTS.md and CONTEXT.md: doctor and preflight detect a
   local hooksPath and warn; doctor records it, once and at each change; CONTEXT.md adds how
   preflight counts and what it names. A doctor test reads both, and which modules record a local
   hooksPath, so the two cannot drift from the code unnoticed.

## What this corrects in ADR-0007

Decision 3 ends: the third override "silently bypasses the hook that would report it and is
therefore detected and logged by doctor and preflight". Doctor detects it and logs it; preflight
detects it and logs nothing. Read it as: detected by doctor and preflight, which warn, and logged
by doctor - once for a value, and again at each change of it, from this ADR on. The rest of the
decision - the same overrides for the map rule, and no new override kind - is unchanged. The same
sentence counts `--no-verify` among overrides "recorded, never silent"; nothing records it
(AGENTS.md, ADR-0225), which is a finding of its own and is not corrected here.

## Rejected alternatives

- **Doctor records nothing** (the audit's first remedy, as it already warns). The README says
  doctor reports and records a local hooksPath, ADR-0131 has doctor record the override when it
  judges the project, and the line is the only trace the third override leaves: the hook it
  displaces records nothing.
- **Leave `local-hooks-path` out of the count** (the audit's other remedy). It is one of the three
  overrides, and the warning would pass over a displacement recorded once; and the edit gate's
  line per edit under GATE_OFF grows the same way.
- **Count lines, collapsing only a `local-hooks-path` line that repeats the one before it** - the
  write rule, applied when reading. Exact for doctor's lines, while the count still grows by one
  with every edit the edit gate judges under GATE_OFF: one override, a line per edit.
- **Rewrite the log without its duplicates, or drop its malformed lines.** The log is the
  operator's record (ADR-0081); a malformed line may be a record cut short, and a reader that
  tidies it away hides what happened.
- **Record a value only the first time the log names it.** A return to an earlier value -
  `.husky`, `.lefthook`, `.husky` - would not be recorded, and the log's last such line would no
  longer name the value set.
- **Record the hooksPath's removal too,** so that a value removed and set again is recorded again.
  A new kind of line in a format the freeze holds, for a span of time the log does not need to
  bound: what it records is that the gate was displaced, with which value, from when.
- **Count a malformed line as an override of its own kind.** It is not an override; counting it
  was the defect.
- **Block on a malformed line.** The log is the machine's own, never committed and never evidence
  (ADR-0081): a warning, as `overrides-recorded` is - and under `--strict` it blocks, as the line
  did when it was counted.
- **Quote the malformed line in the warning.** It is text of any length from any writer, and a
  gate warning is copied into briefs, audits and a package's reading guide (ADR-0143), while the
  log stays on its machine (ADR-0081); the line number says where to look. A record's kind and
  detail are named: a gate wrote them, or doctor, whose detail is the hooksPath that the
  `local-hooks-path` warning names already.
- **Have preflight record a local hooksPath, as the docs said.** Preflight is the verdict, which
  both gates run, the edit gate on every edit; a check is a pure function of the snapshot
  (ADR-0004), and a verdict that wrote would make each of those runs a writer of the log. The
  docs are corrected instead.
- **Count distinct overrides in doctor's line too.** Its count is how many times each kind was
  recorded - for GATE_OFF, the uses the gates recorded - which AGENTS.md promises; preflight's
  warning carries both numbers.

## Consequences

- A log written before this keeps its lines. Preflight names a value doctor recorded on every run
  as one override with that many lines; doctor's count by kind still counts them. An operator who
  wants them gone edits the log, which is theirs.
- A value removed and then set again unchanged is not recorded again: the log says that a value
  was found, from when, and each change of it - not each stretch of time it was set.
- The number in `overrides-recorded` stands still while the edit gate goes on judging edits
  under GATE_OFF; the line counts beside the names move.
- `preflight --strict` blocks as before: from the first record, on `local-hooks-path` while the
  hooksPath is set, and on a malformed line, which blocked as a counted override before.
- A malformed line is no longer in `research/TIMELINE.md`, where it was an override dated with its
  own text; preflight and doctor name it.
- Doctor counts the overrides from the snapshot it read before `gateHealth` records, so a value it
  records shows in its count from its next run, as before.

## Revisit when

- An operator needs each span of a displacement recorded - a hooksPath removed and set again to
  the same value - which takes a record of the removal, a new kind of line.
- A third writer of the log appears, or its line changes shape: decision 2's shape is the one
  `recordOverride` writes.

## Amendment, 2026-11-10 - a GATE_OFF is counted once, whichever gates used it

The phase-2 review of the gates and hooks (2026-11-10, F6) found decision 3 counting one override
twice. It counted the distinct pairs of kind and detail, and the gates record each use of
research/GATE_OFF with the detail `commit gate` or `edit gate`, so one GATE_OFF both gates had used
read `2 overrides recorded in research/overrides.log: GATE_OFF edit gate (2 lines), GATE_OFF commit
gate (1 line)` - where AGENTS.md and CONTEXT.md count three overrides in all, GATE_OFF one of them,
and this ADR's title says once.

Decision 3 now keys a GATE_OFF record by its kind alone, since its detail names the gate that used
it, not the override, and names each gate's lines beside it: `1 override recorded in
research/overrides.log: GATE_OFF edit gate (2 lines) and commit gate (1 line)`. A GATE_OFF one gate
used reads as before (`GATE_OFF commit gate (40 lines)`, the example above), and every other kind
keeps its pair: a `local-hooks-path` record's detail is the value, and each value is an override.

Rejected alternatives:

- **Word the number as what it counts** - kinds and details, not overrides (the review's other
  remedy). The warning would still say two where the docs say one override, and preflight's reader
  would have to know how the gates word their details to count overrides.
- **One detail for both gates' records.** It changes the line `recordOverride` writes, and the lines
  already in a log would still count twice; nothing rewrites the log (decision 5).

Consequences: a GATE_OFF removed and created again later is one override in the count, as a
hooksPath value set again is (the log records no removal, and the lines beside it say how many uses
there were). Doctor's count by kind is unchanged. Tests: one added (red on 3211302), and the
decision's own test reads two overrides for its six lines, where it read three.
