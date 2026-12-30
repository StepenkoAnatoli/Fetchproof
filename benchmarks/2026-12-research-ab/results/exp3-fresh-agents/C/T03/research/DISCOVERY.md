# Discovery Contract - Node.js v22.12.0 v22.14.0 v22.17.0 fs.globSync stability exclude cwd URL withFileTypes

Started 2026-12-29. This file is the definition of "enough information to build".
`node "/home/box/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Decide which of Node.js 22.12.0, 22.14.0, and 22.17.0 may ship unchanged for an offline indexing tool using `node:fs` `globSync` with `cwd` set to a `file:` URL object, `exclude` set to an array of glob patterns, and `withFileTypes: true`, given that production forbids experimental APIs and new dependencies; provide a version-specific migration plan, explain the return type, and specify a safe dependency-free fallback.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-01 | Documented stability level of fs.globSync in Node.js 22.12.0, 22.14.0, and 22.17.0 (when did it leave Experimental / Stability 1?) (D-1, D-4, D-6, D-8, D-9) | Production forbids experimental APIs; any version where fs.globSync is still Experimental cannot ship it | CLOSED | E-01, E-02, E-03 |
| U-02 | Exact documented support for cwd as a file: URL object and exclude as an array of glob patterns (string[] vs function) in 22.12.0, 22.14.0, and 22.17.0 (D-1, D-5, D-6, D-8, D-9) | Determines which option combinations are documented guarantees vs unsupported or runtime accidents in each version | CLOSED | E-01, E-02, E-03 |
| U-03 | Exact documented return type and Dirent properties when withFileTypes: true is passed to fs.globSync (D-1, D-5, D-6, D-8, D-9) | Determines how callers consume the returned entries | CLOSED | E-01, E-02, E-03 |
| U-04 | Safe, stable, dependency-free Node.js built-in fallback (e.g. fs.readdirSync with recursive + withFileTypes, fileURLToPath) available in 22.12.0, 22.14.0, and 22.17.0 (D-4, D-8, D-9) | Needed for older targets where fs.globSync is experimental or lacks required options | CLOSED | E-01 |

## Questions for the human (maximum 3)

None — all required API guarantees and release histories are in the official Node.js versioned documentation.

## Already decided

- Target Node.js versions are strictly 22.12.0, 22.14.0, and 22.17.0.
- Production forbids experimental APIs and forbids adding third-party dependencies.
