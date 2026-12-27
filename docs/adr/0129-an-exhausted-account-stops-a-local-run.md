# ADR-0129: An exhausted account stops a local run; the fallback is opt-in

Date: 2026-10-02
Status: accepted. Supersedes the default of ADR-0086; its detection, switch and reporting stand.
Amended 2026-12-23, 2026-12-24 and 2026-12-26, below (what a second run pays for again; the run that does what is
left; what is left; a question refused for its text; the provider that was asked says that it ran dry), by ADR-0295 (who searches after the switch) and by ADR-0299
(the printed plan marks a page a search found).

## Context

ADR-0086 made a run switch to a free transport the moment Firecrawl reported its credits
exhausted, so a run that hit the wall still ended with pages to read. That was the right
answer for the question it was asked - an unattended run should finish - and it was made
the default for every run.

The operator's rule is different for a run with somebody behind it: when the credits run
out, the person decides whether to top up or to go on with the free transports. A keyless
capture is thinner on a JavaScript-rendered page, a browser capture is slower, and both are
graded accordingly by the gate; whether that trade is acceptable for this project is a
judgement, and the kit was making it on the operator's behalf. The signal that the choice
had been made was one log line in a run the operator may not have been watching.

## Decision

- **Without `--fallback`, a run that detects exhaustion stops.** The refused request stays
  a `fail` entry in the ledger as before, and is not charged or counted as a failed page.
  Every later search is not run and every later page is not attempted: they are reported
  as `uncollected`, with the reason, and never as failures. The result carries `stopped`
  (`reason`, `provider`, `during`, `uncollected`, `skippedSearches`), the failure log one
  `credits-exhausted` row with `action: "stopped"`, and the summary one `stopped` line.
- **The CLI then prints the decision and exits 2:** top up and run the same command, where
  the cache means only what is left is paid for; or run it with `--fallback`, where what is
  left is fetched through the browser or keyless transport, free, with the ledger naming
  the transport of each capture. Exit 2 says "not finished" to an agent that reads only
  the code.
- **`--fallback` opts into the ADR-0086 behaviour unchanged.** The unattended collectors
  (`collect.yml`, `live-collection.yml`) pass it, since nobody is there to decide.
  `--no-fallback` is still accepted and means the default, so a script that spells it does
  not break.
- **Detection no longer depends on a fallback being configured.** ADR-0086 only recognised
  exhaustion when it had somewhere to switch to; without one, every remaining page was
  tried and refused in turn. Now the first refusal is recognised either way.

This lifts the freeze (ADR-0117) for one flag, `--fallback`, because the choice it names
could not be expressed any other way: the former default had no spelling for "stop".

## Rejected

- **Keep the automatic switch as the default and document `--no-fallback`.** A default
  that spends a judgement the operator wanted to make is not fixed by a flag the operator
  has to remember on every run.
- **A machine config key choosing the behaviour.** A second place to look for why a run
  stopped or switched, and the one case that needs the switch - the hosted collector -
  already passes flags explicitly.
- **Stop the hosted collector too.** A dispatched run has no one to ask; stopping it
  turns a paid run into an artifact with nothing to read, which ADR-0033 refuses.
- **Keep trying each remaining page on the exhausted account.** Every attempt is a refused
  call that teaches nothing; the ledger keeps the one refusal that mattered.

## Amendment, 2026-12-23 - what a second run pays for again

The decision's second point says of topping up and running the same command that "the cache means
only what is left is paid for". That holds for a page whose capture is no older than the plan's
`refreshDays`. A search is asked, and paid for, again until every unknown its `why` names is
`CLOSED` (ADR-0127), and it may find pages the first run did not. Under `--force`, which ignores
the cache, nothing is reused: the same command starts over. Of `--fallback` the point says that
what is left is fetched free: that covers the pages, and the searches go to a free route since
ADR-0295. What `research.mjs` prints, and the pages that repeated these words, say so now (the
phase-2 review of the docs, round 2, 2026-12-23, findings 2, 3 and 5). The decision stands.

## Amendment, 2026-12-23 - the run that does what is left is printed

"Run the same command" does what is left and nothing else only where that command repeats nothing. It
also asks each search again whose unknown is not `CLOSED`, takes the new results of an earlier search
before the pages left of a later one, tries a failed page before a page left, and under `--force` starts
over. So a run that leaves something, stopped or at its budget, ends with the run that does the rest and
pays for nothing twice [false for two kinds of search: amended 2026-12-24, below] (`restOfRun` and
`restLines` in `lib/research-run.mjs`):

- the same command, where it repeats nothing;
- the same command without `--force`, where a forced run left only pages a plain run fetches and that one
  repeats nothing;
- else the same command with `--plan` and a plan the summary prints: this run's settings, the pages left
  as its `urls`, each with its type and the unknown it is for [and `"from": "search"` where a search found it:
  ADR-0299, 2026-12-24], and as its `queries` the searches a stopped run got no answer to.

A stopped run still leaves the choice to the operator - top up, or add `--fallback` - and either is taken
with that run. Which pages a run takes is as it was, and a price is named only where Firecrawl is asked
to search.

One sentence had served every run: "run again to fetch them", and for a forced one "raise the budget to
fetch them". Three searches at `quick` left five pages, of which a second run fetched one for ten credits;
and a forced run of 27 pages at `deep` was told to raise a budget no depth goes above (the phase-2 review
of the docs, round 3, 2026-12-23, findings 2, 3 and 7).

Rejected:

- **A deeper tier as the way on.** `--depth normal` fetched those five pages for 15 credits, with three
  searches and four other pages; the printed plan costs five.
- **The pages in words.** A page a search found is typed `S`; written into a plan by hand with no type it
  is `P`, and a plan without the project's `refreshDays` takes a stale page for a fresh one. [2026-12-24:
  preflight's line on a stale page asked for just that, and the page came back typed `P`. It prints the plan's
  entry whole now, with the type of the row (round 5 of that review, finding 2).]
- **Have the next run read what this one left.** A run would then fetch pages its plan does not name; the
  printed plan names them.

## Amendment, 2026-12-24 - a question with no answer is left, whatever kept it from one

The amendment above takes the searches left to be those "a stopped run got no answer to", and says that the
printed run pays for nothing twice. Two kinds of search made that false (the phase-2 review of the docs,
round 4, 2026-12-24, findings 2 and 5):

- A search that failed for another cause than the credits - a timeout, a server's error, a rate limit, a bot
  check - was not counted. A run that also left pages printed a plan without that search, to do what was left
  "and nothing else", and whoever followed the words never asked the question again.
- A question written for two unknowns is one search. A run stopped between its two entries held the answer
  and still counted the second as left, so the printed plan bought the answer again.

What is left is now read off the plan once its searches are done: each question the run may ask that has no
answer. A search `--only` leaves out, or one whose unknowns are all `CLOSED`, is passed over as before. A
question counts once, and is open while the unknown of any of its entries is. In a stopped run too, a second
entry of an answered question is ranked from that answer. Which pages a run fetches is as it was.

The summary no longer says "and nothing else", and no page says that the printed run pays for nothing twice:
it asks a failed search again, and the kit cannot tell whether the provider charged for the ask that failed.

In the GitHub collector the summary names no plan and no command: nobody can save the one or run the other on
its runner, and its package takes no page of another run. It prints each page and search left as a line for the
`queries` of a new dispatch. `research.mjs` knows the collector by `GITHUB_WORKFLOW_REF`, which GitHub sets in
every step (docs.github.com, the variables reference, read 2026-12-24).

A page that a search found and the printed plan fetches has no `discoveredBy` in its ledger entry: the run
that follows the plan ranked nothing for it. So the ledger does not say which provider found it (finding 4).

Rejected:

- **Counting a search as left where it fails.** Where a question failed the first time and its second entry was
  answered, the plan asked the answered question again.
- **Naming the provider in the printed plan's entry.** That is a new plan key, for a field no check reads.

## Amendment, 2026-12-24 - a question refused for its text is not left

The amendment above leaves a question with no answer "whatever kept it from one". One the kit refuses for its
text before anything is asked - it begins with `-` (ADR-0211), a Windows `.cmd` shim cannot take it, or it
holds the SerpAPI key - is refused again for as long as it is written so, and the run printed for it had it
refused each time (the phase-2 review of the docs, round 5, 2026-12-24, finding 1). Where every provider asked
refuses a question for its text, it is in no printed plan and under no command now: the summary names it apart,
with the reason, to be reworded in the plan or, in the GitHub collector's log, in the next run's queries.
Which texts are refused is as it was.

A question whose search failed is left as before, and what it failed for is printed ahead of the command: the
same command fails again while that holds. A SerpAPI answer with no results carries an `error`, which was read
as a failure, so the printed run bought it again; it is an answer (finding 3).

The amendment above says that the summary names no command in the GitHub collector. Two other lines of
`research.mjs` still did there, the one on a prior and the last. They name the collector's `prior` input and the
package's README-FIRST.md now (finding 7).

Rejected:

- **Refusing a plan that holds such a question.** Its other questions and its pages can be collected, and what
  a shim cannot take depends on the machine: one plan would run on Linux and be refused on Windows.
- **Rewriting the question.** Without its quotes or its dash it asks something else; that is for whoever wrote
  the plan.

## Amendment, 2026-12-26 - the provider that was asked says that it ran dry

Detection asked the transport that fetches alone. With the searches on another account, SerpAPI's or the Firecrawl CLI's beside a
free fetch route, an empty account stopped nothing: a run asked it every question and exited 0, and auto-collect failed every
request in the queue for good (the phase-2 review of the collection, 2026-12-26, F3).

One rule serves a local run, auto-collect and phase 0 now (`ranDry` in `lib/credits.mjs`, over each adapter's own
`creditsExhausted`):

- A provider that said it ran dry is not asked again in that run.
- Where another provider answers the question, as in a merge of two, the run goes on.
- Where none does, the run stops as decided above, under the name of the account that ran dry; auto-collect pauses, and Resume
  goes on with the same request. Phase 0 drafts its map from what it has, and names the failure.
- What Resume runs is what a stopped run prints in a terminal: the questions with no answer, and in place of each answered one the
  pages it found, marked as found. The loop reads both from the one line that the run added to the usage log; where there is no such
  line, or more than one, it runs the whole plan again. It had always run the whole plan, and so paid twice for each answer (the last
  review before the push, 2026-12-27, finding 3).
- Under `--fallback` the run goes on without those searches: the fallback stands in for the transport that fetches, not for
  another search provider. What a stopped run prints says which of the two it is, and names a free search provider.

SerpAPI answers 429 for an empty account and for its hourly limit alike, and tells them apart by a sentence
(serpapi.com/api-status-and-error-codes, read 2026-12-26).

Rejected: **asking `http-keyless` in the place of an empty search account.** Which provider searches is the operator's choice, as
the transport is.
