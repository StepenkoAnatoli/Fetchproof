# Discovery Contract - Node.js fs.readFileSync return type and UTF-8 encoding option

Started 2026-12-29.

## Build intent

Determine, from the official Node.js documentation, whether fs.readFileSync called without an encoding argument returns a string or a Buffer by default, what the documented return type is, and exactly how to request UTF-8 text output. No code product is being built; the deliverable is a precise, cited engineering decision.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-1 | What does fs.readFileSync return when no encoding is supplied, and how is UTF-8 text requested? | Core question — wrong answer changes every downstream read call in the utility | CLOSED | E-01 |

## Already decided

- Source: official Node.js v26 fs API documentation at https://nodejs.org/api/fs.html#fsreadfilesyncpath-options
- No auth, cost, or rate-limit concerns apply.