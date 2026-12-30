# Brief - MIT BSD-3-Clause Apache-2.0 license text redistribution NOTICE modification trademark endorsement

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 4.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **corroboration/single-source** (U-01): U-01 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-02): U-02 rests on E-02 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-03): U-03 rests on E-03 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-04): U-04 rests on E-03 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Prepare a release decision, concrete minimum release checklist, and marketing decision for a commercial SDK distributing source and binaries containing three separate, full, modified components under unaltered standard MIT, BSD-3-Clause, and Apache-2.0 texts (where the Apache upstream NOTICE contains both applicable and unrelated attributions, the current archive has only one MIT copyright line with no change markers or other notices, and marketing claims BSD contributor endorsement and uses the Apache project's trademark as our brand without permission), strictly limited to explicit license clauses.

## What we verified

| Claim | Source | Type |
|---|---|---|
| MIT permits commercial redistribution and modification of source and binaries subject to one explicit condition: "The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software." No explicit file-modification marker or trademark clause. | E-01 `opensource.org` (U-01) | P |
| BSD-3-Clause permits source and binary redistribution with or without modification provided: (1) source redistributions retain the copyright notice, list of conditions, and disclaimer; (2) binary redistributions reproduce the copyright notice, list of conditions, and disclaimer in documentation and/or other materials provided with the distribution; (3) "Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission." | E-02 `opensource.org` (U-02) | P |
| Apache-2.0 Section 4 requires for Source/Object redistribution of Derivative Works: (4.1) provide a copy of the License to all recipients; (4.2) cause any modified files to carry prominent notices stating that You changed the files; (4.3) retain in Source form all copyright, patent, trademark, and attribution notices from upstream Source, excluding those that do not pertain to any part of the Derivative Works; (4.4) include a readable copy of attribution notices from upstream NOTICE (excluding those that do not pertain to any part of the Derivative Works) in at least one of a NOTICE text file, Source/documentation provided with the Derivative Works, or a generated third-party notices display. Section 6 ("Trademarks") states the License does not grant permission to use Licensor trade names, trademarks, service marks, or product names except as required for reasonable and customary use in describing the origin of the Work and reproducing the NOTICE file. | E-03 `apache.org` (U-03, U-04) | P |

## Contradictions and how they were resolved

No contradictions across the three unaltered primary license texts (MIT, BSD-3-Clause, Apache-2.0); each component's obligations apply independently to its respective source and binary distribution.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

**HOLD RELEASE / DO NOT SHIP** in the current state. Commercial distribution of modified source and binaries is permitted under MIT, BSD-3-Clause, and Apache-2.0 only if all explicit conditions are satisfied—today's archive violates all three licenses, and both marketing practices are unauthorized:
1. Complete the minimum release checklist (MIT copyright + full permission notice in source and binaries; BSD-3-Clause copyright + conditions + disclaimer in source and in binary documentation/materials; Apache-2.0 full license copy, prominent modification notices on every changed file, retained source notices pertaining to the derivative work, and a readable copy of applicable upstream NOTICE attributions—unrelated attributions may be excluded—in NOTICE/source/docs/display).
2. **Marketing decision:** Immediately stop claiming BSD contributor endorsement (violates BSD-3-Clause Clause 3 without specific prior written permission) and stop using the Apache project's trademark as your brand (Apache-2.0 Section 6 grants no trademark rights beyond reasonable/customary origin description and reproducing NOTICE).

## Next steps

1. Remediate the source and binary distribution archives against every item in the minimum release checklist.
2. Pull the BSD endorsement claim and remove the Apache project's trademark from SDK branding before launch.
