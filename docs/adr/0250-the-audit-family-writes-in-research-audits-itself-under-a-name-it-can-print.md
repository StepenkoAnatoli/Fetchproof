# ADR-0250 — The audit family writes in research/audits itself, under a name it can print

- **Date:** 2026-11-10
- **Status:** accepted
- **Area:** `fetchproof/lib/audit.mjs` (the new `auditTarget` and `targetRefusal`; `zipAudit`, `writeAudit`),
  `fetchproof/bin/audit.mjs` (a render's refusal)
- **Prompted by:** the re-review of 90d6b4e (2026-11-09), outside its findings, pre-existing: `audit --zip` names its
  bundle from the manifest's key, version and date and writes it where that name points, and `research/audits/index.json`
  travels with the corpus; the re-review's breaker replaced a .zip two folders above `research/audits` with a key
  `../../../victim`. Its finding C41-F2 (low) is the same command's printing of that name, ADR-0218's amendment of this
  date.
- **Extends:** ADR-0019 (the audit family: immutable snapshots under `research/audits/`, named from the manifest),
  ADR-0076 (a path the corpus names is judged by its real path, a link out of the project refused), ADR-0218 (what a
  command prints from outside text is escaped).
- **Freeze (ADR-0117):** a new refusal: the freeze is lifted for this one item by the owner's instruction of 2026-11-06
  to apply the reviews' fixes (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the
  owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per
  item). No flag, configuration key, error code or file format is added; a refusal of `audit --zip` exits 1, as its
  other refusals of a manifest do, and a render's refusal exits 1.

## Context

The reader of the audit family judges each file the manifest names before it reads it (`readAuditFile`, since
2026-09-28): inside `research/audits/` by its spelling, and, where it exists, by its real path, because a manifest can
arrive from another machine with the corpus. The writers judged nothing. Measured on b228080 (the C50 probes, a scratch
project on Windows):

1. `audit --zip` over a manifest whose key is `../../../victim` wrote `victim-v0.1-2026-11-09.zip` outside the project,
   over the file there; a key spelled with backslashes did the same on Windows, and a date `x/../../../../victim` or a
   version `/../../../../victim` did it through the other two parts of the name. A key `sub/x` made a folder for the
   bundle below `research/audits/`.
2. `audit` (the render, `--force` or a passing gate) continued a manifest key `../../../victim` whose record holds the
   project's topic (`continuedSlug`, which keeps a chain under the key it was first written under) and wrote
   `victim-v0.2-<today>.md` outside the project.
3. A link at the bundle's name was written through, into the file it names (`writeBytes` writes a symlinked target
   through, for the corpus files a person links on purpose), and a folder link in the name took the bundle where it
   points. git stores links, so a clone can hold either; `research/audits` itself made a link out of the project took
   the render's audits and its manifest there too.
4. A key holding a control character made a name Windows refuses: the write failed with an error the command does not
   name, which Node printed, the key's ESC and BEL raw, a clipboard write among them (C41-F2). On Linux the file is
   written under that name.

The kit writes none of these names: `makeSlug` keeps `a-z`, `0-9` and hyphens, a version is two numbers, a date an ISO
day. The capture writer judges where it writes (`assertCapturePath`, collect.mjs): a link at its file's name is refused
outright, and its folder is judged by its real path against the project's.

## Decision

1. **A name is judged before anything is written** (`auditTarget`): the bundle's, made of the manifest's key, its
   version and its date; and a render's - the main audit, each subtopic audit and the manifest it rewrites - whose slug
   can be a manifest key. In order, it is refused when:
   - it is not a file of `research/audits/` itself: resolved against that folder, its folder is another or its name is
     another (`..`, a separator, a drive, a folder below);
   - it holds a character `printable` escapes, which no line can name as it is and Windows refuses as a name;
   - a link stands at it, dangling or not;
   - `research/audits/`, or the nearest folder above it on disk, leads out of the project by its real path.
2. **The words name what made the name** (`targetRefusal`), each value as the manifest holds it, and the remedy:
   "the bundle's name research/audits/../../../victim-v0.1-2026-11-09.zip, made of the manifest's key
   "../../../victim", its version "0.1" and the date "2026-11-09", resolves outside research/audits/ - refusing to
   write it", then "repair research/audits/index.json"; for a folder below, "puts it in a folder below
   research/audits/"; for a hidden character, "holds a character no line can print as it is"; for a link, "remove the
   link ..., then run again"; for the folder, "make research/audits a folder of the project, then run again". The
   command prints them as one line each, escaped (ADR-0218's amendment of this date).
3. **A render's refusal comes before its first file.** Every name is judged first, so a refused render leaves no audit
   half written and the manifest as it was; `writeAudit` returns `{ written: false, refused: true, reason, fix }`, and
   `audit` prints the two lines on stderr and exits 1, as `--zip` prints its refusals.

## Rejected alternatives

- **Refuse only a name that resolves outside `research/audits/`** (the finding's words, `isInside`). A key `sub/x`
  makes a folder no manifest names, and a folder link in such a name - a junction a clone can hold - leads out where
  the spelling says inside. One file name in the folder itself is what the kit writes, so nothing it writes is refused.
- **Accept only the kit's own spellings** (a slug of `a-z`, `0-9` and hyphens, a version of numbers, an ISO day). It
  would refuse a key a later writer spells otherwise without saying where the file would land; judged by where the
  file lands, the rule is the reader's, and the words say what is wrong with the name.
- **Write through a link at the name, as `writeBytes` does.** That is for a corpus file a person links on purpose; at
  the bundle's name a clone's link made the bundle replace the file it names, outside the project.
- **Accept `research/audits` as a link out of the project, as the reader does.** The reader reads what is there; the
  writers would write audits and a manifest where a clone's link points.
- **Skip a refused key in `continuedSlug` and start a new chain under the kit's own slug.** Silent, and the record stays
  for the next command to meet; refused, a person repairs the manifest, as a corrupt one is refused.
- **Print the unnamed write error escaped, and re-throw it** (C41-F2's remedy for the bundle's error). On Linux the
  file is still written with the character in its name; refused before the write, no line names it raw, and a genuine
  bug keeps its stack.

## Consequences

- A manifest the kit wrote is never refused: its keys, versions and dates make plain names. A hand-made or crafted one
  is refused with words that name the key, the version and the date.
- `audit --zip` over a key holding U+2028 or U+0085, which wrote and printed the bundle before, is refused now.
- `readAuditFile` still judges what is read, and `index.json` is read through a link as before; only the writers are
  judged here. A corrupt manifest's refusal is unchanged (stdout, exit 0), named, not changed.

Trigger to revisit: a manifest the kit itself wrote is refused; or an operator is found keeping `research/audits` on
another drive through a link on purpose - judge where that link points as the operator's, with a decision of its own.
