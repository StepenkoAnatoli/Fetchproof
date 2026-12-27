# ADR-0148: The collector serves builder requests (auto-collect)

- **Date:** 2026-10-07
- **Status:** accepted; amended by ADR-0173 (decision 4, last sentence: with no topics folder approved, a topic request waits), ADR-0296 (decision 4: in a repository only the shell names, a topic request waits) and ADR-0300 (decision 4: a daily limit on paid searches); amended 2026-12-25 (decision 3: with the mode `off`, Check now pulls and lists) and 2026-12-26 (decision 3: what a delivery does, state by state; a request's own entries, and an id nobody has used), below
- **Area:** lifts the feature freeze (ADR-0117) for one item: **the collector serves builder
  requests**. That one item has three parts: the request file format
  `research/requests/<id>.json` and its result file `<id>.result.json`; the auto-collect
  mode of the desktop panel (`lib/auto-collect.mjs`, `lib/requests.mjs`); and its machine-local
  settings file `fetchproof.autocollect.json`, beside the machine config. No command, flag,
  transport, provider or check is added. ADR-0010 (only the collector fetches), ADR-0056 (the
  topic is the project's), ADR-0110 (no fetch into this machine's network) and ADR-0129 (on
  exhaustion the run stops and the operator decides) stay in force.
- **Amends:** ADR-0147, decision 3 ("the panel never collects"): the panel still runs no
  collection on a command from the page. It runs one only for a builder's validated request,
  on a collector, within the caps the operator set.

## Context

The owner (2026-10-07) wants the builder - any AI agent or a person - to decide what to
research and have it collected without his typing commands: "collector listens to whatever
the builder asked". He asked for the kit's rules to stay as they are. The kit already let
the builder decide what is collected (the `fact-request` skill writes the request) and kept
only the fetching on the collector (ADR-0010). What it lacked was the collector acting on a
request without the operator copying it into `plan.json` and running `research.mjs` by
hand. Other agent research systems split the work the same way: a planner that writes the
questions and an executor that gathers the pages, with every source tracked. What they have
and the kit lacked is a request queue, a loop that runs it, and a budget cap. The owner
chose: run automatically within a daily cap; requests by git first, then the MCP tool, then
perhaps GitHub Actions.

## Decision

1. **A request is a file the builder pushes.** `research/requests/<id>.json` (the id is
   lower-case letters, digits and dashes) holds `fact` and `blocks` (both required, at most
   300 characters each), `urls` (the owner pages, http(s)), `queries` (to search when no page
   is known), and optionally `prefer`, `unknown` (an existing `U-n` row [one that is not
   `CLOSED`: the phase-2 review of the docs, round 4, 2026-12-24, finding 11]), `maxPages` and
   `topic`. Any other field is refused. This is the `fact-request` skill's request, made
   machine-readable. The builder writes only under `research/requests/`; the rest of
   `research/` stays the collector's.
2. **A request is untrusted input.** It arrives over git, so it is validated before anything
   acts on it: the fixed fields, bounded sizes, and no URL with a user name or password, and
   none naming this machine or an internal address (ADR-0110) - the collector must not be
   aimed at its own panel or a cloud metadata endpoint. A request asking for more pages than
   the per-request cap is **refused, not trimmed**, so the builder learns the limit. A refusal
   is written to `<id>.result.json` with every reason and pushed back.
3. **The collector listens.** In mode `auto` the panel's loop, on its interval (or on "Check
   now" *(amended 2026-12-25: which in mode `off` pulls and lists, and stops there)*), runs `git pull --ff-only`. For each request without a result it validates the
   request, writes its contract row (a new OPEN `U-n`, or the row it names) and its
   `plan.json` entries, and writes a plan for that run alone (`<id>.plan.json`, `maxScrapes`
   = the request's pages). It then runs the same `research.mjs --plan <that file>` and then
   `preflight.mjs`, writes the result, stages `research/` and the ledger by name
   (`git add -f research/raw/.fetches.jsonl`), commits and pushes. Preflight's verdict is
   recorded in the result, not acted on: closing the unknown follows the builder's review of
   the evidence (`Reviewed by: agent`, ADR-0107).
4. **The rules it keeps.**
   - It refuses to run unless the machine may collect (`collectionPolicy`). A builder never
     collects, whatever its settings say.
   - It never passes `--fallback`. When the credits run out, `research.mjs` stops (exit 2,
     ADR-0129). Auto-collect commits what was collected, leaves the request open, and
     **pauses**. Nothing runs until the operator presses Resume.
   - It spends at most the per-request cap and the daily cap; a request over today's cap
     waits, it is not refused. *(Amended by ADR-0300, 2026-12-24: and at most the day's paid searches. A request over
     today's waits too; one over the whole limit is refused.)*
   - It does not run while `research/` has uncommitted changes, because its commit takes
     everything under `research/`, and that would sweep the operator's unfinished review
     into it.
   - A request with a `topic` gets a new project (`new-project.mjs`, then `decompose.mjs
     --max-scrapes 0`, which searches but scrapes nothing). It goes in a dated folder under
     the one the operator approved in the panel (a path inside the repository), never over
     an existing project (ADR-0056). With no folder approved, topic requests are refused.
     *(Amended by ADR-0173: with no folder approved, a topic request waits, with the reason,
     and runs once the operator sets one.)*
5. **The modes are `off` and `auto`.** The owner chose automatic; "approve each request" was
   offered and declined. `off` is the default, so installing the kit starts nothing.

## Rejected alternatives

- **The builder runs `research.mjs` itself.** That breaks ADR-0010: the ledger is the proof
  only because one kind of machine writes it.
- **The builder edits `plan.json` and `DISCOVERY.md` directly.** Two writers of the
  contract, and a merge conflict on every request. The request file is the builder's; the
  collector turns it into rows.
- **Trim an over-budget request to the cap.** The builder would get less than it asked for
  without being told; refusing names the limit.
- **Switch to the free transports when the credits run out.** ADR-0129 makes that the
  operator's decision; an unattended loop deciding it is exactly what that ADR rejected.
- **An approve-each-request mode.** Offered; the owner chose automatic within a daily cap.
- **A request-queue service or database.** Git already carries the corpus between the two
  machines, so the requests travel the same way, and the history records them.

## Deferred, with triggers

- **The MCP tool `request_facts`** (the owner's option b), which writes the same file for a
  builder speaking MCP. The trigger: (a) is in use. The tool must write the file and fetch
  nothing.
- **Running requests on GitHub Actions** (option c), so the collector need not be switched
  on. The trigger: the owner asks for it. The hosted collector, `collect.yml`, already exists (ADR-0042), so
  this would be a workflow that reads `research/requests/`.

## Expires when

The owner decides on 1.0, or option b or c is built - each gets its own ADR.

## Amendment, 2026-12-25 - with the mode off, Check now pulls and lists

Decision 3 gives the loop to the mode `auto`. "Check now" ran it in `off` too: it collected every waiting request, committed
and pushed, for an operator who had switched collecting off. `panel.mjs --help` said that the panel never collects. And
the mode is the machine's: once saved, it collects for whatever project a later panel shows, and nothing said so (Fable's
review, 2026-12-24, F-35).

In `off` the button now pulls, lists the requests, and collects, writes, commits and pushes nothing. In `auto` it collects, as
before. The help, the page and the README say which, and that collecting may spend credits. A panel that starts while
`auto` is saved says so, for the project it shows, with the interval.

A bug fix under ADR-0117: decisions 3 and 5 already say it.

Rejected:

- **Ask before a check in `off`.** The operator has answered: the mode is off.
- **Call the button "Collect now".** In `off` it does not.

## Amendment, 2026-12-26 - what a delivery does, state by state

Decision 3 ends "commits and pushes", and said nothing of a push that does not get there. A check pulls once, at its start, and
then collects for minutes. A builder who pushed meanwhile, which is the documented way, had the push of his own result refused.
From then on no pull could fast-forward: the result never left, nothing was collected again, and the panel said "collected",
neither blocked nor paused. The next request of that check was collected, paid for and left uncommitted (the phase-2 review of
the collection, 2026-12-26, F2). With `remote.pushDefault` or `branch.<name>.pushRemote` set, every result went to a repository
its builder does not read, as "committed and pushed" (GPT's review, 2026-12-25, 2/F2).

One rule now: **a result goes to the upstream of the branch, where the requests come from, and nothing is written or paid for
while one could not go there.** So at most one delivery is ever ahead. By what a check finds:

| state | what happens |
|---|---|
| nothing is ahead of the upstream | it collects, commits and pushes |
| its own delivery is ahead | that is pushed first |
| its own delivery is ahead, and the upstream has moved on | that one commit is put on top of the upstream (`git rebase --no-autostash`) and pushed |
| git does not begin that, or stops in it: uncommitted work in the checkout, a conflict | the checkout is left as it was, and the check stops, BLOCKED, with the step: `git pull --rebase --autostash`, then `git push` |
| any other commit is ahead, or more than one | BLOCKED: no commit of the operator's is pushed or moved |
| a hook refuses the commit: the commit gate, or one of the operator's | BLOCKED, with the refusal's own words; the result stays uncommitted, and each check tries again before it collects anything |
| the push fails | the result stays committed, and nothing more is collected; the next check pushes it before anything else |
| the commit gate would refuse the project of a new topic | that request waits with the gate's reason, and nothing is paid for it; the others go on |
| there is no upstream, or a plain `git push` is not known to go there | BLOCKED before anything is collected, with what to set |
| the remote has a second address (`pushurl`) | as if it had one: git takes the two for one repository, and so does the kit |
| `remote.<name>.push` sends the branch to its upstream, or the push goes to a second remote of the upstream's own address | as if nothing were set |
| the mode is `off` | nothing is committed or pushed, and a result its builder has not got says so in its row (F14) |

A delivery is known by its subject and by its files: this project's `research/`, or the new topic of that request. What stopped a
check is shown as BLOCKED until the next one, which starts from what it finds.

The two rows on the commit are of 2026-12-27 (the last review before the push, finding 1). While a project at the repository's top is
unfinished, its gate lets through what lies below `research/` (ADR-0048), and the one example the kit gave for the topics folder was
`projects`. A topic was paid for there and its commit refused at every check, and the panel showed the last line of the refusal, how to
turn the gate off, and no BLOCKED. The gate itself is asked, for that folder, before a topic is reserved, where git runs the kit's hook.
The example is `research/topics`.

Rejected:

- **`--autostash` in the loop.** Its last step can leave a conflict in the operator's own uncommitted work.
- **A merge commit.** The loop's own results are the only history it writes.
- **Pushing to the upstream by name, past the push settings.** The operator who set them has a reason the kit does not know.
- **`git push --dry-run`, to ask where a push goes.** It starts the operator's own `pre-push` hook at every check. What git's settings
  do not tell is said as such: that a push goes elsewhere was said of some that reach the upstream (the last review before the push,
  2026-12-27, finding 6).
- **Trying the push again in the same check.** The next one does, after a pull.

## Amendment, 2026-12-26 - a request has entries of its own, and an id nobody has used

The phase-2 review of the reader, 2026-12-26, findings 16 and 17. Decision 3 gives each request a contract row and its
`plan.json` entries.

1. **The entries are written though the plan already names the page or asks the question.** Their tag, `U-n request <id>`, is
   how the row is found when the request is sent again. A request for a page the operator had planned got no entry, so each
   sending added an OPEN row. A run fetches a page planned twice once, and asks a question once.
2. **A new row is numbered past every unknown that `research/` names, its captures aside.** Numbered past the rows the
   contract still held, it took the id of a row that was lost and that the map still cited, and closing it passed the gate.
   The request's own result names none: its row is not there, and a result its builder wrote is ignored.
3. **A request is refused where the contract's rows stand below no header the kit reads**, with the line and the header to put
   back, and nothing is written. The new row had gone into a table of its own below them, and once it was closed the gate
   passed over an OPEN one.

The third is a new refusal. The freeze (ADR-0117) is lifted for it by the owner's decision of 2026-12-24 that everything the
review found is fixed (`fetchproof-audit-rest-owner-decisions.md`).

Rejected: the numbering without the refusal. Where the map cites none of the lost rows, the gate still passed.
