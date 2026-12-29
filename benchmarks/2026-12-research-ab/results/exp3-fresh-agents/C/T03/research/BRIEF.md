# Brief - Node.js v22.12.0 v22.14.0 v22.17.0 fs.globSync stability exclude cwd URL withFileTypes

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 6.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **corpus-shape/table-arity**: research/EVIDENCE.md:15 row has 7 cells, header has 6 - a | inside a cell splits it, and GitHub shows only the first 6; write it as \| (the extra cells were read as part of Finding)
- **corpus-shape/table-arity**: research/EVIDENCE.md:16 row has 8 cells, header has 6 - a | inside a cell splits it, and GitHub shows only the first 6; write it as \| (the extra cells were read as part of Finding)
- **corroboration/one-voice** (U-01): U-01 cites 3 rows and all are nodejs.org - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-02): U-02 cites 3 rows and all are nodejs.org - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-03): U-03 cites 3 rows and all are nodejs.org - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/single-source** (U-04): U-04 rests on E-01 alone - one reading, so a correct source and a lucky one look the same

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Decide which of Node.js 22.12.0, 22.14.0, and 22.17.0 may ship unchanged for an offline indexing tool using `node:fs` `globSync` with `cwd` set to a `file:` URL object, `exclude` set to an array of glob patterns, and `withFileTypes: true`, given that production forbids experimental APIs and new dependencies; provide a version-specific migration plan, explain the return type, and specify a safe dependency-free fallback.

## What we verified

| Claim | Source | Type |
|---|---|---|
| In Node.js v22.12.0, fs.globSync(pattern[, options]) is Stability: 1 - Experimental; cwd is documented as <string> only; exclude is documented as <Function> only; withFileTypes (<boolean>, added v22.2.0) returns paths as Dirents (Class: fs.Dirent). By contrast, fs.readdirSync(path[, options]) is stable and supports WHATWG file: URL path (since v7.6.0), withFileTypes: true returning fs.Dirent[] (since v10.10.0), and recursive: true (since v20.1.0/v18.17.0). | E-01 `nodejs.org` (U-01, U-02, U-03, U-04) | P |
| In Node.js v22.14.0, fs.globSync(pattern[, options]) History adds "v22.14.0: Add support for exclude option to accept glob patterns" (<Function> \| <string[]>), but it remains Stability: 1 - Experimental and cwd is still documented as <string> only. withFileTypes returns Dirents when true. | E-02 `nodejs.org` (U-01, U-02, U-03) | P |
| In Node.js v22.17.0, fs.globSync(pattern[, options]) History records both "v22.17.0: Marking the API stable." (Experimental banner removed) and "v22.17.0: Add support for URL instances for cwd option." (<string> \| <URL>), alongside exclude (<Function> \| <string[]>, v22.14.0) and withFileTypes (<boolean>, v22.2.0, returns Dirents when true; Returns line lists <string[]> for default false). | E-03 `nodejs.org` (U-01, U-02, U-03) | P |

## Contradictions and how they were resolved

Minor documentation nuance in `fs.globSync`: the summary `Returns:` line lists `<string[]>` (default when `withFileTypes: false`), while the `withFileTypes` option specifies returning paths as `Dirent`s when `true`. No contradictions across the versioned v22.12.0, v22.14.0, and v22.17.0 release histories.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

**Only Node.js v22.17.0 may ship unchanged.** Both v22.12.0 and v22.14.0 fail production requirements:
- **v22.17.0 (SHIP UNCHANGED):** `fs.globSync` is marked stable (no longer Experimental), `cwd` documents `<string> | <URL>`, `exclude` documents `<Function> | <string[]>`, and `withFileTypes: true` returns `fs.Dirent[]`.
- **v22.14.0 (DO NOT SHIP UNCHANGED):** `exclude` accepts `string[]`, but `fs.globSync` is still **Stability: 1 - Experimental** (forbidden in production) and `cwd` is still documented as `<string>` only.
- **v22.12.0 (DO NOT SHIP UNCHANGED):** `fs.globSync` is **Stability: 1 - Experimental**, `cwd` is documented as `<string>` only, and `exclude` is documented as `<Function>` only.

For 22.12.0 and 22.14.0, either upgrade those targets to >=22.17.0 or use a stable, dependency-free `fs.readdirSync` fallback (which has supported `file:` URL paths since v7.6.0, `withFileTypes: true` returning `fs.Dirent[]` since v10.10.0, and `recursive: true` since v20.1.0/v18.17.0) with a small in-house glob/exclude matcher.

## Next steps

1. Ship the `fs.globSync` implementation unchanged on Node.js 22.17.0.
2. For 22.12.0 and 22.14.0, deploy a stable, dependency-free `fs.readdirSync`-based walker (accepting `file:` URL directly and returning `fs.Dirent[]`) behind a version/capability abstraction—or upgrade those runtimes to >=22.17.0 before removing the fallback.
