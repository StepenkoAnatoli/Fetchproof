# Brief - We're pinned to Node.js v22.12.0 and want fs.globSync with an array of exclude patterns. Is that supported in exactly that version? What's its stability, and what does exclude accept there?

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 3.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **corroboration/single-source** (U-1): U-1 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-2): U-2 rests on E-01 alone - one reading, so a correct source and a lucky one look the same
- **corroboration/single-source** (U-3): U-3 rests on E-01 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Determine whether the exact pinned Node.js v22.12.0 built-in fs.globSync accepts an array of exclude patterns, what its exclude option accepts, and its stability; distinguish later-version changes to avoid relying on newer docs.

## What we verified

| Claim | Source | Type |
|---|---|---|
| In the v22.12.0 fs.globSync section, history reports [quote: Added in: v22.0.0]; the stability is 1 (Experimental). The include pattern may be a string or string array, but exclude is documented only as a Function to filter files/directories (default undefined) [quote: Function to filter out files/directories. Return] [quote: `true` to exclude the item, `false` to include it.] Thus the array is not supported as exclude in this version's documented API. | E-01 `nodejs.org` (U-1, U-2, U-3) | P |

## Contradictions and how they were resolved

Only the primary release-specific v22.12.0 documentation was captured; there is no independent corroboration, and no second verified source establishes a contradiction. The attempted later-version documentation failed twice; it is deliberately not used to infer a date of change. The pinned docs distinguish the pattern argument (string or array) from the exclude option (function).

## Known unknowns

- **U-4** - When did the version history first document array support and stable globSync? (D-6,D-9)
  - Day-one verification: retrieve the later versioned Node docs (v22.17.0 fs.globSync section) and read the History table for exact later changes; Firecrawl twice failed to fetch this page (socket hang up). The exact pinned-version answer is established independently by E-01.

## Decision

Use a function predicate for exclude in the pinned runtime, returning true to omit and false to keep. Do not pass a string array to exclude. The inclusion-pattern array is a separate argument. The API is experimental; do not assume the semantics of a newer release. If needed, choose a separately reviewed matching implementation for the predicate or evaluate upgrading as separate work. No implementation or runtime test was requested.

## Next steps

1. The review sections above are complete; the unresolved later version remains explicitly recorded.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=ad8eb35f2d9d80d2 inputs=64f63b36fc3bb0f2 gate=pass -->
