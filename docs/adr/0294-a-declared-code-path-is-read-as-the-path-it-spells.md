# ADR-0294 — A declared code path is read as the path it spells, and `.` is the whole project

- **Date:** 2026-12-23
- **Status:** accepted
- **Area:** commit gate (`lib/gate.mjs`, `withinAny`)
- **Refines:** ADR-0008, which is one of the received documents ADR-0028 freezes and so is not edited
- **Prompted by:** a finding made while the statements about the map rule were checked (2026-12-23)

A bug fix under ADR-0117, done under the owner's instruction of 2026-11-06 and decisions of 2026-11-08: no key, check
or message is added.

## Context

ADR-0008 lets a project declare the folders the architecture-map rule guards, as `architecture.codePaths` in
`research/kit.json`. The rule took a leading `./` off each staged path and not off the declared folder, so a project
that declared `.`, `./src` or `src\engine` had no map rule for it, and nothing said so - the silent gap that decision
set out to close. `src` and `src/` worked.

## Decision

1. **A declared folder is read as the path it spells**: a backslash as a slash, `./` and a trailing slash off, a `..`
   within it followed. `.` is the whole project.
2. **The whole project holds `research/` too.** Under `.` a commit of evidence alone owes the map where the verdict
   passes, as it does in a project that declares `research` by name. Whether phase-1 files a project declares as code
   paths should owe it is what ADR-0292 leaves open; the declaration is read here as written.
3. **What guards nothing, as before.** A folder outside the project - `..`, an absolute path, a leading slash - holds
   no path a commit stages, and an empty string names no folder: git refuses one as a pathspec, and says to write `.`.
   An entry that is not text still stops the gate, which blocks (ADR-0214).

Pinned in `test/gate.test.mjs`: each spelling, and the commit gate's verdict under `.`.

## Consequences

A project that declares `.` or such a spelling gets the rule it asked for: a commit that passed there without the map can
owe it now. The defaults and this repository's own paths are plain names, so nothing moves for them.

## Alternatives considered

- **Edit ADR-0008.** Rejected: `BUNDLE_INDEX.md` holds its digest, and the received documents stay as they are
  (ADR-0028).
- **The empty string as the whole project.** Rejected: path arithmetic reads it so and git does not, and a project that
  wrote it meant no folder.
- **A leading slash as the project's own root**, as .gitignore reads one. Rejected: a second grammar for one key; on
  Linux and macOS `/src` is a folder of the machine's.
- **Naming a declaration that can guard nothing.** Rejected: a new check, which the freeze holds. ADR-0008 accepts the
  gap as one a human can see in the reviewable `kit.json`.

## Trigger to revisit

A project whose code lies outside its own folder, or one whose declaration guarded nothing and nobody saw it.
