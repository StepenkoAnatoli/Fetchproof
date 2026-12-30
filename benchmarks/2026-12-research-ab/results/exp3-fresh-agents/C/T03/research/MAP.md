# MAP - topic decomposition

## Topic

Node.js v22.12.0 v22.14.0 v22.17.0 fs.globSync stability exclude cwd URL withFileTypes

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Official versioned Node.js release API documentation (v22.12.0, v22.14.0, v22.17.0) | COVERED | U-01, U-02, U-03 |
| D-2 | Auth and credentials | Offline tool; public Node.js docs require no auth | DISMISSED | Offline Node.js tool and public docs; no credentials involved |
| D-3 | Rate limits and quotas | Offline local filesystem indexing tool; no API rate limits | DISMISSED | Local offline tool with no external API rate limits |
| D-4 | ToS, licensing, legality of the intended use | Built-in Node.js APIs; production policy forbids experimental APIs and new dependencies | COVERED | U-01, U-04 |
| D-5 | Data schema and its stability | Exact fs.globSync option types (cwd URL, exclude string[] vs function, withFileTypes) and return type (Dirent[] vs string[]) | COVERED | U-02, U-03 |
| D-6 | Freshness and staleness | Exact behavior pinned to Node.js 22.12.0, 22.14.0, and 22.17.0 | COVERED | U-01, U-02, U-03 |
| D-7 | Cost at expected volume | Built-in stdlib; zero external dollar cost | DISMISSED | Offline stdlib API; no monetary pricing involved |
| D-8 | Runtime and platform limits | Node.js 22.12.0, 22.14.0, and 22.17.0 API availability, stability index, and safe dependency-free fallback | COVERED | U-01, U-02, U-03, U-04 |
| D-9 | Output obtainability | Which targets can ship unchanged and what exact migration/fallback is needed per target | COVERED | U-01, U-02, U-03, U-04 |

## Coverage notes (per dimension)

- D-1: Covered by U-01, U-02, U-03 (versioned official Node.js docs for 22.12.0, 22.14.0, 22.17.0).
- D-2: Dismissed (offline tool, public docs).
- D-3: Dismissed (no external API quotas).
- D-4: Covered by U-01, U-04 (production forbids experimental APIs and new dependencies).
- D-5: Covered by U-02, U-03 (options and return type of fs.globSync).
- D-6: Covered by U-01, U-02, U-03 (exact release-by-release changes across 22.12.0, 22.14.0, 22.17.0).
- D-7: Dismissed (no monetary cost).
- D-8: Covered by U-01..U-04 (runtime compatibility and dependency-free fallback).
- D-9: Covered by U-01..U-04 (ship/no-ship per target and migration plan).
