![Fetchproof workflow: frame the unknowns, collect primary sources, review claims, run the gate, and hand an authored brief to a builder.](docs/assets/research-overview.svg)

# Fetchproof

[![Tests and CI](https://img.shields.io/github/actions/workflow/status/StepenkoAnatoli/Fetchproof/offline-suite.yml?branch=main&label=tests%20%26%20CI&style=flat-square)](https://github.com/StepenkoAnatoli/Fetchproof/actions/workflows/offline-suite.yml)
[![License: PolyForm Shield 1.0.0](https://img.shields.io/badge/license-PolyForm%20Shield%201.0.0-2563eb?style=flat-square)](LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/StepenkoAnatoli/Fetchproof/main?style=flat-square&color=0d9488)](https://github.com/StepenkoAnatoli/Fetchproof/commits/main)
[![GitHub stars](https://img.shields.io/github/stars/StepenkoAnatoli/Fetchproof?style=flat-square&color=f5b942)](https://github.com/StepenkoAnatoli/Fetchproof/stargazers)

[Quickstart](QUICKSTART.md) · [Command reference](fetchproof/README.md) · [Contributing](CONTRIBUTING.md) · [Good first issues](https://github.com/StepenkoAnatoli/Fetchproof/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22)

**Research first, build second.** Fetchproof gives AI agents a workflow for collecting
sources, declaring blocking unknowns, and handing traceable research artifacts to a builder.
It keeps cached pages and a tamper-evident fetch record. With the commit hook operating
and no override in effect, a gated project's commit is blocked while preflight fails if
it stages paths outside `research/` and the permitted project scaffolding.

It exists for the facts an agent would otherwise guess: API limits, pricing, what a licence
permits, whether a platform can do the thing the design depends on. Plain Node, no
dependencies, no `package.json`. Everything except the collection itself runs offline.

**What PASS means.** The configured checks passed for the declared research contract.
The agent also writes the contract and unknowns list: an omitted blocking question is
not checked, and a contract with a trivially easy unknown can pass. PASS does not prove
that the unknowns cover the intended build or that the claims are true.
A pass can retain disclosed known unknowns and warnings. Generated briefs, audits and
package reading guides preserve those warnings and their reasons. The gate checks
provenance and research structure; an agent still has to check whether a source supports
a claim and whether an implementation behaves correctly. No controlled evaluation has
yet measured how much this kit reduces mistakes in research, code or writing.

For daily research, coding and writing, see the optional
[Work with evidence](docs/WORK-WITH-EVIDENCE.md) guide.

**In a hurry?** [`QUICKSTART.md`](QUICKSTART.md) is the two-minute setup: the agent collects
through GitHub with one token, and you only read the brief.

**Formerly Research-Kit.** The kit was renamed Fetchproof
([ADR-0186](docs/adr/0186-the-kit-is-renamed-fetchproof-with-a-clean-break.md)), and the old
names are no longer read: a machine installed under the old name keeps running its old copy
until it is migrated. See [Upgrading from Research-Kit](#upgrading-from-research-kit).

## Contents

- [How it works](#how-it-works)
- [Requirements](#requirements)
- [See it refuse a commit first](#see-it-refuse-a-commit-first)
- [Install](#install)
- [Try it in five minutes](#try-it-in-five-minutes)
- [Run it on a real project](#run-it-on-a-real-project)
- [Working with an AI agent](#working-with-an-ai-agent)
- [Hand the research to a builder](#hand-the-research-to-a-builder)
- [Keys and cost](#keys-and-cost)
- [Run the collector on GitHub](#run-the-collector-on-github)
- [Command reference](#command-reference)
- [Machine configuration](#machine-configuration)
- [Troubleshooting](#troubleshooting)
- [Supported platforms](#supported-platforms)
- [Repository layout](#repository-layout)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [License](#license)

## How it works

One loop, run inside the project folder:

```
 topic ──► decompose ──► contract ──► collect ──► gate ──► brief ──► build
           (the map)    (unknowns)   (pages +    (PASS or  (handoff)  (phase 2)
                                      ledger)     FAIL)
```

| Step | Command | Who does it | What it leaves behind |
|---|---|---|---|
| Decompose | `decompose.mjs` | the agent | `research/MAP.md`: the topic split into subtopics, statuses blank |
| Contract | by hand | the agent | `research/DISCOVERY.md`: the build intent, and the blocking unknowns, `U-1`, `U-2`, ... |
| Plan | by hand | the agent | `research/plan.json`: the searches and pages that close them |
| Collect | `research.mjs` | the kit | cached pages under `research/raw/`, each with the text it was converted from beside it, rows in `research/EVIDENCE.md`, a hash-chained ledger |
| Review | by hand | the agent | every finding rewritten into a claim, with a quote from the page |
| Gate | `preflight.mjs` | the kit | `PASS`, or the name of the unknown that is still unproven |
| Brief | `brief.mjs` | the agent | `research/BRIEF.md`: the one file a builder has to read |

Two ideas carry the whole design:

- **Evidence is fetched, never typed.** Every cited page is on disk, and the ledger
  (`research/raw/.fetches.jsonl`) records its hash and the transport that fetched it. A
  hand-written capture, or a page edited after the fact, fails the gate.
- **The gate has executable hooks.** In gated projects, the operating commit hook blocks
  staged changes outside `research/` and permitted project scaffolding while preflight
  fails, unless overridden. It classifies paths, not whether their contents are product
  code. Claude Code also has an edit hook: its default `ask` mode requests permission
  for gated edits; `hard-block` denies them. An edit it has no objection to it leaves to
  Claude Code's own permissions, unless you set it to approve those in your projects
  (`editGate.approve`, below).

The work splits into **two phases**, usually done by different agents. Phase 1 is research:
it ends with a passing gate and a brief, and never writes product code. Phase 2 is the
build: a builder reads the brief and implements, and should never need to re-research.

**The gate stops forgetful agents, not adversarial ones.** It is a workflow check, not a
security boundary. The edit hook matches `Edit|Write|MultiEdit|NotebookEdit`; shell writes
such as `>`, `sed -i` and `tee` do not reach it. For those writes, the commit hook is the
backstop when it runs. Its default `failOpen: true` permits a commit only when the gate cannot
start (node or the kit missing, or a kit that cannot load), fails before it has found a gated
project (a `research/` it cannot read included), or is stopped by its watchdog. An error while it
judges a gated project blocks the commit on every machine, as an ordinary failing research
verdict does.
The active edit hook denies creating `research/GATE_OFF`, like edits into `research/raw/`,
but an agent with shell or configuration access can still create an override or bypass a
hook. The existing `editGate.mode=off` and present `GATE_OFF` overrides remain deliberate
operator controls.

**What the gate does not stop, so you know where to look.** Three overrides exist. `git commit
--no-verify` skips the hook, and a hook git did not run cannot record anything, so that one
leaves no trace beyond the commit itself. The other two are recorded in a local log that
`doctor` counts: a `research/GATE_OFF` file, of which the gate says so on each use, or says that
the log could not be written, and a repository-local `core.hooksPath`, whose record `doctor`
writes without saying when it could not. Tools such as
husky set the latter, and it displaces the machine-wide hook in that repository: `install-hooks.mjs`
reports it when run inside such a repository, and `doctor` reports it and, in a project, records it - set for
the repository or, with `extensions.worktreeConfig`, for one worktree, an empty value included,
under which git runs no hook of the gate's. The value reported is the one git runs, and one that
names the machine-wide folder is the gate itself, not a displacement of it.
A merge git commits itself and the commit of `git am` are judged as `git commit`'s is: git runs
`pre-merge-commit` (git 2.24 or newer) and `pre-applypatch` for them, and `git merge --no-verify`
and `git am --no-verify` (git 2.40 or newer) skip those as `--no-verify` skips the commit hook; a
merge the gate refuses is left for `git commit`. A cherry-pick, a revert and a rebase make
commits the gate does not judge: the one hook git runs for each such commit that can refuse it
(`prepare-commit-msg`, and `pre-applypatch` under `git rebase --apply`) is one `--no-verify` does
not skip, and the kit keeps `--no-verify` the committer's bypass, so it hands them on unjudged; a
fast-forward makes no commit at all. Commits git makes with no hook at all - `git subtree add`,
which commits with `git commit-tree`, `git commit-tree` itself, `git fast-import` - and commits
by a tool that runs no git hook are not judged either. What they bring is read by preflight
wherever CI runs it (ADR-0277).
The ledger is self-attested: it proves nobody edited a capture by accident, and a chain
recomputed consistently by someone with write access passes, which is why CI runs
preflight on every commit and a forged chain has to survive review. The edit-time gate
exists for Claude Code only; every other agent gets the commit gate.

**When the commit gate cannot judge.** The gate's default posture is fail-open: a gate that
cannot start, fails before it has found a gated project, or is stopped by its watchdog lets a
commit through with one line on stderr rather than locking you out of every repository on the
machine. A gate that cannot start includes a node on `PATH` that does not run - a version
manager's shim with no version set, a `NODE_OPTIONS` node refuses - and, in a Windows sh, a kit
folder that is a link only that shell follows. A gate that fails while it judges a gated project
blocks the commit either way.
`install-hooks.mjs --fail-closed` writes `"failOpen": false` into the machine config, and the
hook blocks those three cases too when it reads that file. It reads the posture when it runs,
from the file the commands read: the one `FETCHPROOF_CONFIG` names when that is set, else
`fetchproof.config.json` beside the folder `FETCHPROOF_HOME` names when that is set, else
`~/.agents/fetchproof.config.json`. There, as for the kit the hook runs, `~` is the folder node
calls home: on Windows `USERPROFILE`, whatever `HOME` holds. A file that is not there leaves it
fail-open, as a config
that leaves `failOpen` out does. One that is there and cannot be read - a file this user may
not read or another program holds, one behind a folder this user may not search or a Windows
program does not enter, on a share or a drive that cannot be reached, or, read by the hook in a
Windows sh, a link, whose file is read first and blocks where it says fail-closed - is held to
the last config that parsed beside it, and with none fails closed (ADR-0234). On a fail-closed machine, then, a committer's environment can
still let a commit through unjudged, with the same line on stderr and nothing recorded: either
variable pointing the posture at a file that is not there, together with `FETCHPROOF_HOME`
naming a folder that holds no kit, a `PATH` without node, or a `FETCHPROOF_GATE_TIMEOUT` shorter
than the gate takes - and a `FETCHPROOF_HOME` whose folder holds no kit and has no config beside
it does both. `FETCHPROOF_HOME` naming another copy of the kit hands the verdict to that copy's
gate. Like `--no-verify`, these are the committer's to set. The watchdog's bound is 120 s unless
`FETCHPROOF_GATE_TIMEOUT` sets one (the kit's own checkout adds its suite's budget, ADR-0142),
and `doctor` warns, `gate-watchdog`, when the verdict of the project it runs in takes half that
bound or more, and names the value to set (ADR-0220).

## Requirements

| | Needed for | Notes |
|---|---|---|
| Node 22.22.1+ or 24.13.1+ | everything | Node 22, 24 and 26 are each tested on every commit; 22.13.0 to 22.22.0 and 24.0.0 to 24.13.0 decode windows-1252 pages as Latin-1 (ADR-0159), and `doctor` says so. On Node 16 to 20.11 every command stops and names the one it needs |
| Git | everything | projects are git repositories; the commit gate is a git hook |
| Python 3.11+ | the test suite only | three tests read the kit's packages with Python's own ZIP reader; without it the suite blocks rather than passing |
| Firecrawl CLI 1.25.3 and a Firecrawl account | metered collection | `npm install -g firecrawl-cli@1.25.3`, then `firecrawl login`. Free tier: 1,000 credits a month, no card |
| Claude Code v2.1.295+ | the edit-time gate on a fail-closed machine | there `install-hooks.mjs` registers the gate with `onFailure: "block"` and a 120 s timeout, a field the Claude Code hooks reference says needs v2.1.295 or later; what an older Claude Code does with it is unverified (ADR-0245) |
| Chromium or Chrome | the `browser` transport | free; reads pages built by JavaScript |
| SerpAPI key or a SearXNG instance | searching, optional | a second search provider. With a SerpAPI key and no search transport chosen, each search is asked on SerpAPI and on the fetch transport both, so the fetch side still pays for its search; `searchTransport: serpapi` or `searxng` moves searches off it |

Nothing is required beyond Node and Git to run the kit with the free keyless transport.

## See it refuse a commit first

No install, no account and no key. Everything happens in one new folder, and nothing outside it is changed. You need Git and Node
([Requirements](#requirements)).

```bash
mkdir fetchproof-trial
cd fetchproof-trial
git clone https://github.com/StepenkoAnatoli/Fetchproof.git
mkdir app
cd app
git init -q
git config core.hooksPath ../Fetchproof/fetchproof/githooks
node ../Fetchproof/fetchproof/bin/new-project.mjs . --topic "Is fetch a global in Node.js?"
```

**Name the kit** that this repository's hook is to run. It holds for this terminal alone:

| Shell | Line |
|---|---|
| bash, zsh, Git Bash | `export FETCHPROOF_HOME="$PWD/../Fetchproof/fetchproof"` |
| PowerShell | `$env:FETCHPROOF_HOME = "$PWD/../Fetchproof/fetchproof"` |
| cmd.exe | `set "FETCHPROOF_HOME=%CD%/../Fetchproof/fetchproof"` |

**Commit the empty research project.** It goes through: unfinished research may be committed.

```bash
git add -A
git commit -m "The research project"
```

**Now write code before the research is done.** Make a file `app.js` with the line `console.log(typeof fetch);` and commit it:

```bash
git add app.js
git commit -m "The first code"
```

It prints `research gate: BLOCKED` and why: nobody said what is being built, no question was written down, and no page was
fetched. `git log` shows the first commit alone.

**To get it through,** answer the question. Follow [Try it in five minutes](#try-it-in-five-minutes) from "Name the page to read" on,
and write `../Fetchproof/fetchproof/bin/` where a command there says `$HOME/.agents/fetchproof/bin/`. When `preflight` prints
`PASS`, run `git add -A` and commit again. It gives one warning more than that section names: this repository has a hooks folder of
its own.

**What the trial leaves out.** It guards one repository, and only where the variable is set: in another terminal the hook finds no
kit and lets a commit through, with a line that says so. The [install](#install) guards every repository on the machine, for every
agent and every person, and Claude Code's edits as well. To end the trial, delete the folder.

## Install

**1. Clone and deploy.** The kit is copied to `~/.agents/fetchproof` once, and every
project on the machine runs it from there. `install.mjs` copies the `fetchproof/` folder it
belongs to, as that folder is on disk - an edit or an untracked file in it included - and a
later run, from any clone, replaces the copy; nothing checks it against a published release.
`install-hooks.mjs` then installs that copy's two gates machine-wide, so every commit git lets a
hook refuse - `git commit`'s, a merge's, `git am`'s; the gate's limits are under How it works -
and every Claude Code edit on the machine runs the copy. Install from a clone you trust, and to deploy a
release rather than the tip of `main`, check out its tag (`v<version>`) first.

```bash
git clone https://github.com/StepenkoAnatoli/Fetchproof.git
cd Fetchproof
node fetchproof/bin/install.mjs
node fetchproof/bin/install-hooks.mjs
node fetchproof/bin/doctor.mjs
```

`doctor` must end with `READY`. Anything else names the problem and prints its fix. Run it,
fix what it says, run it again. `READY` means no check failed - about the machine, its gates,
or the project in the folder doctor runs in. A warning does not stop it, and some warnings
matter: a gate that is not installed, or a deployed kit that differs from this clone, is one,
so read them too. And it is about the files doctor read, which the variables under
[Machine configuration](#machine-configuration) can point elsewhere.

**2. Choose the transport.** With a Firecrawl login, nothing more to do. Without one, tell
the machine to use the free route, and `doctor` stops asking for a key:

```json
{ "transport": "http-keyless" }
```

That file is `~/.agents/fetchproof.config.json`. The other keys it takes are under
[Machine configuration](#machine-configuration).

**What the install touches**

| Path | What it is |
|---|---|
| `~/.agents/fetchproof/` | the deployed kit, brought up to date by every `install.mjs`; a file of the kit's that you changed is first copied to `~/.agents/fetchproof.bak-<date>`, and one you added is left |
| `~/.agents/fetchproof.config.json` | this machine's settings: transport, role, evidence policy; the kit keeps the last text of it that parsed beside it, as `fetchproof.config.json.last-good`. No command writes over one that does not parse or is not UTF-8: repair it by hand |
| `~/.agents/fetchproof.install.json` | the install record: where the kit was deployed from and to, each Claude Code settings file and skill folder an install used, the `core.hooksPath` it replaced (`--uninstall` puts it back) and the projects bound with `--into`; `doctor` judges the deployment and the commit gate by it |
| `~/.claude/skills/` | `research-first`, and beside it the skill set, 24 more, which your agent is offered in every project on this machine, not only in research: `adr-writer`, `architecture-pass`, `auto-build`, `brainstorming`, `break-test`, `brief-writer`, `build-from-brief`, `careful-coding`, `cite-in-code`, `commit-report`, `contract-tests`, `day-one-tasks`, `fact-request`, `finding-rewriter`, `four-dimension-audit`, `freshness-recheck`, `gap-audit`, `improve-codebase-architecture`, `lead-orchestrator`, `map-classifier`, `resume-from-disk`, `skill-router`, `source-grader`, `subproject-discovery` |
| `~/.claude/settings.json` | the edit-time gate, a Claude Code hook; the file as it was is kept beside it, as `settings.json.bak-<date>` |
| git `core.hooksPath` | the commit gate, machine-wide, every agent and every human |
| `<project>/.claude/skills/` | only for a project bound with `--into`: `research-first` and the skill set; every later `install.mjs` refreshes them |

In each skill folder, what you changed or added is yours: every install leaves it and names it,
`--dry-run` too. It tells by `.written-by-fetchproof.json`, a short hash of each file it wrote,
which it keeps beside the skills and in the kit's own folder. A skill that is a link is left and
named as well: nothing is written or removed through it.

**To do without the skill set,** run `node fetchproof/bin/install.mjs --skill-set off`. It takes
the 24 skills out of your skill folder and of every bound project, and no later install on this
machine writes them until you say `--skill-set on`. A skill that holds a file of yours stays, and
is named. `research-first` stays in any case.

Pass `--into <project>` to `install.mjs` to also bind `research-first` and the skill set into
that project's skill directory. Commit `.written-by-fetchproof.json` with them, in a research
project once its gate passes: until then the commit gate takes only `research/` and the scaffold's
files. By it an install on another machine tells the kit's copies from edited ones and, from this
version on, the older kit of two leaves what the newer one wrote, and says so. One of 0.9.5 or older
does not: update that machine before it installs into a project that others share. The install
records each bound project, and every later run writes into each one that is still there: a set
skill it deleted is written again, and a project deleted, or whose skill folder was removed by
hand, is forgotten; one on a drive that is not there is kept and skipped.

**Update.** Pull and deploy again; that also refreshes every bound project. `doctor` reports
when the deployed copy no longer matches the checkout - and, run inside a bound project,
when that project's copy does not - and its last line names the version of the copy `doctor`
ran from (`kit 0.10.0`): run the deployed `~/.agents/fetchproof/bin/doctor.mjs` to see the one
this machine runs.
Each release is tagged `v<version>` and has its entry in [`CHANGELOG.md`](CHANGELOG.md).
What an update from 0.9.5 asks of you stands at its top, under
[Upgrading from 0.9.5](CHANGELOG.md#upgrading-from-095).

```bash
git pull origin main
node fetchproof/bin/install.mjs
```

On a machine you set to fail closed, run `node fetchproof/bin/install-hooks.mjs --edit-only` once
as well if its edit gate was installed with 0.9.5 or older: the update leaves that registration as
it was, and with it an edit goes through when the gate crashes. `doctor` says so until it is done.

**Uninstall.** `node fetchproof/bin/install-hooks.mjs --uninstall` removes the two gates and
sets `core.hooksPath` back to what it was. The kit, its skills, its config and the install
record stay. It takes the edit gate out of one Claude Code folder, the one `CLAUDE_CONFIG_DIR`
names or `~/.claude`; where another still has it, it prints the command that takes it out there.
Run that before you remove the rest: an edit gate whose kit is deleted fails at every edit, and on
a machine set to fail closed it blocks each one. To remove the rest too, run
`node fetchproof/bin/install.mjs --skill-set off`, once for each of those folders, delete
`research-first` and `.written-by-fetchproof.json` from each one's `skills` and from the
`.claude/skills` of each project bound with `--into`, and then everything under `~/.agents`
whose name starts with `fetchproof`.

If you deleted the deployed kit first, or all of `~/.agents`, run the same `--uninstall` from a
clone: it still takes both gates out and sets `core.hooksPath` back to your own folder. It cannot
bring back what stood in the deleted files: this machine's settings, and which projects and other
Claude Code folders the kit was installed into. Look in those yourself for its skills and edit gate.

**Windows.** The commands in this file work as written in Git Bash and, with two exceptions, in
PowerShell; in both, `$HOME` is your `C:\Users\<you>` folder. The token step under
[Run the collector on GitHub](#run-the-collector-on-github) gives each shell its own line. And if
PowerShell answers that running scripts is disabled on this system, it refuses
`npm` and the commands npm installs, which it runs from `.ps1` files: write `npm.cmd`,
`firecrawl.cmd` and `gemini.cmd`. Windows PowerShell 5.1 does not accept `&&` between commands:
run them one per line. In `cmd.exe` write `%USERPROFILE%` for `$HOME`, but
write `--kit $HOME/.agents/fetchproof` without its single quotes: `cmd.exe` would keep them in
the path, and it leaves `$HOME` as written.

### Upgrading from Research-Kit

Pulling is not enough. The kit's folder, its deployed copy (`~/.agents/research-kit`), its
files beside it and the `RESEARCH_KIT_*` variables were all renamed, and the new kit reads
none of the old names. Follow the six steps under "the kit is renamed Fetchproof" in
[`CHANGELOG.md`](CHANGELOG.md#upgrading-from-095) once, in order. The first step removes the old gates
with the old kit, before the new one is installed. A clone made under the old name can point at
the new address with
`git remote set-url origin https://github.com/StepenkoAnatoli/Fetchproof.git`.

## Try it in five minutes

No account, no key. Do step 1 of [Install](#install) first: the commands below run the kit it
deploys. This runs the whole loop once: collect one page, say what it proves, and get a verdict
from the gate.

```bash
mkdir try-it
cd try-it
git init -q
node "$HOME/.agents/fetchproof/bin/new-project.mjs" . --topic "Is fetch a global in Node.js?"
```

**Name the page to read.** Open `research/plan.json` and set its `urls`:

```json
"urls": [{ "url": "https://nodejs.org/api/globals.html", "type": "P", "why": "U-01" }]
```

**Collect it.** This writes the page under `research/raw/`, a row `E-01` in
`research/EVIDENCE.md`, and an entry in the ledger that proves it was fetched.

```bash
node "$HOME/.agents/fetchproof/bin/research.mjs" --transport http-keyless
```

**Ask the gate.**

```bash
node "$HOME/.agents/fetchproof/bin/preflight.mjs"
```

It prints `FAIL`: the contract does not yet say what you are building
(`discovery-contract/build-intent`) or what you need to know (`no-unknowns`). In
`research/DISCOVERY.md`, write a sentence of your own under `## Build intent`, and one row
under the table:

```
| U-01 | Is `fetch` a global in Node.js? | Decides whether the code needs a dependency | CLOSED | E-01 |
```

Run `preflight` again. It prints `PASS`, with three honest warnings: the page came through
the keyless transport, there is no subtopic map yet, and one source carries the claim.

That is the whole loop. Decide what you need to know, fetch the page that owns it, and let
the gate check that the claim points at a real capture.

`PASS` checks the claim against the page as it was fetched, not as it reads today.
[Hand the research to a builder](#hand-the-research-to-a-builder) says where the fetch date is
and who re-checks a page that may have changed.

## Run it on a real project

A project is its own folder, and it is the **current working directory**. The kit takes no
project argument. `cd` into the project first, every time.

**1. Scaffold.** From inside the project folder (a git repository):

```bash
node "$HOME/.agents/fetchproof/bin/new-project.mjs" . --topic "<what is being researched>"
```

This writes `AGENTS.md` (the rules every agent follows here), `START_HERE.md` (notes for
you), `research/` with the contract, plan and evidence files, and `docs/ARCHITECTURE.md`.
Its files spell the kit's location `$HOME/.agents/fetchproof`, which holds on every machine that
has the kit at the standard place. If yours stands elsewhere, they name that path: for a project
that will be read on another machine, add `--kit '$HOME/.agents/fetchproof'`, single-quoted so
your shell leaves it alone.

**2. Decompose the topic.** The map is seeded with nine universal dimensions: access model,
auth, rate limits, terms and legality, schema stability, freshness, cost at volume, runtime
limits, and whether the output can be obtained at all.

It spends credits: four searches, or, when commas or semicolons separate several questions in
the topic, one for each, up to six. A question mark separates nothing. The first line previews
the searches.

```bash
node "$HOME/.agents/fetchproof/bin/decompose.mjs" --dry-run
node "$HOME/.agents/fetchproof/bin/decompose.mjs"
```

Then open `research/MAP.md` and mark every row `COVERED` (naming the unknowns that cover
it), `DISMISSED` (with a reason) or `GAP`. This judgement is the one step the kit never
automates.

**3. Write the contract and the plan.** In `research/DISCOVERY.md`, state the build intent
and list the blocking unknowns, each tracing back to a map row. In `research/plan.json`,
list the searches and pages that close them. Prefer the page that owns the fact: official
docs, the repository, the pricing page, the statute. Firecrawl charges a PDF by its pages: where
the same text stands on a web page too, name that one.

```json
{
  "topic": "<what is being researched>",
  "queries": [{ "q": "<what to search for>", "why": "U-1", "prefer": ["<the domain that owns the fact>"] }],
  "urls": [{ "url": "https://<a page you already know>", "why": "U-1", "type": "P" }]
}
```

**4. Collect.** Spends credits, as step 2's searches do. Preview first.

```bash
node "$HOME/.agents/fetchproof/bin/research.mjs" --dry-run
node "$HOME/.agents/fetchproof/bin/research.mjs"
```

A capture no older than the plan's `refreshDays` (30 unless you change it) is reused. An older
one is fetched and paid for again where the plan names its page in `urls` or a search finds it
again, and gets a new evidence row: preflight then fails a `CLOSED` unknown that still rests on an
old row with no quote the new capture holds. A search is not cached: it runs on every run, unless
every unknown its `why` names is `CLOSED`, and where Firecrawl answers it, each run pays for it.
A run asks 20 searches at most, or as many as the plan's `maxSearches` says, up to 50. Once a search
is skipped, a run no longer reaches the pages it alone found: to re-collect one, put its URL into
`urls`, with the `type` its row has. A run that leaves pages over its budget, searches over that cap
or a search with no answer, names the command for them; a search it cannot ask as written it names apart,
to be reworded in the plan. `--status` shows how many pages and searches a run may take and what the
corpus holds; `doctor` shows the Firecrawl balance.

**5. Review the findings.** Rewrite each auto-extracted `Finding` cell in
`research/EVIDENCE.md` into the claim the page supports. Where a claim rests on one
sentence, add `[quote: the sentence]`, copied word for word; the gate checks the sentence
is really in the capture. That proves the words are there, not that they support the claim or
still hold: a heading above them can say "Removed in 5.0", and an ellipsis in the quote can skip
the condition. Read what stands around them. A fact that is genuinely unreachable gets the status
`KNOWN-UNKNOWN` and a day-one verification step, never silence.

**6. Ask the gate.**

```bash
node "$HOME/.agents/fetchproof/bin/preflight.mjs"
```

`PASS` means the configured checks passed for the declared research contract. Read any
remaining warnings and known unknowns. A failure names the blocking findings and a
remedy. Do not build before `PASS`.

**7. Write the brief and commit.**

```bash
node "$HOME/.agents/fetchproof/bin/brief.mjs"
```

This drafts `research/BRIEF.md`, the handoff: intent, verified claims with sources,
contradictions and how they were resolved, known unknowns with their verification steps, and
the first build step. It leaves two sections as **TODO**, because no tool can answer them:
Contradictions and Decision. Answer both and set the line `Reviewed by: agent`, then commit:

```bash
git add .gitattributes .gitignore AGENTS.md START_HERE.md docs/ARCHITECTURE.md research/
git add -f research/raw/.fetches.jsonl
git commit -m "research: <topic>"
```

The ledger is added by name because it is a dotfile, and a dotfile rule can hide it; it is
evidence, not a byproduct. The files beside `research/` travel too: `.gitattributes` keeps a
Windows checkout from rewriting the captures, and `AGENTS.md` is what the builder's agent reads.
Leave out any the project does not have: `git add` adds nothing when one of its paths is missing.

**Cost.** About one Firecrawl credit per page, one more for each page of a PDF, which counts as one
page of the budget, and two for every ten results a search asks for: two a search at the scaffolded
plan's `limit` of 8. `research.mjs --dry-run` says what a search of your plan can cost. A project of
twenty web pages costs roughly thirty credits; the free tier is 1,000 a month and, with no
automatic top-up set, stops at zero rather than billing.

## Working with an AI agent

The kit is agent-agnostic. What an agent needs is in the project: `AGENTS.md` carries the
rules and the sequence, the commands are plain `node` invocations, and the commit gate is
a git hook that applies to every tool alike. The differences between agents are only in
how each one finds `AGENTS.md`, and whether it gets the edit-time gate.

### Claude Code

The install puts the `research-first` skill under `~/.claude/skills`, so Claude Code starts
the protocol on its own when a task depends on external facts, and is interrupted by the
edit-time gate if it tries to write product code while the gate fails. The rules are in
`AGENTS.md`. There is nothing to add where no `CLAUDE.md`, `.claude/CLAUDE.md` or
`CLAUDE.local.md` stands in the project folder or above it (your own `~/.claude/CLAUDE.md` does
not count: it loads beside `AGENTS.md`), and `new-project.mjs` writes none:
Claude Code then reads `AGENTS.md` itself, from version 2.1.281
([its memory page](https://code.claude.com/docs/en/memory), read 2026-12-24). Where one stands,
Claude Code reads that instead, and an older version may not read `AGENTS.md` at all. There, import
the rules: put this line in the project folder's `CLAUDE.md`, or in a new one there.

```
@AGENTS.md
```

A `CLAUDE.md` that only says in words to read `AGENTS.md` keeps it from being loaded. Then open the
project folder and ask:

> Research this before we design anything: `<the question>`. Follow AGENTS.md. Ask me at
> most three questions about intent, fetch every fact, and stop at a passing preflight and
> a written brief. Do not write product code.

### Gemini CLI

Gemini CLI reads `GEMINI.md`, not `AGENTS.md`, so tell it where the rules are. Either is
enough:

- **Point Gemini at `AGENTS.md`.** In the project's `.gemini/settings.json` (or in
  `~/.gemini/settings.json` for every project on the machine):

  ```json
  { "context": { "fileName": ["AGENTS.md", "GEMINI.md"] } }
  ```

- **Or leave a pointer.** A one-line `GEMINI.md` in the project folder:

  ```
  Read AGENTS.md in this folder and follow it exactly.
  ```

Then install the kit on that machine as in [Install](#install). The commit gate works for
Gemini as it does for everyone. The edit-time gate is a Claude Code hook and does not
apply, and there is no skill to trigger the protocol, so say it in the prompt:

> Read AGENTS.md. Run phase 1 of the research-first protocol for the topic in
> `research/plan.json`: decompose, classify the map, write the contract and the plan,
> collect, rewrite every finding with a quote, pass preflight, write the brief. Ask me at
> most three questions about intent first. Do not write product code.

If the machine should only build from a corpus someone else collected, declare it a
builder, and collection refuses there by design:

```bash
node "$HOME/.agents/fetchproof/bin/install-hooks.mjs" --role builder
```

### Codex, Cursor and others

Codex reads `AGENTS.md` natively. For a tool that reads a differently named file
(`.cursorrules`, a custom instructions setting), leave the one-line pointer given for Gemini: a
file in its name that says to read `AGENTS.md` and follow it.

### Example: a research project inside MoonAliza

MoonAliza keeps its research under `docs/research/<date>-<topic>/`, one project per
question, each with its own `AGENTS.md` and corpus. To research a new question there with
Gemini:

```bash
cd MoonAliza
node "$HOME/.agents/fetchproof/bin/new-project.mjs" docs/research/2026-10-03-payment-provider --topic "Which payment provider fits MoonAliza's checkout" --kit '$HOME/.agents/fetchproof'
cd docs/research/2026-10-03-payment-provider
gemini
```

Give it the Gemini prompt above. When it reports a passing preflight and a brief, read
`research/BRIEF.md`. Then go back to MoonAliza's root, which the paths below start at, and
commit the project including the ledger:

```bash
cd ../../..
git add docs/research/2026-10-03-payment-provider
git add -f docs/research/2026-10-03-payment-provider/research/raw/.fetches.jsonl
git commit -m "research: payment provider"
```

The project folder is the working directory for every kit command, so `cd` into it before
running `doctor`, `preflight` or `research`. From MoonAliza's root they would describe the
root, which has no corpus.

### Give an agent the GitHub collector as a tool

If collection runs on GitHub ([below](#run-the-collector-on-github)), an agent that speaks
the Model Context Protocol can have it as a tool. Claude Code reads this from `.mcp.json`
in the project; Gemini CLI from `mcpServers` in `~/.gemini/settings.json`. Set the token in
the environment you start the agent from: both put its value in the place of
`${FETCHPROOF_GITHUB_TOKEN}`. Where the server finds neither it nor a `GITHUB_TOKEN`, both tools
send nothing and name the two. Never write the token itself into `.mcp.json`, which is meant to be
committed.

```json
{
  "mcpServers": {
    "fetchproof": {
      "command": "node",
      "args": ["/home/you/.agents/fetchproof/bin/mcp-server.mjs"],
      "env": { "FETCHPROOF_GITHUB_TOKEN": "${FETCHPROOF_GITHUB_TOKEN}" }
    }
  }
}
```

Write the absolute path of the deployed kit: `~/.agents/fetchproof` on Linux and macOS,
`C:\\Users\\you\\.agents\\fetchproof` inside JSON on Windows. MCP clients do not expand
`~` or `$HOME` in `args`. Two tools: `collect` starts a run and returns its id,
`fetch_corpus` returns a link to the validated package. The token is described in the
GitHub section.

**What every agent must do with a result:** read `buildAuthorized` and stop if it is
`false`. It is `false` for every freshly collected corpus, because nobody has reviewed it
yet. The review does not change that package: after it, the project is packaged again with the
line `README-FIRST.md` prints, and the new package says `true`. That shows that the review was
done, not that it was done well: open the captures behind what matters to you. Exit 0 means the package is
intact, never that building may start.

## Hand the research to a builder

The kit runs on two kinds of machine, and each one declares which it is (`role` in the
machine config, default `collector`).

| | **collector** (your PC) | **builder** (a sandbox, a CI box, another agent's machine) |
|---|---|---|
| holds | the Firecrawl key when using that route; none for a chosen keyless route | no collection key required |
| runs | `decompose.mjs`, `research.mjs` | `handoff.mjs`, `preflight.mjs`, then the build |
| `doctor` says | absent Firecrawl CLI/auth fails for an unchosen or Firecrawl route; a chosen keyless route passes those findings (ADR-0095) | absent Firecrawl CLI/auth is expected |
| must | push `research/` including the ledger, and the files the scaffold wrote beside it (`.gitattributes`, `.gitignore`, `AGENTS.md`, `START_HERE.md`, `docs/ARCHITECTURE.md`) | not collect; `research.mjs` and `decompose.mjs` refuse there |

**What each state means, and what comes next:**

| You see | It means | Next |
|---|---|---|
| `doctor` ends with `READY` | no check of the machine, its gates or this project's files failed; it says nothing of the research | collect |
| `fetch_corpus` says `ready: false` | there is no package to read yet, and its text says why: the run is queued or goes on, waits for an approval on GitHub, or has failed | a run that goes on: ask again in a minute or two; one that waits or failed: do what the text says, as asking again changes nothing |
| `preflight` prints `FAIL` | each line names what is unproven, and where | collect or write what it names |
| a package is valid and says `buildAuthorized: false` | the pages arrived as they were fetched, and nobody has judged them yet | review it: the map, the Findings, the brief |
| `preflight` prints `PASS` and the brief is not written | each claim points at a page that was fetched | write `research/BRIEF.md` |
| a package says `buildAuthorized: true` | the gate passes, the map is classified, the Findings are rewritten and the brief is answered | build |

The corpus travels through git. The builder's first command, inside the project:

```bash
node "$HOME/.agents/fetchproof/bin/handoff.mjs"
```

It checks that the ledger is present, that `research/EVIDENCE.md` is there with its rows,
that every capture a row cites is on disk, and that the chain verifies. Exit 1 names what is
missing and which machine the fix lives on: something did not travel (the collector pushes
`research/raw/.fetches.jsonl` by name), or the checkout rewrote line endings. Fix that on the
builder with the commands handoff prints: the `.gitattributes` line it names, then
`git rm --cached` and `git checkout HEAD --` for the files it names - a plain checkout does not
rewrite them. The scaffold ships that `.gitattributes`.

`handoff OK` means the corpus arrived intact and consistent: every capture is the page as it
was fetched, and the ledger proves it. It does not mean the pages still say the same thing
today. A builder cannot fetch, so it cannot check that. What it can see is how old the
snapshot is. The `handoff OK` line ends with the days the captures were fetched, for example
`captures fetched 2026-09-13..2026-10-02 (oldest 37 days)`. It reads the date each capture
recorded at its fetch; the `Retrieved` column of `research/EVIDENCE.md` gives each row's date. A
builder who suspects a fact has changed reports which one, and the collector re-checks it (the
`freshness-recheck` skill), its page named in the plan's `urls` with the `type` its row has. Once the
collector has re-collected a page, changed or not, the gate fails with `cites-superseded-row` until
the claim is re-read and its citation moved to the new capture, unless the old row's
quoted words (`[quote: ...]`) survived the refresh (ADR-0193): then the citation passes
`quote-survived-refresh`, which says only that the words are still there, not that the claim
still holds - re-read it anyway. A reopen says why, and for a lost quote it names a likely cause
from the ledger (a transport change, a partial capture, a conversion change); that drift
attribution is a heuristic whose accuracy is unmeasured, since no real refresh has yet lost a
quote. A re-check that finds a cited page gone (HTTP 404 or 410) fails with `cites-gone-page`
until the page is fetched again, the claim is re-researched, or its row's Finding records the status.

A builder who finds a fact missing reports which one and lets the collector fetch it. A
page fetched by hand is not evidence in this kit.

An intact handoff and PASS are necessary, but do not by themselves finish review. Check
the classified MAP, rewritten Findings, and an authored brief with both judged sections
answered and current stamped inputs; authored unstamped briefs retain ADR-0138's
compatibility path with currency unknown. Approval is derived from that work on either
machine, never from a builder-role predicate.

A Git request result marked `collected` means captures were delivered. The builder
reads and judges them; the collector records their Findings, unknown closures, map and
brief. Send review-only gaps back in prose instead of paying for another fetch. Local
review and re-packaging of a received package still follows ADR-0052 (ADR-0150).

## Keys and cost

**No credentials ship with this repository, and none ever will.** The kit reads a key from
the environment or from `~/.agents/fetchproof.config.json`, never from a project, and
`doctor` scans every project it runs in for a committed key.

**Transports**

| Transport | Cost | What it gives |
|---|---|---|
| `firecrawl-cli` (default when logged in) | about 1 credit a page, 1 more for each page of a PDF, 2 for every 10 results a search asks for | the fullest capture; the gate's preferred evidence |
| `http-keyless` | free | a direct fetch; captures are graded `partial` when the page needed a browser |
| `browser` | free | a local Chromium renders the page; reads JavaScript-built pages and pages that refuse plain clients |

A Firecrawl scrape is always a live fetch: the kit passes `--max-age 0`, because the vendor
otherwise answers from a copy up to two days old, and a capture stamped with today's date
could be yesterday's page. The credit is the same either way
([ADR-0139](docs/adr/0139-a-firecrawl-scrape-is-a-live-fetch-and-a-cached-answer-says-so.md)).
Every transport also returns the text it converted the page from, and the kit keeps it beside
the capture as `<capture>.source.html`, named and hashed in the same ledger entry, so a
conversion can be checked or redone later
([ADR-0140](docs/adr/0140-the-pages-source-text-is-kept-beside-the-capture.md)).

Pick one per run with `--transport`, or per machine with `transport` in the config. When
Firecrawl's credits run out mid-run, the run stops and says what is left, and you decide:
top up, or add `--fallback`, which goes on without credits: pages through `browser` where one is
installed, else `http-keyless`, and Firecrawl's searches through `http-keyless`, which asks
DuckDuckGo. A search account that runs dry stops a run too, unless another provider answered: name a
free one, `--search-transport http-keyless`, or go on without those searches by `--fallback`. The
stopped run names the command for what is left, and prints a plan for it where it needs one. The
GitHub collector passes `--fallback` on its own, since nobody is there to decide. Each
capture's ledger entry names the transport that fetched it.

**Search providers**

| Provider | Cost | How to enable |
|---|---|---|
| Firecrawl (default) | 2 credits for every 10 results, rounded up | the same login |
| SerpAPI | 250 free searches a month | `SERPAPI_API_KEY` in the environment, or `serpapiKey` in the config; each search is then asked on SerpAPI and the fetch transport both, unless a search transport is chosen |
| SearXNG | free, an instance you run | `SEARXNG_URL`, or `searxngUrl` in the config, then `--search-transport searxng` |

A search sends the query text to the provider. SerpAPI retains it for 31 days. Tavily was
evaluated and deliberately not wired in, because its terms allow retention for training.

**Firecrawl setup**

```bash
npm install -g firecrawl-cli@1.25.3
firecrawl login
```

The package is `firecrawl-cli`; `firecrawl` is a different one. Never run `firecrawl env`
inside a repository: it writes the key into `.env`.

**What the gate accepts** is set by `evidencePolicy` in the config. `pluralist`, the
default, passes a keyless capture with a warning. `strict` turns every warning of three checks
into a failure: `transport-provenance` (a capture the metered CLI did not fetch),
`capture-completeness` (a `CLOSED` unknown resting on partial captures alone, among others) and
`corroboration` (a `CLOSED` unknown resting on a single source or one voice, with no
`[single-witness: ...]` note). `preflight --strict` is wider and is not the same setting: for
that run it turns every warning of every check into a failure.

**A witness, opt-in.** `research --witness` asks the Wayback Machine for its snapshot of
each newly collected page and records the answer. It sends each URL to the Internet
Archive, so it is off by default.

## Run the collector on GitHub

Optional. The same collector runs as a GitHub Actions workflow in your fork, from the
website. To collect, nothing is installed; the review in step 5 needs the kit.

1. **Fork** this repository, open the fork's **Actions** tab, and enable workflows.
2. **Get a Firecrawl key** at [firecrawl.dev](https://www.firecrawl.dev).
3. **Put the key in an environment of its own.** In the fork: **Settings** →
   **Environments** → **New environment** named `research-collection`. Under **Deployment
   branches and tags** choose **Selected branches and tags** and add `main`: any workflow file
   on a branch the environment admits can name it and read the key. Add the secret
   `FIRECRAWL_API_KEY` and the variable `FETCHPROOF_COLLECTION_ENV` with the value
   `research-collection`. Both are needed: the variable proves the environment exists,
   because GitHub silently creates an empty one when a workflow names a missing name.
   Do not put the key under repository secrets, where every workflow can read it; the
   collector refuses to run if it finds it there.
4. **Run a collection.** **Actions** → **collect** → **Run workflow**. Type the topic and
   start small: `max_pages: 1` and `depth: probe` costs about three credits, and one more for
   each page of a PDF if the page is one. Download the ZIP under **Artifacts** when it finishes:
   the collector keeps it 7 days. A run that stopped after it had collected pages offers them as
   `fetchproof-partial-<id>` instead: files to look at, not a package.
5. **Read `README-FIRST.md`** in the ZIP inside it. It says the corpus is collected and the review
   is required. That is the correct result: the three review steps remain, and the agent does
   them, on a machine with the kit installed ([Install](#install), step 1), then packages the
   project again with the line `README-FIRST.md` prints. This package's
   `manifest.json` keeps `"buildAuthorized": false`; the new one says `true`.

**Letting an agent run it.** It needs one token with one permission. Create a
fine-grained personal access token at
[github.com/settings/personal-access-tokens/new](https://github.com/settings/personal-access-tokens/new)
with repository access limited to the fork and the single permission **Actions: Read and
write**. Collecting only needs to start a run and read its result, but GitHub grants more with
that permission: the token can also cancel, re-run, approve and delete that repository's
workflow runs, delete their logs and artifacts and its caches, turn its workflows on and off,
start any of them that takes a manual start, and read every run's logs and artifacts. Grant it
no other permission and give it an expiry.

Set it in the environment, never on a command line, which the shell keeps in its history. This
line waits for the token: paste it, which shows nothing, and press Enter.

```bash
read -rs FETCHPROOF_GITHUB_TOKEN && export FETCHPROOF_GITHUB_TOKEN
```

In PowerShell the line is `$env:FETCHPROOF_GITHUB_TOKEN = Read-Host`, and in `cmd.exe`
`set /p FETCHPROOF_GITHUB_TOKEN=`; both show the token on screen. Then, in the same window:

```bash
node "$HOME/.agents/fetchproof/bin/collect-remote.mjs" --repository OWNER/REPO --topic "<topic>" --max-pages 5 --json
```

It waits up to 50 minutes, more than the collector's jobs are given. The run's number is on
stderr before that: if your shell stops the command sooner, `--run-id <n>` picks that run up
instead of dispatching another.

| Exit | Meaning |
|---|---|
| 0 | collected and valid; still does not authorize building |
| 1 | the package is invalid |
| 2 | the run failed, or the package is incomplete - or the watch or the download ended on an answer it could not read, or on a refusal, after which the run may be fine: read the remedy; `--run-id <n>` picks it up again without dispatching another |
| 3 | could not start: no token, bad repository, or no permission - or a dispatch whose answer was lost or cut off, whose run may have started: read the remedy before running again, which dispatches, and pays for, another run |
| 4 | still running when the wait ran out; `--run-id <n>` picks it up again |

**Privacy.** The topic never appears in a run name or an artifact name. It does appear in
the job log, which anyone signed in to GitHub can read on a public repository, and the summary on
the run's page names the host of each page collected. To research
something you would not publish, collect locally, or use a private repository on GitHub Pro, Team
or Enterprise: on GitHub Free a private repository has no environments, which the collector takes
its key from, and a fork of a public repository stays public. The details,
measured rather than assumed, are in the
[kit reference](fetchproof/README.md#collecting-from-github-actions).

## Command reference

Every command runs from inside the project folder. The main ones:

| Command | What it does |
|---|---|
| `doctor.mjs` | machine, project, gate and chain health in one report, with the fix for each problem |
| `new-project.mjs <dir> --topic "..."` | scaffold a project (`--kit` to spell the kit's path another way) |
| `decompose.mjs` | draft the subtopic map, seeded with the universal checklist (`--dry-run` spends nothing) |
| `research.mjs` | collect the plan (`--dry-run`, `--status`, `--depth`, `--refresh-days`, `--force`, `--transport`, `--search-transport`, `--fallback`, `--witness`) |
| `preflight.mjs` | the gate (`--checks`, `--strict`, `--json`; `--check <name>` runs one part of it and says `PARTIAL`, never `PASS`) |
| `brief.mjs` | write the handoff brief |
| `handoff.mjs` | on a builder: did the corpus arrive whole? |
| `audit.mjs` | one pasteable snapshot of a passing corpus (`--zip`) |
| `evidence-context.mjs --unknown U-5` | what one unknown rests on |
| `measure.mjs` | how the citations hold up, as a report |
| `export-warc.mjs` | the captures as one WARC file for archive tools |
| `collect-remote.mjs` | run the collector on GitHub and bring the result back |
| `mcp-server.mjs` | the collector as an MCP server over stdio |
| `install.mjs` | deploy the kit (`--dry-run`, `--into <project>` to bind skills into a project, `--skill-set off` to do without the skill set) |
| `install-hooks.mjs` | install the gates and declare the machine's role |
| `selftest.mjs` | the whole suite, offline |

The full table and the artifact format are in
[`fetchproof/README.md`](fetchproof/README.md#every-command).

**Reading a verdict.** `preflight` exits 0 on `PASS` and 1 on `FAIL`, with or without
`--json`, and 2 when it is called wrongly, such as with an option or a check name it does not
know. A run of some of the checks (`--check`) is not a verdict: it says `PARTIAL`, with
`"pass": false` and `"partial": true` in the JSON, and exits 0 when none of those checks failed
(ADR-0153). A folder holding none of the four gate markers is not gated, and preflight exits 0 there
too; with `--json` it says `"pass": false`, because nothing was judged and no permission to
build was established. A gate marker it cannot look at - a `research/` this user may not search,
an I/O error - is not "none": preflight names the folder, the marker and the error on stderr,
prints nothing on stdout, and exits 2, as audit, brief, export-warc, measure, prior and timeline
do (ADR-0235).

Other commands have codes of their own: `collect-remote`'s are under
[Run the collector on GitHub](#run-the-collector-on-github), and `artifact`'s in the
[kit reference](fetchproof/README.md#the-portable-artifact).

A project has a file of its own beside its corpus, `research/kit.json`. Its `architecture.codePaths` lists the folders and files
whose change needs `docs/ARCHITECTURE.md` in the same commit. A list that is missing or empty means the defaults: `src`, `lib`,
`bin`, `scripts` and `app` (ADR-0008). To watch other paths, name them; no value turns the rule off.

## Machine configuration

`~/.agents/fetchproof.config.json`, or the file `FETCHPROOF_CONFIG` names (below), read by
every command. Every key is optional, and `doctor` warns of one the kit does not read.

| Key | Values | Default | What it decides |
|---|---|---|---|
| `role` | `collector`, `builder` | `collector` | whether this machine may collect; set it with `install-hooks.mjs --role` |
| `transport` | `firecrawl-cli`, `http-keyless`, `browser` | probed | how pages are fetched |
| `searchTransport` | `firecrawl-cli`, `http-keyless`, `serpapi`, `searxng` | the fetch transport, and SerpAPI with it when its key is set | how searches run |
| `evidencePolicy` | `pluralist`, `strict` | `pluralist` | whether a keyless or partial capture, or a claim on a single source, passes the gate with a warning or fails it |
| `serpapiKey` | a key | none | SerpAPI search; the environment variable `SERPAPI_API_KEY` works too |
| `searxngUrl` | a URL | none | a SearXNG instance for search |
| `browserPath` | a full path | the usual install paths | the Chromium or Chrome the `browser` transport runs; read before `FETCHPROOF_BROWSER` (ADR-0088) |
| `failOpen` | `true`, `false` | `true` | what a gate does when it cannot judge: the commit gate when it cannot start (node or the kit missing, a node on `PATH` that does not run, a kit that cannot load), fails before it has found a gated project (a `research/` it cannot read, or a staged list git cannot give at a top level with no gate marker, included), or is stopped by its watchdog - an error while it judges a gated project blocks whatever this says; the edit gate when it cannot read the hook's payload (one that does not parse, or is not a JSON object), cannot tell which file a call edits (an edit tool's call that names none, or a payload that names no tool and no file, where the cwd's project allows it), cannot tell whether the project is gated, or its verdict fails (`false`: answered by `editGate.mode`, not allowed). With `false`, and `editGate.mode` not `off`, `install-hooks.mjs` registers the edit-time gate with `onFailure: "block"` and a 120 s timeout, so a hook that cannot start, crashes or runs past 120 s blocks the edit, where Claude Code otherwise lets it through - on Claude Code v2.1.295 or later; what an older one does with the field is unverified, and on Windows without Git Bash Claude Code blocks a failing hook whatever the posture (ADR-0245). `install-hooks.mjs --fail-closed` sets both; after `failOpen` or `editGate.mode` is changed another way, run `install-hooks.mjs --edit-only` again - `doctor` names a registration the posture does not match. The commit hook reads it at commit time, from the file the commands read - `FETCHPROOF_CONFIG` when that is set, else the one beside `FETCHPROOF_HOME`'s folder when that is set, else `~/.agents/fetchproof.config.json` - so a committer's environment can turn `false` back, as [How it works](#how-it-works) says |
| `editGate.mode` | `ask`, `hard-block`, `off` | `ask` | the Claude Code edit-time gate; `install-hooks.mjs --mode` sets it |
| `editGate.approve` | `true`, `false` | `false` | with `true`, Claude Code does not ask you before an edit that the edit-time gate judged and has no objection to, where the file is below the folder the session works in or in a git repository; your home folder, a folder above it, `/` and a whole Windows drive count as neither, nor under WSL does a Windows profile. Your own ask and deny rules still hold, and it still asks about any other file, and about one that decides permissions or the gates, such as `.claude/settings.json`, a git hook or this file. With `false` the gate says nothing of such an edit, and Claude Code asks as it would without the kit. `install-hooks.mjs --approve on` or `off` sets it, with `--edit-only` where only that gate is installed, and it counts only in the config beside the deployed kit, not in another that `FETCHPROOF_CONFIG` names (ADR-0298) |
| `editGate.settingsPath` | a path | `~/.claude/settings.json` | where the edit-time gate is registered |
| `skillRoots` | a list of paths | `~/.claude/skills` | where the skill is installed |
| `projectSkillDir` | a path inside a project | `.claude/skills` | where `install.mjs --into` writes the skills of a bound project |
| `maxAgeDays` | a number of days | `180` | preflight warns where a `CLOSED` unknown rests on a row retrieved longer ago than this |

**Environment variables.** Each is read when a command or a hook runs, in that process's
environment:

| Variable | What it sets |
|---|---|
| `FETCHPROOF_TRANSPORT` | the fetch transport, before `transport`; a `--transport` flag comes before both |
| `FETCHPROOF_SEARCH_TRANSPORT` | the search provider, before `searchTransport`; a `--search-transport` flag comes before both |
| `SERPAPI_API_KEY` | the SerpAPI key, before `serpapiKey` |
| `SEARXNG_URL` | the SearXNG instance, before `searxngUrl` |
| `FETCHPROOF_BROWSER` | the full path of the browser the `browser` transport runs, when `browserPath` is unset or names no file |
| `FETCHPROOF_ALLOW_INTERNAL_REDIRECTS` | `1` lifts the keyless and browser transports' refusal of a redirect into this machine's network, and of a page there that a search found; `0` holds every request to a public page's rule, so a name you asked for that resolves into it is refused too (ADR-0110, ADR-0155, ADR-0299) |
| `FETCHPROOF_GATE_TIMEOUT` | the commit hook's watchdog, default 120 s (more in the kit's own checkout): a number of seconds, or a number ending in `s`, `m`, `h` or `d`; `0` runs the gate unwatched, and any other value is named and ignored (ADR-0142) |
| `FETCHPROOF_HOME` | the deployed kit, default `~/.agents/fetchproof`: where `install.mjs` deploys, where `install-hooks.mjs` points the gates, and the kit whose gate the commit hook runs |
| `FETCHPROOF_CONFIG` | this config file. Unset, the commands, the edit-time gate and the commit hook's posture reader read `fetchproof.config.json` beside the folder `FETCHPROOF_HOME` names, else `~/.agents/fetchproof.config.json` |
| `FETCHPROOF_INSTALL_STATE` | the install record, default `~/.agents/fetchproof.install.json` |
| `FETCHPROOF_EDIT_GATE_SETTINGS` | the Claude Code settings file `install-hooks.mjs` registers the edit-time gate in and `doctor` looks for it in, before `editGate.settingsPath` |
| `CLAUDE_CONFIG_DIR` | Claude Code's own: the folder it reads in place of `~/.claude`. `editGate.settingsPath` and `skillRoots` default to its `settings.json` and `skills`, so run the installs and `doctor` with the value your Claude Code starts with (ADR-0063). It takes the variable from the `env` of its `settings.json` as well; the kit does not, and there `install-hooks.mjs` and `doctor` name the folder. A value that is not a full path is passed over |

`doctor` reads the files these name, and its `READY` is about them. `FETCHPROOF_HOME` moves
the kit and the config the commands and both gates read, not the install record, the Claude
Code settings, the skill roots or git's `core.hooksPath`: a run meant to describe another
installation sets `FETCHPROOF_INSTALL_STATE` and `FETCHPROOF_EDIT_GATE_SETTINGS` as well, with
`skillRoots` in its config and git's own `GIT_CONFIG_GLOBAL`, and its `READY` then says nothing
about the hooks installed for you. `FETCHPROOF_GITHUB_TOKEN` belongs to the collector on GitHub
([above](#run-the-collector-on-github)), and the test suite's variables are in the
[kit reference](fetchproof/README.md#tests).

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `doctor` reports problems about files or a corpus you do not recognise | it describes the folder it runs in, and that folder is not the project | `cd` into the project, run it again |
| `Cannot find module '...\fetchproof\bin\...'` | a relative path from the wrong folder, or no kit on this machine | use the full path: `node "$HOME/.agents/fetchproof/bin/doctor.mjs"`; if that is not found either, [install](#install) the kit |
| `fatal: not a git repository` | the project folder is not a repository, or the prompt is outside it | `git init` the project, `cd` into it |
| PowerShell: `The token '&&' is not a valid statement separator` | Windows PowerShell 5.1 has no `&&` | one command per line |
| `preflight` fails with `discovery-contract/build-intent` or `no-unknowns` | the contract does not say yet what is being built, or lists no unknowns | write the intent, or add `U-` rows, in `research/DISCOVERY.md` |
| `research.mjs` refuses the plan | `research/plan.json` has neither queries nor urls | fill it in; the shape is under [Run it on a real project](#run-it-on-a-real-project) |
| `preflight` or `handoff` fails with `ledger-missing` | `research/raw/.fetches.jsonl` did not travel; zip and sync tools drop dotfiles | on the collector: `git add -f research/raw/.fetches.jsonl` and push |
| `research.mjs` ends with `Nothing to read came of this run` and exits 1 | every page or search of the plan failed; the lines above say why | correct the address or the words in `research/plan.json`, or wait for the service, and run it again; `--force` asks again for a page that answered 404 |
| the run stops with `credits ran out` and exits 2 | the account it names is empty; `doctor` shows Firecrawl's balance | top up, or add `--fallback` to finish on the free transports, and do the run that the stopped one names |
| `research.mjs` or `decompose.mjs` exits 2 with "builder" | this machine is declared a builder | collect on the collector, or `install-hooks.mjs --role collector` |
| tests print `UNSUP PYTHON-NOT-FOUND` and block | no Python 3.11+ | install it; a green suite without it would claim another ZIP reader agrees and ask none |
| Windows: `git clone`, `checkout` or `add` fails with `Filename too long` | `MAX_PATH` (260): the clone's folder plus the repository's longest paths, under `docs/decisions/`, pass it | clone into a short folder, or `git clone -c core.longpaths=true ...`; in an existing clone, `git config core.longpaths true` |
| the commit gate blocks with "is not staged with them" | in this repository, a declared code path changed without `docs/ARCHITECTURE.md` | update the map in the same commit |

## Supported platforms

**Linux and Windows are supported. macOS is best-effort and untested.** "Supported" means
one thing: the full offline suite runs on that platform in CI on every commit
([`offline-suite.yml`](.github/workflows/offline-suite.yml)).

| | Linux | Windows | macOS |
|---|---|---|---|
| full suite on every commit | yes | yes | no |
| platform behaviour asserted | executable hook bit | LF checkout, `.cmd` argument guard | none |

macOS is excluded on purpose
([ADR-0101](docs/adr/0101-macos-is-best-effort-and-has-no-ci-leg.md)): a CI leg nobody
intends to fix teaches people to ignore red. Requirements: Node 22.22.1+ or 24.13.1+ and Git, with
Python 3.11+ for three tests of the suite. Node 22.13.0 to 22.22.0 and 24.0.0 to
24.13.0 decode windows-1252 pages as Latin-1 (ADR-0159), and behind an HTTPS proxy the kit's own requests
need Node 22.21+ or 24+; `doctor` says so when yours cannot do either.

### What the kit takes for granted

Each of these is a limit that was decided, not a fault that waits to be found:

- **The folders you install into are yours.** The kit runs what stands in its own folder, and in the one `FETCHPROOF_HOME` names.
- **Your account is not in other hands.** Who can write your files can change the hooks, the settings and the ledger with its hashes
  ([How it works](#how-it-works)).
- **A project is on a local disk.** The lock that keeps two collectors apart is not promised on a network drive, NFS or SMB, and
  nothing warns you there ([why](docs/decisions/2026-09-22-wx-lock/research/BRIEF.md)).
- **A lock whose process runs is held.** When a collector died and its number went to another program, the lock stays; the message
  after the wait says how to tell, and you remove the file (ADR-0025).
- **Your proxy resolves the names that it is given.** Behind one, a name this machine cannot resolve is the proxy's to judge, and it may
  reach addresses that this machine cannot (ADR-0118).
- **An address you type as numbers is meant.** The kit fetches a first URL that spells out an address of your own network, with
  redirects held to your settings (ADR-0110, ADR-0155).

## Repository layout

```
fetchproof/              the kit: what install.mjs deploys
  bin/                   every command
  lib/                   the modules behind them
  hooks/, githooks/      the edit-time gate and the commit gate
  skill/                 the research-first skill for Claude Code
  skills/                the role-aware router and the shipped skill set
  template/              what new-project.mjs writes into a project
  recipes/               domain dimensions decompose.mjs adds with --recipe
  panel/                 the page panel.mjs serves
  schemas/               the portable artifact's JSON schema
  test/                  the offline suite
  README.md              the reference: every command, the artifact format, the transports
  START_HERE.md          the operator page a deployed kit carries
  LICENSE                a copy of the one at the root, for the deployed kit
research/                this repository's own corpus (it is gated by its own kit)
docs/
  README.md              the reading map: which document to read for what
  ARCHITECTURE.md        what each module owns, kept current with the code
  adr/                   every design decision, with what it rejected
  decisions/             nested research projects about the kit itself, with their corpora
  measurements/          dated measurements of the kit on real runs
  architecture-history/  what the architecture map used to say, and when it changed
  review-*.md and other dated files: past reviews, audits and build reports
AGENTS.md                the rules every agent follows in this repository
CONTRIBUTING.md          setup, verification and PR guidance for contributors
CONTEXT.md               the domain vocabulary
CHANGELOG.md             what changed in each release
QUICKSTART.md            the GitHub route with one token
START_HERE.md            the operator page, as a scaffolded project receives it
LICENSE, LICENSES/, NOTICE, REUSE.toml   what is under which licence, and whose it is
BUNDLE_INDEX.md, RESEARCH_REPORT.md      the archive this repository was received as, frozen (ADR-0028; renamed once, ADR-0189)
```

## Documentation

- [`QUICKSTART.md`](QUICKSTART.md): the two-minute setup through the MCP server, where the
  agent collects on GitHub and you hand over one token.
- [`docs/README.md`](docs/README.md): the reading map, which document to read for what,
  and in what order.
- [`fetchproof/README.md`](fetchproof/README.md): the reference for every command,
  the portable artifact, the GitHub collector, and the test suite.
- [`AGENTS.md`](AGENTS.md): the rules an agent follows, and the standing protocol for
  changes to the kit.
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md): what each module owns.
- [`docs/adr/`](docs/adr/README.md): why things are the way they are, including what was
  rejected.
- [`docs/decisions/`](docs/decisions/README.md): the research behind each decision about
  the kit itself, one nested project per question, each with its own passing gate.
- [`docs/review-2026-10-04-gap-audit.md`](docs/review-2026-10-04-gap-audit.md): the latest
  audit of the kit against comparable tools, and what it changed; the earlier one is
  [`docs/review-2026-10-03-gap-audit.md`](docs/review-2026-10-03-gap-audit.md).
- [`CHANGELOG.md`](CHANGELOG.md): release notes. The kit is feature-frozen since 0.9.0;
  it takes bug fixes, documentation, tests and vendor updates.

## Contributing

Bug fixes, documentation, regression tests and vendor compatibility updates are welcome.
Start with [CONTRIBUTING.md](CONTRIBUTING.md) for setup, verification, commit reports and
PR guidance. Browse the [good first issues](https://github.com/StepenkoAnatoli/Fetchproof/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22)
and check for an existing fix PR before starting.

## License

The code, tests and documentation are licensed under the
[PolyForm Shield License 1.0.0](LICENSE): you may install, run, modify and distribute the
kit for any purpose, commercial use included, except providing a product that competes
with it. Keep the required notice line with any copy. The one exception is a project that you
made with the kit: you may delete the two licence lines at the end of its `AGENTS.md` and pass
the project on without them. The skills that `--into` puts into it are copies of the kit's and
keep theirs. The reasoning, and the alternatives
weighed, are in [ADR-0130](docs/adr/0130-the-kit-is-licensed-under-polyform-shield-and-its-captures-are-not.md)
and the decision project behind it.

Ten of the shipped skills are under the Apache License 2.0 instead: each of their folders holds
its licence in `LICENSE.txt`, and [`NOTICE`](NOTICE) names the ten and where they come from.

The web pages cached under every `research/raw/` directory are **not** covered by that
licence. They are other people's pages, reproduced as research evidence so that every
claim can be checked against the page it rests on. Copyright stays with their owners, this
repository grants no licence over them, and [`NOTICE`](NOTICE) says which hosts' own
licences permit redistribution with attribution. `REUSE.toml` marks those paths.

> *If you find this project helpful, please consider giving it a ⭐!*
