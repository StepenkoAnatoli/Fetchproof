# ADR-0052 — A received package says how to re-package it once reviewed

- **Date:** 2026-09-27
- **Status:** accepted
- **Area:** the portable package, `README-FIRST.md`
- **Extends:** ADR-0032 (one artifact contract; authorization is derived, never requested)

## Context

A collected package's README-FIRST says building is permitted only when `manifest.json` says
`"state": "APPROVED_BRIEF"`. The manifest is written once, when the package is made. After the
reviewer does the three steps, the manifest they hold still says `HUMAN_REVIEW_REQUIRED`, and
nothing in the package said how to get one that reflects the review. The only route was
`artifact.mjs create` with five required identity flags, which the reviewer had to know existed
and copy out of the manifest by hand. Step 3 also said "run preflight" without a command, and it
never said the brief has to be drafted before it can be reviewed.

This was found on 2026-09-27 by following the package from collector run 36300088606, fetched
through the MCP server's `fetch_corpus`, to its end.

## Decision

README-FIRST in every package that is not yet approved prints:

- the preflight and brief commands, to run from `project/`;
- one line, run from the package folder, that re-packages the reviewed project under the
  identity the package arrived with:
  `node "$HOME/.agents/fetchproof/bin/artifact.mjs" create --root project --output reviewed.zip`
  followed by repository, ref, commit, workflow, run id and run attempt. The client ref is
  added when there is one. The API version and the two URLs are added only when they differ
  from what `create` would derive.

This passes identity only. The new manifest's state, review and gate come from the project, as
ADR-0032 requires, so the command cannot mark an unreviewed project approved. Commands use
ADR-0050's `$HOME` spelling, because the package is read on the operator's machine. README-FIRST
gives the cmd equivalent in one line.

## Rejected alternatives

- **A `--from <manifest.json>` flag on `create`.** It is shorter to type, but it adds a CLI
  input that reads a file the reviewer received from elsewhere. It also still needs the
  reader to learn that the command exists, and a flag cannot fix that.
- **Documenting the flags in the kit's README only.** The reviewer has the package, not the
  kit's README, and the values are in the package.
- **Leaving it to the agent that fetched the package.** A person with an ordinary unzip
  tool is one of the four consumers ADR-0032 names.

## Consequences

- A test unpacks a collected package and applies a review to `project/`. It then runs
  README-FIRST's preflight and re-package lines through Windows PowerShell 5.1 or sh, from a
  home folder with a space, and checks that the result is `APPROVED_BRIEF` with the original
  identity.
- A ref or client ref holding a `'` would break the printed line. Git allows it in a ref name,
  and `collect.yml` dispatches from the default branch.

## Trigger that would reopen this

The package carrying a signature (ADR-0032's named next version). Re-packaging would then need a
key, and this line would no longer be enough.

## Amendment, 2026-11-27 - the validator's re-zip remedy names the command, which README-FIRST prints only before approval

Prompted by the phase-2 review of the remote route, round 7, 2026-11-27, R7-F7 (low, words, a regression of ADR-0271's
amendment of 2026-11-26).

The validator refuses a name past ASCII that a hand re-zip on Windows stored in the OEM code page (ADR-0271, decision
1), and its remedy said to package the project again "as README-FIRST's re-package line does (artifact.mjs create --root
project)". This record prints that line in a package that is not yet approved alone, and the package such a re-zip comes
from is an approved one, whose README-FIRST holds no `artifact.mjs`; and `create --root project` alone exits 3, "create
needs --repository, --ref, --commit, --workflow, --run-id" (the review's runs). The remedy names the command itself
now - `artifact.mjs create --root project --output reviewed.zip`, run in the folder that holds `project/`, with the
identity flags whose values `manifest.json` holds, `--repository`, `--ref`, `--commit`, `--workflow`, `--run-id` and
`--run-attempt` among them - and says that a package not yet approved spells the command and its values out in
README-FIRST. The test reads the flags `create` will not run without from `bin/artifact.mjs` and checks the remedy names
each.

**Freeze (ADR-0117).** Words. No code, flag or format is added; README-FIRST is unchanged.

Rejected: **printing the re-package line in every README-FIRST.** An approved package needs no re-packaging to be built
from, and a line there would invite packaging again what was reviewed.

Consequences: whoever zipped an approved package again by hand is told a command that runs.

Trigger to revisit: as above. The rest of this record stands.
