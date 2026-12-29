# ADR-0312 — A machine set to fail closed is marked by a file the commit hook looks for

- **Date:** 2026-12-29
- **Status:** accepted
- **Area:** `fetchproof/githooks/pre-commit` (`fail_closed`), `fetchproof/lib/machine.mjs` (`failClosedMark`, `markedFailClosed`,
  `markFailClosed`, `keepMark`), `bin/install-hooks.mjs`, `bin/install.mjs`, `lib/doctor.mjs` (`posture-mark`)
- **Replaces:** the hook's own reader of the config, the "one deliberate duplication" of ADR-0002 with what ADR-0020, ADR-0121 and
  ADR-0234 asked of it. What those say of `lib/machine.mjs`, the one reader left, stands. Of ADR-0242 the kit's folder stands
- **Freeze (ADR-0117):** lifted for one file and one doctor warning, by the owner's brief of 2026-12-28
- **Prompted by:** Fable's review, 2026-12-24 (simplification 1), and the independent audit, 2026-11-04 (FP-044)

## Context

The commit hook runs in every repository on the machine. When it cannot start the gate, it asks whether this machine is to allow the
commit or to block it. It cannot ask the kit, which is what is missing. So it read the machine config itself.

That had two costs. JSON is not made for sh: the reader had grown to about 250 lines, most of them for states where it and node read one
file apart, found one review after another. And the config's place comes from variables, so whoever commits chose the file. On a machine
its owner had set to fail closed, `FETCHPROOF_CONFIG=/nonexistent FETCHPROOF_HOME=/empty git commit` went through, unjudged.

## Decision

1. **The hook reads one thing: whether `fetchproof.fail-closed` is there.** Not what is in it. A link to nothing and a folder count.
2. **It stands beside the kit's folder**, in `~/.agents` as a rule, with the config and the install record. An install writes the kit's
   folder over and leaves what is beside it.
3. **The hook looks from its own path first**, the one git ran it by, and then beside the kit `FETCHPROOF_HOME` names. Either is enough.
   A variable can add a mark, and can take none away.
4. **What puts it there:** `install-hooks.mjs --fail-closed`; any run of `install-hooks.mjs` or `install.mjs` where the config says
   fail-closed, so an update from an older kit needs no step; and a read of such a config by any command, for one edited by hand, as
   that read keeps the last-good snapshot. Not a read of a config that `FETCHPROOF_CONFIG` names: that is one shell's.
5. **What takes it out: `install-hooks.mjs --fail-open`, and nothing else.** A config edited back to `true` leaves it, and doctor says so.
6. **doctor warns, `posture-mark`, where the two differ**, either way, with the command that ends it.

## Consequences

- The hook is 250 lines shorter, and the tests that held its reader to node's, state by state, are gone with it.
- A config that breaks no longer changes what the hook does. A marked machine stays closed. One that never was stays open, where the old
  hook closed it when no snapshot was there; doctor calls that config critical, and every command that runs still reads it as closed.
- Between a hand edit to `false` and the kit's next read, the hook does not know. Each commit the gate judges is such a read.
- `git commit --no-verify`, a repository's own `core.hooksPath`, and a `FETCHPROOF_HOME` that names another copy of the kit are still
  the committer's to use.
- A hook run from a checkout has no mark beside it, unless its owner put one there.

## Rejected alternatives

- **A line in the deployed hook** (`FAIL_CLOSED=1`). Each install writes the hooks over, and an edited hook is one doctor calls drift.
- **A word in the file, `open` or `closed`.** It adds a third state, a word that is neither, and that is what is removed here.
- **git's own config.** `git config` run by the hook reads the committer's variables too, and the repository's config.
- **Take the mark out when the config says fail-open.** A committer's `FETCHPROOF_HOME` beside a config of their own would do it.
- **Keep the old reader beside the mark, the stricter to decide.** All of its cost, for the time between a hand edit and the next read.

Pinned in `hook.test.mjs`, `machine.test.mjs`, `cli.test.mjs` and `doctor.test.mjs`.

## Trigger to revisit

A machine found open that its owner had set to closed, or a second setting that the hook has to know without the kit.
