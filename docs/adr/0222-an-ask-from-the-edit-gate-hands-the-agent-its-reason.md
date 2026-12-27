# ADR-0222 — An ask from the edit gate hands the agent its reason as `additionalContext`; the default stays `ask`

- **Date:** 2026-11-09
- **Status:** accepted; amended by ADR-0298 (decisions 2 and 3: the gate says nothing of an edit it has no objection to, and
  answers an allow only where the machine's config asks for it)
- **Area:** `fetchproof/hooks/edit-gate.mjs` (`emit`); `AGENTS.md` (what the agent sees in each
  `editGate.mode`); the "edit-time gate" term in `CONTEXT.md`
- **Prompted by:** the independent audit of 2026-11-04 - FP-020 (F-1, Medium); section 11, P0-2, its
  `additionalContext` half (the `failOpen` half was FP-006, fixed before this); section 14, open
  questions 3 (is `additionalContext` accepted on PreToolUse output?) and 4 (what a headless run does
  with an ask)
- **Decided by the owner:** 2026-11-08, D3, option a, among the recommended answers the owner
  accepted (`fetchproof-audit-rest-owner-decisions.md`; the question and its options in
  `fetchproof-audit-rest-owner-questions.md`, "D3"): the edit gate keeps `ask`. A `hard-block`
  default is not taken here: it is the owner's to set.
- **Freeze (ADR-0117):** no new command, flag, configuration key, file format or check of the kit's.
  The hook's answer gains one field of the runtime's own protocol, on one of its three decisions. Read
  either way, lifted for this item by the owner's instruction of 2026-11-06 to do every fix the audits
  found (`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the decisions of
  2026-11-08 (D4: keep the freeze, record each lift).

## Context

With `editGate.mode: ask`, the default (`lib/machine.mjs`, the README's `editGate.mode` row), the edit
gate answers a failing verdict with `permissionDecision: "ask"` and puts its reason in
`permissionDecisionReason`: "the build is not ready", the project that judged the edit when it is not
the cwd, up to five findings, and the fix. A fail-closed machine's answer to a call the hook cannot
judge (FP-006, ADR-0214) is an ask of the same shape.

The kit's capture of the Claude Code hooks reference
(`research/raw/2026-09-20-hooks-reference-claude-code-docs-claude-20106b0f.md`, the root corpus's
E-23) says who reads that field: for an allow or an ask the user and not Claude, for a deny Claude
(:1596; the earlier capture behind E-05 says the same at its :72). So in the default mode the agent
learned the operator's yes or no and nothing else - not which check failed, not the fix - and the one
place the kit speaks to the agent at the moment of the mistake was silent unless the machine was set to
`hard-block`. AGENTS.md said only that the hook "interrupts the agent's edits", and the audit read the
design goal there - an agent that reads the failing checks and corrects itself - as met only under
`hard-block`. E-23's Finding records the exit-2 rule and not this one, which the audit names as the
root cause.

The same capture lists `additionalContext` among PreToolUse's decision fields: a string added to
Claude's context beside the tool result, ignored only when the decision is `defer` (:1598; E-05's
capture, :74). Claude Code wraps it in a system reminder where the hook fired, read on the next model
request and not shown as a chat message (:885); for PreToolUse that is next to the tool result (:900).
Each string is capped at 10,000 characters, past which Claude is handed a file path and a preview of
the first 2,000 (:826, :904). The page's own example pairs a decision with the field in one object
(:1602-1613), and it advises writing the text as statements of fact rather than as instructions, which
can set off Claude's prompt-injection defences (:910). A hook's ask still forces a prompt in auto mode
(:1600).

All of this is the document's word, read from a capture dated 2026-09-20, not a live run. The audit's
open question 3 - is the field accepted on PreToolUse output in current Claude Code - is still open.
So is what the reminder sits beside: the edit's result once the operator approves, a refusal once the
operator declines; where no prompt can be shown, such as a background subagent in a headless run, the
page says a permission request no hook decides is denied (:1652), and it does not say whether the
reminder arrives beside that refusal (open question 4).

## Decision

1. **Every ask the edit gate gives also carries `additionalContext`,** inside `hookSpecificOutput`
   beside the decision: one sentence of fact - the Fetchproof edit gate asked the operator to approve
   this call rather than allowing it, and showed the operator this reason - then that reason, word for
   word. `emit` adds it, so it covers the failing verdict's ask and every `failClosed` one: a payload
   the hook cannot read, an error inside the verdict, a project whose markers it cannot look at.
   `permissionDecisionReason` is unchanged, and the operator's prompt reads as before.
2. **An allow and a deny carry none.** A deny's reason reaches the agent already (:1596). An allow
   asks nothing of the agent, and the hook answers every matched edit in every repository on the
   machine: a reminder on each would be noise in every session.
3. **The default stays `ask`** (D3 a). `hard-block` keeps denying with the reason, and `off` keeps
   allowing every edit.
4. **AGENTS.md says what the agent sees in each mode,** and that the `ask` half rests on the captured
   reference, not a tested run.

## Rejected alternatives

- **Exit 2, with the reason on stderr** (the audit's second channel). By the same capture a hook that
  exits 2 routes as a deny, and Claude reads its stderr as the denial reason (:1600): every ask would
  become a deny - the `hard-block` default by another road - and the operator could no longer approve
  an edit from the prompt. The hook never exits 2, by design (its header comment, and U-3 in the root
  contract): it exits 0 and emits the `hookSpecificOutput` wrapper, which is what lets it ask at all,
  and is the side of the runtime's schema-validation fix (v2.1.214) the contract records.
- **A `hard-block` default** (the audit's first remedy). It changes a shipped default
  (`lib/machine.mjs`, the README's `editGate.mode` row), and that is the owner's call: D3 a keeps
  `ask`. It would make a deny on legitimate phase-2 work a hard stop and take away the operator's
  approval through the prompt (a recorded research/GATE_OFF would remain); ADR-0020 set it aside as a
  fallback because it denies instead of asking; and the root contract's U-3 keeps it behind the
  configuration until it is verified live. Not taken here; the owner may still set it.
- **`additionalContext` on every answer,** allows included. Noise on every edit in every repository,
  as decision 2 says - the fail-open notes too ("the edit gate could not read this payload and did not
  judge it"), whose call the commit gate still judges at commit time.
- **The field on a deny as well.** The agent reads a deny's reason already; it would arrive twice.
- **A text of its own for the agent.** Two texts for one verdict drift apart, and the agent should act
  on the words the operator approved or declined. The one sentence before them says only who was
  asked: a fact, as the page advises.
- **`systemMessage`.** A field every hook may return, a warning shown to the user (:843): it does not
  reach the agent.
- **Waiting for a live run before shipping.** The field is documented for PreToolUse in both captures,
  a week apart, and the change leaves the decision and the operator's prompt as they were; what is
  unverified is whether the agent gets the text, and a live run decides that (the triggers below).

## Consequences

- In the default mode the agent can read, by the reference, which checks fail and the fix after an
  ask; under `hard-block` it reads the same in the deny, as before.
- The reminder sits beside the tool's result, so after an approved ask the agent learns why the
  operator was asked once the edit is made, and after a declined one why it was refused.
- An ask's output carries its reason twice: 1,215 characters of `additionalContext` for a probed
  project with five blocking findings. The five-finding bound is expected to keep it well under the
  10,000-character cap; a longer one reaches the agent as a file and a preview (:904).
- The failure direction, the pre-mortem: by the same page, exit 0 with an object that fails the
  runtime's schema is a non-blocking error, and the action proceeds (:723). A Claude Code build that
  refused `additionalContext` beside a decision would lose the ask and allow the edit. Both captures
  list the field for PreToolUse and the page's example pairs it with a decision, so it is expected to
  validate; no live build has been tried.
- Tests: two, each red on e791f62 - in the hook group, an ask in a monorepo carries the reason, the
  project that judged it included, and an allow and a deny carry none; in the gate group, the verdict's
  ask and two fail-closed asks carry it, and `hard-block` and `off` do not.

## Trigger to revisit

- A live Claude Code run (open question 3): if an ask's `additionalContext` does not reach the model,
  or reaches it only when the operator approves, this ADR's premise is gone, and the next step is the
  owner's - `hard-block`, or another channel the runtime documents.
- An ask that does not reach the operator on some Claude Code build - an edit allowed where the gate
  asked (the pre-mortem above): drop the field, or name the oldest Claude Code version that takes it.
- What a headless run does with an ask, established (open question 4).
- The owner sets `hard-block` as the default: decision 3 is superseded, and the reason then travels in
  the deny.
