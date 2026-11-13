# ADR-0205 — A package may not carry a `.git`, `node_modules` or `.firecrawl` segment

- **Date:** 2026-11-08
- **Status:** accepted
- **Area:** `fetchproof/lib/artifact-zip.mjs` (the new `FORBIDDEN_SEGMENTS` and
  `forbiddenSegment`), `fetchproof/lib/artifact-validator.mjs` (a new refusal in
  `validateArtifact`), `fetchproof/lib/artifact.mjs` (`collectProjectFiles` and the narrowed
  `EXCLUDED_NAME`)
- **Prompted by:** a candidate finding recorded while #441 fixed the independent audit's F03
  (2026-11-06, the PR's follow-ups), reproduced 2026-11-08
- **Extends:** ADR-0197 (one identity for a name, `pathKey`; the never-packaged paths compared
  as a file, a folder entry and a folder prefix) and ADR-0032 (names are refused, not
  translated)
- **Freeze (ADR-0117):** a new refusal in the validator, a check. The freeze is lifted for this
  one item by the owner's instruction of 2026-11-06 to apply the audits' improvements (the brief
  `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of
  2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift
  per item). ADR-0157's hold covers PR #266's conditional set, not these audit fixes. Unrelated
  work stays frozen.

## Context

The producer has always left three kinds of directory out of a package: a `.git` repository, a
`node_modules` dependency tree, and the Firecrawl CLI's `.firecrawl/` cache (`EXCLUDED_NAME` in
`artifact.mjs`, and `.gitignore` for the working tree). None is evidence. The validator,
however, had no matching rule: it refuses `.env*`, `*.pem` and `*.key` by name and six
machine-local paths under `research/` by `pathKey`, and stops there.

So a package a different producer wrote could carry `project/.git/config` and validate `PASS`
with `buildAuthorized: true` (reproduced 2026-11-08 on `3d91d39`, whose package code is main's 74b9885: `project/.git/config`,
`project/.GIT/config`, a nested `.git`, a `.git/` folder entry, `node_modules/` and
`.firecrawl/` all passed). README-FIRST tells a consumer to unzip the package and work in
`project/`; a `.git` there makes that folder a git working tree, and its `config` can name a
`hooksPath` or an `fsmonitor` that the next ordinary git command run in the folder executes.
The container checks (`artifact-zip.mjs`) refuse a traversal, a symlink and a device node, but a
plain `.git/config` is an ordinary file by every structural rule. A repository, a dependency
tree and a vendor cache are simply not part of a research corpus.

## Decision

1. **One list, `FORBIDDEN_SEGMENTS` = `.git`, `node_modules`, `.firecrawl`,** in
   `artifact-zip.mjs` beside `pathKey`, with `forbiddenSegment(name)` returning the forbidden
   segment a name carries (in its canonical spelling) or null. A name is split on `/` and each
   segment compared by `pathKey` — the one identity (ADR-0197), so a case or Unicode-form
   variant of a forbidden segment folds onto it. The producer and the validator ask the same
   function, so the two cannot drift.
2. **The validator refuses any entry — a file, a folder entry or a folder prefix — whose path
   carries a forbidden segment,** as `FILE-UNDECLARED` "must never be packaged", naming the
   segment it stands for. No new error code: the existing never-packaged refusal already uses
   `FILE-UNDECLARED`, and a new code would reach the MCP server and `collect-remote` output.
3. **The producer skips a forbidden segment through the same `forbiddenSegment`,** at any depth
   in the walk, and `EXCLUDED_NAME` narrows to the credential files it still owns (`.env*`,
   `*.pem`, `*.key`). Behaviour for a real on-disk file is unchanged but for one widening: a
   segment spelled in a case or Unicode form that folds onto a forbidden one (for example a
   dotless-i `.gıt`) is now skipped too, so the producer and the re-validation it runs agree.

## Rejected alternatives

- **Refuse only `.git/hooks/` and `.git/config`.** The two files a crafted `.git` would most
  obviously use are the hook directory and the config, but `core.hooksPath` and `fsmonitor` can
  point anywhere and other git state (`index`, `info/exclude`, packed refs) carries its own risk;
  a `.git` directory has no business in a research corpus whichever file it holds. Refusing the
  whole segment is both simpler and complete, and the message is one a reader understands.
- **Refuse `.git` only, and leave `node_modules` and `.firecrawl`.** `.git` is the one with a
  code-execution path, but the audit named all three, the producer already excludes all three,
  and a package is data: a dependency tree or a vendor cache in one is noise at best and is not
  evidence. One list keeps the producer and the validator saying the same thing.
- **A new error code (for example `FORBIDDEN-SEGMENT`).** It would read better in isolation, but
  a code is part of the format's surface: it reaches the MCP server's `structuredContent` and
  `collect-remote --json`, and a consumer switching on codes would need to learn it.
  `FILE-UNDECLARED` already means "this is in the package and does not belong", which is exactly
  the finding.
- **Match by raw spelling, not `pathKey`.** The never-packaged paths and every collision in this
  format are compared by `pathKey` (ADR-0197); using the raw spelling here would be the one place
  a case or form variant slipped a forbidden segment past, and the inconsistency is its own bug.

## Consequences

- A package carrying a `.git`, `node_modules` or `.firecrawl` segment, however spelled, is
  `FAIL`/`FILE-UNDECLARED` and authorizes nothing; a `.gitignore`, `.gitattributes`,
  `.gitkeep` or `.github/` name is untouched (it is not that segment), so a project's own
  scaffolding still travels.
- The widening in the producer is one-directional: it can only skip a file a prior build would
  have packaged, never package one it skipped. A real project file named with a folded variant of
  a forbidden segment is silently left out rather than packaged, which matches how the producer
  already treats `.git` itself.
- Not covered here: a bare git repository packaged **without** any `.git` segment — the files
  `HEAD`, `config`, `objects/` and `refs/` laid directly under `project/`. git run inside such a
  folder obeys it, but refusing that shape means refusing any corpus that happens to carry files
  named `config` or `HEAD`, which a research project legitimately might. It is a distinct and
  broader finding; this decision closes the named `.git`-segment hole and leaves the bare-repo
  shape to its own row.

## Trigger to revisit

- A real project's package is refused for a folded variant of a forbidden segment that no
  filesystem in use would alias: narrow the match or the list, with the case in hand.
- A package is found to carry a bare repository with no `.git` segment, or another on-checkout
  execution path (a `.gitmodules`, a `.githooks/` a project wires up, an npm lifecycle script in a
  packaged `package.json`): open a row for that shape and decide it on its own evidence.

## Amendment, 2026-11-10 - a segment spelled with a code point HFS+ ignores is the segment it spells

Decision 1's comparison by `pathKey` drops the sixteen code points HFS+ ignores when it compares names
now (ADR-0215, amended): `.g`, U+200C, `it` - `.git` on HFS+, and a `.git` git obeys there - validated
PASS and travelled, and is refused by the validator and left out by the producer as `.git` is (the
phase-2 review of the remote route, 2026-11-10, F1). `forbiddenSegment` folds the whole name once and
splits its key at `/`, where it folded each segment alone - the same answer, since the fold never
crosses a `/`, at a cost linear in the name (F3). Rejected: refusing the code points themselves, which
a Persian name holds (ADR-0215's amendment says why). The rest of this record stands.

## Amendment, 2026-11-13 - a segment spelled with any default-ignorable code point is the segment it spells

`pathKey` drops every default-ignorable code point now, not only the sixteen HFS+ ignores (ADR-0215, amended
2026-11-13): a Linux folder that folds case drops each when it compares names, so `.g`, a zero-width space, `it`
is the `.git` git obeys there, and such a package validated PASS and authorized building (the phase-2 review of the
remote route, round 2, 2026-11-13, R2-F1). It is refused by the validator and left out by the producer as `.git`
is; a name merely holding one still travels. Rejected: refusing the code points themselves (ADR-0215's amendment
says why). The rest of this record stands.
