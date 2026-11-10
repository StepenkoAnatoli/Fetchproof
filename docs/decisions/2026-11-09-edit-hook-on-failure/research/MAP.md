# MAP - topic decomposition

## Topic

Claude Code hooks: what onFailure does for a PreToolUse command hook that fails or times out, the timeout field, and the minimum Claude Code version

## Subtopics

Drafted by `node "$HOME/.agents/fetchproof/bin/decompose.mjs"`, seeded with the
universal checklist and statuses BLANK. Phase 0 gathers material; it does not judge.

Mark every row COVERED (cite the U-## rows that cover it), DISMISSED (reason required -
dismissing is fine, omitting is not), or GAP, and add topic-specific subtopics where the
checklist is not enough.

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | The owner page must be obtainable | DISMISSED | The hooks reference is a public page; http-keyless fetched it without a login |
| D-2 | Auth and credentials | Which credentials collection needs | DISMISSED | http-keyless needs no account or key; no Firecrawl, no search provider, no `--fallback` |
| D-3 | Rate limits and quotas | Bound the collection | DISMISSED | One planned page, `maxScrapes` 1, no searches, one fetch; the decision adds no collection cadence |
| D-4 | ToS, licensing, legality of the intended use | Collection and brief quotation | DISMISSED | The vendor's public documentation, fetched once for this decision and quoted once; the kit writes a field of the vendor's own settings format into the operator's own settings file. Keeping captured pages is researched in ../2026-10-02-licence-and-captured-pages/ |
| D-5 | Data schema and its stability | The registration is a hook entry of the runtime's settings schema | COVERED | U-1, U-3: the `onFailure` and `timeout` fields of a command hook entry. The field is not in the kit's 2026-09-20 capture of the same page (the root corpus's E-23), so the schema moved within seven weeks |
| D-6 | Freshness and staleness | The minimum version and the behaviour are as of one capture | COVERED | U-1, U-5: stated as of the 2026-11-09 capture; a later page can change either |
| D-7 | Cost at expected volume | Bound collection expense | DISMISSED | One free keyless fetch; no metered API was called |
| D-8 | Runtime and platform limits | What Claude Code does with the field, per version and per platform | COVERED | U-2, U-4, U-5: unset and `"block"` on `PreToolUse`, Windows without Git Bash, async hooks, and older versions (U-5, a known unknown) |
| D-9 | Output obtainability | The registration and the statements doctor and the README make need these facts | COVERED | U-1, U-2, U-3, U-4: the page states each of them; U-5 is the one it does not, and is a known unknown |
| T-1 | What a failing or stalled `PreToolUse` command hook does to the tool call | The reason for the field on a fail-closed machine | COVERED | U-2 |
| T-2 | The `timeout` field: unit, default, enforcement | The value the installer writes | COVERED | U-3 |
| T-3 | Where the field does nothing, and where unset already blocks | What doctor may say for each posture | COVERED | U-4 |
| T-4 | Claude Code older than the minimum version | What doctor and the README say of an older version | COVERED | U-5 |

## Coverage notes (per dimension)

- **D-5:** the field is new: the root corpus's 2026-09-20 capture of this page (E-23) lists no `onFailure`, and its newest version mentioned is v2.1.274; this capture gives v2.1.295 as the minimum.
- **D-8:** by the page, an unset field is not the same as `"continue"` on Windows without Git Bash, where a failing shell-form `PreToolUse` command hook already blocks the call (U-4). The page says nothing of a version older than v2.1.295 (U-5).
- **D-9:** the capture is graded partial; the two blocks left out are the documentation-index banner and the docs assistant's disclaimer, about 33 words, neither about hooks.

## Candidate material

No phase-0 search was run. The one page that owns these facts is the vendor's hooks reference, named directly in `research/plan.json` and collected once by http-keyless. A scratch capture of the same URL made earlier the same day, outside this repository, had the same body hash; it supports nothing here.
