# Brief - We'll redistribute a modified Apache-2.0 library in source and binary form; upstream ships a NOTICE file. What exactly must we do, and can we use the project's trademarks in marketing?

_Auto-drafted 2026-12-29 by the brief generator and substantively reviewed against the captured corpus._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 4.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **collection-attempts/unknown-attempted** (U-4): U-4 is KNOWN-UNKNOWN with no recorded fetch attempt - an unreachable fact should have been reached for
- **corroboration/one-voice** (U-1): U-1 cites 2 rows and all are apache.org - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-2): U-2 cites 2 rows and all are apache.org - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-3): U-3 cites 2 rows and all are apache.org - a second reading of one source, which catches a misreading and not a source that is wrong about itself

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

A release checklist for redistributing a modified Apache-2.0 library in both source and binary form with its upstream NOTICE, and a separate decision on use of project marks in marketing. Done means the obligations and boundaries are sourced from authoritative license text, with project-specific unknowns explicitly identified.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Apache-2.0 §4(1)-(4) requires supplying the license to recipients, prominent changed-file notices, retaining relevant notices in distributed derivative source, and readable relevant NOTICE at one of the specified locations. The license permits different terms for modifications or the derivative as a whole while preserving license compliance. §6 restricts use of licensors' marks to reasonable/customary origin description and NOTICE reproduction. [quote: You must cause any modified files to carry prominent notices stating that You changed the files; and] | E-01 `apache.org` (U-1, U-2, U-3) | P |
| ASF packaging guidance distinguishes actual contents of each artifact, including extra bundled binary dependencies. It is ASF policy/guidance rather than universal additional license conditions. [quote: All redistributions must obey the licensing requirements of the contents.] _(partial capture)_ | E-02 `apache.org` (U-1, U-2) | P |
| ASF mark policy (only if project marks are ASF-owned) authorizes narrow nominative references with no suggested sponsorship or endorsement; generally forbids product branding and requires written approval for graphic uses outside its stated exceptions. [quote: Only so much of the mark or marks may be used as is reasonably necessary to identify the product or service.] | E-03 `apache.org` (U-3) | P |

## Contradictions and how they were resolved

No contradiction found. ASF packaging guidance advises not adding unnecessary NOTICE entries; Apache-2.0 §4 expressly permits additional attribution provided it does not appear to alter the license. Treat the latter as governing general license conditions and the former as ASF-specific guidance. ASF trademark policy is only applicable to ASF marks. Independent corroboration was not sought: the license issuer and conditional trademark owner are the primary authorities.

## Known unknowns

- **U-4** - D-4/D-6/D-9/D-12: What project-specific facts must be verified for packaging and marketing, including whether it is an ASF project and the applicable mark policy?
  - Day-one verification: Before release, identify exact upstream and trademark owner; inspect the actual source and binary contents, all third-party license/NOTICE files, current mark policy and proposed marketing copy; obtain permission for any use beyond applicable rights.

## Decision

Package full Apache-2.0 license and relevant NOTICE with each distribution; mark modified files and keep relevant upstream notices in source. Review separate dependency license terms and do not imply project endorsement. See ANSWER.md for the full checklist and linked sections. Do not authorize specific marketing before U-4 is verified.

## Next steps

1. Inspect release packages and verify the checklist for each independently.
2. Verify the trademark owner and review actual proposed marketing.

<!-- fetchproof:brief-draft body=f10f9dc5c24ef206 inputs=907254abee6dcebd gate=pass -->
