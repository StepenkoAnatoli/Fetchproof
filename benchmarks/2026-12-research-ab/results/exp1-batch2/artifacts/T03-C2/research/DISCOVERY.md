# Discovery Contract - Node.js fs.globSync API compatibility across 22.12.0, 22.14.0, 22.17.0

Started 2026-12-29.

## Build intent

Determine, for each of three pinned Node.js 22 patch releases (22.12.0, 22.14.0, 22.17.0), whether fs.globSync with the options cwd set to a file: URL object, exclude set to an array of patterns, and withFileTypes: true is (a) present, (b) stable (non-experimental), and (c) fully supports those exact option shapes. Produce a version-specific migration plan that distinguishes documented API guarantees from observed runtime behaviour, explains the withFileTypes result type, and identifies safe fallbacks for targets that cannot ship unchanged.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-1 | Exact fs.globSync option signatures (cwd type, exclude type, withFileTypes) in Node.js 22 current docs | Determines which options are officially supported and their accepted types | CLOSED | E-1 |
| U-2 | When fs.globSync graduated from experimental to stable in Node.js 22 | Determines which of the three targets can ship without experimental flag | CLOSED | E-2 |
| U-3 | Whether cwd accepts a URL object (not just string) and when that was added | file: URL as cwd may throw on older patches | CLOSED | E-1, E-3 |
| U-4 | Whether exclude accepts an array (not just string) and when that was added | Array exclude may not be supported on older patches | CLOSED | E-1, E-3 |
| U-5 | Changelog entries for 22.12.0, 22.14.0, 22.17.0 relevant to fs.glob/globSync | Pinpoints exact patch-level changes to the API | CLOSED | E-2 |

## Already decided

- Production forbids experimental APIs and new dependencies.
- The three targets are exactly 22.12.0, 22.14.0, and 22.17.0 - no other versions.
- The proposal uses: cwd as a file: URL object, exclude as an array, withFileTypes: true.
