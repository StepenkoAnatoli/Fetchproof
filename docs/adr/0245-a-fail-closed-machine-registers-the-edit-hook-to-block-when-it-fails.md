# ADR-0245 — On a fail-closed machine the edit hook is registered with `onFailure: "block"` and a 120 s timeout; doctor shows the registration and names one the posture does not match

- **Date:** 2026-11-09 (amended 2026-11-10, below)
- **Status:** accepted
- **Area:** `fetchproof/lib/installer.mjs` (`installEditGate`, `failureFields`, `editGateRegistration`,
  `EDIT_GATE_TIMEOUT_S`, `ON_FAILURE_SINCE`), `fetchproof/lib/doctor.mjs` (the `gate-edit` finding),
  `fetchproof/bin/install-hooks.mjs`; `README.md` (Requirements, the `failOpen` row); the "edit-time gate"
  term in `CONTEXT.md`
- **Prompted by:** the independent audit of 2026-11-04 - section 11, P0-3 (for F-4: register the hook with
  `onFailure: "block"` and a timeout, and state the minimum Claude Code version), and its improvement
  research, P-2, which left one fact unverified: what the field does on a Claude Code older than v2.1.295
- **Decided by the owner:** 2026-11-08, D3, option a, among the recommended answers the owner accepted
  (`fetchproof-audit-rest-owner-decisions.md`; the question and its options in
  `fetchproof-audit-rest-owner-questions.md`, "D3"): the edit hook gets `onFailure: "block"` and a timeout
  only where `failOpen` is false, which keeps ADR-0020's rule that the posture decides an internal error on
  a default machine, and a FAIL at edit time stays `ask`. ADR-0214 recorded D3's commit-gate half and
  ADR-0222 its `ask`; this is the edit hook's half.
- **Evidence:** the nested project `docs/decisions/2026-11-09-edit-hook-on-failure` (ADR-0030): E-01, the
  Claude Code hooks reference (`https://code.claude.com/docs/en/hooks`), captured 2026-11-09 by
  http-keyless and graded partial - the two blocks left out, about 33 words, are the documentation-index
  banner and the docs assistant's disclaimer. Its preflight passes with five warnings (a keyless capture,
  and four unknowns resting on a partial one); U-5, what an older Claude Code does with the field, is a
  known unknown with its day-one step.
- **Freeze (ADR-0117):** no new command, flag, configuration key, file format or check of the kit's. On a
  fail-closed machine the registration the installer writes gains two fields of the runtime's own settings
  format, and doctor's existing `gate-edit` finding gains a warning. Read either way, lifted for these items
  by the owner's instruction of 2026-11-06 to do every fix the audits found
  (`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the decisions of 2026-11-08 (D4:
  keep the freeze, record each lift).
- **Extends:** ADR-0012 (the installer owns the registration, and rewrites it whole), ADR-0020's rule 4 (the
  posture decides what a gate that cannot judge does), ADR-0214's decision 4 and ADR-0222. ADR-0214's trigger
  "the edit hook's `onFailure` registration lands" fires here, and its decision 4 is read again below.

## Context

`installEditGate` registered the edit-time gate in Claude Code's settings as one `PreToolUse` entry,
matcher `Edit|Write|MultiEdit|NotebookEdit`, whose hook was `{ type: "command", command }` - the command
`node "<kit>/hooks/edit-gate.mjs"` - on every machine.

By the hooks reference (E-01), a command hook entry takes `onFailure`, `"continue"` or `"block"`, on Claude
Code v2.1.295 or later (L714, L773, L1251). Unset, a `PreToolUse` command hook that cannot start, exits
with a code other than 0 or 2, times out, or prints JSON that cannot be parsed or validated is a non-blocking
error, and the tool call goes ahead through the normal permission flow (L1094, L1211-1215, L1219-1220). With
`"block"` the same failure blocks the tool call, as exit 2 does (L1298-1311). A command hook's `timeout` is
in seconds, 600 when unset, and is not enforced on an `async` hook (L684); the field has no effect on `async`
or `asyncRewake` hooks either (L1312-1317). One exception to "unset is continue": on Windows without Git Bash,
a shell-form `PreToolUse` command hook that fails or times out with the field unset blocks the call, and
`"continue"` lets it through (L1254, L1319-1337). The page states the minimum version and nothing about an
older one. The kit's earlier capture of the same page, 2026-09-20 (the root corpus's E-23), has no such
field; its newest version mentioned is v2.1.274.

The edit gate answers the failures it can see by the posture (FP-006, ADR-0214 decision 4): a payload it
cannot read, an error inside the verdict, a project whose markers it cannot look at - allowed with a note on
a fail-open machine, answered in `editGate.mode` on a fail-closed one. What it cannot answer is its own
death: a kit whose modules do not load, a `node` that does not start, an uncaught throw, a stall. Each
reached Claude Code as a failed hook, and Claude Code let the edit through - on a fail-closed machine too,
whose operator chose the posture to stop exactly that.

**The edit gate's run time per call,** measured on the operator's PC (Windows, Node v24.20.0, 4 logical
CPUs), with a fresh `node hooks/edit-gate.mjs` and a `Write` payload on stdin as Claude Code runs it, while
another agent's test suite held the CPU at 49-99%:

| Where the edit is | Answer | Per call |
|---|---|---|
| outside any gated project | allow | 0.40-0.43 s |
| `research/` in this repository (phase-1 work, not judged) | allow | 0.47-0.55 s |
| a scaffolded project whose verdict fails | ask | 0.64-0.80 s |
| this repository's root corpus (33 ledger entries, 27 captures, 1.5 MB) | allow | 3.4-5.2 s |
| the largest nested corpus by entries (54) | allow | 4.5-5.3 s |
| the two largest by bytes (14 and 17 entries, 6.3 and 5.9 MB) | allow | 2.0-4.5 s |

## Decision

1. **Where `failOpen` is false and `editGate.mode` is not `off`, the edit hook is registered with
   `onFailure: "block"` and `timeout: 120`;** everywhere else with `{ type, command }`, as before.
   `failureFields` decides it from the posture and the mode. The installer rewrites the kit's entry whole on
   every install, so a re-install after the posture changed leaves the registration the posture asks for.
   `install-hooks.mjs` hands the posture its flags leave to the installer - a dry run saves no posture, and
   its preview names the registration the real run writes - and its line says when the hook blocks on
   failure, with the minimum version.
2. **The timeout is 120 s,** `EDIT_GATE_TIMEOUT_S`, which is `GATE_REST_S`: the bound the commit hook's
   watchdog gives the same verdict when `FETCHPROOF_GATE_TIMEOUT` is unset. The slowest call measured above
   took 5.3 s, so 120 s is more than twenty times the slowest honest run on a loaded machine. A project whose
   commits the gate can judge can be edited: past 120 s the commit gate's watchdog would kill the same verdict
   too. And doctor's `gate-watchdog` warning (ADR-0220), at half the commit hook's bound, comes at 60 s
   while `FETCHPROOF_GATE_TIMEOUT` is unset, before an honest verdict nears the edit hook's. It cuts the
   600 s Claude Code waits by default for a hook that stalls to two minutes.
3. **Under `editGate.mode: off` nothing blocks.** The hook allows every call there, one it cannot judge
   included (`failClosed`'s `off` branch), so a crash there must not block what the hook itself would have
   allowed - and on a machine whose operator turned the edit gate off, a broken kit would otherwise block
   every edit.
4. **Doctor shows the registration.** For a registration that points at the deployed kit, `gate-edit` names
   its `onFailure` and `timeout` and what they do on this machine; it warns when they are not what
   `install-hooks` writes for the machine's posture and mode - a fail-closed machine whose hook does not block
   on failure, a blocking one without the 120 s timeout, a fail-open machine or an `off` gate whose hook
   blocks - with `install-hooks.mjs --edit-only` as the fix. A warning, as an unregistered gate is.
5. **The minimum Claude Code version is stated** - v2.1.295 for `onFailure`, by E-01 - in doctor's pass on
   a fail-closed machine and in the fix it gives where the hook does not block there, in `install-hooks`'
   line, and in the README's Requirements and its `failOpen` row. What an older Claude Code does with the
   field is written as unverified (U-5).
6. **A failing verdict still asks** (D3 a, ADR-0222), and every failure the hook catches is still answered
   by the posture in `editGate.mode` (ADR-0214 decision 4). The field adds a platform side for the failures
   the hook cannot answer.

## Rejected alternatives

- **`onFailure: "block"` on every machine** (P0-3 as worded; D3 option b). On a default machine a kit defect
  or a stalled hook would block every edit in every repository, since the hook answers all of them - the
  permissive-or-blocking choice ADR-0020's rule 4 gives the posture. The owner chose a.
- **Block under `editGate.mode: off` too** (decision 1 read without the mode). The hook allows every call
  under `off`; a registration that blocks there turns a crash into a block of an edit the gate would have
  allowed.
- **Write `"onFailure": "continue"` on a fail-open machine,** so a fail-open Windows machine without Git Bash
  lets a failing hook through as the posture says. D3 a keeps the fail-open registration as it is; the field
  would need v2.1.295 on every default machine, and an older Claude Code's answer to it is unverified. Not
  taken, and recorded with its trigger.
- **Leave the timeout unset** (Claude Code's 600 s). A stalled hook would hold every edit ten minutes before
  it blocked, and the audit and the owner asked for an explicit timeout.
- **A shorter timeout** - 60 s, the rule ADR-0142 used for the suite's budget (twice the slowest honest run,
  rounded up), or 10-30 s (the improvement research's "short"). 60 s falls on doctor's `gate-watchdog`
  threshold, so the first sign of a corpus outgrowing it would be blocked edits, and it is below the commit
  gate's bound, so an edit would be blocked where a commit of the same verdict passes. Under load the times
  grow - process start-up was measured at five times its usual time on this PC (AGENTS.md) - and a 5 s
  verdict that grows a few times would block edits under 10-30 s.
- **The timeout read from `FETCHPROOF_GATE_TIMEOUT` at install time.** That variable is the committer's
  environment at commit time, not machine state; read once by the installer, one shell's value would be
  frozen into the settings file.
- **A configuration key for the edit hook's timeout.** A new key under the freeze, and no verdict measured
  comes near the bound. Recorded as a trigger.
- **Exit 2 from the hook on its own internal errors.** A deny by another road on every machine (ADR-0222),
  and it cannot reach the failures that matter here: a hook that never starts exits nothing of its own.
- **A doctor `fail` for a registration the posture does not match.** The gate still runs and judges every
  edit; what differs is what a failed run does. An unregistered gate is a warning, and this is less.
- **Doctor asks Claude Code its version.** A new probe of another program, under the freeze; the version is
  stated instead, where the operator reads it.
- **Wait for a live run on an older Claude Code.** The field is documented for the version that has it; what
  an older one does is said to be unverified, and the day-one step is in the nested project.

## Consequences

- On a fail-closed machine a hook that cannot start, crashes, exits other than 0 or 2, prints output Claude
  Code cannot validate, or runs past 120 s blocks the edit, by the hooks reference - not by a live run. Its
  error says `failed; blocking because onFailure is "block"`, or `timed out` in place of `failed`
  (L1284-1297). A broken deployed kit therefore blocks every Edit and Write in every repository on such a
  machine until `install.mjs` repairs it, `editGate.mode` is set to `off` and the gate re-installed, or
  `install-hooks.mjs --uninstall` removes it. That is the cost D3 accepted, and the commit gate's
  fail-closed posture has the same one.
- ADR-0222's pre-mortem - a Claude Code build that refused `additionalContext` beside a decision would lose
  the ask and allow the edit - holds on a default machine only: output that fails validation is a failure,
  so on a fail-closed machine such a build blocks instead.
- ADR-0214's decision 4, read again as its trigger asks: it stands. The hook still answers what it can see by
  the posture; the field covers what it cannot.
- A verdict slower than 120 s blocks that project's edits on a fail-closed machine. Doctor's `gate-watchdog`
  warns at 60 s while `FETCHPROOF_GATE_TIMEOUT` is unset; an operator who raised that variable for the commit
  gate is warned later than the edit hook's bound, and the warning speaks of the commit hook only.
- The registration follows the posture at install time: `install-hooks.mjs --fail-closed --git-only`, or a
  config edited by hand, leaves the old one, and doctor names it. A timeout edited by hand is named too, and
  the next install writes 120 s again.
- On Windows without Git Bash a failing hook already blocked a fail-open machine's edit (E-01); unchanged
  here, and the README says so.
- On a Claude Code older than v2.1.295 the field's effect is unverified: it may be ignored, which leaves the
  old behaviour, or refused. The README and doctor say so.
- Tests: four, each red on 1fe414a - in the doctor group, the installer writes the two fields where
  `failOpen` is false (and `hard-block`) and not under `off` or fail-open; a re-install after the posture
  changed rewrites the entry and a dry run previews the posture it is given; doctor shows the fields and warns
  on each mismatch; in the cli group, `install-hooks --fail-closed` and `--fail-open` write and preview the
  registration through the real binary.

## Trigger to revisit

- A live run on a Claude Code older than v2.1.295 (the nested project's U-5): if it refuses the settings file
  or the hook, a fail-closed machine needs v2.1.295 or later, and the README says so as a requirement.
- An honest verdict that takes more than 60 s, or a fail-closed machine whose edits are blocked by the
  timeout: a longer bound, or a configuration key for it, through its own ADR.
- A fail-open machine on Windows without Git Bash whose edits a failing hook blocked, or the owner choosing to
  write `"continue"` there.
- The hooks reference changes the field - its name, values, default, the hook types or the version - when the
  page is collected again.
- The owner changes D3 (option b).

## Amendment, 2026-11-10 - an update keeps the registration it finds, and doctor and the docs say so

The phase-2 review of the gates and hooks (2026-11-10, F5) found that the Consequences' "the
registration follows the posture at install time" holds for `install-hooks.mjs`, which writes it, and
not for `install.mjs`, which deploys an update of the kit and leaves the runtime's settings as they
are. A fail-closed machine that registered the edit hook before this ADR keeps `{ type, command }`
after it updates, so a hook that fails or stalls still lets the edit through there; the CHANGELOG
said "There the hook is now registered", and doctor's warning gave it two causes that had not
happened, "the posture changed after the install, or the registration was edited".

Doctor's `gate-edit` warning now gives, for a registration with neither field - the shape every kit
before this ADR wrote - that cause first: it was registered before the kit wrote `onFailure` for a
fail-closed machine, and updating the kit with `install.mjs` leaves the registration as it was; the
other two follow, and the fix is unchanged, `install-hooks.mjs --edit-only`. A field written by hand
(`"continue"`) is not given that cause. The CHANGELOG entry and the README's `failOpen` row say to run
`install-hooks.mjs --edit-only` once after updating the kit on a fail-closed machine.

Rejected alternatives:

- **`install.mjs` re-registers the edit hook.** The deploy would write the runtime's settings file,
  which only `install-hooks` writes - where the operator chooses whether the edit gate is registered,
  and how (`--git-only`, `--edit-only`, `--mode`) - and on a machine without the edit gate it would
  register one.
- **`install.mjs` checks the registration and prints the fix.** A new check in the deploy, under the
  freeze, where doctor holds it already and a collector's next steps name `install-hooks.mjs` first.
- **A doctor fail.** Decision 4's reason: the gate still runs and judges every edit.

Tests: one, in the doctor group, red on 3211302 (the older registration on a fail-closed machine,
and a hand-written `"continue"` not given the older kit's cause).
