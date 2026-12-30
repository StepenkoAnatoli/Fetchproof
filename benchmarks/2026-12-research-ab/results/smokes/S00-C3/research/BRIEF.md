# Brief - Node.js fs.readFileSync return type and UTF-8 encoding option

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: _agent - the agent that classified the map, rewrote the findings and answered the **TODO** sections replaces this line with `Reviewed by: agent`_

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 1.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **corroboration/single-source** (U-1): U-1 rests on E-01 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Determine, from the official Node.js documentation, whether fs.readFileSync called without an encoding argument returns a string or a Buffer by default, what the documented return type is, and exactly how to request UTF-8 text output. No code product is being built; the deliverable is a precise, cited engineering decision.

## What we verified

| Claim | Source | Type |
|---|---|---|
| The official Node.js v26 docs state: `encoding` defaults to `null`; Returns `<string> \| <Buffer>`. "If the `encoding` option is specified then this function returns a string. Otherwise it returns a buffer." To get UTF-8 text, pass `'utf8'` as the encoding option (e.g. `fs.readFileSync(path, 'utf8')` or `fs.readFileSync(path, { encoding: 'utf8' })`). | E-01 `nodejs.org` (U-1) | P |

## Contradictions and how they were resolved

**TODO** - review the primary sources above for disagreements (pricing pages vs
billing docs, docs vs issue trackers, version-dependent behaviour). Record both
sides and state which you trust and why. State whether independent corroboration
was obtained; a single source does not establish agreement.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

**TODO** - what to build first, and what is explicitly out of scope. State the
first build step concretely enough that the builder can start from this file
alone.

## Next steps

1. Review the **TODO** sections above (Contradictions, Decision) before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=08a74d7856e2b34d inputs=ac052ec412aa5f77 gate=pass -->
