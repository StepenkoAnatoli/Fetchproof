# Discovery Contract - Claude Code hooks: what onFailure does for a PreToolUse command hook that fails or times out, the timeout field, and the minimum Claude Code version

Started 2026-11-09. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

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

## Unknowns

A fact belongs here when guessing it wrong changes the design: API limits and pricing,
auth model, data schemas, rate limits, licensing/ToS, platform behavior, current library
versions, competitor pricing, data availability.

Status is exactly one of:
- `CLOSED` - proven by an `E-##` row in `research/EVIDENCE.md` (which must point at cached raw text).
- `KNOWN-UNKNOWN` - unreachable now; the `Evidence` cell names the day-one verification step.

Anything else (`OPEN`, blank, "in progress") fails the gate.

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-1 | Does a Claude Code command hook entry accept a field that makes the triggering action stop when the hook fails, and what are its name, its values, its default, the hook types that take it, and the minimum Claude Code version? | The installer writes this field into the operator's settings; a wrong name or value is a registration that does nothing, and the README and doctor must state the version it needs. | CLOSED | E-01: yes - `onFailure` on `command` and `http` hook entries, `"continue"` (the default) or `"block"`, on Claude Code v2.1.295 or later (L714, L773, L1251); the `mcp_tool`, `prompt` and `agent` field tables do not list it. [single-witness: the vendor's own reference for its own settings fields; no other party documents what Claude Code does with a hook entry] |
| U-2 | What does a `PreToolUse` command hook that times out, exits with a code other than 0 or 2, or cannot start do to the tool call - with the field unset, and with it set to block - and what counts as a failure? | The owner's decision rests on a crashed or stalled hook letting the edit through by default and blocking it with the field; if either is wrong, the change is pointless or harmful. | CLOSED | E-01: unset, a timed-out, failing (an exit other than 0 or 2) or unstartable `PreToolUse` command hook is a non-blocking error and the tool call goes ahead (L1094, L1211-1215, L1219-1220); with `"block"` the same failure blocks the tool call, as exit 2 does (L1307-1311). A failure: it cannot start, exits with another code even after JSON that allows, times out, or prints JSON that cannot be parsed or fails validation (L1298-1309). [single-witness: the vendor's own reference for its own settings fields; no other party documents what Claude Code does with a hook entry] |
| U-3 | What unit does a hook's `timeout` field take, what is its default for a command hook, and when does Claude Code not enforce it? | The registration states a timeout; a wrong unit is a timeout a thousand times off, and the default is what a registration without one gets. | CLOSED | E-01: seconds; 600 for a `command` hook (and `http`, `mcp_tool`); not enforced on a command hook run with `async: true` (L684). [single-witness: the vendor's own reference for its own settings fields; no other party documents what Claude Code does with a hook entry] |
| U-4 | Where does the field have no effect, and is an unset field ever a block? | A registration that the field cannot reach, or a machine where an unset field already blocks, changes what the installer and doctor may claim for each posture. | CLOSED | E-01: no effect on `Stop`, `SubagentStop`, `TaskCompleted` and `TeammateIdle` hooks, or on command hooks with `async` or `asyncRewake` (L1312-1317). Unset is a block on Windows without Git Bash: a shell-form `PreToolUse` or `PermissionRequest` command hook that fails or times out blocks the call there, and `"continue"` lets it through (L1254, L1319-1337). [single-witness: the vendor's own reference for its own settings fields; no other party documents what Claude Code does with a hook entry] |
| U-5 | What does a Claude Code version older than the minimum do with the field in a hook entry: ignore it, refuse the hook, or refuse the settings file? | Doctor and the README must say what an older Claude Code does with the registration the installer writes on a fail-closed machine. | KNOWN-UNKNOWN | E-01 gives the minimum version, v2.1.295, and says nothing of what an older Claude Code does with the field. Day-one verification: on a Claude Code older than v2.1.295, register a `PreToolUse` command hook carrying `"onFailure": "block"` whose command exits 1, ask for an Edit, and record whether the settings file loads, whether the hook runs, and whether the edit goes ahead or is blocked; repeat with a hook that sleeps past its `timeout`. |

## Questions for the human (maximum 3)

Intent questions only - things no document can answer. Facts never go here; they go in
the table above. If a question's answer is in public documentation, it is a research
task, not a question.

## Already decided

Locked decisions for this project. Do not revisit these without the human.

- The owner's decision of 2026-11-08, D3 option a: the edit hook gets `onFailure: "block"` and a
  timeout only where `failOpen` is false, and a failing verdict at edit time keeps `ask`. This project
  asks only what the runtime documents about the field, not whether to use it.
