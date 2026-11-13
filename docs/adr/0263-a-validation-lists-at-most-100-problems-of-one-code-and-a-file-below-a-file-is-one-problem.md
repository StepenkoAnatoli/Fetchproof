# ADR-0263 — A validation lists at most 100 problems of one code, and a file below a file is one problem

- **Date:** 2026-11-13
- **Status:** accepted
- **Area:** `fetchproof/lib/artifact-zip.mjs` (`filesBelowFiles`: one record for each file below a file, naming the
  shallowest), `fetchproof/lib/artifact-validator.mjs` (the new `MAX_PROBLEMS_PER_CODE`; `validateArtifact`'s `reject`
  and `report`)
- **Prompted by:** the phase-2 review of the remote route, round 2, 2026-11-13, its open question 2, the second of the
  questions the writer of round 1's fixes left open: "file-below-file problems are one per pair".
- **Extends:** ADR-0197 (the file-folder contradiction is refused), ADR-0215's amendment of 2026-11-10 (the checks by
  the key fold a name once, and `filesBelowFiles` is shared by the producer and the reader). Changes no verdict.
- **Freeze (ADR-0117):** a bound on what a validation lists is a new limit, as ADR-0201 called a budget for a request.
  The freeze is lifted for this one item by the owner's instruction of 2026-11-06 to do every fix the audits and the
  reviews found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions
  of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item). No check,
  code, flag or format is added: a problem has the shape it had, and the one that says how many more were found
  carries the code of those it stands for.

## Context

The reader refuses a file that is, by `pathKey`, a folder above another file (ADR-0197), one problem for each such
pair. A chain of k files, each a folder of the next, with m files below the deepest, is k*m + k(k-1)/2 pairs. The
review measured 23,725 problems for k=50, m=450 (50,027,451 characters of JSON) and 94,950 for k=100, m=900
(205,449,901 characters), the same on e7f6c80 and its parent; at the reader's own limits - 5,000 entries, names of
1,024 characters - a chain of 500 with 4,497 below is 2,373,250 pairs, about 5 billion characters of JSON. V8's
longest string is 536,870,888 characters, so `artifact validate --json`, collect-remote's `--json`, the text both
print and the MCP server's answer could not be made, and the process ran out of heap first: a crafted package
crashed the validator, collect-remote and the MCP server instead of drawing FAIL. Not run at that size (the
machine had under 1 GB free), extrapolated from the two runs, which are linear in the pairs. Checked 2026-11-13 on
e7f6c80: k=50, m=450 drew 23,725 problems, 50,027,451 characters, the heap 73 MB up.

Any other check of the reader draws at most one problem for each entry it judges, so a package within the limits
draws thousands of problems at worst, each up to three names of 1,024 characters long: megabytes, not gigabytes,
but still a report nobody reads and an MCP answer an agent cannot hold.

## Decision

1. **A file below a file is one problem for each such file**, naming the shallowest file above it, with that
   folder as the file spells it (`filesBelowFiles`). Every such file is still refused, and so is every package that
   holds one; the producer's refusal names one pair for each file too. Only a file with no file above it scans the
   sorted keys below its own, so each key is stepped over once: a key below two files is below the shallower,
   which marked it already. At the reader's limits - a chain of 500, 4,481 files below it beside a package's own
   nineteen, names of 1,024 characters - the reader draws 4,980 problems in 0.9 s, 10,237,861 characters of JSON,
   the heap 33 MB up (measured 2026-11-13 on this machine, loaded).
2. **A validation lists at most 100 problems of one code** (`MAX_PROBLEMS_PER_CODE`). Past them it counts, and closes
   the list with one problem of that code: "4880 more ZIP-PATH-COLLISION problems were found and are not listed: a
   validation lists the first 100 of each code", with no path and no remedy. Every problem still decides the
   verdict, as before: a status reached by a problem not listed is the status reported. The same package validates
   FAIL in 1.0 s with 101 problems listed, a report of 43,143 characters.

Both are measured by counting in the tests, never by a clock: 499 problems where there were 23,725, and 101 listed.

## Rejected alternatives

- **One of the two alone.** One problem for each file bounds this check by the entries, and leaves a report of
  thousands of problems with long names - every check together can draw megabytes; the limit alone would build
  2.37 million problems before listing 100 of them, a heap the process does not have.
- **A limit on all the problems together**, the first N whatever their codes. A package with a thousand problems of
  one kind would hide a problem of another - a credential found, a forged authorization - behind them; a limit for
  each code keeps every kind in the list.
- **A new code for the closing problem**, or a field of the report saying how many were left out. Either is a format
  change: a code reaches `--json`, `structuredContent` and every consumer that switches on codes (ADR-0205), and the
  closing problem's own code says what it stands for.
- **The limit in `inspectEntries`, for every reader of a ZIP.** The validator is where a report is built; the reader
  of XLSX packages (`fi-validator.mjs`) joins its problems into one refusal, which decision 1 already bounds.
- **A smaller or a larger number.** 100 of one kind is more than anyone reads to understand a package, and keeps each
  code's share of a report to about a third of a megabyte at the longest names the reader admits; the test that
  drains a large report through a pipe still writes more than 64 KiB, with longer names.

## Consequences

- A package within the reader's limits draws FAIL in about a second, however its files nest, and its report holds at
  most 101 problems of a code - 43,143 characters for the chain above. `validate --json`, collect-remote and the MCP
  server answer it.
- A consumer that counted the problems of one code past 100 counts 101 now: the 101st says how many more there were.
  The test that drained 700 FILE-MISSING problems through a pipe lists 100 and "600 more" now.
- The producer's refusal of files below files names one pair for each file, the shallowest, where it named every pair.
- Not covered: the text renderer's first line counts the problems listed ("101 problem(s)"); the closing problem says
  how many more there were.

## Trigger to revisit

- A real package's report needs more than 100 problems of one code to be understood: raise the number, with the case
  in hand.
- Another check is found to draw more than one problem for each entry: bound it at its source, as decision 1 does.
