# ADR-0221 — The producer's machine policy decides its package, and the validator says so

- **Date:** 2026-11-08
- **Status:** accepted; amended by ADR-0301 (two more warnings are printed as notes)
- **Area:** `fetchproof/lib/artifact-state.mjs` (`derive`: the producer's context, read without a
  write), `fetchproof/lib/preflight.mjs` (`verdictContext` reads the machine config once and takes
  `refreshLastGood`; `EVIDENCE_POLICY_CHECKS` exported), `fetchproof/lib/machine.mjs`
  (`readMachineConfig` and `loadConfig` take `refreshLastGood`), `fetchproof/lib/artifact-validator.mjs`
  (the `BELOW-PORTABLE-BASELINE` note), `fetchproof/lib/artifact.mjs` (README-FIRST's sentence),
  `fetchproof/bin/artifact.mjs` (`validate`'s text)
- **Prompted by:** the independent audit of 2026-11-04 (Claude), FP-002 (A-2), FP-085 (H-3) and
  FP-084 (the A13 note, H 6c); the owner's decision of 2026-11-08 on whether a producer's machine
  policy may decide its package's verdict (`fetchproof-audit-rest-owner-decisions.md`, D11 a)
- **Amends:** ADR-0032 (its "empty object" sentence, by a dated amendment there). **Extends:**
  ADR-0160 (the portable baseline; a package that withholds approval is never upgraded).
- **Freeze (ADR-0117):** the note is a new output: a warning code in the validator's result and a
  line in `validate`'s text. The freeze is lifted for this one item by the owner's instruction of
  2026-11-06 to apply the audits' fixes and improvements (the brief
  `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of
  2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D11 a: "fix the words, add a note"; D4:
  keep the freeze, record the lift per item). The snapshot write is a bug fix and the self-attested
  sentence is wording; neither needs the lift. No new flag, configuration key, check or format.
  Unrelated work stays frozen.

## Context

`deriveState(root, { env: {} })` was said to keep the packaging shell out of a package's verdict:
the comment in `artifact-state.mjs`, the map's invariant row, and ADR-0032 ("with `env` defaulting
to an empty object so a `GATE_OFF` in the packaging shell cannot become a property of a package
that will outlive that shell"). But `env` only chooses the config file. With `{}`, `configPath`
falls back to the OS home, so the producer's own `evidencePolicy` decides the package. Reproduced on
`adc6421`: the test fixture's reviewed corpus, packaged under a home whose config is
`{"evidencePolicy":"strict"}`, is `PREFLIGHT_BLOCKED`, gate `FAIL`, blocked by `single-source` (the
corroboration warning strict promotes), where under the default config it is `APPROVED_BRIEF`. Both
packages validate PASS, the strict one without a word: the validator re-derives only a claimed
approval (ADR-0160), so a consumer could not tell that the producer's policy had decided. And
`GATE_OFF` is no shell variable at all: it is `research/GATE_OFF`, read from the project, a warning
only, and never packaged.

ADR-0160 had kept "machine-specific preflight behavior" at the producer on purpose. So the code and
ADR-0032 disagreed either way, and which one changes was the owner's call. Asked (D11), the owner
answered that the dependence is intended: fix the words, add a note.

Two smaller defects rode along. Reading the config to derive the verdict also refreshed
`<config>.last-good` (#370), so a read wrote into the producer's home: on a CI runner, or a home
that is read-only, too (inside a try, so nothing failed, and nothing said so at the call site).
And nothing a consumer reads said that the manifest is self-attested: an `EVIDENCE.md` rewritten
with a manifest rewritten to match validates PASS with `buildAuthorized: true`, and the only
statements of the limit (`README.md`, `fetchproof/README.md`) are about the ledger, on the
collector's side.

## Decision

1. **The producer's machine policy decides its package, and the words say so.** `deriveState` keeps
   the producer's context. `env` stays empty, which keeps the packaging shell's overrides out, and
   only those: a `FETCHPROOF_CONFIG` or `FETCHPROOF_HOME` exported there cannot pick another config,
   and git reads the repository's `core.hooksPath` with none of the shell's `GIT_*` variables. The
   machine config in the OS home is read: its `evidencePolicy` decides the gate verdict (strict
   fails the transport-provenance, capture-completeness and corroboration warnings the baseline
   reports), and its `maxAgeDays` decides which stale-evidence warnings appear, a warning under
   either policy. The comment, the map's invariant row and ADR-0032, by a dated amendment, say this.
2. **Reading the verdict writes nothing.** `readMachineConfig` and `loadConfig` take
   `{ refreshLastGood }`, true by default; `verdictContext` takes the same and reads the config once
   for the policy and the horizon, where it read it twice; `deriveState` asks for false. Every other
   reader still refreshes the snapshot as #370 left it: doctor, the commit and edit gates, the
   preflight CLI, collection, and `saveConfig`, which writes it outright. Nothing relied on the
   package verdict's write: the hook and doctor read the snapshot only when the config does not
   parse, and the readers that run on a machine refresh it.
3. **The validator notes a package that claims less than the portable baseline gives.** A package
   that is valid, claims evidence and records a gate verdict other than PASS is re-derived on the
   portable baseline, as a claimed approval is, and when the baseline's gate passes the validator
   adds the warning `BELOW-PORTABLE-BASELINE`. The verdict stands; nothing is upgraded (ADR-0160).
   When every blocking finding the manifest records is one of the baseline's evidence-policy
   warnings, the note says the producer's machine policy decided the package and names those
   findings and `evidencePolicy strict`; otherwise it names the gate verdict the package records
   and the three causes (a stricter policy, a gate that did not run, another kit version's checks).
   It says what the baseline derives, and whether that would authorize building. Only the kit's own
   finding names are quoted: a manifest's blocking codes are package text, matched and never echoed.
   Only the gate is compared, because the policy decides the gate and the review conditions are the
   same on every machine. `validate` prints this one warning in its text, as `note: ...`; the other
   warnings stay in `--json`, as before.
4. **The consumer is told that the manifest is self-attested.** Every README-FIRST, in each of its
   three states, and `validate`'s text for a PASS carry one sentence: the digests show that nothing
   in the package changed after it was written, not who wrote it or from what; check it against the
   source commit it names.

## Rejected alternatives

- **The producer derives with the portable context too** (D11 b; the audit's recommended fix, and
  the phase-1 plan's change before the owner decided). Rejected by the owner's decision, for its
  reasons: the dependence only ever withholds approval, because a package declaring authorization
  false is never upgraded (ADR-0160) and a claimed approval is re-derived on the portable baseline
  by every validator; and a strict machine's choice to withhold approval is legitimate. Under b a
  strict machine's packages would authorize whatever the baseline authorizes, so strict would narrow
  only local preflight, and ADR-0160's producer would change. The defect was that nobody could tell,
  and the note fixes that.
- **Stop every config read from refreshing the snapshot**, moving the refresh into `saveConfig` and
  doctor, as the audit offered. The refresh on read is #370's design, pinned by the machine tests
  ("a read snapshots it"), and it is what holds a config edited by hand when that config later
  breaks; the hook and doctor rely on the snapshot then. Only the read that judges a package is
  asked not to write.
- **Make every verdict read write-free**, `verdictContext` defaulting to false. The commit gate, the
  edit gate, doctor and the preflight CLI are where a machine's config is read most often, and that
  would change #370 for all of them. The option is there for a caller that only judges, and the
  package verdict is the one this decision needed.
- **Record the producer's policy in the manifest** (a `gate.evidencePolicy` field), so the validator
  could name it from the package. A format change under the freeze, and as self-attested as the rest
  of the manifest; re-deriving on the baseline names the same thing from the corpus. ADR-0160 already
  makes "a future format with an explicit policy" its own decision.
- **Note every package that claims less, review fields included.** The review conditions do not
  depend on the machine: a difference there is not the policy's, and the note would misname it.
- **Print every warning in `validate`'s text.** The portable-baseline and preflight warnings say how
  a claimed approval was re-derived, and printing them changes every approved package's output. The
  note is the one thing a reader of the text could not otherwise see.
- **Refuse a package whose producer was stricter** (an error, or FAIL). It is consistent and its
  verdict legitimate; refusing it would punish the choice the owner called legitimate.

## Consequences

- A strict machine's package that the baseline would approve validates PASS, not authorized, with
  `BELOW-PORTABLE-BASELINE`: a new warning on strict-policy packages, the cost the owner's question
  named. A pluralist producer's packages are unchanged, and so is every package whose gate passed.
- Validating such a package runs the portable derivation once more (the project written out, the
  gate run); every other package is validated as before.
- README-FIRST's bytes change in every package, by one paragraph. No test pins a package's digest:
  determinism is tested by building twice.
- `validate`'s text gains the self-attested paragraph for a PASS and, when there is one, the note
  line. `--quiet` is still one line, and `--json`'s shape is unchanged: the note is one more item in
  `warnings`.
- ADR-0032 is amended in place, by a dated section; ADR-0160 is unchanged, and extended.

## Trigger to revisit

- A consumer needs the producer's policy itself rather than the baseline's inference from the corpus:
  a manifest field, under a format decision of its own.
- A second machine-config key comes to decide the gate verdict (today only `evidencePolicy` does):
  the note's naming must cover it, or it will misname the cause.
- An adopter needs third-party trust in a package (the owner's decision of 2026-11-08, D12 a: stay
  self-attested until then): the self-attested sentence is where a signature or an attestation
  would change what is said.

## Amendment, 2026-11-10 - a package is written out once, and the consequence says which packages are re-derived

Prompted by the phase-2 review of the remote route, 2026-11-10, F6. The validator wrote a package's
project out for the chain check, and again into a second folder for the re-derivation behind it - for
every valid package that claims evidence and records a gate other than PASS (decision 3), which every
freshly collected corpus is, its unknowns open, and for every claimed approval (ADR-0160). And the
consequence above, "every other package is validated as before", read as though only a strict
machine's package paid for the re-derivation. Measured on 39ca53f, the collected fixture with an open
unknown (PREFLIGHT_BLOCKED): 30 files written for its 15, 726 to 745 ms a validation, warm.

The project is written out once, when the first check that reads it asks, and the chain check and the
re-derivation read that copy; neither writes into it. The same package now writes 15 files and
validates in 540 to 638 ms on the same loaded machine; the re-derivation alone, over the same project,
takes 221 to 387 ms of that, and it still runs for every such package. So the consequence reads, from
today: validating a valid package that claims evidence and records a gate other than PASS - every
freshly collected corpus, not only a strict machine's package - re-derives it on the portable baseline,
the gate run once more over the copy the chain check wrote out; a claimed approval is re-derived as
before; a package that claims no evidence, a collection that stopped, is not written out at all.

Rejected:

- **Skipping the re-derivation when the blocking codes the package records include a check the policy
  cannot move.** It would trust the manifest's own codes, which are package text, to decide whether the
  package is read; and the note it would drop also names a gate that did not run and another kit
  version's checks (decision 3).
- **Correcting the words alone.** The second copy was cost with no use: nothing the chain check does
  changes the files the re-derivation reads.

The rest of this record stands.
