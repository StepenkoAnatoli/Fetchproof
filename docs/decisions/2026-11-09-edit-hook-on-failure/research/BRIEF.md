# Brief - Claude Code hooks: what onFailure does for a PreToolUse command hook that fails or times out, the timeout field, and the minimum Claude Code version

_Auto-drafted 2026-11-09 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 5.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **transport-provenance/transport-not-metered** (E-01): E-01 was collected by "http-keyless", not the metered Firecrawl CLI
- **capture-completeness/partial-only** (U-1): U-1 rests solely on partial captures (omitted: 2 sibling section(s) totalling ~33 words were outside the page's main content and are not in this capture)
- **capture-completeness/partial-only** (U-2): U-2 rests solely on partial captures (omitted: 2 sibling section(s) totalling ~33 words were outside the page's main content and are not in this capture)
- **capture-completeness/partial-only** (U-3): U-3 rests solely on partial captures (omitted: 2 sibling section(s) totalling ~33 words were outside the page's main content and are not in this capture)
- **capture-completeness/partial-only** (U-4): U-4 rests solely on partial captures (omitted: 2 sibling section(s) totalling ~33 words were outside the page's main content and are not in this capture)

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

The kit registers its edit-time gate (`hooks/edit-gate.mjs`) as a Claude Code `PreToolUse` command hook,
and `lib/installer.mjs` writes only `{ type: "command", command }`. The owner decided on 2026-11-08
(D3, option a) that on a machine whose posture is fail-closed (`failOpen: false`) the registration also
carries `onFailure: "block"` and an explicit timeout, so a hook that crashes or stalls blocks the edit
there; a fail-open machine keeps the registration it has, and a failing verdict still asks. Done means a
builder can write that registration and doctor's and the README's statements about it without guessing:
the field's name, values and default, the hook types that take it, what a `PreToolUse` command hook that
fails or times out does to the tool call with the field unset and with `"block"`, what counts as a
failure, the `timeout` field's unit and default, where the field has no effect, the minimum Claude Code
version, and what an older version does with the field (or that the page does not say).

## What we verified

| Claim | Source | Type |
|---|---|---|
| **The vendor's hooks reference, captured 2026-11-09 by http-keyless and graded partial: the two blocks left out, about 33 words outside the page's main content, are the documentation-index banner and the docs assistant's disclaimer, neither about hooks.** Command and HTTP hook entries take `onFailure`, `"continue"` or `"block"`, and the HTTP table calls `"continue"` the default (L714, L773); both tables and the section `#block-the-action-when-a-hook-fails` give the minimum version [quote: Requires Claude Code v2.1.295 or later] (L714, L773, L1251). The `mcp_tool`, `prompt` and `agent` field tables do not list it (L813-815, L863-864). With `"block"`, a failure does what exit code 2 does on that event, so a failing `PreToolUse` hook blocks the tool call (L1311). A failure is a hook that cannot start, exits with a code other than 0 or 2 even after printing JSON that allows, an HTTP error, a timeout, or JSON output that cannot be parsed or fails schema validation; plain-text stdout is not one (L1298-1309). Unset, a `PreToolUse` command hook that times out, exits with another code or cannot start is a non-blocking error and the call goes ahead through the normal permission flow (L1094, L1211-1215, L1219-1220) - except on Windows without Git Bash, where a shell-form `PreToolUse` or `PermissionRequest` command hook that fails or times out with the field unset blocks the call, and `"continue"` lets it through (L1254, L1319-1337). The field has no effect on `Stop`, `SubagentStop`, `TaskCompleted` and `TeammateIdle` hooks, nor on command hooks that set `async` or `asyncRewake` (L1312-1317). A hook's `timeout` is in seconds, defaults to 600 for a command hook, and is not enforced on a command hook run with `async: true` (L684). The page states the minimum version only; it does not say what an older Claude Code does with the field. _(partial capture)_ | E-01 `code.claude.com` (U-1, U-2, U-3, U-4) | P |

## Contradictions and how they were resolved

None between sources: there is one, the vendor's own reference for its own settings format (E-01), so
independent corroboration was not obtained, and no second party documents the field with authority (each
closed unknown carries a `[single-witness: ...]` note saying so).

Within the page, two statements read differently and agree once read together. The command hook fields
table gives `onFailure` no default and points to the section on blocking (L714), while the HTTP table
calls `"continue"` the default (L773). The section explains the difference: for a command hook, an unset
field is not `"continue"` on Windows without Git Bash, where a failing shell-form `PreToolUse` hook blocks
the call (L1254, L1319-1337). Everywhere else unset behaves as `"continue"`.

Against the kit's earlier capture of the same URL, 2026-09-20 (the root corpus's E-23): that capture has
no `onFailure` and names v2.1.274 as its newest version. Not a contradiction - the field arrived after it,
and this capture names v2.1.295 as the minimum. The timeout defaults are the same in both.

## Known unknowns

- **U-5** - What does a Claude Code version older than the minimum do with the field in a hook entry: ignore it, refuse the hook, or refuse the settings file?
  - Known so far: E-01 gives the minimum version, v2.1.295, and says nothing of what an older Claude Code does with the field.
  - Day-one verification: on a Claude Code older than v2.1.295, register a `PreToolUse` command hook carrying `"onFailure": "block"` whose command exits 1, ask for an Edit, and record whether the settings file loads, whether the hook runs, and whether the edit goes ahead or is blocked; repeat with a hook that sleeps past its `timeout`.

## Decision

Register the kit's edit hook with `"onFailure": "block"` and a `timeout` in seconds only where a failure
must not let an edit through: a machine whose `failOpen` is false and whose `editGate.mode` is not `off`
(under `off` the hook allows every call). Everywhere else the registration keeps `{ type, command }`, so
Claude Code's default - a failing hook lets the edit through - is what the posture already decides.

First step: in `fetchproof/lib/installer.mjs`, have `installEditGate` add the two fields to the entry it
writes when the posture blocks, and rewrite the entry on every install, so a re-install after the posture
changed fixes it. The timeout value and its reason, the doctor finding and the README's wording are
recorded in the repository's ADR-0245.

Say what is not known: the minimum version is v2.1.295 (U-1), and what an older Claude Code does with the
field is unverified (U-5).

Out of scope here: writing `"continue"` on a fail-open machine to undo the Windows-without-Git-Bash
default (the owner's decision keeps that registration as it is), a live run on an older Claude Code
(U-5's day-one step), and `http` hooks, which the kit does not register.

## Next steps

1. The judged sections above are answered (Contradictions, Decision).
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=dce64e39331863b7 inputs=656f4650e41f040b gate=pass -->
