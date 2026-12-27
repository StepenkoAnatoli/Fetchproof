# ADR-0310 — The release-evidence tool is removed

- **Date:** 2026-12-27
- **Status:** accepted
- **Area:** `bin/`, `lib/`, `lib/release/`, `schemas/`, `conformance/`, `examples/`, the `offline-suite` workflow
- **Reverses:** ADR-0029 (the port) and the status update of ADR-0022 that rests on it
- **Prompted by:** Fable's review, 2026-12-24, F-22, F-23, F-49 to F-54 and F-106 to F-115; the owner's decision of that day

## Context

The kit held a second tool. `researcher-release` and `path-authority` judged release records, signed pointers and
workbooks of a benchmark programme, and six runners, three of them in Python, checked that both languages read its hashes
alike. ADR-0022 left it out; ADR-0029 ported it on 2026-09-20.

Nothing in the research kit calls it: not a gate, not the collector, not the package format. This repository held
only made-up examples of the records it judges. The review found 18 faults in it, two of them high:

- `fi-validate` printed `PASS` for a bundle in which all thirty cases had failed (F-22).
- The roster that says who may sign a release was bound to nothing, so whoever edited that file decided it (F-23).

A tool that prints `PASS` over failed cases is worse than none, which is what ADR-0022 said when it left it out.

## Decision

1. **The tool goes, whole:** `researcher-release`, `path-authority`, `property-replay`, the three conformance runners in
   both languages, the modules behind them, eleven schemas, the vector packets, the worked examples and their tests.
2. **What the research kit loads stays:** `lib/release/json.mjs`, `order.mjs`, `schema.mjs` and, for the last,
   `canonicalJson` and `same` of `canonical.mjs`. The folder keeps its name; a rename would change nothing for a user. Their
   tests are in `test/json-schema.test.mjs`, which also holds that the tool is gone.
3. **An update takes the files out of an installed kit.** `install.mjs` removes a file that the kit wrote and no longer
   ships (ADR-0305), so `lib/shipped-files.json`, a frozen list, keeps their names.
4. **Python 3.11 stays a need of the suite, for three tests.** They ask Python's `zipfile` whether it reads a package as the
   kit does.
5. **The planning documents stay as they arrived** (ADR-0028), and so do the dated reports. They describe a tool that is in
   the history up to commit 872b4e1.

## Rejected alternatives

- **Fixing the 18 faults.** Work on a tool that nobody runs, and each fix is more code for the kit's readers to pass by.
- **Moving it to a repository of its own.** The history has it. Whoever needs it can take it from there, with the list of
  its faults in the review.
- **Leaving it, marked as unsupported.** A `PASS` is read as a pass, whatever a page says beside it.
- **A stub that names this record.** It would be a command that exists to say that it does not.

## Consequences

- `bin/` holds 23 commands where it held 33 files, `lib/` 60 modules where it held 69, `schemas/` one schema.
- A script that calls one of the removed commands fails with Node's "Cannot find module". The changelog names them.
- The verdicts `REOPEN`, `INCOMPLETE` and `BLOCKED` with their exit codes are gone from the README. `artifact.mjs` keeps
  its own.
