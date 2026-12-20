<!-- Modified by Fetchproof: ADR-0146 Mandate-wait correction and 2026-10-08 corrections to merge intent, budgets, unanswered questions and owner stops. ADR-0186 (2026-10-20) renamed the kit here too, with the paths and variables that spelled its old name. ADR-0205 (2026-12-20): a clean pass of the owner's review loop is the completed-head approval. Received baseline: StepenkoAnatoli/SkillsMDs at 3f2d2fc. -->
## Auto-build mandate
- Default reply offered for bounded tasks: GO MERGE (merge intent; the run still waits for the owner's Mandate reply)
- Architectural tasks: wait
- Base branch: main; working branch pattern: auto/<slug>
- Merge method: repository default; delete branch after merge: yes; wait for base CI: yes
- Check timeout: 60 minutes
- Research page budget proposed in the Mandate: 50; paid collection waits for the owner's authorization
- Unanswered owner questions: wait
- Audit depth: scoped at Light, full at Full
- Design-change gaps from the audit: record as open items
- Break-test: standard; never probe against <your live services, or "none">
- Queue: docs/PLAN.md, next unchecked item; one per run
- Stop-list additions: none

### How to work and report
- Label observed / inferred / assumed. Build only on observed.
- "Verified" means you ran it and read the output; otherwise write Untested and say how to test it.
- If something went wrong, lead with it: what, impact, cause, fix, how verified.
- Batch questions at the next owner stop. The current Mandate and consequential stops each require the applicable reply, and the completed-head merge under GO MERGE a clean pass of the owner's review loop on that head (GO holds the merge; ADR-0205); no standing preference or timeout supplies either. Reuse consent already recorded for an unchanged action.
- Record the full completed-head SHA and the review loop's clean result in MANDATE.md and RUN.md. A changed head lapses approval.
- No reassurance, no praise, no padding. Result, evidence, open items, next step.
