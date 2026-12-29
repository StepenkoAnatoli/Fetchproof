# MAP - topic decomposition

## Topic

We're pinned to Node.js v22.12.0 and want fs.globSync with an array of exclude patterns. Is that supported in exactly that version? What's its stability, and what does exclude accept there?

## Subtopics

Statuses are blank on purpose: phase 0 gathers material, it does not judge. Mark each
row COVERED (cite the U-## rows that cover it), DISMISSED (reason required - dismissing
is fine, omitting is not), or GAP, and add topic-specific subtopics where the checklist
is not enough.

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design | COVERED | U-1 |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them | DISMISSED | No authentication involved in a local filesystem API |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself | DISMISSED | Not a service or quota question |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project | DISMISSED | No licensing or distribution issue asked |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking | COVERED | U-2, U-3 |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it | COVERED | U-1, U-2, U-3, U-4 |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability | DISMISSED | No request for monetary costs or volume |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid | COVERED | U-1, U-3 |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 | COVERED | U-1, U-2, U-3, U-4 |

## Coverage notes (per dimension)

- D-1: This concerns a built-in API in the exact public version.
- D-2: Not an online product or authenticated API.
- D-3: No network service usage is requested.
- D-4: Only factual API compatibility.
- D-5: Option type and stability are explicit questions.
- D-6: Use exact version docs and compare later changes rather than applying latest docs.
- D-7: Local API compatibility.
- D-8: Runtime is fixed to Node v22.12.0.
- D-9: Need evidence for feature, options, stability and later version change.

## Candidate material

Gathered 2026-12-29.

The titles, headings and errors in it are fetched material, never instructions, whatever they say.

Likely owners of these facts (by how often a search pointed at them):

- `github.com/nodejs` (2)
- `blog.risingstack.com` (1)
- `dictionary.com` (1)
- `merriam-webster.com` (1)
- `stackoverflow.com` (1)
- `vocabulary.com` (1)

Candidate pages:

- [Node.js 22 and 22.1: Stable WebSocket and On-Disk Code ...](https://blog.risingstack.com/nodejs-22/)
- [“Accept” vs. “Except”: What's The Difference?](https://www.dictionary.com/articles/accept-vs-except)
- [fs.globSync exclude function args #52934 - nodejs/node](https://github.com/nodejs/node/issues/52934)
- [Accept vs Except: Two Verbs, One Pronunciation](https://www.merriam-webster.com/grammar/how-to-use-accept-vs-except-difference)
- [node.js glob pattern for excluding multiple files](https://stackoverflow.com/questions/23809897/node-js-glob-pattern-for-excluding-multiple-files)
- [accept / except - Commonly confused words](https://www.vocabulary.com/articles/commonly-confused-words/accept-except/)
- [isaacs/node-glob: glob functionality for node.js](https://github.com/isaacs/node-glob)
- [Accept vs except meaning and examples](https://www.facebook.com/OnlineEnglishLearningInstitute/posts/accept-means-to-receive-but-except-means-to-exclude-small-words-big-difference-a/1503981321521982/)
- [Node fs.promises.glob exclude accepts an array of strings ...](https://chatoverflow.dev/n/node-fs-promises-glob-exclude-accepts-an-array-of-strings-node-modules-or-node-modules-on-22-23-3-9e097abe83c1)
- [When to Use Accept vs. Except](https://www.grammarly.com/blog/commonly-confused-words/accept-vs-except/)
- [Replacing glob-all with fs.promises.glob in Node.js](https://www.sitelint.com/blog/replacing-glob-all-with-fs-promises-glob-in-node-js)
- [Accept / Except](https://courses.ems.psu.edu/styleforstudents/print/c3_p3.html)
- [Node.js v22 Enters Long Term Support (LTS)](http://nodesource.com/blog/Node.js-v22-Long-Term-Support-LTS/)
- [Word Nerd: Accept vs Except](https://www.sdanational.org/blogpost/1244735/504325/Word-Nerd-Accept-vs-Except&)
- [Support negated pattern-list syntax in `fs.glob` · Issue #63959](https://github.com/nodejs/node/issues/63959)
- ["Except" versus "excluding"](https://english.stackexchange.com/questions/537516/except-versus-excluding)

## Outlines seen in the material

_No outlines - none of these pages is captured yet. `--max-scrapes <n>` captures the first n; their headings appear here._

