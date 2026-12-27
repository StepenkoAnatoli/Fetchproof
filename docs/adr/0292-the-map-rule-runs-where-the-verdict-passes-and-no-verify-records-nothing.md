# ADR-0292 — The map rule runs where the verdict passes, and `--no-verify` records nothing

- **Date:** 2026-12-23
- **Status:** accepted
- **Area:** records; commit gate (`lib/gate.mjs`)
- **Corrects:** two statements of ADR-0007, which is one of the received documents ADR-0028 freezes
  and so is not edited
- **Prompted by:** independent audit 2026-11-04, FP-031 (A-4), for the first; a finding made while
  the audit's fixes were written, for the second

A correction of record. No code, check or message changes.

## When the map rule runs

ADR-0007's item 2 says `architectureMapBreach` runs in `evaluate()` "**before** the research-scope
skip", so that "a commit mixing `research/` files with kit code owes the map either way". The code
runs it on one branch only:

- **The verdict passes:** the map rule is applied to the staged paths, before the suite rule. A commit
  mixing `research/` files with code owes the map.
- **The verdict fails:** the map rule is not applied. A commit that stages anything beyond phase-1 work
  (`research/`, the root scaffolding files of ADR-0048, the still-empty architecture map) is refused by
  the findings, so a commit mixing `research/` files with code is refused, though not for the map. A
  commit confined to phase-1 work is allowed, with no map owed, unless the evidence was altered
  (ADR-0093) or the commit removes evidence, which are refused.

## What `--no-verify` records

ADR-0007's item 3 says of the three overrides that they are "recorded, never silent", `--no-verify`
first among them. git does not run the hook under `--no-verify`, so nothing records it: its
author's reply is what says it was used (AGENTS.md, ADR-0081). A use of `research/GATE_OFF` is recorded in
`research/overrides.log`. A repository-local `core.hooksPath` is detected by doctor and preflight, and
doctor records it there.

## Left open

The map rule reads the declared code paths alone. A project may declare a path that is also phase-1
work - `research`, or a scaffolding file by name - and a commit confined to such paths under a failing
verdict passes without the map. Whether those files owe the map is not decided here. This repository
declares no such path.

## Alternatives considered

- **Edit ADR-0007.** Rejected: `BUNDLE_INDEX.md` holds its digest, and the received documents stay as
  they are (ADR-0028).
- **Run the map rule on the failing branch too, so that the old words hold.** Rejected here: it changes
  what the gate refuses, which is a decision about behaviour, not a correction of record.

## Trigger to revisit

A project that declares `research` or a scaffolding file as a code path, or a change to which staged
paths the failing branch lets through.
