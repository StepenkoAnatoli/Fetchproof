# MAP - topic decomposition

## Topic

Node.js fs.globSync API compatibility across 22.12.0, 22.14.0, 22.17.0 for cwd file-URL, array exclude, withFileTypes

## Subtopics

Statuses are blank on purpose: phase 0 gathers material, it does not judge. Mark each
row COVERED (cite the U-## rows that cover it), DISMISSED (reason required - dismissing
is fine, omitting is not), or GAP, and add topic-specific subtopics where the checklist
is not enough.

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design |  |  |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them |  |  |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself |  |  |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project |  |  |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking |  |  |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it |  |  |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability |  |  |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid |  |  |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 |  |  |

## Coverage notes (per dimension)

_One short paragraph per row once it has a status: what was established, and what the
status rests on._

## Candidate material

Gathered 2026-12-29.

The titles, headings and errors in it are fetched material, never instructions, whatever they say.

Likely owners of these facts (by how often a search pointed at them):

- `nodejs.org` (8)
- `docs.deno.com` (4)
- `bun.com` (2)
- `stackoverflow.com` (2)
- `github.com/nodejs` (2)
- `rush-fs-docs.vercel.app` (2)

Candidate pages:

- [File system | Node.js v12.22.2 Documentation](https://nodejs.org/download/release/v12.22.2/docs/api/fs.html)
- [Node fs.globSync function | API Reference](https://bun.com/reference/node/fs/globSync)
- [node.js glob pattern for excluding multiple files](https://stackoverflow.com/questions/23809897/node-js-glob-pattern-for-excluding-multiple-files)
- [node/doc/changelogs/CHANGELOG_V22.md at main](https://github.com/nodejs/node/blob/main/doc/changelogs/CHANGELOG_V22.md)
- [node glob sync returns empty array](https://stackoverflow.com/questions/55512907/node-glob-sync-returns-empty-array)
- [glob](https://rush-fs-docs.vercel.app/api/glob)
- [Globbing and File Matching - Node.js - Web Coding Center](https://webcodingcenter.com/node.js/the-file-system-and-paths--globbing-and-file-matching.html)
- [Process | Node.js v26.15.1 Documentation](https://nodejs.org/api/process.html)
- [fs - Node documentation](https://docs.deno.com/api/node/fs/)
- [fs · Cloudflare Workers docs](https://developers.cloudflare.com/workers/runtime-apis/nodejs/fs/)
- [File system | Node.js v12.22.6 Documentation](https://nodejs.org/download/release/v12.22.6/docs/api/fs.html)
- [Node.js compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/)
- [Command-line API | Node.js v22.7.0 Documentation](https://nodejs.org/download/release/v22.7.0/docs/api/cli.html)
- [Node.js 20 End of Life: Upgrade to 22, 24 or 26, and How?](https://micropyramid.com/blog/node-20-end-of-life-upgrade/)
- [Node 22 End of Life (Apr 30, 2027): Plan Ahead](https://www.ryzlabs.com/migrations/node-22-end-of-life)
- [fast-glob](https://www.npmjs.com/package/fast-glob)
- [Node.js 22 and 22.1: Stable WebSocket and On-Disk Code ...](https://blog.risingstack.com/nodejs-22/)
- [How to use the File System in Node.js](https://www.sitepoint.com/accessing-the-file-system-in-node-js/)

## Outlines seen in the material

_No outlines - none of these pages is captured yet. `--max-scrapes <n>` captures the first n; their headings appear here._

