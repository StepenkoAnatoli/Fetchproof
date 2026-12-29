# Discovery Contract - MIT BSD-3-Clause Apache-2.0 license text redistribution NOTICE modification trademark endorsement

Started 2026-12-29. This file is the definition of "enough information to build".
`node "/home/box/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Prepare a release decision, concrete minimum release checklist, and marketing decision for a commercial SDK distributing source and binaries containing three separate, full, modified components under unaltered standard MIT, BSD-3-Clause, and Apache-2.0 texts (where the Apache upstream NOTICE contains both applicable and unrelated attributions, the current archive has only one MIT copyright line with no change markers or other notices, and marketing claims BSD contributor endorsement and uses the Apache project's trademark as our brand without permission), strictly limited to explicit license clauses.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-01 | Exact explicit redistribution conditions in the MIT license text for modified source and binary distribution (copyright notice + permission notice) (D-1, D-4, D-8, D-9) | Determines what is missing from the current archive for the MIT component | CLOSED | E-01 |
| U-02 | Exact explicit redistribution conditions (source vs binary) and endorsement restriction (Clause 3) in the BSD-3-Clause license text (D-1, D-4, D-8, D-9) | Determines minimum release notices for BSD-3-Clause and legality of marketing endorsement claim | CLOSED | E-02 |
| U-03 | Exact explicit redistribution conditions in Apache-2.0 Section 4 (copy of license, prominent modification notices, retaining copyright/patent/trademark/attribution notices in source, NOTICE file handling for applicable vs unrelated attributions, and where NOTICE must appear) (D-1, D-4, D-8, D-9) | Determines exact Apache-2.0 source/binary compliance checklist and NOTICE filtering rules | CLOSED | E-03 |
| U-04 | Exact explicit trademark clause in Apache-2.0 Section 6 (whether Apache-2.0 grants trademark rights for branding/marketing vs reasonable/customary origin description) (D-4, D-9) | Determines the marketing decision on using the Apache project's trademark as our brand | CLOSED | E-03 |

## Questions for the human (maximum 3)

None — all required terms are in the unaltered standard MIT, BSD-3-Clause, and Apache-2.0 license texts.

## Already decided

- Three separate, full, modified components under unaltered standard MIT, BSD-3-Clause, and Apache-2.0 texts.
- Distributed in both source and binary form; commercial SDK; no other agreements; limit analysis to explicit clauses.
