# ADR-0313 — Work taken up again looks whether its pages changed

- **Date:** 2026-12-29
- **Status:** accepted
- **Area:** `AGENTS.md` and `fetchproof/template/AGENTS.md` ("Resuming after an interruption"), the skills `resume-from-disk` and
  `freshness-recheck`, `fetchproof/lib/collect.mjs` (`sinceThen`, `capturesOf`)
- **Extends:** ADR-0013 (resuming is documentation, not a check), which stands. ADR-0026's rule for a refreshed row is unchanged
- **Freeze (ADR-0117):** not lifted. No command, flag, setting, format or check is new
- **Prompted by:** the second pilot of the comparison that ADR-0145 asks for, 2026-12-29, and the owner's yes of that day

## Context

One session collected 25 pages of a website and was cut off. Four of those pages then changed, on the same day. A second session was
told that an earlier one had been cut off and that its answers had to hold on the day it handed them over. It read the captures from
disk, fetched the pages that had **not** been collected, and never opened one of the 25 again. Four of its twenty answers no longer
held, and its commit said "checked against the site's pages (verified, read today)".

It did what it was told. "Resuming after an interruption" said that the corpus is already collected and that a capture up to
`refreshDays` old, 30 as a rule, is used again. That is a rule about what a run pays for. Nothing said that it is no promise about
what a page says now. `--refresh-days 0` passes over a capture made the same day; `--force` does not, and the page on resuming named
neither. A run said "fresh capture from 2026-12-29" of a page that it had not asked for.

And whoever did run `--force` got `refreshed: --force` for a page that had changed. On a later day a page that had not changed gets a
capture and a row of its own, and the same line.

This was one trial. It shows what the text allows, not how often it happens.

## Decision

1. **Before handing over what rests on pages that an earlier session collected, look whether they changed**, with `research.mjs --force`.
   The three places that say how to resume say so, and `freshness-recheck` is offered for it.
2. **Where nobody looked, say the day on which each page was read.** A builder does not collect, and on Firecrawl a page costs a credit
   that the operator may not have agreed to. The answer is then as good as its date, and must carry it.
3. **A refresh says what it found**: that the page has changed since `E-01`, and to read `E-02` and move what cites `E-01`; or that it reads
   as it did. The texts are compared as quotes are (`sameText`), so the capture's date does not count.
4. **A page answered from disk is called "not fetched"**, with the day of its capture.

## Rejected alternatives

- **The gate fails, or warns, when an earlier session's pages were not looked at.** The gate does not know sessions, and a check of dates
  would say nothing of a change on the same day. ADR-0013 stands: this cannot be judged from the files.
- **A shorter `refreshDays`.** It counts in days, so it misses the same day too, and it would spend credits on every run.
- **`--refresh-days 0` reads a page of the same day again.** A run started twice in an hour would pay twice; that is what it is meant to prevent.
- **A command that only compares.** A new command, and it would fetch the same pages at the same price as `--force`, without a record.

## Consequences

Work that is taken up again costs one more fetch for each page that the plan names. With the keyless transport that is free.

A program that read the words `fresh capture from` or `refreshed: --force` out of a run's lines finds others. None of the kit's does.

Pinned in `collect.test.mjs` and `support-policy.test.mjs`.

## Trigger to revisit

The run that compares the kit before and after this change on the same task. If its sessions still hand over what no longer holds, the
sentence does not do its work.
