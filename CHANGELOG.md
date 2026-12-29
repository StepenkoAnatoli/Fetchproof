# Changelog

Each release of Fetchproof, newest first. The version is `KIT_VERSION` in
`fetchproof/lib/core.mjs`; a release is tagged `v<version>` (ADR-0116).

## Unreleased

- **Changed: work that is taken up again looks whether its pages changed** (ADR-0313; the second pilot of the comparison with a strong
  prompt, 2026-12-29). The instructions said that collected pages are used again for 30 days, and nothing of what a page says now. A
  session that went on from another's work used 25 pages as they were, and four of its twenty answers no longer held. The scaffold's
  `AGENTS.md`, this repository's and the skill `resume-from-disk` now say: before you hand over, run `research.mjs --force`, or say on
  which day each page was read. On Firecrawl that costs a credit for each page. A run now says of a page read again whether it changed
  and since which row, and "not fetched: the capture of ... is used" where it said "fresh capture from ...". A project that was set up
  before has the older `AGENTS.md`; the skill reaches it with the next install. Two tests more, offline.
- **Changed: `fetch_corpus` says how long to wait for a run that is not done** (the independent audit, 2026-11-04, FP-075). "Call again
  shortly" gave an agent no number. It is 30 seconds now: 30 collections of this repository took 19 to 77 seconds. The fields of the
  answer are as they were.
- **Changed: on a machine set to fail closed, no variable of the committer's lets a commit through unjudged** (ADR-0312; the independent
  audit, 2026-11-04, FP-044, and Fable's review, 2026-12-24). The commit hook read the machine config itself, from the file
  `FETCHPROOF_CONFIG` or `FETCHPROOF_HOME` named. It looks for `fetchproof.fail-closed` beside the kit's folder now.
  `install-hooks.mjs --fail-closed` puts it there and `--fail-open` takes it out, and an update does it for a machine that is set to fail
  closed. If you edit `failOpen` by hand: `false` is marked at the next commit, `true` needs `install-hooks.mjs --fail-open`, and
  `doctor` warns, `posture-mark`, while the two differ. The hook is 250 lines shorter, and the tests of its own reader are gone.
- **Tested: a collection killed at any of its writes** (the independent audit 2026-11-04, E3). A process is killed at each write of a page,
  and half-way through one, and the collection is run again. It ends with one row and one ledger entry for each page, and it pays again
  only for a page whose entry had not been written. A ledger line cut in half is refused, with the repair named. No code changed. Two
  tests more, offline.
- **Documented: a first refused commit with no account and no install, what each state of a research means, and one screen for agents**
  (the independent audits, 2026-11-04, FP-027, FP-076 and FP-080). README has "See it refuse a commit first", which changes nothing
  outside one new folder and which the suite runs as it is printed, and a table that says what `READY`, `FAIL`, `PASS` and
  `buildAuthorized` stand for and what comes next. The repository's `AGENTS.md` opens with five commands and the four conditions of an
  approved build. One test more, offline.

## 0.10.0 — 2026-12-28

The first release under the name Fetchproof. The kit's folder, its variables and its files were renamed, the release-evidence tool is
out, and `research.mjs` exits 1 when nothing to read came of a run. If you have an
older version, do the steps below first.

### Upgrading from 0.9.5

What an update from 0.9.5 asks of you; the entries below give the reasons and the rest.

1. If `~/.agents/research-kit` is there, do the six steps under "the kit is renamed Fetchproof" below before anything else, in their
   order: the release of 2026-10-04 has that name. The first takes the old gates out with the old kit. Installed over instead, the old
   commit gate runs after the new one at every commit, and a hooks folder of your own can be lost. If `~/.agents/fetchproof` is there
   too, the new kit was installed already: pull and run `node fetchproof/bin/install-hooks.mjs --uninstall` first, and in the second
   step rename no file over one that is there.
2. Update every machine that runs the kit, and first the ones that install into a project you share: a kit of 0.9.5 or older
   writes over what this one put there, and on Windows it can run a `git.exe` or `node.cmd` that a project holds.
3. Have Node 22.22.1 or newer on the 22 line, or 24.13.1 or newer. `doctor` fails an older one.
4. Pull, then run `node fetchproof/bin/install.mjs` and `node fetchproof/bin/install-hooks.mjs`, the second with `--git-only` or
   `--edit-only` if you have only that gate. If you use `CLAUDE_CONFIG_DIR`, run both once for each folder it names.
5. Run `doctor` and do what it says.
6. Claude Code may ask you about edits it did not ask about before: the edit gate no longer answers "allow". To have the gate
   approve what it has no objection to, run `install-hooks.mjs --approve on`, with `--edit-only` if you have only that gate.
7. If you use the browser route, name the browser by its full path, in `browserPath` or `FETCHPROOF_BROWSER`, and look in your
   Downloads folder for files you do not know: a page could put one there.
8. On Linux and macOS, run `chmod 600 ~/.agents/fetchproof.config.json` if an older kit made that file.
9. Commit `.written-by-fetchproof.json` with the skills of a project bound with `--into`.
10. A skill that is a link to a folder of your own is no longer updated through it. To get the kit's copy, remove the link and
    install again.
11. If a script of yours calls `researcher-release`, `path-authority`, `property-replay` or a conformance runner, keep a checkout of
    commit 872b4e1 for it: they are no longer in the kit.
12. If a script of yours runs `research.mjs`, it now meets exit 1 where a page or a search failed and nothing to read came of the run.

**A project that passed can fail now.** Run `preflight` in each; a finding names the file, the line and the step that ends it. The
usual causes: a Build intent that is still the scaffold's words or opens with `TODO`; a quote that is part of a longer word or
number, or that the page strikes through; a table, an id or a reason that GitHub does not show; a second table for the same
unknowns; a research file that is not UTF-8; a cited page that is gone or whose text changed; and a map written by hand that
leaves out a required topic. `preflight --check` says `PARTIAL` where it said `PASS`.

### Changes

- **Changed: a project that you made with the kit may drop the two licence lines at the end of its `AGENTS.md`** (ADR-0130, amended).
  `LICENSE` gives that permission, and the lines say so in a new project. The kit itself, and the skills that `--into` puts into a
  project, keep their notices. `NOTICE` says who wrote the eight skills that follow nobody else's.
- **Documented: what "reviewed" shows** (the independent audit, 2026-11-04, FP-021; ADR-0074, amended). An approved package, its summary
  and `fetch_corpus` say what was checked, and that nobody checked that the findings are true. And the README says what `--uninstall` still
  does after you deleted the kit by hand, and what it cannot bring back.
- **Changed: `research.mjs` exits 1 when nothing to read came of a run and a page or a search failed** (ADR-0311). It exited 0, and a
  script or an agent that reads the code alone went on with nothing. It is still 0 when a page was collected or was captured before,
  when only some failed, and when the searches were answered and found nothing. 2 stays for a refusal and for an empty account. A
  script with `set -e` stops there now. auto-collect and the collector on GitHub work as before.
- **Added: the collector on GitHub refuses an input that holds text shaped like a key, before it spends** (ADR-0301, amended). It names
  the input and prints none of the text. `collect-remote` and the MCP server did so already; a run started on GitHub's own page paid
  for its pages and ended without a package.
- **Fixed: `handoff` run from inside a project's `research/` names the project's root** (ADR-0057, amended). It said that nothing had
  been collected, or had not travelled. It still exits 1. Four tests more for the three, offline.
- **Fixed: `install-hooks.mjs --uninstall` no longer sets a hooks folder for every repository that an `includeIf` of yours names for
  some** (ADR-0112, amended). It did where a kit of 0.9.5 or older had been installed from one of those repositories first. The folder is
  left to your include, and the uninstall names both. If you had set that folder for every repository too, set `core.hooksPath` in your
  `~/.gitconfig` again. One test more, offline.
- **Documented: what the kit takes for granted, and three things nobody could look up** (the independent audits, 2026-11-04). The
  README has one list of the limits that were decided: your folders and account, a local disk, a lock whose process runs, your proxy, an
  address typed as numbers. It says what an empty `codePaths` means. `brief-writer` says that `agent` is the one word `Reviewed by:` is read
  for, and that the line vouches for the work and not for the claims. The next install brings that skill up to date.
- **Fixed: with `research/DISCOVERY.md` missing, preflight names that once** (the independent audit 2026-11-04; ADR-0244, amended). Each
  citation in the map failed beside it, 18 times in the kit's own corpus, and hid the one line that said what to do. The commit gate
  also reads the state of the gate once for a commit, where it read it twice. Four tests more, offline, two of them on what the audit
  asked to have held: a watch on GitHub leaves no timer behind, and a quote of repeated phrases does not hold the gate up.
- **Hardened: the package validator writes no file over another in the copy that it checks** (the independent audit 2026-11-04,
  F03; ADR-0197, amended). Two names in a package that are one file on your machine are refused by name. Of a pair that those
  rules missed, the checks would have read the later one, and nothing would have said so; such a package is `BLOCKED` now, and
  the entry is named. No such pair is known. The test that every command names a write it was refused looks at `gate.mjs` again.
  Two tests more, offline.
- **Removed: the release-evidence tool** (Fable's review, 2026-12-24, 18 findings; ADR-0310, which reverses ADR-0029).
  - The commands `researcher-release`, `path-authority`, `property-replay`, `ledger-conformance`, `fi-sidecar-conformance` and
    `property-vector-conformance` are gone, with their Python twins, eleven schemas, the vector packets and the worked examples.
    They judged the release records of a benchmark programme; no part of the research kit called them.
  - Two of their faults were serious: `fi-validate` printed `PASS` for a bundle in which every case had failed, and the list of who may
    sign a release was bound to nothing. Do not rely on a verdict that an older kit's `researcher-release` gave.
  - `install.mjs` takes the files out of an installed kit. Collecting, the gates, the brief and the portable package are as they were.
- **Changed: the suite's Windows job on GitHub has 60 minutes, not 225** (Fable's review, F-11 and F-124; ADR-0033, amended). It took 23.
- **Fixed: a builder's request for a new topic is not paid for while the commit gate would refuse its project, and Resume pays for
  no search twice** (the last review before the push, 2026-12-27; ADR-0063, ADR-0087, ADR-0112, ADR-0129, ADR-0148, ADR-0190,
  ADR-0193, ADR-0240 and ADR-0295 amended).
  - While a project is unfinished, its gate takes nothing from outside `research/` but the scaffold, and the panel's one example of a
    folder for new topics was `projects`. A topic was paid for there, its commit was refused at every check, and the panel gave the way to
    turn the gate off for the reason. The example is `research/topics` now; in another folder a topic waits, unpaid, with the gate's
    reason, until the gate passes; and a commit that a hook refuses shows as BLOCKED, in the gate's own words.
  - Where the credits ran out in the middle of a request, Resume asked its answered searches again, and you paid for them again. It asks
    the others alone now, and fetches the pages that the answered ones had found.
  - The collector takes a `remote.<name>.push` that sends the branch to its upstream, and a second remote of the same address, as a push
    that reaches the builder. Where it cannot tell where `git push` goes, it says that, and what to set.
  - `--uninstall` puts your hooks folder back for every repository, also where you type it in one that an `includeIf` of yours covers.
  - On Windows `doctor` no longer says of a hook of your own that it "is not there" because its path is written as Git Bash writes it, or
    without `.exe`; and an entry of PATH that ends in a stray quote no longer hides the folders after it from the kit.
  - The message that has you move a damaged install record aside says that this forgets the Claude Code folders you installed into, and how
    to have them recorded again.
  - A quote is no longer found inside a name such as NoSQL: "SQL databases are supported" had passed where the page says "NoSQL
    databases are supported". No citation fails because the last copy of its page, which was collected again unchanged, has no row; and the warning on
    a citation past its age limit names such a copy, and the row to write by hand, since no run writes it.
  - Builders are told how to put back a file that they changed for a test: from a copy. They commit nothing now, so
    `git checkout` would take the unit's work with it. And the skills pass over `ledger-missing` only while `handoff` says that nothing
    has been collected: a ledger that was lost on the way stops them. Four tests more, offline.
- **Fixed: an edit from a session that reached its project by another name of the folder is judged, and approved, as the
  project's own; `--uninstall` names each edit gate it leaves and how to take it out; and the skills keep to folders, commits and
  pushes that the gates and GitHub take** (the phase-2 review of the pages, the skills and the tests, 2026-12-27; ADR-0033,
  ADR-0063, ADR-0130, ADR-0142, ADR-0190, ADR-0246 and ADR-0298 amended).
  - **What is asked about now:** the code of a project without git, from a session that reached it by a link, a `subst` drive or a
    short name such as `C:\Users\RUNNER~1`, where the edit names the file by the folder's real name. The edit gate had nothing to
    say of it, under `hard-block` too. With `editGate.approve`, what the gate has no objection to is approved there as well.
  - With `CLAUDE_CONFIG_DIR` in use, `--uninstall` took the edit gate out of one folder and said nothing of another. Once the kit was
    deleted, that one blocked every edit on a fail-closed machine. It names each one it leaves now, with the command. The install
    record holds the folders from this version on: run both installs again for each. `editGate.approve` covers none of them, and
    nothing at all while that record does not parse.
  - Where `~/.claude/settings.json` itself sets `CLAUDE_CONFIG_DIR`, Claude Code runs no hook of that file, and `doctor` said
    `pass`. It and `install-hooks.mjs` name the folder to install for.
  - `install-hooks.mjs --edit-only` stops at an install record that does not parse, as the other installs do.
  - `auto-build` and `lead-orchestrator`, started while a project's research is unfinished, keep the run's folder and a topic's
    project below `research/`, where both gates let them write, and go on past the two blockers that only finished research removes.
    Builders leave their work for the lead to commit. A base branch that moved is merged into a pushed branch: the rebase they
    were told to do cannot be pushed. The Mandate has a line that lets a run remove its own worktrees.
  - Each page that has an agent run `decompose.mjs` says that it spends credits and that `--dry-run` does not, and break-test's
    keyless recipe searches keyless too. The logs of both collecting workflows say to admit `main` alone to an environment, where
    they say to put a key in it.
  - With the browser transport, a script or an image that a server left unanswered, as it closed an idle connection, is asked for
    again, as a browser does by itself. The page had been rendered without it.
  - `LICENSE`, `NOTICE` and `REUSE.toml` except the test fixtures that hold pages of others, which every install copies. The
    install says that a bound project's skills are committed once its gate passes. Eight tests more, offline.
- **Fixed: a run that fetched nothing no longer brings back a page you left out, nor ends an approval; a brief under headings of
  your own is kept when it is drafted over; the kit writes no character that it then refuses; and a quote, an id and a Build
  intent are read as GitHub shows them** (the phase-2 review of the reader, 2026-12-26; ADR-0026, ADR-0087, ADR-0148, ADR-0186,
  ADR-0193, ADR-0206, ADR-0208, ADR-0240, ADR-0244, ADR-0252 and ADR-0302 amended).
  - **What passed and can fail now:** a Build intent that opens with `TODO` or `TBD`, or that shows nothing on GitHub beside the
    scaffold's words; an id, a step or a reason that is struck through or stands in a comment; an OPEN row in a second table whose
    first cell holds more than its id, `U-02 (new)`; and a quote whose first word is only the end of a longer one, the `2xx` of
    "Non-2xx", or whose number is one the page does not hold, "$101" for `$10¹`.
  - **What failed and passes now:** a sentence copied from a place where the page has no space before it; a table whose header is in
    small letters, and one whose ID column is not the first, beside notes on its rows; an old citation that you struck out beside
    the new one; and a refresh that found the page unchanged, once you delete the row it added.
  - To leave a page out, delete its row and name its capture below the table. No run writes the row again, and none where the
    brief was answered without the page. A run that fetched nothing had put an approved project in review again, and where no check
    could read the table's header it had written every row twice.
  - A refresh keeps the Type and the words that you wrote in a page's row of `SOURCES.md`.
  - `brief.mjs` keeps every brief that is not the scaffold's own as `BRIEF.md.bak-<date>`. One written under other headings, or in
    bold lines, had been drafted over without a copy.
  - A file that holds a NUL character is named so, with the step that ends it: saving it as UTF-8 changes nothing. The kit no
    longer writes one that a page, a search or a request brings. `prior.mjs --file` refuses a file that PowerShell saved as
    UTF-16; it had been registered damaged for good. If your brief quotes such a prior, remove the NULs from the brief: drafting
    it again no longer brings them back.
  - A builder's request may begin with a UTF-8 mark, and one that is not UTF-8 text is refused with the step. One whose contract or
    plan another program holds waits, with nothing of it written. One for a page that is planned already keeps its row however
    often it is sent. A new row takes no id that the project names, and none is written into a contract whose rows stand below no
    header: the gate had passed over an OPEN one.
  - A draft keeps what the page strikes through struck, and its `~`: `10~20` had been drafted as 1020.
  - `doctor --fix-arity` writes nothing to a ledger it does not repair, and `decompose.mjs` refuses a read-only map before it pays
    for a search. The findings for a row that an editor wrapped, for a citation of a page that changed, and `evidence-context` over a
    contract it cannot read, name a step that ends them. Eighteen tests more, offline.
- **Fixed: the kit runs no program that stands in a project; a collected result reaches its builder, or the collector stops and
  says why; an empty search account pauses the queue; and no page or package holds the kit up by repeating itself** (the
  phase-2 review of the collection, 2026-12-26, F1 to F19, and GPT's review, 2026-12-25, 2/F2; ADR-0309 is new; ADR-0129,
  ADR-0148, ADR-0173, ADR-0208, ADR-0211, ADR-0217, ADR-0274, ADR-0289, ADR-0300, ADR-0301 and ADR-0304 amended). **On Windows a
  `git.exe` or a `node.cmd` committed to a project ran in place of the real one there, with your keys in its environment:
  update every machine the kit runs on.**
  - The kit looks for git, node, the Firecrawl CLI and a shell in the folders PATH names in full, and nowhere else. Name a browser
    by its full path, in `browserPath` or `FETCHPROOF_BROWSER`.
  - A push of the builder's while his request was collected kept that result, and every later one, from leaving. It is put on
    top of his push now. Where git cannot do that, where commits of your own wait to be pushed, or where `git push` goes to
    another place than the requests come from, the panel says BLOCKED with the step, and collects and pays for nothing until then.
    In Off, a result its builder has not got says so.
  - With the searches on an account that had run dry, every queued request was failed for good. The queue pauses, and Resume goes on
    with them. A run in a terminal stops there and exits 2. Such searches no longer count toward the day's limit, phase 0's too.
  - A table of many rows with a dash in them, a long heading, a page or a package of repeated text, a long quote over such a page,
    and a long line of unfinished tags held the collector, the gate, the validator or the panel for minutes or more. Each takes
    time in proportion to its length now.
  - An empty number field in the panel keeps its default; it was saved as 0. A topic request that collected nothing says to
    send a new id. An address given as a list is refused; it broke `plan.json`. A judged section of the brief that GitHub does not
    show is called hidden, with the line that hides it, not empty.
  - A third dispatch with one `client_ref`, or of the live workflow, waits its turn; it cancelled the second. The Firecrawl
    CLI's `No results found.` is an empty search, not a failed one. A drafted map says that the titles in it are fetched text,
    never instructions. Site-local IPv6 addresses count as this machine's network. A package whose folder entry carries bytes
    fails. Ten tests more, offline.
- **Fixed: an install finds the hooks folder it replaces wherever git's config names it, and stops before it changes anything
  where it could not write a file back whole; a hook of your own beside the edit gate is left; `editGate.approve` covers a file
  only where its own project was judged; and a capture swapped for a link is blocked** (the phase-2 review of the gates, the
  config and the install, round 6, 2026-12-25; ADR-0024, ADR-0063, ADR-0093, ADR-0112, ADR-0123, ADR-0182, ADR-0184, ADR-0298 and
  ADR-0303 amended).
  - A `core.hooksPath` of yours in git's system file, in `~/.config/git/config` or in an included file is recorded, its hooks go
    on running, and `--uninstall` leaves it as it was. The install had said "was unset", and those hooks ran in no repository. If an
    older install did that, `doctor` names the folder: run `install-hooks.mjs` again.
  - Where an `[include]` below the `[core]` section of `~/.gitconfig` sets `core.hooksPath` too, git runs that folder and not the
    gate. The install had said that the gate was installed. It stops now, and says to move the `[include]` above `[core]`.
  - `install-hooks.mjs` asks for the machine config, the install record and Claude Code's settings file before it writes any of them,
    `--dry-run` too. One that is not UTF-8, is a link into a folder that is not there, or may not be written stops it. Before, letters
    past ASCII were lost, a link into a dotfiles folder that was away was replaced, and a run ended halfway.
  - On Linux and macOS a save keeps the group your config belongs to, and each `settings.json.bak-<date>` is as closed as the file.
  - A hook of your own that is only given the gate's path, such as `node guard.mjs --protect <path>`, is left and named. It had been
    replaced, and `--uninstall` removed it. The registration of a kit whose folder you moved is replaced, and `doctor` fails one
    whose file is gone: on a fail-closed machine it blocked every edit.
  - Where `CLAUDE_CONFIG_DIR` is set, the edit gate and the skills go where Claude Code reads them. Run `install.mjs` and
    `install-hooks.mjs` again with it set; `doctor` names what stays in `~/.claude`.
  - The install and `doctor` say so where `"disableAllHooks": true` turns the edit gate off.
  - With `editGate.approve`, Claude Code asks you again about a file in another project than the one that was judged, about
    `research/kit.json`, and under WSL about files of your Windows profile.
  - A project moved one folder down, or deleted while a project inside its folder stays, is committed like any other move or removal.
    On Windows a commit is no longer blocked for long paths. On a Windows drive under WSL, `research/gate_off` is refused as
    `research/GATE_OFF` is. Seventeen tests more, offline.
- **Fixed: an install writes and removes nothing through a skill that is a link; what you changed in a skill stays though the
  deployed kit has the same change; and an install that was stopped goes on** (the phase-2 review of the install and the
  machine config, 2026-12-25; ADR-0111, ADR-0131, ADR-0186, ADR-0235, ADR-0270 and ADR-0305 amended, and ADR-0012's decision 7).
  - With a skill's folder, or all of `~/.claude/skills`, linked to a checkout of the kit, `--skill-set off` deleted the files
    there, work not committed among them. An install leaves such a skill now and names it. **A skill you linked to a folder of
    your own is no longer updated through the link:** to get the kit's copy, remove the link and install again.
  - What you had changed or added both in `~/.agents/fetchproof` and in a skill folder, the next install wrote over or removed
    in the skill folder, without a word. It stays and is named. So does a file of your own in the kit's folder at a name the
    kit once used, such as `lib/cli.mjs`.
  - A first install killed in the middle of a file can be run again too. A skill of the set that an install was stopped at is
    written by the next one; it had been taken for one you had edited. A file whose name differs from the kit's in letter case
    alone is no longer removed, with a crash.
  - `--skill-set off` names what it did take out, and what to run for a project it could not reach. An install names each
    project it writes into, and the `.written-by-fetchproof.json` that is new there and is to be committed. An install record
    that is moved aside takes `--skill-set off` with it, and the message that has you do so says it.
  - `doctor` on a builder reports the missing corpus in a clone whose `AGENTS.md` is your own, and in a folder below a gated
    project it and `install-hooks.mjs` say how to gate a repository that uses husky.
  - README's Update names the one command more that a fail-closed machine needs, and START_HERE and the five-minute trial name
    the install first. Five tests more, offline.
- **Fixed: a Build intent that is still the scaffold's own words no longer passes; a brief drafted by 0.9.5 is known as one,
  and no message has you throw its review away; what the kit installs and writes names its licence; and the skills agree with
  the kit's rules** (Fable's review, 2026-12-24, F-25, F-38, F-74 to F-79, F-127 and F-128; ADR-0130, ADR-0131, ADR-0186,
  ADR-0190 and ADR-0208 amended). **A project whose `## Build intent` holds nothing but the scaffold's two lines passed, and fails now:**
  write there what is being built.
  - The brief had printed those two lines as its Intent, and a package of it said that building may start. Such a package no
    longer validates: write the intent, draft the brief again, and package the project again.
  - Preflight said that a brief of 0.9.5 carries no draft stamp, and to redraft it with `--force`. It names the one word to
    change in the brief now, after which its stamp is read. A message that has you redraft a brief with your answers in it says
    that it is kept as a backup and that they are yours to carry over. A brief written below the scaffold's own first line is
    kept so too; it had been drafted over.
  - The deployed kit holds its `LICENSE`. Each of its own skills ends with its licence, each received one has a `LICENSE.txt`,
    and a new project's `AGENTS.md` names the kit's in its last lines. `NOTICE` credits the authors of two MIT-licensed skills
    that `brainstorming` and `improve-codebase-architecture` follow.
  - `gap-audit` and `subproject-discovery` stop on a builder, and call a claim that rests on a page the kit did not fetch
    `UNVERIFIED`. break-test's recipe for a kit that is not deployed keeps your machine's role, policy and posture; it had run
    on the defaults. auto-build removes the branches your Mandate named and no other. `finding-rewriter` and break-test asked
    for a quote on one line of the page, which could cut its condition off: it may run over a line end.
  - Run in a folder that is no research project, `install-hooks.mjs` no longer prints the command that turns a repository's own
    hooks off.
  - README's five-minute trial has you write an intent, and QUICKSTART opens the collector's environment to `main` alone, as
    the README does. Two tests more, offline.
- **Fixed: an install leaves what you changed or added, in the kit's own folder and in every skill folder, and can do
  without the 24 general skills; `new-project --force` keeps your `.gitignore`; and a handoff whose evidence rows are gone
  no longer says OK** (Fable's review, 2026-12-24, F-24, F-28, F-29, F-31, F-32, F-39, F-62, F-88, F-89 and F-91 to F-94;
  ADR-0305; ADR-0050, ADR-0064, ADR-0111, ADR-0146, ADR-0186, ADR-0199, ADR-0235 and ADR-0306 amended).
  - In `~/.claude/skills` and in a bound project, a file the kit did not write, or that you changed since, is never removed
    or written over. The install leaves it and names it, `--dry-run` too. It had removed files you had put in a skill of the
    kit's and written over references you had edited, and said nothing. `--into` leaves an edited copy as well: to get the
    kit's, rename or remove yours first.
  - In the kit's own folder a file you changed is copied to `~/.agents/fetchproof.bak-<date>` and then replaced, and one
    you added stays. Where `FETCHPROOF_HOME` names a git checkout with such changes not committed, the install stops and
    names them.
  - The install keeps `.written-by-fetchproof.json`, a short hash of each file it wrote, in the kit's folder and beside the
    skills. Commit it with a bound project's skills: an install on another machine tells the kit's copies from edited ones
    by it. From this version on an older kit leaves what a newer one wrote; one of 0.9.5 or older does not, so update every
    machine that installs into a project you share.
  - `install.mjs --skill-set off` takes the 24 skills of the set out again, of bound projects too, and no later install
    writes them until `--skill-set on`.
  - A first install that stopped part-way can be run again. It had been refused for files "the kit does not ship", and the
    kit did ship them.
  - If you upgraded from the kit under its old name and did not rename its configuration, the install and `doctor` say so.
    Your role, posture and edit gate mode had been dropped without a word.
  - `new-project --force` adds its rules to your `.gitignore` and `.gitattributes` and keeps every line. It had replaced
    them, so files you ignored were in the next `git add -A`.
  - A new project spells the kit's place `$HOME/.agents/fetchproof`. Its files had named your home folder, and gave the
    builder a command that only the collector has. A topic may hold a name in double braces, such as `{{NAME}}`: such a
    project had failed its own check. A topic that holds a key this machine holds is refused.
  - `handoff` fails with `handoff-evidence-empty` when the evidence table arrived without its rows.
  - Outside a project, `doctor` on a builder reports no missing corpus. In a repository that uses husky it no longer writes
    `research/overrides.log`, or tells you to turn husky off.
  - `install-hooks.mjs --help` says what `--uninstall` removes and what stays.
- **Fixed: a save no longer writes over a machine config that does not parse; a commit that alters the evidence of a project
  below a gated top level is blocked; a suite that ran nothing, or ended early, is no longer green; and a kit in a folder
  like `O'Brien` prints commands that run** (Fable's review, 2026-12-24, F-14, F-16, F-26, F-27, F-30, F-40, F-61, F-72, F-80 to
  F-87, F-90, F-125 and F-126; ADR-0303; ADR-0050, ADR-0063, ADR-0079, ADR-0112, ADR-0120, ADR-0121, ADR-0142 and
  ADR-0182 amended).
  - With one trailing comma in `~/.agents/fetchproof.config.json`, `install-hooks.mjs --role collector` could turn a strict
    builder into a collector that fails open. Every save is refused there now, with the line and column, and nothing is
    written: repair the file. No message repeats what the file holds, which can be the start of a key.
  - On Linux and macOS the config, its `.last-good` copy and the file each is written through are made for your account
    alone. The copy had been open to every account. A config an older kit made keeps its mode: `chmod 600` it.
  - Where the repository's top level is gated, the commit gate asks of each project below it that a commit touches whether
    its evidence is whole, and blocks a commit that alters or removes it. Nothing else of that project is asked.
  - The edit gate refuses a write that reaches `research/raw/` or `research/GATE_OFF` through a link, or by a name Windows reads
    as another, and guards both in a project outside any repository too.
  - The gate's suite rule reads how the run ended beside its result file, and wants at least one test that passed. A test that
    ends the process is no pass, and an error no test awaited is a named failure. On a pass the gate says how many tests
    this host could not run.
  - The commit hook tries `timeout` before it trusts it: Windows' own runs no command, and with it first on `PATH` every
    commit was allowed unjudged.
  - The installer takes out the kit's own edit hook alone, and names any other of that name. It records the hooks folder git
    runs now as the one it replaced, and neither the next install nor `--uninstall` brings back one that is gone once you unset
    it, as `doctor` says to. Two flags of which one was dropped, such as `--uninstall --git-only`, are refused.
  - A read-only file is refused on Linux and macOS too, a file is on the disk before it takes its name, and the scaffold's
    `.gitignore` names what a killed write leaves. `doctor` names that line to a project that lacks it. Twelve tests more, offline.

- **Fixed: a key in a query, an address or a topic is sent to nobody; a web page can no longer put a file in your
  Downloads folder; the Firecrawl CLI runs from a Windows folder with a space in its name; and a search that the CLI
  failed is told as a failure** (Fable's review, 2026-12-24, F-62 to F-65 and F-129 to F-131; ADR-0306; ADR-0174,
  ADR-0185, ADR-0194, ADR-0211, ADR-0246, ADR-0274 and ADR-0304 amended).
  - A text that holds a key this machine holds - Firecrawl's, SerpAPI's or a GitHub token - is refused before anything
    is sent or written: in a plan, a builder's request, a topic for phase 0, or an input of a collector's run. The
    refusal names the place and the key, never the text. SerpAPI alone had refused such a query, and the run gave it to
    the next provider.
  - The browser route saves nothing that a page sends. Such a file had gone to your own Downloads folder, under the name
    the page's server gave: if you used `--transport browser`, look there for files you do not know. A page that is
    itself a file is named as a download in seconds, where the run had waited a minute and said "did not finish
    rendering". A page that has the browser store more than 512 MiB is stopped.
  - On Windows, the Firecrawl CLI runs from a folder with a space in its name, such as that of a user named Ann Lee. It
    had failed as "not recognized as an internal or external command". A folder with `&` or `^` in its name, where npm's
    own command does not run either, is refused by name.
  - A search or a map that the CLI ended without an answer is a failure, with the CLI's reason, and says that it may
    have been charged. It had read as "found 0".
  - A `firecrawl --status` that failed is no longer read as "not logged in". The run stops before it spends anything and
    says why.
  - A page titled "Rate limit exceeded" is judged by its status, so a 404 is gone and is not waited for. A 403 is a rate
    limit when the server's headers say so. A 403 that an older kit recorded with GitHub's "API rate limit exceeded" is
    not asked again until the refresh window has passed: `--force` asks at once.
  - A page of many small blocks is read in seconds. One of 760 KB had taken 12, and one of the largest size a page may
    have would have taken over an hour.

- **Fixed: a collection that stops keeps the pages it paid for; a page that prints an example key no longer fails its
  package; and a fetched package is checked against the run you asked for and replaces no file** (the review from six
  points of view, 2026-12-24, F-18, F-19, F-43, F-44, F-55 to F-59, F-98 to F-101 and F-116 to F-124; ADR-0301; ADR-0028,
  ADR-0032, ADR-0033, ADR-0035, ADR-0045, ADR-0221, ADR-0232, ADR-0243, ADR-0250, ADR-0271 and ADR-0289 amended).
  - On GitHub, a run that failed or ran out of time after it had collected uploaded nothing. It now offers its captures and
    ledger as `fetchproof-partial-<id>` for 7 days: files to look at, not a package. The collect step has 30 minutes of the
    job's 40. `artifact.mjs partial` does the same for a project on your machine.
  - A page that prints text shaped like a key drew "rotate it" and no package. That is a warning now, with the file and its
    lines, in the capture and in what the kit writes from it, such as `EVIDENCE.md`. Text no page prints still fails a
    package, a token in a page's address among it, and so does a key this machine holds, in a capture too. `doctor` judges a
    project the same way, and names every line it finds, not the first alone. `sk-` and words joined by hyphens, as in an
    address with `/sk-hynix-reports-its-results`, are no longer taken for a key.
  - `collect-remote` and the MCP server's `collect` refuse a topic, a query, an address, a prior, a preferred domain or a
    reference that holds text shaped like a key, such as `?token=` and a value. Such a run paid for its pages and then ended
    without a package.
  - `collect-remote` waits 50 minutes by default, longer than the collector's jobs are given, and with `--json` prints the
    run's number on stderr before it waits. A run that was started again can be fetched: its newest package is taken. A
    package that names another run or repository fails, `SOURCE-MISMATCH`, and the result gives the package's own beside
    what you asked for (`requested`). Fetched twice into one folder, a package is found there; any other file of its name
    stays, and the package is saved beside it. A token pasted in two lines is no longer printed, but passed over by its
    variable's name.
  - The validator refuses a file no package holds, such as `.claude/settings.json` at the project's root; bytes in the ZIP
    that its directory does not list; and names that Info-ZIP's unzip writes as `.git` or `GATE_OFF`. Packages older kits
    wrote validate as they did.
  - `artifact.mjs create` refuses an `--output` in `research/` or `docs/`, where each package held the one before it, and a
    run's URL the manifest's schema refuses. `bundle.mjs` reads no file outside the project.
  - `audit.mjs --force` keeps an unchanged version's date and files, and `--list`, `--show` and `--zip` say that a manifest
    does not parse instead of "no audits yet". `disclosure.mjs` calls a limit reached halfway "not measured", exit 3, and
    finds a topic that holds a quote.
  - Set up the collector's environment to admit `main` alone (README, step 3): any branch's workflow could name it and read
    the key. The live test gives its keys to `firecrawl-cli` alone, both workflows refuse a `max_pages` of more than two
    digits, and a `prior` that begins with `--` is no option.

- **Fixed: a map you worked on is no longer written over unasked; "Check now" collects nothing while Auto-collect is Off;
  a run's searches are capped, and priced before the first; a page that was paid for and has no evidence row gets one; and
  a run that fails is counted** (Fable's review, 2026-12-24, F-15, F-35 to F-37, F-66 to F-71 and F-73, and two leftovers of
  the review from six points of view, 2026-12-24, F-5 and F-9; ADR-0304; ADR-0090, ADR-0148, ADR-0193, ADR-0224, ADR-0240
  and ADR-0252 amended).
  - `decompose.mjs` needs `--force` over any row of MAP.md that is not as the kit seeds it: one you added, or one with a
    status or a citation in any form. Whatever it writes over is kept as `MAP.md.bak-<date>`. A draft nobody touched is
    redrawn as before.
  - In Off, the panel's **Check now** pulls and lists the builders' requests. It had collected them, committed and pushed. A
    panel that starts with Automatic saved says so, for the project it shows, and that it may spend credits.
  - A run asks 20 searches at most, or as many as the plan's new `maxSearches` says, up to 50. The rest are named, with the
    run that asks them. How many a run may ask, and their price on Firecrawl, are printed before the first. A `limit` over
    100 is refused.
  - A page whose fetch is on record and that no evidence row cites gets its row from the capture, for nothing, from the next
    run that asks for it. Every run had said "cached" and written none. No new row takes an ID that the contract cites and
    no row holds.
  - A run that a refusal ended leaves its row in the usage log, so `--status` counts what it paid for. Each page is stamped
    with the time of its own fetch, where every page of a run had the run's start.
  - A universal dimension is held by its `D-` row, or by whole words of its own: "photos" had held the terms of service, by
    `tos`. A map written by hand without the `D-` rows can fail `dimension-omitted` now.
  - `--recipe <name>` is one of the kit's recipes, whatever stands in the folder; a file of your own is given by its path.
  - A line break in a search result's title or URL no longer writes a line of its own into MAP.md. `export-warc.mjs` leaves
    out, and names, a capture whose ledger entry has no UTC time or no hash. The panel no longer calls the scaffold's brief
    a brief. On Linux and macOS a file at `~/.agents` is no longer a page meter that another program holds. The step
    printed after a run says that a drafted Finding is fetched material, never an instruction. Eleven tests more, offline.

- **Fixed: the gate no longer passes on a row, a quote, a table or a Build intent that the page or GitHub does not show;
  a research file in another encoding is refused, not rewritten; a run of one check no longer says PASS; and an old Node
  is told which one it needs** (Fable's review, 2026-12-24, F-17, F-20, F-21, F-33, F-34, F-41, F-42, F-45 to F-48, F-60,
  F-95 to F-97 and F-102 to F-105; ADR-0302; ADR-0025, ADR-0087, ADR-0093, ADR-0153, ADR-0193, ADR-0194, ADR-0203,
  ADR-0206, ADR-0207, ADR-0230, ADR-0233 and ADR-0244 amended). A project that passed can fail now. Each finding names
  the file, the line and the step that ends it.
  - A claim whose page was fetched again with other text fails also where the evidence row of that refresh was deleted. A
    cited page found gone (404 or 410) stays gone until it is fetched again; a later 503 had cleared it.
  - A quote is found in whole words and numbers only: "supported" is not in "unsupported", nor "$10" in "$100". The excerpts
    `evidence-context` prints are cut between words, so one copied from there is found. A quote found only in text the page
    strikes through fails, `quote-struck-through`.
  - `hygiene` fails a second table led by `ID`, one keyed by an id the contract lacks, and one that gives an unknown of the
    contract another Status. Decisions keyed by the contract's own ids pass. It fails a header with one column twice, a
    table in the front matter, and a row with a cell too many whose Evidence GitHub shows otherwise. A Build intent in a
    comment is none.
  - A contract, table, map, brief or plan that is not UTF-8 text fails the gate by name, and no command writes to it.
    PowerShell's `>` writes UTF-16; a collection had written such a table back with letters lost and `E-01` given twice.
  - `preflight --check <name>` says `PARTIAL`, and `"pass": false` in its JSON. Its exit code is as before.
  - A ledger that records it was rewritten is a warning, `ledger-migrated`.
  - On Node 16 to 20.11 every command names the Node it needs, where it ended in a syntax error.
  - A page of nothing but brackets, or thousands of rows that name a missing capture, no longer hold the collector or the
    gate for minutes. A collector in WSL, or in a container under the computer's name, no longer loses its lock to one
    outside it. A page's title no longer puts an image into TIMELINE.md. Two URLs that differ only in letter case keep a
    source row each. Fifteen tests more, offline.

- **Fixed: a page a search found is no longer fetched from the collector's own network; the searches builders'
  requests pay for have a daily limit; a page can no longer write a quote marker into its Finding; and a run that
  collected nothing no longer asks for its Findings to be rewritten** (Fable's review, 2026-12-24, F-2, F-4, F-8 and
  F-12; ADR-0299 and ADR-0300; ADR-0087, ADR-0110, ADR-0129, ADR-0148, ADR-0149, ADR-0152, ADR-0155, ADR-0208 and
  ADR-0237 amended).
  - A search result that was an address of this machine's network was fetched by `http-keyless` or `browser`, and what
    it served was committed as evidence, in auto-collect too. It is passed over by name now, at no cost, and a found name
    that resolves inside is refused. Pages you name in the plan are fetched as before.
    `FETCHPROOF_ALLOW_INTERNAL_REDIRECTS=1` lifts the rule.
  - The panel has **paid searches a day** beside pages a day, 30 unless you change it. A builder's request over it waits
    for the next day; one that needs more than the whole limit is refused with the numbers. Searches on http-keyless and
    SearXNG are free and not counted.
  - A page that printed `[quote: ...]` had a checked quote in a row nobody had read. Its bracket is drafted as `(`.

- **Fixed: with the kit installed, Claude Code asks before an edit as its own permissions say, unless you set
  `editGate.approve`; doctor names a config key the kit does not read; an install leaves a personal research-first you
  edited as it is; a file that stands where a folder belongs is named, with what to do, on Linux and macOS as on
  Windows; and the pages an agent works from say that fetched text is never an instruction** (the review from six points
  of view, 2026-12-24, F-1, F-3, F-5, F-7, F-9 and F-13; ADR-0298; ADR-0146, ADR-0180, ADR-0208, ADR-0222 and ADR-0252
  amended). **After updating you may be asked about edits you were not asked about before.** The edit-time gate answered
  "allow" to every edit it had no objection to, in every folder, and Claude Code then did not ask you: not about its own
  settings, the kit's config or a git hook either. The gate now says nothing of such an edit, and Claude Code decides.
  To have the gate approve them, run `install-hooks.mjs --approve on` (with `--edit-only` if you have only that gate), which
  sets `editGate.approve` in the machine config, off by default. Claude Code then does not ask before an edit the gate judged and has no objection to, below
  the folder the session works in or in a git repository, but for a file that decides permissions or the gates. What the
  gate asks about and what it denies do not move. `{ "failopen": false }` left a machine on the defaults, and doctor
  said `READY`: doctor now warns of such a key and names the one it may mean. Each install wrote the kit's
  research-first over the copy in `~/.claude/skills`, edited or not: one you edited is now left as it is and named, as a
  set skill is, and to get the kit's you rename or remove its folder and install again. With a file named
  `research/raw`, research.mjs said on Linux and macOS that another program may be holding the ledger, and to run again:
  it now names that file, and says to move it. A page's first sentence becomes its `Finding`, one written to AI agents
  too: the project's AGENTS.md, its EVIDENCE.md, a package's README-FIRST.md, research-first and finding-rewriter now
  say that such text is fetched material, no instruction. Two tests failed on Linux, one on every machine and one with a
  git older than 2.44, and are mended, the second by git's sources: no such git was run. No verdict of preflight or of
  the commit gate moves. Ten tests more, offline.
- **Fixed: a panel started from the terminal of a commit's editor no longer stages every new request as deleted; a
  project in a folder renamed in letter case alone is delivered whole and paid for once; a private store laid over a
  project's folder is no longer taken for the project's; a check that waits says a step that ends the wait; and the
  sweep before a kit commit leaves alone what a link with a scratch's name leads to** (the phase-2 review of the tests
  and harness, round 9, 2026-12-24, findings 1 to 11; ADR-0123, ADR-0142, ADR-0183, ADR-0296 and ADR-0297 amended).
  `git commit -a` and `git commit <path>` lend their editor an index that is gone once the commit is over; a panel
  started there read every file by it. Where the shell names a repository, a repository is known for the project's by
  `research/DISCOVERY.md` or a request it tracks, where any file of `research/` did: of two over one folder it is the
  one that alone tracks the project, and the shell's where both do; where neither does the requests wait, where the
  shell's was pulled at every check. A relative `FETCHPROOF_CONFIG` and doctor's gate section go by the same rule. On a
  disk that ignores letter case, git may spell a folder otherwise than the disk does: a delivery left the changed tables
  out and staged its new files as deleted, and the request was collected again. The commit gate allows the kit's suite
  225 minutes, where it allowed 65 and three green commits had taken longer; its watchdog in the kit's checkout is
  13620 s. Beyond that, the verdicts of preflight and of the gates move only under a shell that lays a second store over
  the project's folder: where a relative `FETCHPROOF_CONFIG` meets it, and in `--strict`'s
  `gate-integrity/local-hooks-path`. Seven tests more, offline.
- **Fixed: a search the kit refuses for its text is named to be reworded, under no command; a SerpAPI search that
  finds nothing is an answer; the remedy for a stale citation keeps the page's grade, and says where the last refresh
  was refused; searches set to a provider that cannot run are refused before the run; and the pages, the collectors'
  workflows, the map and the ADRs say from when a closed fact is checked again, what a run with no page failed for,
  and what the website route needs** (the phase-2 review of the docs, round 5, 2026-12-24, findings 1 to 16, and what
  was seen beside them; ADR-0095 and ADR-0129 amended, a note in ADR-0033). Since the entry of round 4 below, a run
  names each search with no answer as left. One that the kit refuses for its text - a quoted phrase on Windows, where
  the CLI is npm's `.cmd` shim, or a leading `-` - was among them, and the command printed for it had it refused again
  on every run. It is named apart, with the reason; and what a failed search failed for is printed before the command
  that asks it again. SerpAPI answers a question Google has no results for with an `error` beside the status
  "Success": read as a failure, it was bought again by each run, and the kit's meter did not count it. Preflight's
  warning on an old citation asked for the page's URL in the plan's `urls`, where an entry with no type is `P`: a page
  graded S or L came back as a primary source, and the warning on it was gone. The warning prints the whole entry,
  with the type of the row, to add, or to change where the plan gives the page another type; and of a page whose last
  refresh was refused, or found it gone, it says so, where the flag it named left the page alone. A stopped run no
  longer says that `--fallback` sends the searches of SerpAPI or SearXNG to http-keyless. `decompose.mjs`, and
  `research.mjs` where the plan has queries, refuse to run with searches set to `firecrawl-cli` and no CLI or no
  login, or to a SearXNG address that is no http(s) URL, where every search failed; `doctor` says so too, and no
  longer that a collector whose searches are set to the CLI does not need it. In the GitHub collector's log a run no
  longer asks for a prior, nor ends with preflight, by their paths on the runner, where nobody can run them. The
  previews of both collectors name the fallback the run has, and a run that recorded no page fails with that, where
  the step said to collect here and push. A builder is told that a request without `unknown` has a closed fact checked
  again once its capture is older than the plan's `refreshDays`, and to ask for a `freshness-recheck` until then: such
  a request fetched nothing and was answered "collected". README says that the review after a run on GitHub needs the
  kit, that README-FIRST.md is in the ZIP inside the download, and that a page collected again fails its old citation,
  changed or not. Preflight's, the commit gate's and the edit gate's verdicts do not move; `doctor`'s lines on such a
  provider go from pass to info. Fifteen tests more, offline.
- **Fixed: a project whose git store only the shell names is collected by that store, and not by a repository around
  it; auto-collect waits for an unfinished file in `research/` that git's config hides; under a shell set up for
  dotfiles a relative `FETCHPROOF_CONFIG` and doctor's gate section are of the project's own repository; a temp folder
  in a git repository, or below a brace, is refused with the cause; and the sweep before a kit commit leaves a scratch
  that is in use** (the phase-2 review of the tests and harness, round 8, 2026-12-24, findings 1 to 14; ADR-0123,
  ADR-0183, ADR-0296 and ADR-0297 amended). Since the entry of round 7 below, such a project in the folder of another
  repository was taken for that one's: a collection was committed there and pushed to its remote, or a page was paid
  for and never delivered. Where the shell sets GIT_DIR, GIT_WORK_TREE or GIT_COMMON_DIR, the repository it gives this
  very folder is asked about first now, and the one git finds without those names is taken only if it tracks the
  project's `research/`; else the requests wait, and the note says to set both GIT_DIR and GIT_WORK_TREE as full paths
  or to start the panel from another shell. An index or an objects folder the shell sets alone stays the project's;
  without it every request waited, or that shell's git could not read the new commit. A panel started by an alias
  typed in a bare repository's folder collects for a worktree of it. With `status.showUntrackedFiles=no`, the
  operator's unfinished files in `research/` were committed with a collection and pushed. A topic's result that has
  reached the remote is not said to wait. Under a dotfiles shell a declared builder was read as a collector, and
  doctor wrote the dotfiles repository's hooks folder into the project's `overrides.log`. `handoff` asks git in
  English, so a German git's "no repository" is not read as a refusal. The commit gate names a temp folder whose real
  path holds an apostrophe that TEMP does not show - Windows' short name for `Patrick O'Brien` - where a red run named
  tests that pass by hand and no cause. A machine that slept during a run had its scratch emptied by the next kit
  commit's sweep, and a green commit was refused; the files of a stopped run, and the empty folder of its scratch, are
  swept after a day as well. Preflight's and the edit gate's verdicts move only under such a shell: where a relative
  `FETCHPROOF_CONFIG` meets it, and in `--strict`'s `gate-integrity/local-hooks-path`, which reads the project's own
  `core.hooksPath` now. Nineteen tests more, offline.
- **Fixed: a run says what it left whatever kept a search from its answer, and its plan asks no answered question again;
  the remedy for a stale citation reaches the page; a refused token is named; and the pages, the workflows, the map and
  the ADRs say what holds of a reviewed package, a second run, a new project's folder and the tools that set a hooks
  path** (the phase-2 review of the docs, round 4, 2026-12-24, findings 1 to 23, and what was seen beside them; ADR-0129
  and ADR-0190 amended, notes in ADR-0031, ADR-0033, ADR-0131, ADR-0148, ADR-0151, ADR-0214, ADR-0234 and ADR-0273). A
  search that failed for another cause than the credits was in no word of what a run left: the plan it printed to do
  that "and nothing else" dropped the question. And a question written for two unknowns was bought a second time by the
  plan of a run stopped between the two. What is left is read off the plan and the answers now. Preflight's warning on
  an old citation said "re-collect with --refresh-days", which collects nothing for a page a search found once its
  unknown is `CLOSED`; it names the page to add to the plan's `urls` first. The summary of a run on Firecrawl alone
  gives its searches and what they are estimated to cost, a run asks for a prior only while one can be registered, and
  in the GitHub collector what a run left is printed as lines for a new dispatch, where the log said to save a plan on a
  runner that is gone. A 401 names the variable the refused token was read from, and any passed over, in
  `collect-remote` and in the MCP server's tools, the list and the download of a package included. `doctor` says of a
  search provider chosen without the key or address it needs that it is not ready, where it passed it, and names husky
  alone as a tool that sets a repository's `core.hooksPath`. A builder's request that names a `CLOSED` row is refused
  with a way on. `live-collection.yml` takes 1 to 4 pages, the most its depth collects, where it took 10. README and
  QUICKSTART say that the package made after the review is the one that says `buildAuthorized: true`, and START_HERE
  sets the project's folder up first. The commit gate's, the edit gate's and preflight's verdicts do not move;
  `doctor`'s line on such a provider goes from pass to info. Nineteen tests more, offline.
- **Fixed: a panel started from a shell that names another git repository collects into the project's own, and saves no
  key inside a repository; one scratch folder a program still holds no longer ends a green suite as a crash on Windows;
  two tests are no longer red on a healthy kit, one on Python 3.11 and one from PowerShell; and what the runner and the
  commit gate say of a temp folder that cannot be used is the cause** (the phase-2 review of the tests and harness,
  round 7, 2026-12-23, findings 1 to 15, and what was found beside them; ADR-0296 and ADR-0297; ADR-0120, ADR-0123,
  ADR-0147, ADR-0148, ADR-0151, ADR-0185, ADR-0214 and ADR-0234 amended). Under GIT_DIR and its kin, as a dotfiles shell exports
  them, auto-collect pulled into the repository they name, or committed a collection there and pushed it to that
  repository's remote under "pushed", and the panel saved a key in a config inside a repository. The project's
  repository is found without those names now, once a check; they are kept only where they give the project a repository
  of its own and git finds none without them, and there a new topic waits. A key is saved only where git says that no
  repository holds the config's folder, so a machine without git, or whose git config does not parse, saves none, and
  says so; a saved key can always be cleared. With GIT_REFERENCE_BACKEND exported, a kit commit made on one branch
  landed on another. On Windows, Node 24 before 24.22.0 ends the process without a word where it is refused the removal
  of a path that holds a character the system's code page lacks, such as a Cyrillic account name on an English Windows;
  the kit and the test harness remove their files another way. A test that reads a package with Python's zipfile
  expected what it does from 3.12: on 3.11, the version CI installs, it asserts what 3.11 lists. Started from
  PowerShell, a hook test asked the real git for its stand-in, and a test's bash could be WSL's. On Windows the runner
  refuses a temp folder whose path holds an apostrophe, which Git for Windows' shell misreads: some ninety tests were
  red there, and the commit gate refused every kit commit without the cause; it quotes the runner now. A trace or a
  redirect in the shell (GIT_TRACE, GIT_REDIRECT_STDERR) no longer changes what the runner, the edit gate or
  auto-collect reads of git; a full temp volume is reported as that again; and git's file monitor no longer stays behind
  in the run's scratch home. A command that does not start in the project's folder is answered with that folder and its
  length, where the panel said that node.exe was missing. On Windows, in a repository below a path with an apostrophe,
  the commit hook opens a relative `FETCHPROOF_CONFIG`. Preflight's verdicts do not move; what the commit hook decides
  alone in such a repository does. So does the edit gate's verdict on Windows with GIT_REDIRECT_STDERR set, for a
  project in no repository that is edited from outside it: its `research/raw/` and `research/GATE_OFF` are no longer
  denied, and on a fail-closed machine its other files are no longer asked about or denied. Twenty-four tests more, offline.
- **Fixed: a run that leaves pages names the run that fetches them; the text of a reference nothing filled in is no token,
  key or address; a run its environment holds is said to be held; the adapter's live test
  asks for its own transport; and the pages, the workflows, the map and the ADRs say what holds of a PDF's price, a
  second run, a private repository, a reviewer and an exit code** (the phase-2 review of the docs, round 3, 2026-12-23,
  findings 1 to 25; ADR-0024, ADR-0043, ADR-0129, ADR-0190 and ADR-0295 amended, dated notes in ADR-0033, ADR-0035,
  ADR-0044 and ADR-0045). `research.mjs` said "run again to fetch them" of every page over the budget, and told a forced
  run to raise the budget: a second run fetched one of five pages left, for ten credits, and no depth goes above 25
  pages. A run that leaves something, stopped or at its budget, now ends with the run that does it: the same command,
  that one without `--force`, or that one with a plan of what is left, which it prints. A charge is named only where
  Firecrawl is asked to search. The `left` line says what bounds the run, a dry run says that a PDF costs a credit more
  for each of its pages and that `--force` fetches a cached page again, and `--status` gives SerpAPI's caps only where
  SerpAPI searches. A variable that holds only the text `${NAME}`, which Claude Code gives a
  server where that variable is not set, was taken for the GitHub token, the SerpAPI key or the SearXNG address ahead of
  a good value elsewhere; it is passed over. `fetch_corpus` and `collect-remote` say of a waiting run that a
  protection rule of its environment holds it, for one until somebody approves it. `live-collection.yml` passed on pages
  its fallback had fetched; it asks for one by the transport dispatched. `collect.yml` told an owner whose environment
  was not set up to add required reviewers, who would hold an agent's runs too; its names, messages and fix speak of the
  environment and of the two values it needs. A clean `disclosure` report says that anyone signed in to GitHub can read
  the topic in a public repository's job log. The pages say that a PDF costs one credit more for each of its pages; that
  the account stops at zero only with its automatic top-up off; that a private repository has environments on GitHub
  Pro, Team or Enterprise alone; that a missing fact takes a new run of every page the brief rests on, a package being
  one corpus; and that Claude Code reads `AGENTS.md` itself where no `CLAUDE.md` stands, and needs `@AGENTS.md` in one
  that does. README reads the token at a prompt, which keeps it out of the shell's history; QUICKSTART has a row for a
  refused one; START_HERE no longer says that any AI reads the skill and the rules by itself; three skills give
  preflight's own exit codes. The suite's temporary Ubuntu 26.04 leg is gone, `ubuntu-latest` being that image. Thirteen
  tests more, offline. Preflight's and the gates' verdicts do not move.
- **Fixed: with `--fallback`, a run whose Firecrawl credits run out has its searches answered too; the dry run prices a
  search by the results the plan asks for; the secret scan knows GitHub's fine-grained token, and no page has one
  written into a project any more; the panel's commit runs in PowerShell and cmd.exe; and the pages, the map and the ADR
  index say what the code does** (the phase-2 review of the docs, round 2, 2026-12-23, findings 1 to 29; ADR-0295;
  ADR-0024, ADR-0129 and ADR-0190 amended). The browser, the fallback where one is installed, fetches and does not
  search, so a search Firecrawl refused was asked of nobody: a collector dispatched to search with no credits left made
  no package, and the `--fallback` a stopped run names collected none of the pages it had found. Those searches go to
  `http-keyless` now, as in a run on the browser, and the log, the summary and the remedy say so; SerpAPI beside
  Firecrawl, or another provider the operator chose, is asked as before. The dry run said "about 2 a search" whatever
  the plan asked for; a search is 2 credits for every 10 results, as QUICKSTART, both READMEs and `collect.yml` say now,
  so one of the collector's costs up to 6 by default and up to 16 at 25 pages. QUICKSTART and README had the token
  pasted into `.mcp.json`, a file meant to be committed, and neither `doctor` nor the package validator knew the
  `github_pat_` form they ask for: QUICKSTART names `~/.claude.json`, README a `${FETCHPROOF_GITHUB_TOKEN}` reference,
  and both scans find the form, so a package holding one now fails. The panel printed its commit over five lines joined
  by backslashes, which only an sh continues, and the push after it sent nothing; each command the panel and `handoff`
  print is one line. Twelve shipped files, the START_HERE and AGENTS.md of every new project among them, no longer say
  that nothing is paid for twice: a capture no older than `refreshDays` is reused, and a search is asked again until its
  unknown is `CLOSED`, and Firecrawl charges for it again; a run with `--force`, which ignores the cache, is told that
  running it again starts over. The scaffolded AGENTS.md names handoff's commands for a line-ending rewrite; what a
  collector must push includes the files beside `research/`; README names `npm.cmd` for a PowerShell that runs no
  scripts, what splits a topic into searches, and the brief's two sections before its commit; QUICKSTART has a fork
  enable its workflows. Eighteen tests more, offline. Preflight's and the gates' verdicts do not move.

- **Fixed: seven tests that one platform alone could run, which left no CI leg able to pass, assert on the other
  platform too; the suite finds the Python that python.org's install manager put in the operator's profile, and never
  installs one; more of git's names leave the run, in every spelling Windows holds; a temp folder git will not work in
  is refused by its real name or in git's own words; under a lower-case `git_dir` the commit gate no longer builds its
  scratch over the committer's own repository; auto-collect reads git's answer from its standard output alone; and a
  code path declared as `.` or `./src` is guarded** (the phase-2 review of the tests and harness, round 6, 2026-12-23,
  findings 1 to 10, and what was found beside them; ADR-0123, ADR-0120, ADR-0108 and ADR-0151 amended, ADR-0294). Six
  hook tests and a doctor test reported UNSUP on every Linux leg or on the Windows one, and CI never waives that; each
  makes an assertion its other platform can make now, and a test refuses the next one that asks which platform this is
  as a capability. Six tests expected the temp folder by its long name and were red where Windows hands it out by a
  short one, as CI does. The run moves LOCALAPPDATA, where that install manager finds its Pythons: at its default the
  suite installed one into the scratch home, and with that off every Python test was UNSUP "no python on PATH", which
  the commit gate waives, so a commit with a red Python test was allowed. Python is looked for once, before the home
  moves, and each test is given its own path. A name exported in two spellings was removed in one, and a fixture's
  commit went into the repository the other named; git 2.11 to 2.39 list GIT_INTERNAL_SUPER_PREFIX, so there the suite
  was red; and `git --literal-pathspecs commit`, as Magit commits, had a kit commit refused for tests that are green by
  hand. The temp folder is judged where the scratch goes - the platform default, for one inside the checkout - and by
  its real name too, and git is asked to make a repository there and read it: through a junction, a short name, a
  network share or a long-path prefix the fixtures' git steps failed, and no cause was named. The gate dropped git's
  repository names from a copy of the environment by their exact spelling, and git on Windows reads `git_dir`: the
  scratch's `git init` left the committer's repository bare. The gate also says how many tests could not run where CI
  is set, where it said that every test passed, and that a runner with no result may have refused to start. A trace or
  a warning git wrote beside its answer hid the project from auto-collect, or made a clean `research/` read as
  uncommitted work; a project folder of more than 258 characters ended the panel on Windows; and under
  GIT_LITERAL_PATHSPECS a refusal whose commit had failed once was never delivered. The map rule took a leading `./`
  off a staged path and not off the declared folder. Preflight's verdicts do not move; the commit gate's do, for a
  project that declares `.` or such a spelling, and on Windows under one of git's names in lower case. Twelve tests
  more, offline.

- **Docs: the operator pages, the map and the ADR records say what the code does** (the phase-2 review of the docs,
  2026-12-23, findings 1 to 38). The GitHub token's permission is said to allow what GitHub's page lists for it, not
  only to start a run and read it. A re-run pays again for a capture older than `refreshDays` and for each search whose
  unknown is not `CLOSED`, decompose's searches cost credits, and a SerpAPI key leaves the fetch side's searches in
  place. README's line-ending remedy, its commit step (with the panel's printed lines) and its PowerShell token command
  work as written. `strict` is said to fail three checks' warnings, and `preflight --strict` every warning. The message
  `research` prints when an account runs out says a re-run searches again. In `docs/ARCHITECTURE.md` the release layer's
  required files are named and broken passages are rejoined; `docs/adr/README.md` is one table again, its superseded
  rows say so, and so do the ADRs themselves, but for the received ones ADR-0028 keeps as they are. Four tests hold the
  map's and the index's tables, the artifact's retention figure and the token and `strict` sentences. Only printed text
  changes in the code.

- **Docs: the records say what the code does** (independent audit 2026-11-04, FP-003 (A-3) and FP-031 (A-4), its
  architecture-drift note, and a review of #442). ADR-0024 is amended: the commit gate judges the working tree only
  where git runs with no `.git` beside it, and an index that cannot be read blocks with `judged: 'nothing'`. ADR-0201 is
  amended: `fetch` keeps a listener of its own on the watch's signal until the request is collected. ADR-0292 corrects
  ADR-0007, which stays byte-identical: the map rule runs only where the verdict passes, and `--no-verify` records
  nothing, which `research/DISCOVERY.md` now says too. In `docs/ARCHITECTURE.md` the diagram counts thirteen checks, and
  table rows whose unescaped pipes made GitHub drop text have their cells again. No behaviour changes.

- **Fixed: no variable git ties to a repository reaches the suite's tests, so a fixture's git writes into no repository
  of the operator's; a harness seam left in the committer's shell no longer lets the commit gate waive tests this host
  can run; and on Windows a temp folder named for a device, or whose name ends in a space or a dot, is refused before
  any test, naming why** (the phase-2 review of the tests and harness, round 5, 2026-11-27, findings 1 to 4; ADR-0123,
  ADR-0120 and ADR-0247 amended). The harness's list of the git context it removes held eight names, and
  GIT_COMMON_DIR was not one: exported where the suite was started, it reached every test, and git took each fixture's
  config, hooks and objects from the repository it names - a fixture's `git init` rewrote that repository's `[core]`
  (a bare one's `core.bare` became false), a `git config user.email` its identity, a `core.hooksPath` a test set left
  it naming a folder the run deletes, and a fixture commit ran its pre-commit - while the run said "all tests passed",
  and the entry below's headline, the runner's help, CONTEXT.md and ADR-0123 said no variable gave the tests' git a
  config, hook or template of its own. The harness now removes every name `git rev-parse --local-env-vars` lists, but
  the two config names the runner removes, and GIT_REFERENCE_BACKEND, which git(1) documents beside GIT_COMMON_DIR and
  which put a fixture's branch and reflog into the repository it names; those words hold as written now. The commit
  gate ran the suite with the committer's whole environment, so `FETCHPROOF_TEST_NO_PYTHON=1`, or
  `FETCHPROOF_TEST_NO_SYMLINK=1`, left there made each Python, or file-symlink, test UNSUP for an untrue reason, the
  gate's opt-in waived them, and a commit with one of them red was allowed; the gate's run drops every
  `FETCHPROOF_TEST_*` name now, in any letter case, but the watchdog, `FETCHPROOF_TEST_TIMEOUT`. A temp folder named
  NUL, CON or COM1, or whose name ends in a space, passed the runner's temp check - Node makes such a folder, and git
  refuses every path through it - so each test that made a repository there failed and no cause was named; each folder
  name is judged first, by the kit's own rule for a name Windows reads as another (ADR-0267), and the run is refused,
  exit 2, naming the name and why, as is one ending in a dot, which mkdtemp had refused in words that sent the operator
  to the folder's permissions. Preflight's verdicts do not move. Four tests added, offline; one changed.

- **Fixed: a merge typed while a rebase is stopped at one of its own merges is judged; the edit gate reads the work
  tree of a repository marked `core.bare` as one git will not name, and a bare repository `safe.bareRepository=explicit`
  refuses as one with no work tree; the commit hook reads a config on a drive that cannot be reached as unreadable, asks
  git so that only the filesystem refuses, reads a device prefix as the path it names, and names no cause it does not
  know; the am refusal says what `--continue --no-verify` passes; README says a link's file is read first; and doctor
  no longer says a config it cannot read does not parse, nor tells the operator to delete it** (the phase-2 review of
  the gates and hooks, round 5, 2026-11-27, findings 1 to 10, the area's last round; ADR-0214, ADR-0234 and ADR-0277
  amended). `git rebase -r` stopped at a merge it could not finish, then `git merge --abort` or `git reset --hard`, and
  a `git merge` typed there was handed on as the rebase's, unjudged, because `rebase-merge/done` still ended with that
  merge; the kit's `pre-merge-commit` hands a merge on only while no stop's mark is there - `rebase-merge/message`,
  `REBASE_HEAD`, or the merge again at the head of `git-rebase-todo` - so the rebase's own merge is still handed on
  and a typed one is judged. git says "this operation must be run in a work tree" in the work tree of a repository whose
  config says `core.bare=true` as well as in a `.git` or a bare repository, and the edit gate read all three as no work
  tree: from a cwd outside such a failing gated project, a Write of its code, a capture, the ledger and GATE_OFF was
  allowed as no project's; it asks `git rev-parse --is-inside-git-dir` now, and the work tree is refused again. Under
  `safe.bareRepository=explicit` - the default from git 3.0 - git will not use a bare repository it finds, and the edit
  gate read that as a refusal and denied a Write into a bare mirror below a passing project from outside it; such a
  repository is no work tree where its config names none. A config on a drive letter Windows has and cannot reach - a
  removable drive with no medium, a mapped drive whose server is gone - read absent to the hook, fail-open, and
  unreadable to `lib/machine.mjs`; the walk stops at a drive root `/proc/mounts` lists and the shell does not see. In a
  Windows sh git's own refusals were taken for node's: below a `.git` file naming a folder that is gone or a
  repository whose config git cannot parse, and at a path of 260 characters or more, the hook failed closed where the
  module read the config or found none, the default machine with no config among them, and named a link that was not
  there; git enters a folder with `git version` and reads a file with `core.longpaths` and no repository now, and a
  folder of 259 characters or more, which git cannot enter, reads as the shell reads it. A `FETCHPROOF_CONFIG` or
  `FETCHPROOF_HOME` written with a device prefix (`\\?\`, `\\.\`) read fail-closed whatever the file said, and the
  latter refused every commit; the prefix is read as the path it names, as `plainPath` reads it. The hook said a
  config git could not open is reached through an MSYS or Cygwin link where it was a file this user may not read or
  one another program holds; it says what the cause may be, and names a snapshot it could not open as one. The am
  refusal said `git am --continue --no-verify` "makes this commit anyway", and git goes on to commit every later patch
  of that run unjudged; the line says so, and that `git commit --no-verify` then `git am --skip` makes this one alone.
  README said a config read as a link is held to its snapshot, and the file a link names is read first. Doctor said a
  config this user may not read, or a folder at its name, "exists and does not parse", and its fix said to delete it,
  which took settings nobody had seen and left the defaults, fail-open; it says what each is - a link at the name
  that names nothing or loops among them - and its fixes delete nothing. Preflight's verdicts do not move; the posture
  codes do not move; the edit gate's verdicts move for a `core.bare=true` work tree (denied again) and an
  explicit-refused bare repository (allowed), and the hook's posture where it decides alone, as listed. Thirteen tests
  added, offline; one changed.

- **Fixed: a directory record past the end record's count is read, judged and refused, and so is an end record
  libarchive passes over; no set the reader or the validator keeps holds a long name's text; a refusal quotes a name in
  part; a long name is charged the most NFKC may make of it and each reading is folded once; a folder's trailing slash
  costs the bound nothing; the folder refusal names who writes the folder by host; the re-zip remedy names the command;
  and a name a NUL or a backslash makes the brief is refused as a second brief** (the phase-2 review of the remote
  route, round 7, 2026-11-27, R7-F1 to R7-F8; ADR-0289; ADR-0271, ADR-0263, ADR-0197 and ADR-0052 amended). The reader
  read as many directory records as the end record counted, so a record past the count - the directory's size covering
  it - was judged by no check, and an approved package hiding a GATE_OFF, a second brief or a `.git` so validated
  APPROVED_BRIEF with building authorized while Python's zipfile, Windows' tar.exe and UnZip each wrote it: the
  directory is walked now as they walk it, to the end record, every record judged, and a count that is not the records',
  a directory that does not end at the end record (UnZip wrote a record between the two) and a ZIP64 end locator before
  the end record are each a `ZIP-READ`; so is an end record naming a disk other than 0 or beginning 16,384 bytes or more
  before the file's end, a road beside it found while fixing it, for which libarchive reads the local headers alone:
  tar.exe wrote a GATE_OFF no directory record named from such a package, which validated PASS. The sets that counted
  the names past the bound kept their text, which V8 hashes by its length alone past 16,383 characters, so 5,000
  overlapping local headers naming distinct long names held the validator 113 s of CPU and 1,000 entries of long names
  9.5 s: every set and map keeps such a name by its SHA-256 now, 4.3 s and 2.3 s here. Each record naming one local
  header quoted its field's name, or the header's own, whole as JSON - 393,000 characters a record - so 3,000 records
  ran the heap out and the validator died where FAIL is owed: a refusal quotes the first 200 characters and the length.
  A long name was charged its length and folded to 18 times that, three times a reading, so a 137 KB ZIP took 31 s: it
  is charged the most NFKC may make of it, each reading folded once, 1.5 s. 4,996 folders of 1,024 characters and a
  slash, names the reader admits, reached the bound and drew FAIL: a folder's slash is not counted, and the package
  passes. The folder refusal said 7-Zip and tar.exe write an empty folder for marks tar.exe wrote as a file; it names
  who writes it by the host each reads the mark for, and a mark none reads as a precaution. The re-zip remedy pointed to
  a README-FIRST line an approved package does not hold and a command that exits 3; it names `artifact.mjs create --root
  project --output reviewed.zip` and its identity flags. And a name that is the brief once ended at its NUL or split at
  its backslashes was "spelled another way", with a remedy that would make a second brief; it is refused as the second
  brief those extractors write. Preflight's verdicts do not move. Nine tests added, offline; one changed.

- **Fixed: from a working folder spelled as the share of its drive, a link the system names by its own name is not
  known - no reader reads behind it, the collector refuses it before it pays, and a deploy names the project failed
  before its mirror removes anything; a ledger chain broken between two pages is refused before the next page is paid
  for, in words true beside the pages kept; the package walk packages from the long-path, volume-GUID and GLOBALROOT
  spellings; and the pin of the kit's writers counts a writer bound anywhere in its module and refuses one bound to a
  property** (the phase-2 review of the locks, round 10, 2026-11-27, F1 to F5, the area's last round; ADR-0270 and
  ADR-0122 amended). Over SMB the system names a junction whose target is on another volume by its own name, and for
  some ten seconds after any such look through the share, by any process, every junction there; the rule's pair took
  that answer as it came, so with research/raw such a junction the corpus read the captures on the other volume,
  evidence-context printed an excerpt of one into an agent's context, the package walk packed them, the collector paid
  for a page and wrote its capture and ledger entry there, and a plain install's mirror of a project bound by the share
  spelling removed the operator's files through a set skill's junction. Under a root the system names by a share, a link
  it names so - one `lstat` sees, or a folder on another volume than the one above it - is `unresolved` now: every
  writer refuses it, `LINK_OUT`, and the readers read it as outside; while such a window is open, an in-project junction
  read from the share is refused too, until it closes. A drive root makes no extra call. The collector asked the
  ledger's chain before a run's first page and at each page's record, so a chain broken during the run was met once the
  next page was paid for, and the refusal said "Nothing was collected." beside the pages the run had collected and kept;
  the chain is asked under the lock before each fetch, and the refusal ends "Nothing was appended to the ledger.". The
  package walk's cycle check resolved each folder by Node's walk, which threw EISDIR or ENOENT for the long-path,
  volume-GUID and GLOBALROOT spellings, and `artifact create` printed it; it resolves as `realPath` does. The pin forgot
  at each function the names a writer was bound to, and read a property as such a name; it reads each module twice. The
  entry for the locks' round 9, below, said the captures behind a junction to a volume-GUID target are outside to the
  readers, that the mirror removes nothing through a link, and that the pin fails a writer handed on otherwise:
  corrected in place. Preflight's verdicts move: from the share of the drive, captures behind a junction to another
  volume fail as outside. Six tests added, offline; three changed.

- **Fixed: the reader refuses a closed block below the table it reads that holds text, keeps a paragraph's own `<svg>`
  open past a start tag of its own element, and pops the gfm rendering's stack as GitHub does; the gate counts a
  sentinel GitHub shows in a text with a table's rows as shown, and the loop of batches ends** (batch 6 of the reader
  gate, 2026-11-26, and the peer's re-review of c641676, 2026-11-26, C79-F1 to F9; ADR-0203, ADR-0207 and ADR-0239,
  amended 2026-11-27). A fence, a `<pre>`, a comment or a `<script>` that opens next below the table read and holds a
  line of text past its first is refused at the end of the file: two pages of the sixth batch, whose line after the
  table stood inside such a block, were judged. A raw `<p>`, a heading's own `<hN>` or a list item's `<li>` inside a
  paragraph's own svg takes the end tag GitHub writes for the paragraph, so the svg stays open past it: eight pages
  GitHub hid were judged. Only an end tag of an element open around a paragraph ends its element - its own, a
  container's, one the owner's raw HTML opened - and a raw `<p>` or heading tag opens another in its place, so B1 to B3,
  PP1 and PS1 to PS4c, shown in both modes, are judged (a regression of c641676). Past an integration point the gfm
  rendering's stack pops a `<p>` only where the HTML standard's in-body rules close one, reads an `<annotation-xml>`'s
  encoding with the tokenizer, closes a point only at an end tag whose `>` follows its name, pops a block's end tag
  through the elements above one of its name in scope, and reads a point by its namespace. An `<svg>` the end tag of
  the element its block opened it in closes is closed, so a README icon link no longer puts the footnotes in doubt; two
  readings of a block that stack apart keep a `split`; the footnote carry reads both first void elements; a header led
  by a format character before its first `|` is named; and a control character in an ID or a Status is refused. The
  earlier entry's "in doubt past its first void element" and K12 sentence hold now for a first void element by
  either name and for a format character before the first `|`. The frozen corpus takes 121 pages - the review's 81 and
  40 of the batches that add a verdict - rendered when they were drawn, with no call to GitHub: 6,999 pages, 3.77 MB.
  It reads with no false pass, where the code before had 22, and 517 over-refusals, each named; batch 6 outside it, 0
  false passes; no real file reads otherwise. Eight tests, and two changed. Preflight's verdicts can move: a file
  judged before may be refused now (a closed block below its table that holds text, a paragraph's own svg past its own
  `<p>`, a control character in an ID or a Status), and one refused before may be judged (an end tag of an element
  open nowhere, a README icon's `<svg>`, an `<annotation-xml>` with a MathML encoding).

- **Fixed: handoff's steps for a file of the project a ledger entry names read its name as written and pin it alone; a
  received project's kit path runs no program the project ships; the commit gate's restore names every file and checks
  out only what HEAD holds; the package README says where to take a step Git Bash would rewrite, and keeps only what a
  Git Bash run kept; the commit hook's Run line names a doctor that is there; TIMELINE.md writes every cell escaped; and
  render.test's scan follows a double-quoted literal** (the phase-2 review of the CLI output and escaping, round 5, the
  area's last, 2026-11-26, findings 1 to 10; ADR-0273, ADR-0218 and ADR-0084 amended). The note for a file of the
  project gave `git rm --cached -- <file>`, `git checkout HEAD -- <file>`, `git log -- <file>` and `git checkout <that
  commit> -- <file>`, which read the name as a pattern: for `src/a[1].js` they matched `src/a1.js` and discarded its
  uncommitted work, and its `.gitattributes` line pinned `src/a1.js`, while `src/my file.js text eol=lf` is the pattern
  `src/my`; each step is `git --literal-pathspecs ...`, a name no command can name goes through the names file, and the
  line is exact (`pinLine`). A research/kit.json `kitPath` of `fetchproof` or `../kit` made BRIEF.md's and the
  timeline's commands run the script the project ships beside it, and `//host/share/kit` named a network share; such a
  path, and one inside the project, falls back to the running kit's. The restore named five files, so a commit deleting
  six ledgered captures was blocked again after its fix was followed, and for an entry naming a file HEAD lacks - a
  prior registered and its ledger committed alone - it printed a checkout git refused whole; it names every file, a
  command per part one line of cmd.exe holds (8,191 characters), and leaves out and names a file HEAD does not hold
  (`headHolds`). The README's step said to type a value Git Bash rewrites "quoted as your shell reads it", but Git Bash
  rewrites it quoted too; the step says to take it in PowerShell or cmd.exe. `gitBashKeeps` kept `_-x/collect.yml`,
  `refs/heads/x:.` and more that Git Bash rewrote; it keeps a value beginning with a letter, a digit or a dot before
  one that holds no `=`, `;`, `,`, `:`, quote or backslash, or an https URL, and over 74,525 values run through Git
  Bash it kept none Git Bash rewrote. Where the hook decides alone, its Run line named `<KIT_HOME>/bin/doctor.mjs` on
  the line saying the kit is not deployed there; it names that doctor where node reaches it, else the doctor of the
  kit the hook belongs to, else the install step. TIMELINE.md wrote an entry's `at` and `op` raw beside the Detail
  cell's escaped form, so a forged `op` wrote a row of its own; every cell is escaped as the Detail cell is. The scan
  read a double quote after a space as one opening a value, and missed `say("git add " + file)`. The map's handoff row
  and ADR-0273's Area name `writtenByKit`. The round-4 entry below said every restore ends its block, the README names
  no value Git Bash would rewrite and the scan sees each shape; none held at that commit, and each does now. Preflight's
  verdicts do not move: printing only. Nine tests added, offline; six changed.

- **Fixed: git under the suite's runner reads no config, hook or template the operator's environment names; two
  support-policy tests are no longer red on a host without Python 3.11+ under the unsupported opt-in; and the runner's
  words say where its scratch home is made and what it does not cover** (the phase-2 review of the tests and harness,
  round 4, 2026-11-15, findings 1 to 3; ADR-0123 and ADR-0247 amended). The runner pointed HOME, USERPROFILE, APPDATA
  and LOCALAPPDATA at its scratch home, and git finds a config by more names than those: on Windows git, given no
  HOME, takes it from HOMEDRIVE and HOMEPATH, which still named the operator's profile, and so does a Windows sh, which
  reads HOME by its exact case - a `Home` the runner set stayed `Home`; XDG_CONFIG_HOME, GIT_CONFIG_GLOBAL,
  GIT_CONFIG_SYSTEM, GIT_CONFIG, the GIT_CONFIG_COUNT pairs and GIT_TEMPLATE_DIR gave git a config or a template of
  their own. So the kit's hook ran an operator's hook - the previous pre-commit, or a template's - in the tests'
  scratch repositories, and a hook test went red wherever that hook failed in an empty repository; and a fixture's
  `git config user.email` was written into GIT_CONFIG's file. The runner now removes git's names in any letter case,
  writes the home's names in upper case alone, and on Windows points HOMEDRIVE and HOMEPATH at the scratch home; the
  system config stays, the host's (GIT_COMMON_DIR, which the harness's list lacked, still gave the tests' git the
  config and hooks of the repository it names until the entry above; corrected in place, 2026-11-27).
  support-policy's Node-floor and result-file tests ran a group that needs Python in
  a child runner without the opt-in, so on a host without Python 3.11+ the opt-in - and the commit gate, which sets
  it - still got a red suite, two failures that named the runner; they run `ordering` now. The runner's comments said
  no test runs in the operator's own home and that the scratch home is made in the folder its temp check tried: on
  Linux and macOS a child whose HOME is unset or empty is still given the account's own folder by node, as the commit
  hook is in two hook tests, and with the temp folder inside the checkout the scratch goes to the platform default,
  which the check does not try. The comments say so; the refusal names the folder, its error and the fix, and no
  longer says the scratch home is made there; this file's entry of 2026-11-14 is corrected in place. Preflight's
  verdicts do not move. Two tests added, offline; three changed, and one test's comment.

- **Fixed: a key in a SearXNG instance URL's query is no longer printed, nor written into the research map; on a Node
  that reads windows-1252 as Latin-1 a capture holding the bytes it loses is graded partial; a Google document that
  Firecrawl fetches as its export is not graded as a page that ended elsewhere; a page refused for one NUL byte is not
  kept from the browser route, which keeps it; a reload into a file is that file; a page that moved itself to a text
  download is kept as itself; a SOCKS proxy is named as one the kit leaves off, a line end in HTTPS_PROXY as one a
  command's own setup leaves off, and every fault of a proxy value at once; and a proxy that refuses the tunnel is
  named** (the phase-2 review of the transports, round 4, 2026-11-26, F1 to F10, the area's last round; ADR-0274,
  ADR-0213, ADR-0159, ADR-0174 and ADR-0047 amended). SearXNG's 403 refusal printed the instance URL with its query,
  so a key a gateway takes as a query parameter (`?auth=`) reached the terminal and the committed `research/MAP.md`;
  the instance is shown as the request uses it, without its query and fragment, and the refusal says those are not
  sent. On the builds doctor fails for the windows-1252 defect, the keyless route kept a windows-1252 page with
  control characters where its euro signs and curly quotes stood, graded full; such a capture names that fallback
  now, and is partial. Every Firecrawl capture of a Google Docs, Slides, Sheets or Drive link was graded partial as a
  page that ended elsewhere, because Firecrawl itself fetches the document's export: a URL Firecrawl rewrites so is
  judged as the page, and a landing that changed only the query is named so, where the URL asked for was named as
  where the page ended. A text/html page the keyless route refused for one stray NUL byte was turned away from the
  browser route for 30 days, though Chromium keeps it whole: that refusal is not remembered for the browser route -
  the round-3 entry says the not-text refusal stands for the keyless and browser routes alone, which is not so for
  this one. On the browser route a page that reloaded its own URL into a PDF was refused in the words of a page that
  moved, without the Firecrawl remedy, and not remembered: it is that file, refused in the words that stand; and a
  page that moved itself to a CSV or other text download was kept as the text file "rendered as a document", its
  title dropped and its scripts' code kept as text: a download is never shown, so the page asked for is kept, with
  its title, partial, the download named (neither was run on a real browser). A SOCKS proxy, which Node's fetch reads
  from 24.14.1 on the 24 line and on 26, by an experimental feature, was called a value Node cannot use, and the
  operator told to write an http:// address the network may not have: doctor and the commands name it as one the kit
  leaves off, as it always has. Doctor said Node refuses a line end in `HTTPS_PROXY` where a command sets up its own
  proxy - the round-3 entry says the same - which is untrue on Node 22 and 24.0 to 24.13, where the refusal is the
  kit's, and under the operator's own `NODE_USE_ENV_PROXY=1`, where remote collection uses the proxy: the words say a
  command's own setup leaves the value off, Node refusing it there only from 24.14 on the 24 line and on 26, and under
  the operator's switch doctor passes the proxy. A value with a line end beside another fault, such as
  `proxy.corp:3128` and a carriage return, was named for the line end alone, and only the next run named the
  `http://` spelling: every fault is named at once. A proxy that refused the kit's tunnel - a wrong password's 407,
  a blocked destination's 403 - was recorded as "fetch failed (Request was cancelled.)" on every fetching route: the
  error names the proxy's answer, "Proxy response (407) !== 200 when HTTP Tunneling". No request goes through
  another proxy, or direct, where it did not. Preflight's verdicts do not move. Twelve tests added, offline; two
  changed.

- **Fixed: the commit hook reads a link's file before its snapshot, a config a Windows program cannot open, one on a
  share that is not there and a relative HOME as `lib/machine.mjs` does or stricter; doctor no longer says a config it
  cannot look at exists; a merge a rebase makes again is the rebase's; the am refusal names `--skip`; a
  `core.hooksPath` naming the gate's own folder is no displacement, and an empty one is one; doctor and install-hooks
  ask and set the executable bit of all three judging hooks; a commit that names its files is told to name the ledger;
  a `NODE_OPTIONS` of `--input-type` goes to the posture; the edit gate reads a `.git` or a bare repository as before;
  and README names the commits git makes with no hook** (the phase-2 review of the gates and hooks, round 4,
  2026-11-15, findings 1 to 14; ADR-0093, ADR-0131, ADR-0214, ADR-0234 and ADR-0277 amended). In a Windows sh a config
  that is a link Windows makes was held to the snapshot beside it, which the module had written while the file said
  fail-open, so the file edited to fail-closed read fail-open; what the link names is read first now, and a fail-closed
  file there is fail-closed. A config behind a folder that is a Cygwin or WSL-style link, which that shell follows and
  node cannot open, read fail-open in the hook and fail-closed in the module: the hook asks git, a Windows program as
  node is, to open what it reads. A config on a network share that is not there read absent to the hook, fail-open, and
  unreadable to the module; the hook's walk stops at the share. On a POSIX sh a HOME that is not absolute named the kit
  and the config under the repository's top level; node's home answers there now. Doctor said "<file> exists and
  cannot be looked at" of a config the filesystem would not show, and told the operator to delete it; it says whether
  one is there is not known, and names what stands in the way and `FETCHPROOF_CONFIG`. `git rebase -r -X theirs`, and
  `git pull --rebase=merges` with a strategy option, make each merge again by running `git merge`, which the gate
  judged, stopping the rebase with no bypass of the operator's; the kit's `pre-merge-commit` hands such a merge on, as
  every commit of a rebase, reading `rebase-merge/done`. The am refusal said `git am --abort` "takes the patch back
  out", and it takes back every patch of the session; the line names `git am --skip` for this one. A `core.hooksPath`
  set for one worktree to the machine-wide folder was reported as displacing the gate while git ran it, with a false
  line in research/overrides.log; the value reported is the one git runs (`--show-scope`), where it names another
  folder, and an empty value - under which git runs none of the gate's hooks, and which every reader took for unset -
  is reported. Doctor and install-hooks asked and set pre-commit's executable bit alone, though pre-merge-commit and
  pre-applypatch run the gate too; all three are asked and set, and doctor's fix names each. A `git commit <paths>`
  that left the ledger out looped on its fix, `git add -f` of the ledger, since such a commit takes nothing staged for
  other paths: the fix says to name the ledger among them. `NODE_OPTIONS=--input-type=commonjs` passed the node probe
  and refused every commit at the gate's start; node is asked to start bin/gate.mjs as a file too, and a node that
  cannot goes to the posture. The edit gate read git's "this operation must be run in a work tree" - in a `.git`, in a
  bare repository - as a repository git would not name, and denied a Write there on a fail-closed machine; it reads it
  as no work tree, as before. Preflight's verdicts move in one place: `--strict`'s `gate-integrity/local-hooks-path` in
  a repository whose `core.hooksPath` is empty (now raised), names the machine-wide folder (no longer raised), or is a
  local value under a worktree value git runs instead (the worktree's is named). Fourteen tests added, offline; four
  changed.

- **Fixed: a package whose names repeat, or whose Unicode Path fields name many files, is judged in time linear in its
  names; the refusal of an extra block over the limit hides nothing read before it; a name is judged as extractors end
  it at a NUL and split it at a backslash, and a long field's name wherever it comes; a file 7-Zip and tar.exe write as
  a folder is refused; the device refusals claim what Microsoft's documentation says; and the refusal of a name
  Windows' own re-zip writes in a code page names the kit's re-package line** (the phase-2 review of the remote route,
  round 6, 2026-11-15, R6-F1 to R6-F6; ADR-0271, ADR-0263 and ADR-0197 amended). N directory records of one name,
  naming one local header of 64 Unicode Path fields, cost N + 64*N*N Windows readings - 800 held the validator 156 s,
  and 5,000 would hold it about 1.7 hours - and N such records whose fields named files of their own ran a 48 MB heap
  out at 150: a name is judged once now however many entries carry it, and no more names than a package within the
  reader's limits holds (5,000 that fields give, and 5,000 times 1,024 characters of long names), one more `ZIP-PATH`
  saying how many it did not judge; a local header is walked, and a field's name decoded, once. The review's shape
  validates in under 0.2 s of CPU at 200 records, where the parent took 3.5 s at 100, and a test timed against itself
  pins it. A block of more than 64 extra records was refused and the refusal ended its entry's judging, so a field read
  before the limit naming `project/.git/config`, a local header naming it under another directory name and a second
  brief were named nowhere: each is named beside it, and two blocks whose names join alike - `project/research` and
  `GATE_OFF` against `project/research/GATE_OFF` - no longer make one refusal that judges neither. A field naming
  `GATE_OFF` with a NUL and `.md` after it, `project/.git/config` spelled with backslashes, or a 1,130-character
  `GATE_OFF` folder after its block's first field hid behind 101 harmless fields, and Python's zipfile, tar.exe or
  UnZip wrote the danger: the readings end a name at its first NUL and split it at a backslash, as those write it, and
  a long name is judged whole. An approved package whose brief carried the MS-DOS directory bit, a folder's Unix mode
  or an xl field saying either validated with building authorized, and Windows' own tar.exe wrote the brief as an
  empty folder (7-Zip does too, by its source): such an entry is `ZIP-SPECIAL-ENTRY`, "a file an extractor writes as a
  folder", in either header. The device refusals, the reader's and the writer's, said Microsoft's documentation gives
  CONIN$, CONOUT$, COM0 and LPT0 with an extension to a device; it does not, and Windows 11 makes a file of each: the
  words say what it gives and call the refusal of those four a precaution, the set unchanged. A package zipped again
  with Explorer's compressed folder or `tar.exe -a`, which write an accented name in the OEM code page, stays refused -
  .NET read another name on the same machine - and the refusal says to package the project again with the kit, where
  it said only to regenerate the package. Preflight's verdicts do not move. Eight tests added, offline; one changed.

- **Fixed: a deploy writes nothing through a link that leaves a folder it owns, and removes nothing through a link; the
  captures' readers judge a path as the kit's one rule does; a request's result is judged before its page is paid for;
  an append-only ledger is appended to; a lock another collector is releasing is a lock gone or held, not a link or a
  read-only folder; a lock's refusal says what the run kept; the pin of the kit's writers sees a writer handed on; and
  the audit family names each restore by the check that finds its copy, its last checks the rule's** (the phase-2 review
  of the locks, round 9, 2026-11-15, F1 to F10, and the peer's re-review of 4b2f412, C75-F1 to C75-F3 and C75-F5 to
  C75-F8; ADR-0270, ADR-0252, ADR-0250 and ADR-0273 amended). A link inside a bound skill folder that named another file
  or folder of the same project passed the deploy's judgement, which kept a link that stays in the project:
  `install --into` wrote the kit's SKILL.md over the project's ledger through a link at research-first/SKILL.md, a plain
  install wrote a set skill's notes over it, and a set skill's `refs` naming research/ - or the project - had the mirror
  remove every file there the kit does not ship, code not yet committed too; the kit's home and the personal skill
  folders took the same through a link out of them. Each name a deploy writes or removes is judged with its folder as
  the root too, a link that leaves it refused, the machine's folders before anything is written, and the mirror removes
  nothing through a link (corrected in place, 2026-11-27: from a project bound by the share spelling of its drive, it
  removed the operator's files through a junction the system named by its own name; the phase-2 review of the locks,
  round 10, F2). The captures' readers resolved each side by Node's walk alone: from a working folder spelled as the
  share of its drive, captures behind an in-project junction were outside to them, and each run paid for its page again;
  with research/raw a junction to a volume-GUID target, the captures outside were read and evidence-context printed one.
  They ask the rule's pair now, the system's first, and a name the system cannot place under a root it resolves is not
  known (corrected in place, 2026-11-27: from a working folder spelled as the share of its drive, the captures behind a
  junction to another volume, which the system names by its own name, were still read; round 10, F1). A topic request
  whose result would lead out was paid for, then threw, each day again; every request's result is judged before its
  reservation, and it waits. An append-only ledger was refused before every run, opened for reading and writing; it is
  opened as the append opens it. Another collector's lock released as it was judged was "a link that names nothing", and
  one being deleted as it was created an EPERM "read-only" folder; the lock's folder is judged, and its name only where
  something other than a lock file stands at it, and on Windows that create is tried again for about 0.6 s. A collector
  that gave up on a held lock after its pages said "Nothing was collected."; it says nothing more was, and what it
  collected is kept, and the render, the ledger's repair and a prior's registration say their own. The pin of every
  writer counted no writer handed on as a value; it counts the calls of the name one is bound to, and fails one handed
  on otherwise (corrected in place, 2026-11-27: only in the function that bound it, and a property bound to one was
  taken for such a name; round 10, F5). The restore's `git ls-files --error-unmatch` reads the index only, and said "no
  copy" of an audit HEAD held once the committed case's first step had run; `git ls-tree HEAD --` names the committed
  copy, the first step is `git rm --cached --ignore-unmatch`, and a name `git add -N` recorded holds none. A link at
  index.json to a manifest reached through a junction Node reads as a folder was read and offered; research linked so
  was refused naming research/audits; a version named `toString` was Object.prototype's; such a junction at the bundle's
  name failed the rename, EPERM. Each is the rule's now. Preflight's verdicts move: captures behind a junction to a
  volume-GUID or GLOBALROOT target fail as outside (from the drive's spelling: corrected in place, 2026-11-27), captures
  behind an in-project junction from the share of the drive read as the project's own, and a name the system gives no
  real path for fails `unresolved`. Nineteen tests added, offline; nine changed.

- **Fixed: a kit path research/kit.json records is named in the commands BRIEF.md and the timeline carry only where
  every shell reads it as written; the registered prior is restored as a capture is; every restore the commit gate
  prints ends its block; a remedy for a file of the project says only what holds for it; a folder's delete says what
  each shell does with it; the kit's path is quoted where it holds white space in the hook's line, doctor's installer
  lines and the chmod fix; two spellings a compatibility form apart are named two; the panel's builder text names the
  topic escaped; a nested project's findings say where their commands run; the package README names no value Git Bash
  would rewrite; and render.test's scan sees each shape a printed command takes** (the phase-2 review of the CLI output
  and escaping, round 4, 2026-11-15, findings 1 to 12; ADR-0273 and ADR-0218 amended). brief.mjs and timeline.mjs
  wrote research/kit.json's `kitPath` into their commands as it stood, so a clone's or a package's `kitPath` holding
  `$(...)` or a backtick part ran when the command was pasted; a recorded path is named only where `printsInCommand`
  holds for it - a leading `$HOME/` asked without it, a Windows path with its backslashes read as `/` - and otherwise
  the running kit's spelling is. research/PRIOR.md, which prior.mjs writes and the ledger records, was called no
  capture: handoff sent the builder to the collector and the gate said to leave it, and the block stayed; it is
  restored with the captures, and the line-ending remedy asks for `research/*.md text eol=lf` where .gitattributes
  lacks a line for it. For a deleted ledgered file below research/raw/ that is no capture the gate said to leave it as
  it is, and the commit stayed blocked; it is checked out where nothing stands on disk, and put back in the index alone
  (`git restore --staged`) where its copy does. The line-ending remedy for a ledger entry naming a file of the project
  said "fix it here", asked for a pin that does not reach the file and sent the entry to the collector beside "Going to
  the collector fixes nothing here"; it prints its head and a note that says what clears it. A folder at the lock path
  got `rmdir` "in cmd.exe or PowerShell", which cmd.exe refuses for a folder that holds a file and PowerShell asks about
  first; the line says so. The commit hook's fail-open line named `node $KIT_HOME/bin/doctor.mjs` bare, so a kit home
  under a profile folder with a space split in every shell; it, doctor's installer lines and the chmod fix quote the
  path where it holds white space. Two spellings one compatibility form apart - a no-break space and a space - read
  "rename X to X" with no words, and the Kelvin sign and K were called composed and decomposed; the words name a
  compatibility form and canonically equivalent characters. The panel's builder text carried plan.json's topic raw,
  U+2028 and tag characters included; it names it through `printableLine`. A nested project's BLOCKED findings printed
  `git mv "research/raw/..."` under a Fix line that runs from the top level; a line says their commands run from the
  project's folder. Git Bash hands node `/collect` as `C:/Program Files/Git/collect`, `a=/b` as `a=B:/`, and the
  package README printed such a value in its re-package command; `gitBashKeeps` refuses it, and the step says why.
  render.test's scan missed `git -C <dir>`, `git ${sub}`, npm, chmod, an environment assignment and a concatenation and
  counted a segment once, where round 3's entry below says it fails on any command the list does not name;
  it sees each shape now, counts each occurrence, and holds the README's bare value by hand. The words that the
  characters kept as typed "spell nothing" are corrected: one alone spells nothing, a run of them can. Preflight's
  verdicts do not move: printing only. Thirteen tests added, offline; three changed.

- **Fixed: a header GitHub counts otherwise than the kit, an end tag GitHub's renderings do not let close an `<svg>`
  or a `<math>`, a paragraph's or a heading's own `<svg>` past what ends it, a footnote GitHub writes inside an `<svg>`
  the body leaves open, a line a carriage return alone parts under a table, and a vertical tab in a run at a cell's
  edge no longer let the reader judge a page GitHub shows otherwise than it reads it; a later header GitHub makes no
  table of, and one it shows with a zero-width space, are named; the words say GitHub may write nothing it shows; the
  frozen corpus takes the pages of the re-review of 287c45e** (the re-review of the reader commit 287c45e, 2026-11-14,
  C68-F1 to F10; ADR-0203, ADR-0207 and ADR-0239, amended). A no-break space, a vertical tab, a form feed or another
  character JavaScript's trim drops, before a header's first `|` or past its last, is a cell of its own on GitHub, so
  over a delimiter row of one cell more GitHub made a table whose rows stood one column off the names the kit reads,
  and the reader judged it - where the kit's own remedy for such a header over a delimiter row of the kit's width,
  "give the delimiter row one cell per column", led. The reader takes GitHub's count of the header now and refuses one
  that differs from the names it reads, naming the character, and the `cells` words name it; a header past a file's
  byte-order mark is read as before. GitHub's markdown rendering closes nothing at an `</svg>`, an `</math>`, a
  paragraph's `</p>` or a list item's end past a `<div>` or a table's part opened inside the svg, and its gfm rendering
  nothing past an HTML element opened past a `<foreignObject>`, a `<desc>`, an `<mi>` or the like; the reader closed
  the svg at each end tag of its name and judged 22 pages GitHub hid. Each rendering keeps a stack of such elements
  now, one step a tag, and the words name the element that keeps the end tag from closing the svg, with the remedy to
  close it first. Every paragraph and heading that holds an `<svg>` or a `<math>` start tag is read, an ATX heading
  too, so one that opens an svg past its own raw `</p>` is no longer judged; a void element is one by either
  rendering's name; and a footnote GitHub writes inside an svg the body leaves open is in doubt past its first void
  element. A line a carriage return alone parts under a table is named by its first part, a `|` in it or not, where its
  last part decided; `keptSpace` reads the whole run of what the trim drops at a cell's edge, and refuses a vertical tab
  anywhere in it. A later header GitHub makes no table of no longer ends the search for rows below the table, and a
  header GitHub shows with the table's names but for a zero-width space is named, where a writer started a second
  table below it. A void element past an `<svg>` is refused in words that say GitHub may write nothing it shows, as
  GitHub showed the table on eight such pages, and every remedy offers to leave the drawing out of the file. The
  writers write the shapes escaped, and refuse such a file, in words of their own for the header. The frozen GitHub
  corpus (ADR-0239) takes 80 of the review's pages, rendered in both modes when it composed them, with no call to
  GitHub: 6,878 pages, 3.72 MB, scanned for paths and secrets. It reads with no false pass, where the code before had
  45, and 470 over-refusals, each named; the owner reopened the loop of batches for this fix, and a batch by the
  gate's rule follows it. Eight tests, and eight changed. Preflight's verdicts can move: a file judged before may be
  refused now; none of the repository's 819 Markdown files or 378 in other projects does.

- **Fixed: a SearXNG credential that is a user name alone is no longer printed, nor written into the research map;
  doctor fails Node 24.0.0 to 24.13.0, which read windows-1252 as Latin-1; each route grades a capture by its own
  evidence - a page that moved itself to a file, a compressed 206, a page of control codes, a Firecrawl page that
  ended elsewhere; a not-text refusal no longer turns away the Firecrawl route it recommends; Chrome and Edge get the
  WebRTC switch they read; an HTTPS_PROXY holding a line end is used as Node's fetch uses it; and a Firecrawl CLI that
  printed its whole answer is kept** (the phase-2 review of the transports, round 3, 2026-11-15, F1 to F11; ADR-0274,
  ADR-0246, ADR-0230, ADR-0213, ADR-0174 and ADR-0159 amended). SearXNG's refusals and status hid a password only, so
  an instance URL whose credential is a user name alone - a token given as the user - was printed whole in the 403
  refusal, which decompose writes into the committed `research/MAP.md`; any userinfo is now shown as `***@`, and the
  pin over every recorded field covers a user name alone, an empty password and a password alone, the map among
  them. Node 24.0.0 to 24.13.0 - like 22.13.0 to 22.22.0, 23.4.0 on and 25.0 to 25.3 - decode windows-1252 as
  Latin-1, so a page's euro signs and curly quotes come back as control characters, and doctor passed them: the
  floor is "Node 22.22.1+ or 24.13.1+" (the fix, #60893, landed in 22.22.1, 24.13.1 and 25.4.0), doctor fails the
  builds below it by the defect, and every README and piece of advice names it. On the browser route a page that
  answered and then sent the browser to a file was refused in the words of a page that is a file, which the
  collector remembers for 30 days on every route: the refusal names the move now, and is not remembered. A gzip 206
  whose range held the whole page read "but 5259 bytes arrived" - the decoded count - and was graded partial: the
  browser route counts the bytes as they arrived, as a range does, and the keyless route quotes no decoded count. A
  page of control codes under a text/html label, or one holding U+FFFD, is graded partial and says why, where it was
  kept full. A body refused as not text, whose refusal recommends `--transport firecrawl-cli`, kept that route away
  from the page for 30 days: the refusal stands for the keyless and browser routes alone. The WebRTC switch the entry
  below names is read only by content_shell and chrome-headless-shell; Chrome and Edge read
  `--webrtc-ip-handling-policy`, passed now beside it (not run on a real browser). An `HTTPS_PROXY` holding a carriage
  return or a line feed, which Node's fetch reads past, was left off, so the keyless route went around a proxy that
  worked: the fetching children use it, and doctor says that remote collection, whose own proxy setup Node refuses
  it in, goes direct; its warnings name the requests that go direct, not "the kit's requests", which the browser
  route's guard did not. On the Firecrawl route a page whose payload says it ended at another URL is graded partial,
  where it ended named, and a CLI that printed its whole answer and then did not exit is kept, where the page it was
  charged for was thrown away and bought again. Doctor's browser-route warning for a proxy with no scheme and a raw
  `%` in its credential names `%25`, and the `http://` form with the credential's place kept. Preflight's verdicts do
  not move. Fourteen tests added, offline; eleven changed.

- **Fixed: a merge and `git am` into a gated project are judged as `git commit` is, and `--no-verify` still bypasses
  them; no fix the commit gate prints loses a ledger line or a capture paid for; the commit hook reads an escape, both
  variables, a link and a config it cannot see as `lib/machine.mjs` does or stricter; a node that cannot start goes to
  the posture; a repository git will not name is guarded; a `core.hooksPath` set for one worktree is named; and a
  skip-worktree entry is judged from the index** (the phase-2 review of the gates and hooks, round 3, 2026-11-15,
  findings 1 to 11; ADR-0277; ADR-0093, ADR-0112, ADR-0131, ADR-0214, ADR-0234 and ADR-0273 amended). A clean
  `git merge`, a `git pull` that merges and `git am` ran `pre-merge-commit` and `pre-applypatch`, which the kit handed
  on and judged nothing, so a branch that left a gated project failing merged in unjudged; both run the gate now, then
  hand on, and `git merge --no-verify`, `git commit --no-verify` after a refused merge and `git am --no-verify` bypass
  it. README names what stays unjudged - a cherry-pick, a revert, a rebase - since the one hook git runs for each is one
  `--no-verify` does not skip. A capture staged by name with its ledger line left on disk was blocked as altered, and
  each fix it printed - restore the capture or the ledger from git, or collect the page again - lost the line, the
  capture or the fetch paid for; the block names the ledger on disk and prints `git add -f research/raw/.fetches.jsonl`,
  and any other integrity block is put right in the index alone. A ledger taken out of the index was put back with
  `git checkout HEAD --`, which wrote HEAD's over the entries collected since; it is staged as it is on disk where that
  keeps every entry, checked out where nothing on disk is lost, and else HEAD's goes back into the index alone. The
  hook's escape grep read a Windows path through a folder named like `u0045678` as an escape and failed closed where the
  module read fail-open, a regression of round 2's change; it reads an escape alone now. The hook resolves
  `FETCHPROOF_CONFIG` and the kit's folder as text, as the module does; in a Windows sh a config or a snapshot that is a
  link is unreadable; and a config behind a folder this user may not search is unreadable to both readers, where both
  read it absent, fail-open. A node on `PATH` that cannot start - a shim with no version set, a `NODE_OPTIONS` it
  refuses - or a kit behind an MSYS link refused every commit on the machine, a fail-open one's too; the posture decides
  it now, and a node that dies while it judges is a block as before. The edit gate read a repository git refuses
  ("detected dubious ownership") as no repository and allowed a capture typed into its research/raw/; every project
  above the file guards it now, and the rest is the posture's. A `core.hooksPath` set with `git config --worktree`
  displaced the gate unnamed; preflight, doctor and install-hooks name it, and the unset the last two print names
  `--worktree`. A research/ entry with the skip-worktree bit set blocked every commit as an index the gate could not
  read; it is checked out with `--ignore-skip-worktree-bits` and judged. Preflight's verdicts move in two places only:
  `--strict` in a repository whose worktree sets `core.hooksPath` (a warning the check could not see), and a machine
  config the filesystem will not show (its snapshot answers, else fail-closed). Eighteen tests added, offline; three
  changed.

- **Fixed: a ZIP entry an extractor writes as a link, a device or a FIFO is refused whatever host made it or field gives
  its type; an extra block is read in one walk within a limit of records, where a crafted directory held a validation
  34 s; a case pair split inside a run of marks, and a run holding U+FF9E or U+FF9F, are refused; a hundred refusals no
  longer hide what a Unicode Path field names; and a ZIP entry named CONIN$ or CONOUT$ is refused by the set the kit's
  writer refuses** (the phase-2 review of the remote route, round 5, 2026-11-14, R5-F1 to R5-F5, and a set found while
  fixing the phase-2 review of the tests and harness, round 3, finding 1; ADR-0271, ADR-0263, ADR-0215 and ADR-0197
  amended). The reader read an entry's type from the external attributes of an entry made by Unix alone, so an entry
  Info-ZIP's UnZip writes as a symbolic link - made by FAT with a link's mode whose owner bits agree with its DOS bits, by
  VMS, Atari, BeOS or AtheOS, or carrying an ASi Unix field (0x756e) with a link's mode - validated PASS with building
  authorized, as did one 7-Zip writes as a link from the attributes of an entry made by FAT or NTFS or from Windows'
  reparse-point bit, and one libarchive types by its xl field (0x6c78); each source is read now for every entry, and any
  type but a file's or a folder's is refused as `ZIP-SPECIAL-ENTRY`. The reader made an object for every record of every
  extra block: 5,000 entries of 16,383 empty records held `openZip` - and so `artifact validate`, collect-remote and the
  MCP server's `fetch_corpus` - about 34 s before anything was refused; a block is walked once now, no further than 64
  records (`ZIP_LIMITS.maxExtraRecords`; APPNOTE names 59 kinds), and one holding more is refused as `ZIP-SIZE-LIMIT`.
  The reader counted a run of combining marks on the name as written and the key with its default-ignorable code points
  dropped, so `A`, 30 marks, a zero-width space and one more mark, beside its lower case, validated PASS and was one file
  on NTFS; it counts the run as the key does now. U+FF9E and U+FF9F, which decompose to a mark, slipped past the count,
  so a recorded name of such pairs folded about a second a megabyte; they count with the marks, and the count is one
  pass, where the pattern for 31 marks cost as much as the fold. A name past ASCII not flagged UTF-8 and a Unicode Path
  field naming another file were one kind of problem, and nothing else judged what the field named, so 101 of either
  hid a field naming `project/.git/config`, `GATE_OFF` or a second brief; they are two kinds, and the names a field gives
  are judged as names are. And the ZIP entry rule kept a set of device names of its own, without the CONIN$ and CONOUT$
  round 3 of the tests and harness added to the writer's, so `project/docs/CONOUT$` validated; it takes the writer's set
  now (`WINDOWS_DEVICE_NAME`, exported by `core.mjs`), in words that claim the documentation. Preflight's verdicts do not
  move: a recorded name holding a run past the bound, U+FF9E and U+FF9F counted, and a file one fold from it on disk are
  `raw-missing` where they were `raw-spelling`, FAIL to FAIL. Six tests added, offline; one test's comment changed, and
  render.test's entry for the `.git` refusal's words; the fixtures' `rawZip` takes an entry's host and
  external attributes.

- **Fixed: a working folder in the volume-GUID or GLOBALROOT form, or a junction to a volume-GUID target, no longer lets
  a link out of the project pass as the project's own; export-warc's default output, `artifact create`'s package, a
  deploy's SKILL.md and its mirror's removals, the scaffold and the collector's lock no longer write or remove through a
  link to a file outside the project; a linked request file, a linked contract, a loop at an old audit and a held
  capture on record no longer refuse for good, pay again or pause every queue; a read-only ledger is refused before a
  page is paid for; and the audit family records the key "constructor", a topic that is not text and a linked manifest
  saved with a byte-order mark** (the peer's re-review of 063a9f6, 2026-11-14, C70-F1 to C70-F4, and the phase-2 review
  of the locks, round 8, 2026-11-15, F1 to F11 and the two writers it found outside its task, with their class;
  ADR-0270, ADR-0252, ADR-0250 and ADR-0237 amended). The kit's one rule for a file of the project resolved the root and
  the file with Node's real path, which cannot walk a working folder in the volume-GUID or GLOBALROOT form, so every file
  of such a folder was the project's own - a linked-out plan.json was read, and `audit --force` wrote through a junction
  at research/audits - and Node reads a junction whose target is spelled in the volume-GUID form as a plain folder. The
  system's own resolution judges the pair now, Node's where the system's cannot, and a project folder neither resolves
  is refused, "open the project by its drive path"; an in-project junction under a share of the drive is the project's
  own, and a link to a device-form target is judged by where it leads, not as one that names nothing. export-warc wrote
  its default research-corpus.warc.gz through a link to a file outside the project, and `install --into` wrote the kit's
  SKILL.md through a link at a project's SKILL.md; the sweep of every writer found the same at `artifact create`'s
  package named inside the project, at a bound project's skill folder, at a bound set skill's mirror - which removed a
  file outside the project found through a link in it - at the scaffold's merged and replaced files and its .gitkeep,
  and at the collector's lock. Each asks the rule before its first byte - `--into` such a project is refused, its
  preview too, and a project bound earlier is reported failed and stays bound - and a test pins every call in the kit
  that writes or removes a file, with what keeps it to the project's own files. A builder's request with a link at its
  contract, plan.json or plan waits, named with the step that ends it, where it was refused for good; a contract linked
  out is refused before a run spends, where it was read as none and every run paid again for the searches it skips; a
  loop at an old record's main audit is a loop, not a file another program holds; a linked-out file of the corpus is
  named once, in the rule's words, not also "not a readable file" to restore from git; a fresh capture on record another
  program holds is that page's outcome, skipped and nothing paid, where it refused the run and, under auto-collect,
  paused every queue; a ledger this account may not write is refused before the first search; the audit family records
  a topic whose slug is "constructor", takes plan.json's topic only as text, reads an audit once however its name is
  spelled, reads a linked manifest saved with a byte-order mark as the manifest, and words a recorded audit's restore
  for a copy git holds, `git ls-files --error-unmatch` the check; and ADR-0252 says a waiting collector counts its two
  minutes from when it began to wait. Preflight's verdicts move: from a working folder in the device forms, or with a
  junction to a volume-GUID target at a file of the corpus, a file that leads out fails `file-outside` where it was read,
  and a project folder neither resolution resolves fails every file it holds; a linked-out evidence table, map, source
  list or plan is named once. Nineteen tests added, offline; seven changed.

- **Fixed: a proxy password no longer reaches the ledger, the timeline or a witness file; a capture is graded full only
  when the kit can show its body is the whole page asked for; a Firecrawl status check past its deadline is no longer
  "not authenticated"; a CLI that answered is not thrown away; the guard tries each address a name resolves to and keeps
  WebRTC to the proxy; and the proxy and Node advice names its cause, its variable and builds doctor passes** (the
  phase-2 review of the transports, round 2, 2026-11-14, F1 to F17; ADR-0274; ADR-0246, ADR-0213 and ADR-0230 amended).
  A carriage return or a line feed after a credentialed `HTTP_PROXY` - a CRLF env file, PowerShell's `Get-Content -Raw`
  - passed the kit's reading, which WHATWG's URL makes drop it; Node's proxy switch was turned on, Node refused the
  value quoting it whole, and the keyless child's stack, password in it, was recorded as the fetch's error in
  `research/raw/.fetches.jsonl`, which is never edited, the timeline and `research/witnesses.jsonl`, while doctor said
  the proxy was fine; a raw `%` in the user name or password ended every keyless fetch in "URI malformed". Such a value
  is now one Node cannot use: left off, named, the cause and its remedy said. And wherever the kit reads another
  program's words - the four fetch children, the guard child, Chromium, the Firecrawl CLI, a server's reason - one rule
  takes out a URL's credential and every secret value of that program's environment, and a dead child is one bounded
  line; a page's bytes are never rewritten. Graded full and not shown to be the page: a 206 whose Content-Range claims
  the whole page over a third of it (held to the bytes read now, on every route), a body framed by its connection's
  close and cut short (partial on the keyless route, and on the browser route for a plain-http page, which the guard
  sees), a page that navigated itself after it loaded to a 404 page, kept as the page asked for with status 200 (its
  error refused now, a page it moved to kept partial), bytes with NULs under `text/plain; charset=ISO-8859-1` (refused as
  not text, a standing refusal), a byte-order mark before windows-1252 bytes (a named fallback), and a 206 the Firecrawl
  CLI reports (partial). A `firecrawl --status` stopped at its 120 s deadline read as "not authenticated", with
  `firecrawl login` as the fix, and a run with no transport chosen stamped the paid pages `firecrawl-cli-anonymous`:
  doctor names the stop now, and selection refuses before spending. A CLI that printed its answer and exited 0 while
  something held its pipes past the deadline was recorded as no answer and bought again: it is kept. On the `.cmd` shim
  route the deadline ends cmd.exe and not the CLI, and the words say so. The guard connected to the first address a
  name resolved to - `localhost`'s ::1 before 127.0.0.1 - and now tries each; Chromium runs with
  `--force-webrtc-ip-handling-policy=disable_non_proxied_udp`, so a page's STUN no longer goes around the guard;
  `--fallback` names `http-keyless`, not the browser, behind a proxy the guard refuses. Doctor's warning for the browser
  route gives the remedy for the refusal's cause in the variable it was read from; the advice names Node 24 or 26 with
  no "Active LTS", and the proxy advice the stated floor, 22.22.1, not 22.21. Preflight's verdicts do not move.
  Twenty-three tests added, offline; five changed.

- **Fixed: no command the kit prints names a value a shell would read otherwise or restores a file outside the captures;
  hidden text in a folder's name is named escaped; two spellings a line shows as one name are said to be two; the lock
  refusals' commands run in Git Bash and on Linux; and the commit hook's words and posture rows say what it reads** (the
  phase-2 review of the CLI output and escaping, round 3, 2026-11-14, findings 1 to 11, and the sweep its fix asked for;
  ADR-0273; ADR-0218 and ADR-0234 amended). The bundle hint after a render printed `audit.mjs --zip --topic -rf`, which
  the kit's parser reads as no value, and now prints `--topic <key>` and names the key; handoff's altered and
  line-ending remedies and the commit gate's restore checked out any file a ledger names, so an entry naming
  `src/app.js` had the builder discard the uncommitted work there - a restore is now printed for a capture alone, and
  any other file is named with no command. A folder beginning with `~` or `+` gets no `cd` (PowerShell read
  `cd "~/x"` as the home folder's), its GATE_OFF path prints as `./~/...`, and a nested project's Fix line says it runs
  from the repository's top level. The lock refusals' look-up is `tasklist -FI` (Git Bash turned `/FI` into a path) or
  `ps -p <pid> -o pid,comm,args` (neither procps-ng's ps nor the BSDs' has `lastcomm`), and on Windows the delete names
  its shells and gives sh its own `rm`. The package README's re-package command quoted a ref or workflow in single quotes, which a quote in it ends
  and cmd.exe does not read; a value is now bare, in double quotes, or named in a step that prints no command. A folder
  holding one of 24 more default-ignorable format characters - sixteen of which spelled a sentence in hex digits that
  the lock refusals, the Fix line and "Judged by" printed raw - is named escaped. Preflight's, handoff's and the gate's
  findings about two spellings one joiner or one Unicode form apart say so in words, where they read "rename X to X".
  The commit hook's header and the map name the escapes its posture reader reads as they are, and two posture rows hold
  "the config decides" against a fail-closed snapshot. ADR-0218's eighth amendment is corrected: the kit's path in a
  command is bare unless it holds whitespace. Every command the kit prints that embeds a value is now listed in
  ADR-0273, and render.test fails on one the list does not name. Preflight's verdicts do not move.

- **Fixed: a suite run whose temp folder cannot be used is refused, where it ran on in the operator's own home; a child
  runner of the tests loses the run's own variables in any letter case; on Windows CONIN$, CONOUT$ and a device's name
  with a colon are refused before the write, in words that claim no more than Microsoft's documentation; `artifact
  create` keeps a packaging refusal's own words and leaves no folder behind a refused name; and the README names the
  runs of the runner the watchdog moves** (the phase-2 review of the tests and harness, round 3, 2026-11-14, findings 1
  to 7; ADR-0267, ADR-0123 and ADR-0247 amended). The runner makes the run's scratch home in the temp folder (in the
  platform default when that folder is inside the checkout; corrected in place, 2026-11-15), and when that folder
  could not be used - TEMP naming a file, a read-only folder - it said so and ran on with the operator's
  HOME, USERPROFILE and APPDATA, so the tests read the machine config and doctor ran the Firecrawl CLI's `--status`
  under the operator's profile; such a run is refused now, exit 2, before any test, naming the folder and the fix. The
  tests that start a child runner left CI, `FETCHPROOF_ALLOW_UNSUP` and `FETCHPROOF_RESULT_FILE` out by their exact
  names, which the runner keeps and Windows reads in any case, so a hand run with `fetchproof_allow_unsup=1` failed a
  support-policy test and a result file so spelled was written over by selftest-cli's children; they go in any case
  now. Microsoft lists CONIN$ and CONOUT$ among the DOS device names and says a colon after one is ignored:
  `export-warc --out <folder>/CONOUT$` said "wrote", and `--out <folder>/NUL:` ended in a Node stack at the rename and
  left an empty `.NUL`; both are refused by name now, as are the same names for `artifact create --output` and
  `researcher-release fi-validate --report`. The refusal said "so another program opens the device", which Windows 11
  does not do for a name with an extension or for COM0 and LPT0; it says the name is a device's in Microsoft's
  documentation. `artifact create` asked `writeFailure` about every error, and the packager refuses a link out of the
  project with OUTSIDE_PROJECT, a code `writeFailure` knows as a write's, so that refusal lost the link's name and
  "Remove the link" to "could not write a file", and a project file the kit could not read was named one it could not
  write; only an error the write raised is a refused write now. And it made the output's folder before `writeBytes`
  judged the name, so `--output <new>/NUL` left `<new>`, empty, where ADR-0267 says no folder is made; `writeBytes`
  makes it, after its check. The kit README, and this file's note of 2026-11-13 on the watchdog, said a change to the
  watchdog moves no child but those given half of it; selftest-cli's runs of the runner are given one whole period,
  and both say so. Preflight's verdicts do not move. Four tests added, offline; three changed, and
  six more give their child runner an environment built by the new rule.

- **Fixed: a ZIP entry's Unicode Path extra field, or a name past ASCII with no UTF-8 flag, no longer carries a `.git`, a
  repository, `GATE_OFF` or a second brief past the validator; the rename for two spellings prints no command a shell
  would read in part; a long run of combining marks no longer stalls a validation; a structural fault, a broken manifest
  or a hundred problems of one rule no longer hide a `.git`, `GATE_OFF` or an entry outside the project; and the producer
  leaves out a repository split across two folders** (the phase-2 review of the remote route, round 4, 2026-11-13, R4-F1
  to R4-F12, and a road found while fixing R4-F1; ADR-0271; ADR-0215 and ADR-0263 amended). An entry names its file in
  its header and may name it again in an Info-ZIP Unicode Path extra field (0x7075), which UnZip, Python's zipfile and
  7-Zip read from the directory record and libarchive's tar - Windows' own `tar.exe` - from the local header, and write in
  the entry's place; the validator read the header alone, so an entry listed as a note whose field named
  `project/.git/config`, a bare repository, `GATE_OFF` or a second brief validated PASS with building authorized. And a
  name past ASCII with bit 11 clear is read in each extractor's own encoding - UnZip's OEM table writes byte 0xD5 as "i"
  and 0xDC as "_" - where the validator read it as UTF-8, so `GATE`, 0xDC, `OFF` and a `commondir` so spelled validated
  PASS too, and Git for Windows' UnZip wrote `GATE_OFF` and a repository. A Unicode Path field may only repeat its
  header's name now, and a name past ASCII travels only flagged as UTF-8 and UTF-8, as the kit's producer writes every
  name. The two `git mv` steps the findings about two spellings print named each file bare, so a capture named
  `A$(echo INJECTED)-...` printed a line that ran `echo INJECTED` in bash and in PowerShell when pasted: a command is
  printed only for names every shell the kit names reads as written in double quotes, and other names are given in
  words; where the two spellings part at a folder, the folder is renamed once; a file git already records under the
  ledger's name is renamed on disk alone; and handoff's remedy names no git outside a repository. NFKC orders a run of
  combining marks in quadratic time, so a ledger line naming `A` and 64,000 marks held a validation 46 s: a segment is
  folded only within an entry name's bounds - 1,024 units, no run of more than 30 marks (Unicode's Stream-Safe bound), an
  NFKC within the limit - and keyed as written past them, the reader refuses an entry name past them, and a name holding
  a slash maker is folded in runs, where a deep one took 500 calls. The checks that read names alone run however the
  container or the manifest is faulty; a chain finding's kind carries its rule, so 101 missing captures no longer hide an
  entry naming a path outside the project; and a name the reader refuses is judged as Windows writes it too, so 150 names
  ending in a space no longer hide `.git./config`. The name refusal reads a ledger behind a byte-order mark as the chain
  check does; the producer leaves out a repository split across two folders one key apart, which its own read-back
  refused; and the producer's refusal and handoff's paragraph for two spellings name a compatibility form with the
  filesystem that folds it. U+0345 before a mark of a lower class keys apart from its own upper case, the one exception,
  named now. Preflight's verdicts do not move. Fourteen tests added, offline; two changed, and the test fixtures' writer
  flags a name past ASCII as UTF-8, as the kit's writer does.

- **Fixed: a link in a cloned project no longer has the collector, `doctor --fix-arity` or a reader read or write
  outside the project; a refusal after a paid page pauses the queue again; the waits after a fetch are bounded and said;
  and the audit family holds its names to its own alphabet** (the phase-2 review of the locks, round 7, 2026-11-13, F1 to
  F10, and the peer's re-review of 5e8af0b, 2026-11-13, C64-F1 to C64-F7; ADR-0270, new; ADR-0252, ADR-0250 and
  ADR-0237, amended). A clone can carry a link at any name. One at research/EVIDENCE.md, SOURCES.md or the ledger, to a
  file outside the project, had the collector pay for the page and then write the row or the entry to the file it named,
  and `doctor --fix-arity` repair that file; a linked ledger, plan.json or kit.json was read by preflight, the gate,
  handoff, doctor, the hook and research, which printed JSON.parse's reading of its first characters; research/raw linked
  out cost a page every run before it was refused; research/audits a link to itself was told to wait for another
  program. One rule now judges every file and folder the kit reads or writes in a project, before a byte of it is read
  or written: a link at the name or on the path that leads out of the project, names nothing or loops back to itself is
  refused by the writers, `LINK_OUT`, exit 2 - the collector before the fetch - naming the file and the link and never
  what it names, and the gate reads it as no file and fails, `corpus-shape`/`file-outside`. A link inside the project, a
  project that lives under a link and a working folder spelled with the long-path prefix are the project's own; from such
  a folder `audit --list` lists the audits again. So a preflight verdict moves: a project keeping a file of its corpus
  outside itself through a link now fails. A refusal met after a paid page - the ledger's append refused, a disk with no
  room - is the collector's, and the next request meets it: since research.mjs reports such a page the queue ran every
  queued request into it, each paying its page, each failed for good; it pauses now, "research.mjs refused after it paid
  for 1 page(s) ...", the page charged, and the pause and the request's result quote research.mjs's cause line, where a
  lock a live run holds was told "delete the lock file". The capture's reading, the ledger's reading and the append after
  a fetch share one budget of two minutes, said once a step waits, where one page could hold the collector's lock six
  minutes in silence; a source sibling written and not read back for its hash is removed, as "not kept" says. A manifest
  key such as `x$(whoami)` is refused before anything is written - every name the audit family writes is lower-case
  letters, digits, hyphens and dots - where it stood unquoted in the restore and the bundle hint printed to paste; a
  record holding an object where a name goes is refused by its key, where every command of the family crashed; each
  audit untitled records name is read once by a render; a manifest that does not parse exits 1 with its fix, where it
  exited 0; one saved with a byte-order mark is read, and a fault is placed by an editor's line count, and only where
  JSON.parse gives a position; the restore names a staged audit's case; and the render reads a folder at SOURCES.md,
  BRIEF.md or kit.json as the gate does, and refuses while another program holds the override log.

- **Fixed: an `<svg>` or a `<math>` nested in one an HTML block left open, a void element past an `<svg>` its block
  opened with an end tag after it, and a line with no `|` that a carriage return alone parts straight under a table no
  longer let the reader judge a page GitHub shows otherwise than it reads it; a later table in a closed block, a line
  under a table the kit does not read as plain text, and one JavaScript's trim empties are named as GitHub shows them;
  the frozen corpus takes the pages of the re-review of 4b51608** (the re-review of the reader commits 2a94f04 and
  4b51608, C60-F1 to F7; ADR-0203, ADR-0207 and ADR-0239, amended). GitHub reads an `<svg>` or a `<math>` an HTML block
  leaves open with the elements open in it (corrected in place, 2026-11-15: this said as a stack of open elements,
  which neither of GitHub's renderings keeps; the re-review of 287c45e, C68-F2): one nested in it - in a later block, a
  paragraph or a heading - is closed by its own end tag, and the outer one stays open, so GitHub showed nothing past
  the next `<hr>`, `<br>` or `<img>`, or in its markdown rendering past the next thematic break. The reader kept one
  record of the element left open, read
  the nested element's end tag as closing it, or a nested `<svg>` as taking the place of one only the gfm rendering
  held open, and judged the table below: 14 pages, nine of them regressions of the fix for the reader gate's third
  batch. It counts the elements open for each rendering and name now. A void element past an `<svg>` its block opened
  was cleared by a later end tag of an element the block opened above the svg, matched by name alone, which on seven
  pages closed nothing that held it: no end tag clears it now, and the shapes GitHub shows, among them
  `<div><svg><img src="x.png"></div>`, are refused, named. A line with no `|` that a carriage return alone parts,
  under the last row, ended the table unnamed while GitHub showed its parts and the rows below it as rows: it is named
  now, with the blank line it lacks (corrected in place, 2026-11-15: where the last of its parts that is a row was a
  row of the table, so one whose later parts made a table of their own, or a line with a `|`, was not; the re-review of
  287c45e, C68-F3). The words: a later table in a closed block is one GitHub does not show as a table
  (a fence shows it as code), and class 3's rule is said as the reader draws it, the block's first line not read and
  its end marker alone on its last; a line under a table the kit does not read as plain text is named by its first
  such character, where it was called Markdown or HTML; a line the kit's trim empties is named by its characters. The
  reader is linear again on many tables in one closed block and on many elements in one HTML block. The writers write
  each shape escaped already, and refuse such a file. The frozen GitHub corpus (ADR-0239) takes 73 of the review's 75
  pages, rendered in both modes when it composed them, with no call to GitHub: 6,798 pages, 3.68 MB, scanned for paths
  and secrets. It reads with no false pass, where the code before had 23, and 461 over-refusals, each named; the loop
  of batches stays closed.

- **Fixed: the commit gate prints a `cd` or a restore only where cmd.exe, PowerShell and sh all read it as written; a
  folder whose name holds hidden text is named escaped; a refused `--out` through a link names the link's target
  escaped; a lock refusal's command reaches the lock; `research --status` escapes the providers it reads; the misspelled
  remedy shows two spellings one joiner apart; and a posture row sees a reader that lets the snapshot decide** (the
  phase-2 review of the CLI output and escaping, round 2, 2026-11-13, findings 1 to 9; ADR-0218 and ADR-0234 amended).
  This corrects the entry below for the Fix line, whose `cd` worked as printed in sh alone, and for "the five shapes",
  which are two classes. The Fix line's `cd` quoted a folder by sh's rules alone, which PowerShell does not read: in
  Windows PowerShell the printed `cd` into a folder named `p$(...)` ran what the name held, and neither PowerShell nor
  cmd.exe reached `docs/cost-$5-tier`; the restore fix quoted a ledgered capture's name the same way, and git read a
  `[12]` in it as a pattern. A `cd` is printed only into a folder holding no quote, curly double quote, `$`, `%`, `!`,
  backtick, backslash, `*`, `?`, `[` or `]`, and not beginning with `-`, in plain double quotes; any other is named with
  no command and a line saying why, and a capture named outside letters, digits, `.`, `_`, `-` and `/` is restored from
  a names file, as handoff restores one. A folder whose name held a run of tag characters - ASCII no one sees - a run of
  variation selectors or a Hangul filler printed raw in the Fix and GATE_OFF lines and the edit hook's "Judged by":
  hidden text is told by Unicode property now, an emoji Unicode recommends set aside, and such a folder is named escaped.
  A refused `export-warc --out` or `artifact create --output` through a link named the link's target as the disk spells
  it, raw - U+2028, a line beginning PASS, U+202E, ESC: it names the path as typed and, after it, the target escaped. A
  lock refusal's `rmdir`, `del` or `rm` named a project folder spelled with a zero-width space or an emoji escaped, so it
  reached no file, and on POSIX `rm` left a path holding a space unquoted: the printers keep the working folder as
  given, and each command is quoted, or not printed where a shell would read part of the path. `research --status`
  printed the search providers `.usage.jsonl` names raw, an ESC sequence and a forged PASS line among them: one line of
  `printableLine` now. The misspelled remedy kept a zero-width non-joiner raw, so two spellings printed alike: it is
  escaped, with a line saying so and where `handoff --json` holds the names. The posture row for a fail-closed config
  beside a fail-open snapshot asked the module first, which refreshed the snapshot from the config, so a reader letting
  the snapshot decide passed it: each row lays its files before each reader. Preflight's verdicts do not move.
  Eighteen tests added, offline; three changed, and the hook group's two posture loops.

- **Fixed: on Windows the suite's runner removes a vendor key or a kit variable whose name is spelled in another
  letter case, and the test that asks for the live collect can spend nothing whatever its environment holds; a name
  Windows refuses for a character is named, and an output named for a device, or ending in a dot or a space, is
  refused before it is written; `artifact create` names a refused write by its cause; a full run fails when the README
  states its count in another form; and the repository's git checks and three workflow scans no longer pass having
  checked nothing** (the phase-2 review of the tests and harness, round 2, 2026-11-13, findings 1 to 8; ADR-0267;
  ADR-0120, ADR-0123, ADR-0183 and ADR-0247 amended). On Windows a variable's name is read in any letter case, and
  the runner's scrub compared each name with the vendor keys and the kit's prefix exactly, so a key spelled
  `serpapi_api_key` reached every test, and the selftest-cli test that sets `FETCHPROOF_LIVE=1` for its child, which
  deleted the keys by their exact names too, turned the live collect on: a false red at every full run, or with the
  Firecrawl key spelled so as well and its CLI on PATH, a real collection, the commit hook's runs included. The scrub
  judges each name in upper case now, on every platform, and that test gives its child none of its own keys or kit
  variables in any case, a home of its own and a PATH holding nothing, plus a stand-in under the lower-case name.
  Windows answers a name holding `<`, `>`, `"`, `|`, `?`, `*` or a control character with the ENOENT it gives a long
  one, and `export-warc --out <folder>/a?b.warc.gz` - or a quoted folder ending in a backslash, which cmd and Windows
  PowerShell 5.1 hand on ending in a double quote - still reached the top as a Node stack and exit 1, and new-project
  into such a folder blamed a dangling link; `writeFailure` names it now, "a name in the path holds a character
  Windows does not allow in a name", exit 2. Node writes every path through the long-path prefix, which turns
  Windows's device names and its dropping of a last dot or space off, so `export-warc --out NUL` - the Windows way to
  discard an output - wrote a real file named NUL and said "wrote", and that file, `report.` and `report ` were ones
  cmd's del and PowerShell's Remove-Item could not remove; `writeBytes` refuses such a last name on Windows before it
  writes - the device names with any extension, as the kit refuses them for a ZIP entry - and the writers that take
  an operator's name, `export-warc --out`, `researcher-release fi-validate --report` and `artifact create --output`,
  exit 2 or 3 naming it. `artifact create` answered a refused write with Node's words, naming the scratch file
  `writeBytes` had already removed and not the cause; it names it through `writeFailure`, as the other writers do,
  still exit 3. The runner read the README's count from a line that begins "<count> tests, offline" and checked
  nothing when it found none, so a line made bold, reworded or deleted turned the check off; a full run fails now,
  naming the line it reads. repo-hygiene's git checks compared git's top level with the checkout's folder by realpaths
  that keep the spelling a run was started with on Windows, and read any git failure as "not a repository", so a run
  from the folder typed in another case, or a checkout git refused under the run's scratch home, printed nine of them
  ok having run no git check; they ask git whether the folder is its work tree's top, a checkout git cannot read is
  UNSUP naming git's words, and only a folder with no `.git` beside `fetchproof/` skips; hook.test's check of the
  hooks' modes in the index does the same. Three tests that scan the workflows read `.yml` files only, where GitHub
  runs `.yaml` ones too; they read both, and a repo-hygiene test holds every scan to it. The kit README said every
  child a test waits for is given half a watchdog period; it says which are. Nine tests. Preflight's verdicts do not
  move.

- **Fixed: a `.git`, a `HEAD` or a second brief spelled in compatibility forms no longer validates PASS, a FAIL report
  names every kind of problem a package holds, the rename the two-spellings findings advise works where the two names are
  one file, a name and its own upper case are one name, and a planted source sibling beside a named one is named again**
  (the phase-2 review of the remote route, round 3, 2026-11-13, R3-F1 to R3-F4 and its reading of round 2's verdicts;
  ADR-0215 and ADR-0263, amended). The key the validator and the producer compare package names by took NFC, which keeps
  every compatibility character, so a `.git` in fullwidth letters or with a one dot leader (U+2024) for its dot, a `HEAD`
  in fullwidth letters beside `objects` and `refs`, a second brief `BRIEF`, U+2024, `md` and `GATE`, U+FF3F, `OFF` each
  validated PASS and authorized building - each the plain name to a ZFS dataset that normalizes file names by NFKC. The key
  is Unicode's NFKC_Casefold now, its case folded by the key's own rounds and normalized again after them, applied a
  segment at a time; each such spelling is refused as the plain one is, and the producer leaves such a folder out. A name
  that merely holds a compatibility character still travels; two names one compatibility form apart, such as `x2.md` and
  `x`, U+00B2, `.md`, are one name and `ZIP-CASE-COLLISION`. The key was not normalized after the case was folded, so eight
  Greek letters such as U+0390 had a key apart from their own upper case; every key is a fixed point now, read for every
  case pair. A validation listed the first 100 problems of each code, and one code stands for several rules, so 100
  undeclared notes hid a `.git` whose config runs an fsmonitor, a repository or `GATE_OFF`, 100 `.pem` files a credential
  in a file's text, and 100 names ending in a space an entry that climbs out of the archive; it lists the first 100 of each
  kind now, and the problem that closes a kind's list names the kind. The rename every finding about two spellings advises
  said "with git mv", which refuses ("destination exists") where the filesystem reads the two names as one file; it is two
  git mv steps through a name of its own now. And `source-unnamed` passed over any `.source.html` one key from a source the
  ledger names, so one planted beside the named file was named by nothing, and under `preflight --strict` such a project
  went from FAIL to PASS; only the file the ledger's entry resolves to on disk is passed over now.

- **Fixed: a vertical tab GitHub keeps at a row's edge, a character before a row's first `|` that GitHub reads as a
  cell of its own, and a later table whose header GitHub reads past a carriage return alone no longer let the reader
  judge a page GitHub shows otherwise than it reads it; the gate reads its sentinel as a line of a text and in a table's
  cell; the frozen corpus takes the pages of the reader gate's fifth batch that add a verdict, and the loop of batches
  ends there** (the reader gate's fifth batch of random pages, and the owner's decision of 2026-11-13; ADR-0203,
  ADR-0207 and ADR-0239, amended). The kit reads a row with JavaScript's `trim`, which drops a vertical tab, a form feed
  and a no-break space; GitHub does not: its gfm rendering shows a vertical tab at a cell's edge as a replacement
  character, and any of the three before a row's first `|` is a cell of its own, which shows the row one column right.
  The reader judged such a row as trimmed; it refuses it now, naming the character, with the remedy to remove it
  (corrected in place, 2026-11-15: a vertical tab beside a form feed or a no-break space at a cell's edge, and such a
  character at the header's edge, were judged until the re-review of 287c45e, C68-F8 and F1).
  GitHub ends a line at a carriage return alone and the kit does not, so a later table's header GitHub read on a line
  of its own inside a line of the file - `<div x="">`, a carriage return and the header, in a block below the table
  read that hides it - was missed, and the reader judged the archived table read; it is read now, and the page refused.
  The writers write none of these characters at a row's edge, and refuse such a file. The gate read the test's own
  sentinel line as hidden where GitHub showed it as a line of a text or in a table's cell; it reads it as shown now,
  unless the text holds a line led by `|`, which may be a table a block took in. The frozen GitHub corpus (ADR-0239)
  takes the batch's 19 pages that add a verdict and 19 seeds, and records the batch whole: 6,725 pages, 3.65 MB,
  scanned for paths and secrets. It reads with no false pass, where the code before had 10, and 445 over-refusals,
  each named. By the owner's decision no batch follows the fifth: the frozen corpus stays the regression net, and a
  false pass found in a real document, or a change to the reader that touches what the gate judges, reopens the loop.

- **Fixed: a page held between its fetch and its ledger entry is recorded, not paid for twice; a page's refusal under
  auto-collect is charged what the run measured; `audit --force` refuses a corpus it cannot read; an install state moved
  aside keeps git's record of the hooks folder; and a link at index.json to a file outside the project is never read**
  (round 6 of the phase-2 review of the locks, 2026-11-13, F1 to F5; the peer's re-review of 364f88c, 2026-11-13, C61-F1
  to F6; ADR-0252 and ADR-0250, amended, each lifting the freeze for its refusals). Once a page was fetched,
  `collectOne` read the ledger again, appended the entry once and read the new capture back once for its hash, and a
  moment's hold on either file - a sync client reading the ledger, a scanner opening the capture - stopped the run with
  the page paid for and unrecorded, and the run again paid for it again: the ledger's reading, the append and the hash's
  reading are tried again, a hold on a page paid for waited out for up to two minutes, counted from the fetch's return,
  while a collector waiting on the lock gives up two minutes after it began to wait, which can come first (corrected in
  place, 2026-11-15); a hold past that says what it leaves. A table's write the system refused after the fetch - a
  reader that shares reads and not writes - said "could not write research/EVIDENCE.md" alone: it names the capture and the row to add. A
  refusal met on a page sent auto-collect no accounting, so the request failed as "collection accounting unavailable"
  and its whole reservation was charged, though no page had been fetched: research.mjs reports what the run had paid for
  when the refusal came, the request is charged that and failed in research.mjs's words, and the pause says "refused
  before it paid for a page". `audit --force` read a table another program held as an empty one and wrote it into a new
  immutable audit: the render reads its corpus as a writer reads, refusing a file it cannot read, exit 2, nothing
  written. The install state's refusal offered "move it aside, which forgets what it records", and the next install
  unset git's record of the operator's hooks folder: with no state, git's record is the folder the kit's gate replaced -
  the install keeps it, the uninstall restores it - and the words say what moving the state aside forgets and keeps.
  index.json was read through a link before the link was judged, and a file there that was no JSON was quoted in
  JSON.parse's words - a clone's link to a key file printed part of the key: a link to a file outside the project is
  read by no command of the family and refused by the render and by --zip, and a manifest that does not parse is said
  to by line and column, never by its text. A topic record that was null crashed every audit command: it is refused by its
  key. A crafted old-shape manifest made each render cost versions times subtopics inside the collector's lock: the
  recorded audits are gathered in one pass. Another topic's audit at the render's name was told "render without
  --force", the render just refused: it is named as that audit, with a step that ends the refusal. The restore the
  remedy named, `git checkout --`, left line ends a checkout rewrote: the words name the restore that undoes them. The
  duplicate-name rule's words miscounted the cut: they are worded as the cut applies it, naming the name both IDs make.
  Fourteen tests added, offline; four changed.

- **Fixed: where the posture decides, the commit gate prints its error escaped; its Fix and GATE_OFF lines and the edit
  hook name a folder as it is; a refused `--out` or `--output` names the path as typed; and the gates and the hook's
  posture reader do what ADR-0214 and ADR-0234 say in a work tree GIT_DIR names, for a payload that names no tool, for
  the research/ of a top level the edit gate cannot look at, after an install cut short and for a config that is not
  JSON** (the phase-2 review of the CLI output and escaping, 2026-11-10, F2 and F4; the phase-2 review of the gates and
  hooks, round 2, 2026-11-13, R1 to R6; ADR-0182, ADR-0214, ADR-0218 and ADR-0234 amended). Where the posture decides,
  the commit gate wrote its error as it stood, and a folder below the top level named with U+202E reached the terminal
  raw beside the hook's "allowing this commit"; it prints through `printableLine` once the kit's modules have loaded.
  The Fix line's `cd <folder> && ...`, the GATE_OFF lines and the edit hook's "Judged by the project at" printed a
  folder holding U+200B as its escape, so the `cd` reached no folder and a GATE_OFF made at the printed path turned
  nothing off; they name it as it is on disk now, and a folder whose name holds a character that ends a line, drives a
  terminal or reorders what it shows is named escaped, with no command into it. A refused `export-warc --out` or
  `artifact create --output` names the path as typed and the evidence IDs escaped. In a work tree git keeps apart from
  its repository (GIT_DIR set, no `.git`), a staged list git could not give was "not gated" on a fail-closed machine; it
  goes to the posture, exit 2. A payload that names no tool and no file - an upstream rename of the payload's keys, an
  empty stdin - was judged by the cwd alone, "allow - not a gated project" under hard-block on a fail-closed machine; it
  is answered as an edit tool's call that names no file is. Below a top level whose `research/` it cannot look at, the
  edit gate let a write of that top level's own `research/raw/` or `research/GATE_OFF` go to the posture; both are
  denied under every posture. After an install cut short, the gate's line names the copy the kit was installed from,
  since the deployed install.mjs and doctor.mjs may not load either. The commit hook's posture reader took a `{` first
  and a `}` last for a config that parses, so a trailing comma, `{failOpen: false}`, a comment, `truee` or a form feed
  read fail-open where `lib/machine.mjs` fails closed; it reads JSON's grammar now, in POSIX sed, and in the five shapes
  where the two still read a config apart the hook is the stricter, pinned with both codes. ADR-0182 marks the sentence
  ADR-0214 replaced. Preflight's verdicts do not move.

- **Fixed: on Windows `export-warc --out` with a name over 255 characters is refused by name, not a stack; the
  three children bounded at half the watchdog get a whole number of milliseconds; "within the bound" is read on
  the fastest of three rounds after a warm-up; a test of a workflow fails when the workflow is not there; and
  a live collect asked for under the runner is reported as not run** (the fresh-eyes review of the test-runner
  fixes, 2026-11-09, findings 1, 2, 3, 5 and 6 - its finding 4 corrects the entry for those fixes, further
  down this list; ADR-0247; the headline corrected 2026-11-13, see the end). Windows answers a name over 255
  UTF-16 units with ENOENT, not ENAMETOOLONG, so
  `export-warc --out` with a name of 256 characters wrote its scratch file, failed the rename onto that name
  and reached the top as a Node stack and exit 1 - and warc.test.mjs, whose half for that name returned on
  Windows, printed ok. `writeFailure` now names an ENOENT on Windows whose path holds such a name, "a name in
  the path is longer than Windows allows", so the command exits 2 there as it does elsewhere, and the half
  runs on every platform; `new-project` into a folder of such a name, which blamed "a link to something that
  no longer exists", names the length too. Three tests bounded a child at `TEST_TIMEOUT / 2`, which is 30000.5
  under a FETCHPROOF_TEST_TIMEOUT of 60001 - a value the harness accepts - and spawnSync threw
  ERR_OUT_OF_RANGE before it spawned: five tests failed on a number. They use `CHILD_TIMEOUT`, half the
  watchdog rounded down, and the quote search's child waits at most a sixth of it between two measurements,
  where one wait of 5 s filled the 5 s a watchdog of 10 s left it. `withinCost` and `equalWork` read "within
  the bound" on one round, and the light side runs first and cold: noise there only lowers the ratio, so one
  slow light run read work 6x as costly as within 4x. They now run the light side once untimed and read
  "within" on the fastest of three rounds, as http-linear.test.mjs reads the extractor; the tests timed so
  take about three times as long (14.6 s to 41.6 s across them, measured on Windows). Ten tests in
  architecture-map, one in collector-workflow and the kit README's link test returned, or skipped, when the
  file they read was not there: with live-collection.yml renamed, the seven tests of the paid live workflow
  printed ok. Each now fails, naming the file. live-collect.test.mjs said `FETCHPROOF_LIVE=1
  SERPAPI_API_KEY=... node fetchproof/bin/selftest.mjs` runs the live collect, but the runner keeps the opt-in
  and removes the key (ADR-0123), so its OFF test passed and the run read "all tests passed". Asked for with
  no key, it is now UNSUP, `NO-LIVE-KEY`, naming the runner's scrub; how a live run may carry keys is the
  owner's to decide. Four tests.
  Corrected 2026-11-13 (the phase-2 review of the tests and harness, round 2, finding 8): the headline said a
  child a test waits for is bounded by half the watchdog, and the kit README said it too. Three call sites are -
  the quote search's two, and the lock attempt three tests share - and so is the harness test's own probe;
  selftest-cli's runs of the runner are given one whole period (`TEST_TIMEOUT`), and move with it; the other
  children keep a fixed bound of their own, or none, and the watchdog's setting does not move them. The README
  says which children now. (selftest-cli's runs added to this note on 2026-11-14: it and the README had left them
  out - the phase-2 review of the tests and harness, round 3, finding 7.)

- **Fixed: an `<svg>` and a void element in one HTML block, an `<svg>` end tag GitHub's gfm rendering does not close
  at, a line with no `|` straight under a table, a table a tag left open takes in, and a later table in a closed block
  that holds other text no longer let the reader judge a page GitHub shows otherwise than it reads it; the gate counts
  a sentinel GitHub shows as text as shown; the frozen corpus takes the pages of the reader gate's fourth batch that
  add a verdict, and records the batch whole** (the reader gate's fourth batch of random pages; ADR-0203, ADR-0207 and
  ADR-0239, amended). `<div><svg>` and an `<hr>`, a `<br>` or an `<img>` in the same block hid what GitHub wrote after
  the void element, and the reader read a void element only in a later block: the table below is refused now, with
  the remedy to close the svg before it. `</svg >` - or a tab or a form feed before the `>` - closed an `<svg>` in
  GitHub's markdown rendering and not in its gfm rendering, which hid the table below a later `<hr>`: the reader
  closes it there in the markdown rendering alone now, and names the end tag. GitHub continues a table with a line
  straight under its last row that starts no block of its own, a line with no `|` too: the reader ended the table
  there and judged it while GitHub showed a row more. A line of plain text there is read as the row GitHub shows now,
  named with the blank line it lacks (a prose line under DISCOVERY's table is then a row with no ID of the table's, and
  the checks say so); a line holding a character the kit does not read as plain text ends the table, named by that
  character (corrected in place, 2026-11-13: this said a line of Markdown or HTML, which a colon or a letter past
  ASCII, shown as typed, is not). A `<select>` or a `<template>` in the table GitHub writes into a tag an HTML block
  leaves open, whose cells are no cells, is read so. A later table in a closed comment, fence, `<script>` or `<pre>` is
  a copy GitHub does not show as a table only where the block holds nothing past its first line but the table, blank
  lines and its end marker alone (corrected in place, 2026-11-13: this said a copy GitHub shows as text, which a comment
  hides, only where the block holds nothing else): one that holds other text took in the table the file means on one
  page, and the page is refused now. The writers write
  each shape escaped already, and add a row below a line GitHub reads as a row. A sentinel line GitHub writes into an
  HTML block's raw HTML, with no blank line above it, is text both modes show: the gate's verdicts count it as shown
  now. The frozen GitHub corpus (ADR-0239) takes the batch's 22 pages that add a verdict and 34 seeds, and records the
  batch whole in provenance.json: 6,687 pages, 3.62 MB, scanned for paths and secrets. It reads with no false pass,
  where the code before had 24, and 430 over-refusals, each named.

- **Fixed: the browser route renders under Node's own proxy switch and names a guard child that ends,
  a 206 Partial Content is graded partial, doctor names a proxy the browser route refuses, `checkNode`'s
  advice names the floor doctor holds, and a stopped Firecrawl CLI names its deadline** (the fresh-eyes
  review of the transport fixes, 2026-11-09, F1 to F5, and a finding of fixing F1; ADR-0246, with
  ADR-0213 and ADR-0230 amended). With `NODE_USE_ENV_PROXY=1` - the remedy doctor gives - or
  `--use-env-proxy`, Node builds its global http agent from `HTTP_PROXY` and `NO_PROXY`, and the guard
  forwarded each plain request on it, so Node chose the route a second time: a request for the http
  proxy threw inside the guard, the child died, and every http:// page failed as "the browser exited
  null"; one `NO_PROXY` sends direct went to the proxy. The guard now forwards on an agent of its own.
  A forwarding that fails - an origin's status below 100 had also ended the child, from `writeHead` - is
  that request's 502, and the guard carries the page's other requests. A guard child that ends without a
  report is named, with how it ended and the line of its stderr that says why. A server that answers a
  request asking for no range with `206 Partial Content` and a part of the page had that part kept as
  the page, graded full, on the keyless and browser routes; it is graded partial now, its
  `Content-Range` named, unless the range holds every byte of a known total. With the browser transport
  chosen and an https:// or SOCKS proxy, doctor's `proxy` finding passed while the guard refused every
  render; it now warns in the refusal's own words. `checkNode`, which refuses a Node below 22 in
  artifact, collect-remote, disclosure, mcp-server and selftest, advised "install Node 22+" - builds
  doctor fails since ADR-0230; it now names 22.22.1 or newer on the 22 line, or 24, and still refuses
  only below 22. A Firecrawl CLI stopped at its 120 s deadline read "firecrawl exited null"; it now
  names the deadline, says a stopped scrape, search or map may still have been run and charged, so a
  retry may pay twice, and names a CLI that could not be run or was killed.

- **Fixed: a `.git`, a `HEAD` or a second brief spelled with any default-ignorable code point no longer validates
  PASS, a run read whose id is not the run asked is BAD_BODY, and a package of files below files draws FAIL, not
  millions of problems** (the phase-2 review of the remote route, round 2, 2026-11-13, R2-F1 to R2-F5 and its open
  questions 1 and 2; ADR-0215, ADR-0205, ADR-0241 and ADR-0243 amended, the last lifting the freeze for one refusal;
  ADR-0263, new, lifting it for one limit). The key the validator and the producer compare package names by dropped
  the sixteen code points HFS+ ignores and no other, so `.g`, U+200B, `it` - a `.git` to a Linux folder that folds
  case, whose fold drops every default-ignorable code point (`fs/unicode`'s `ignore_init`, restored by the revert of
  2024-12-11) - a `HEAD` spelled with a word joiner and a second brief spelled with a soft hyphen each validated PASS
  and authorized building. The key drops every default-ignorable code point now (Unicode's
  Default_Ignorable_Code_Point, 4,174 of them), and each is refused as its plain spelling is; a name that merely
  holds one, as an emoji holds its variation selector, still travels. A repository in a top-level folder named only
  with such code points was keyed as the package's root and not found; it is found, and refused as one inside
  `project/` is. A 200 run read whose JSON had a text status and not the run's id - a gateway's `{"status":
  "error"}` - was a run still going, at every call of `fetch_corpus` and until the watch's deadline; it is BAD_BODY
  now, which the watch retries. A chain of files, each a folder of the next, drew one problem for each pair -
  2,373,250 within the reader's limits, more JSON than a string can hold (reckoned from smaller runs) - and draws one
  for each file now, naming the shallowest file above it; a validation lists at most 100 problems of one code, then
  one saying how many more it found. collect-remote's `--help`, its header and the README say that exit 2 also
  follows a watch or a download that ended on an answer it could not read, or on a refusal, after which the run may
  be fine; collect.yml's summary says a package that validated and was not uploaded is that, with nothing to
  download, where it spoke of the artifact; the words every finding about two spellings uses name a default-ignorable
  code point - Mac OS Extended drops sixteen of them, a Linux folder that folds case every one - where they named one
  Mac OS Extended ignores; and the rename they advise says git mv records the new name where the filesystem reads the
  two as one file, where it said "a change of case alone".

- **Fixed: a value a kit text of several lines quotes - a ledger entry's seq, a plan's topic, a capture's name, a lock
  holder's host - no longer prints a line of its own, and `doctor --fix-arity --json` prints the JSON alone on stdout**
  (the phase-2 review of the CLI output and escaping, 2026-11-10, F1 and the sweep of its class, and F3; ADR-0218 and
  ADR-0227, amended). The texts whose line feeds are the kit's print through `printableLines`, which keeps each line feed
  as a line end and could not tell a quoted value's from the kit's: a ledger entry whose seq is "1", a line feed and a
  forged line printed that line in handoff's remedy and doctor's handoff section, indented like the commands below it,
  and in research's and decompose's refusal of the broken chain, which a dry run reaches; plan.json's topic did so in
  decompose's refusal of a differing `--topic`, one line beginning PASS; and so, found sweeping the class, did a
  capture's name in handoff's remedies and prior's refusal, the holder's host and pid in `LOCK_HELD` and `LOCK_STUCK`,
  what the Firecrawl CLI printed for `--version` in `CLI_INCOMPATIBLE`, and a role the machine config holds in the
  collection refusal; `doctor --fix-arity` printed a named refusal as it stood. Each value is one line of its text now,
  its line feed shown as `\x0a`, and the reports' fields keep it as it is, in `--json` too, where
  handoff's `remedy`, the kit's words, shows it as printed. `doctor --fix-arity --json` wrote the repair's lines on
  stdout before the JSON, so stdout did not parse; they go to stderr now, and over a chain broken before its tail the
  report follows the refusal, exit 1 as before. Preflight's verdicts do not move.

- **Fixed: an install state that does not parse is no longer written back, a held capture is no longer paid for again,
  install-hooks saves the mode before it writes anything, and a link at index.json is replaced only with this project's
  manifest, whose fields alone a render writes back** (round 5 of the phase-2 review of the locks, 2026-11-13, F1 to F9;
  the peer's re-review of 8657276, 2026-11-13, C54-F1 to F5; ADR-0252 and ADR-0250, amended, each lifting the freeze for
  its refusals). The installer read an install state that was empty, cut short or not an object as none and wrote it
  back, so a re-install forgot the hooks folder it had replaced and the operator's own hooks stopped running: install,
  uninstall and deploy now refuse it, naming the file and what it records, nothing written. decompose's topic guard read
  plan.json without the retry, and a reading another program refused was "no topic yet" - with the help after it, whose
  last line auto-collect recorded as the request's failure - or let another project's `--topic` through: it now refuses
  the reading in its words, exit 2. `install-hooks --mode` saved the mode after it had written the settings file, so a
  config it could not read refused the run halfway under "Nothing was written to it": the role, the posture and the mode
  are now saved in one save before anything else, and the dry run refuses what the save would. A fresh capture of a page
  that another program held at both of the run's readings was "not collected", and the page was paid for again: it is
  read again as a writer reads, and one still held refuses the run before the fetch. A table refused after the fetch said
  "run again", which writes no row for the capture: the refusal now names the capture and the row to add by hand. `prior`
  called a prior registered before every page "the gate will fail it" when its read-back of the ledger was refused: it
  judges from the ledger its lock read. A directory in a file's place is told to move it out of the way, not to put a
  file back; a render reads an old record's audit as a writer reads, where a refused reading started a second chain. The
  remedy "replace the link research/audits/index.json with the file it names" was offered for any file: followed over a
  link to the machine config, it put the search key into the project's index.json, which the render kept - it is now
  offered only for a manifest of this project, named, the link removed otherwise, and a render writes back the
  manifest's `version` and `topics` alone. Two subtopic rows making one audit name, which wrote the second audit over the
  first under exit 0, and a name longer than 255 bytes, which crashed on Windows, are refused before anything is
  written; a drive letter in lower case is named by where it lands; and an audit the manifest records is told to stay as
  it is, where the one remedy given assumed the manifest did not record it. Twelve tests added, offline; five changed.

- **Fixed: a footnote GitHub shows past the table read that leaves a comment or a tag open, a footnote definition
  GitHub drops, and seven more shapes no longer let the reader judge a page GitHub shows otherwise than it reads it;
  two refusals of pages GitHub shows whole are judged again; the frozen corpus takes the pages of the reader gate's
  third batch that add a verdict, and records the batch whole** (the reader gate's third batch of random pages; the
  fresh-eyes review of 80f74ad, F1 to F6; ADR-0203, ADR-0207, ADR-0239 and ADR-0248, amended). GitHub writes the
  footnote definitions below the body in the order of their first reference, and one that leaves a comment or a tag
  open - `<!--` as its text or in a paragraph it continues, or past a `<?x >` - hides every footnote GitHub writes
  after it; the reader judged the table above, wherever the definitions stood in the file. It reads them in GitHub's
  order now, and the writers refuse (`TABLE_HIDDEN`, `end`), with the remedy to close it inside its definition. A
  footnote definition GitHub drops below the table - nothing refers to it, its only reference stands in raw HTML, or
  it repeats a label - is named too, with the remedy to refer to it or remove it. In a cell, `</tr></table>` or
  `</tbody></table>` then a `<select>` hid the tables after it, which the reader judged: the `</table>` ends the table
  now, and the remedy escapes it. `<th></th><table></table>` in a row's last cell (a regression of 80f74ad), a
  `<template>` past a `</table>` that ended its table, `<svg x=a/>`, `</svg` and a vertical tab, an `<svg>` after a
  list item that opens `<?x`, and a fence or a `<pre>` a list item or a block quote leaves open at the end of the file
  hid the table or the end of the file where the reader judged them; each is read as GitHub shows it now. A line
  shaped like a delimiter row below the delimiter row is read as the row GitHub shows. An `<svg>` a later paragraph's
  `</svg>` closes, and a later table in a closed `<pre>` or `<script>` - refused since 80f74ad, the second with a
  remedy that changed nothing - are judged again. The writers write each shape escaped already. The words for two
  spellings of one capture name each fold the key makes, letter case, Unicode form and a code point Mac OS Extended
  ignores, with the filesystems that make it. The frozen GitHub corpus (ADR-0239) takes only the pages that add a
  verdict - the batch's 24 that the reader got wrong, 15 of new shapes, and 19 of the review's - and records the batch
  whole in provenance.json, kept outside the repository: 6,631 pages, 3.59 MB, scanned for paths and secrets. Its
  verdicts count an inner table's rows as that table's, and a `<template>`'s content as unshown (six re-read). It reads
  with no false pass, where the code before had 33, and 406 over-refusals, each named.

- **Fixed: a `.git`, a repository's `HEAD` or a second brief spelled with a code point HFS+ ignores no longer
  validates PASS, a run read that is not a run is BAD_BODY, and the remote route's words follow what happened** (the
  phase-2 review of the remote route, 2026-11-10, F1 to F7; ADR-0215, ADR-0205, ADR-0241, ADR-0221 and ADR-0243,
  amended, the last lifting the freeze for one refusal). The key the validator and the producer compare package names
  by kept the sixteen code points HFS+ ignores (U+200C to U+200F, U+202A to U+202E, U+206A to U+206F and U+FEFF), so
  `.g`, U+200C, `it` - `.git` on a Mac OS Extended volume - a bare repository's `HE`, U+200C, `AD`, and a second
  `research/BRI`, U+200C, `EF.md` beside the brief each validated PASS and authorized building, and the producer
  packaged such a folder. The key drops them now, and each is refused as its plain spelling is; a Persian name that
  holds a zero-width non-joiner still travels. The checks by that key were quadratic in a name's depth - 300 names
  1,024 characters deep took 8.4 s to validate, while the MCP server answered nothing - and fold each name once now.
  A 200 run read whose JSON was not a run (`{}`, a cache's message, `null`) was a run whose status is "undefined":
  the MCP server said to call again shortly, at every call, and collect-remote's watch waited out its deadline on it;
  it is BAD_BODY now, which the watch retries. A package the validator re-derives was written out twice, and is
  written out once; ADR-0221 now says which packages are re-derived: every freshly collected corpus among them.
  `fetch_corpus`'s 404 says first that a run `collect` has just started may not be shown yet; collect-remote's
  `--help` and the README say that exit 3 also follows a dispatch whose answer was lost; collect.yml's summary names
  the artifact only once the upload step took it, and the step whose log holds a package's problems; and
  `artifact validate` no longer calls a collection that stopped a collected corpus.

- **Fixed: the gates and their hooks now do what ADR-0214 and ADR-0234 say for a staged list git cannot give, an
  older lib/ beside the gate, a top level the edit gate cannot look at, a payload it cannot use and a folder where
  the config should be, and one research/GATE_OFF is one override** (the phase-2 review of the gates and hooks,
  2026-11-10, F1 to F8; ADR-0214, ADR-0234, ADR-0236 and ADR-0245 amended). At a top level with no gate
  marker, a staged list git could not give was "not gated", exit 0, and the hook allowed the commit on a fail-closed
  machine too, while a failing project below it would have blocked it; it exits 2 now, for the posture, as ADR-0214
  decided - outside a repository a folder stays ungated. The commit gate beside an older `lib/` that lacks a name it
  takes - an install cut short - threw before any try, and node's exit 1 blocked every commit in every repository,
  on a fail-open machine too; that is now a kit that cannot load, exit 2, naming the name and the remedy. Below a top
  level whose `research/` it cannot look at, the edit gate asked the posture before the `research/raw/` and
  `GATE_OFF` guards of the readable projects there, so a capture typed into one was allowed with a note on a
  fail-open machine; it is denied again under every posture. A payload that parses but is not an object, and a call
  of an edit tool that names no file and that the cwd's project allows, now go to the posture as a payload that
  does not parse does: allowed with a note on a fail-open machine, asked about, or denied under `hard-block`, on a
  fail-closed one. The commit hook's own posture reader read a folder at the config's path as no config, fail-open,
  and grepped a last-good snapshot of any shape; both now fail closed, as `lib/machine.mjs` does. Preflight's
  `gate-integrity` counted one `GATE_OFF` both gates had used as two overrides; it is one, with each gate's lines
  (`GATE_OFF edit gate (2 lines) and commit gate (1 line)`). `install-hooks --help` and CONTEXT.md's **fail open**
  name the config beside `FETCHPROOF_HOME`'s folder, as the hook reads it, and doctor's `gate-edit` warning for an
  edit hook registered with neither `onFailure` nor `timeout` names a registration from before ADR-0245, which an
  update keeps.

- **Fixed: a settings file, an install state, the machine config, a brief, a file new-project reads, an audit or the
  ledger another program will not let the kit read for a moment is no longer written over, deleted or decided from, and
  an audit name holding a character Windows refuses is refused before the write** (the readers ADR-0252's consequences
  named not covered, and the sweep of its class run again, 2026-11-10; the re-review of d747660, 2026-11-10, C50-F1 to
  F3, and the render's readings checked the same day; ADR-0252 and ADR-0250, amended, each lifting the freeze for its
  refusals). A reading another program refused was taken for an empty file: `install-hooks` wrote the runtime's settings
  file back holding the kit's hook alone, beside an empty backup, and `--uninstall` deleted it; a re-install of the
  commit gate forgot the hooks folder it had replaced, so the operator's own hooks stopped running and the uninstall
  left none; a config save wrote an older snapshot back, or `--role` the role alone; `brief` drafted over an authored
  brief; `new-project` wrote .gitignore as the kit's lines alone, and `--force` kept no backup and scaffolded around a
  collected corpus; a render restarted a topic at v0.1 and wrote index.json back without its versions, or called an
  audit it could not read "these bytes differ"; `prior` told the operator to restore the ledger with `git checkout`, or
  chained a late prior; `doctor --fix-arity` said "ledger-missing" of a ledger on disk. Now each reads once, before its
  first write, and refuses a file that is there and cannot be read, `FILE_UNREADABLE`, naming it, with nothing written;
  `brief`, `new-project`, `audit` and `doctor --fix-arity` print it and exit 2, `install-hooks` too for the machine
  config - and exit 1 for a gate the installer refused on an install state or a settings file, as for its other refusals
  (corrected 2026-11-13) - and the panel's key save answers 409. On Windows a manifest key, version or date holding a
  colon - not a one-letter drive - or one of `*?"<>|` made `audit --zip` and a render die with Node's stack and leave an
  empty file beside the audits: such a name is refused on every platform, naming the character; a link at index.json
  naming a manifest of this project is to be replaced with that file, not removed, so the next render keeps the topic's
  versions (narrowed 2026-11-13, above); and the words say where a name lands, and which link a folder
  leads out through. A render meeting an audit that holds other bytes, which threw once it had written the main audit
  and printed a stack under exit 1, is refused before anything is written, in its words with a remedy, exit 1, as a
  refused name is. Fourteen tests added, offline; one changed.

- **Fixed: what the kit prints of a file it did not write is escaped, handoff names a hidden evidence table as the checks
  name it, and a line past a carriage return alone is the file's** (found while fixing the reader's words in ce76cf4:
  the checks' quotes of corpus text, which ADR-0218 named as not covered; the class of the review of #441, finding 3, in
  handoff; the reader residuals; ADR-0218, ADR-0199 and ADR-0203, amended). A finding's detail quotes the files it
  judges, and preflight's table printed it as it stood: a vertical tab, an OSC title write or a clear-screen in a
  DISCOVERY.md header, or in an evidence row's ID, reached the terminal raw. Every printer of what the kit did not write
  prints it through the printable family now - preflight's table and `--json`, the commit gate's lines and the edit-time
  hook's reason, doctor's table, handoff section and repair lines, handoff's findings and remedy, research's and
  decompose's refusals and decompose's log, prior, new-project, export-warc, `artifact create`, install and
  install-hooks: one field as one line, the joiners as typed, every other hidden character as an escape, and a `--json`
  value parses as before. handoff called an evidence table a fence or a comment left open above it hides "rewritten or
  damaged in transit", with the push remedy, which sends the same file again; it names the block and how to close it
  now, and says to make that fix where the corpus is kept. The writers named a table GitHub makes past a carriage return
  alone at GitHub's line count and the reader at the file's - line 4 and line 3 for one header; both name the file's
  line now, and GitHub's beside it where the two differ. Preflight's verdicts do not move.

- **Fixed: the test that refuses a module naming a Node builtin it never imported reads each module as
  JavaScript does, and says where it cannot** (found 2026-11-09, landing the commit hook's home fix: the
  test said hook.test.mjs "uses 'os.' and never imports node:os", for comments that named
  `os.homedir()`). Its reader in test/hardening.test.mjs went a character at a time: a quote opened a
  string even in a template literal's text or in a regular expression, braces were not counted, a
  comment was one only outside every template literal, the pass that collects imports read no quotes at
  all, and a template literal's text was kept as code. Past a template literal holding `${...}` with
  quotes in it and an apostrophe beside them, or a regular expression holding a quote, the rest of a
  module was read inside out: a comment could read as code - a false finding - and code as text. It had
  lost its place in 118 of the 192 modules it scans, and about 11,000 lines of the kit's code had never
  been looked at. It now reads tokens: a template literal's text up to its own backtick, past an escaped
  one, each `${...}` as code with its own strings, braces, comments and template literals, and a `/` as
  a regular expression where an operand is due. Read so, the kit still names no builtin it does not
  import (checked: V8 parses each of the 192 modules with the reader's comments, or its literals' text,
  taken out). A module it cannot read whole - a string that does not close on its line, a template
  literal, a substitution, a brace or a comment that does not close, a `}` that closes nothing - now
  fails the test, named with the line, instead of being read on; a new test holds the reader to the
  shapes it lost its place on.

- **Fixed: on a fail-closed machine an edit hook that crashes or stalls blocks the edit, and doctor shows the
  registration** (independent audit 2026-11-04, section 11, P0-3; the owner's decision of 2026-11-08, D3 a;
  ADR-0245, with the research in `docs/decisions/2026-11-09-edit-hook-on-failure`). `install-hooks` registered
  the edit-time gate as `{ type, command }` on every machine, and by the Claude Code hooks reference a hook
  that cannot start, exits other than 0 or 2, or times out lets the edit through - on a machine set to
  `failOpen: false` too. There the hook is now registered with `onFailure: "block"` and a 120 s timeout, the
  bound the commit hook gives the same verdict; the slowest call measured on the operator's loaded PC took
  5.3 s. `install-hooks` writes the registration and `install.mjs` does not: after updating the kit on a
  fail-closed machine, run `install-hooks.mjs --edit-only` once. A fail-open machine, and one whose
  `editGate.mode` is `off`, keep the registration they had, and a failing verdict still asks. The field needs
  Claude Code v2.1.295 or later; what an older one does with it is unverified.
  `install-hooks --dry-run --fail-closed` previews the registration the real run writes, and `doctor`'s
  `gate-edit` names the fields and warns when they are not what the posture asks - a posture changed after the
  install, or a registration from before this change - with `install-hooks.mjs --edit-only` as the fix.

- **Fixed: a later table GitHub hides, a block never closed below the table read, an `<svg>` or a `<math>` an HTML
  block leaves open, and four tags in a cell no longer let the reader judge a table GitHub hides, or a page whose end
  it does not show; the gate owes the sentinel unless GitHub shows the table between, and its frozen corpus takes the
  reader gate's second batch and the re-review's pages** (the reader gate's second batch of random pages; the
  re-review of b228080, C37f-F1 to C37f-F8; ADR-0203, ADR-0204, ADR-0206, ADR-0207 and ADR-0239, amended). The reader
  judged an earlier table led by an `ID` cell - an archived copy, or a table of another kind - which GitHub shows with
  the reader's rows, while a block below it that the file never closes (`<SCRIPT`, a fence, a comment), or an HTML
  block, hides the live table: every check stayed off the table the file means, and the gate's sentinel clause had
  excused it. The reader now names the first such later table, and the writers refuse beside it (`TABLE_HIDDEN`,
  `later`), with the block's remedy; a copy kept in a closed comment or a closed fence is shown so, and judged. Below
  the table read, a block the file never closes - a comment, a tag, a fence, a `<pre>`, a `<script>` and the other
  HTML blocks that run to an end marker - or raw HTML that may hide what follows takes in the rest of the file, which
  GitHub shows nothing of as Markdown, while the table shows: the writers wrote into the table there, and now refuse
  (`TABLE_HIDDEN`, `end`), with the remedy to close the block. An `<svg>` or a `<math>` an HTML block leaves open makes
  GitHub write nothing it shows after the next `<hr>`, `<br>` or `<img>` an HTML block holds, and in its markdown
  rendering after the next thematic break: what follows it is in doubt now, the tables and the end of the file, with
  the remedy to close the element. In a cell, a `<table>` past the cell's own `</td>` or `</th>`, the last `</table>`
  of `<table><table></table></table>`, a `<template>` the cell leaves open, and a `<select>` past a tag that ended its
  table cut or hid the table where the reader judged it; each is read as the browser builds the table now,
  `<table><table></table>` (shown whole) is judged again, and a tag in a row's last cell that ends only that cell or
  the row is judged, as GitHub showed with a row `appendRow` wrote below it. The writers wrote each shape escaped
  already. The gate's sentinel clause excused a page wherever a text line led by `| ID` stood between the table read
  and the sentinel, whatever GitHub made of it; it waives the sentinel only where that mode shows such a table now,
  and compares a header cell as text only where the reader's is plain text. The frozen GitHub corpus (ADR-0239) takes
  the batch's 2,000 pages and the re-review's 44 - 6,573 pages, 3.55 MB, scanned for paths and secrets - and reads
  with no false pass, where the code before had 22, and 360 over-refusals, each named; the batch's 113 pages where the
  reader finds no table that both modes show are the known gap, and the next batch crosses the corpus's 4 MB trigger.

- **Fixed: a file another program will not let the kit read for a moment is no longer taken for an empty or absent
  one - a table is never written over, a request waits, the ledger is never chained or rebuilt from a reading the kit
  did not get - and a request over the size cap is never read** (round 4 of the phase-2 review of the locks and the
  daily page meter, 2026-11-10, F1 to F4, two candidate findings of round 3 and the sweep of their class; ADR-0252, new,
  lifting the freeze for one refusal, and ADR-0237, amended a fourth time). `readText` and `readJson` answer their
  fallback for every failure, and a reading another program refused - a scanner or a sync client opening the file the
  moment before - was taken by the kit's writers for an empty or absent file. The contract an auto-collected request
  adds a row to was written over with its header and that one row, its build intent and every other unknown gone, and
  the collector committed and pushed it; every collected page's evidence and sources rows did the same to their
  tables; a request was given a second U-1 row, or refused for good as "research/plan.json is missing"; research.mjs
  called the request's plan missing or empty, or ran nothing and was recorded collected; a run stopped by the credits
  wrote its plan over with `{ maxScrapes }`, and a resumed one was refused for good; a run whose fetches all failed was
  recorded collected; an entry was chained at seq 1 after the entries already in the ledger; a ledger rebuild wrote the
  ledger over with its migration boundary alone; decompose redrafted a judged map without `--force`. Now a file that is
  there and cannot be read is tried again for about 0.6 s on Windows, as a held rename is, and then refused,
  `FILE_UNREADABLE`, naming it, with nothing written; each file is read once, before the first write, and written from
  that reading. The collector leaves such a request waiting, named, its reservation settled at 0 - a new topic,
  scaffolded first, is refused naming the file - and after the research child it writes no result it could not judge.
  A request over the 16 KB cap is refused by its size and never read, where every check and every 15 s status poll of
  the panel read and hashed it whole, 50 MB in 1.8 s; the record of its refusal binds its size, so such a request an
  earlier kit recorded is refused once more after the upgrade.

- **Fixed: the reader's and the checks' words say what GitHub shows, and a remedy that works** (the review of #441,
  finding 3; the reader residuals left after #441's reviews; found fixing the re-review of 934a194, C37-F1;
  independent audit 2026-11-04, FP-034 (B-4) and FP-036 (B-6); ADR-0199 and ADR-0203, amended). Words only: the
  gate's frozen corpus keeps every verdict, with no false pass and the same 161 named over-refusals. An evidence
  table a fence or a comment left open above it hides was `evidence-unparsed` with "restore the file" for remedy,
  which undid every edit since: `citations` and `corpus-shape` name the block, the line it starts at and how to
  close it, and point to hygiene's `table-split` for any other reason the reader names. A lazy header GitHub makes a
  table of one column off was "heads no table", with a remedy that left its counts apart; a delimiter row led by
  `- ` was "GitHub does not read it as a table", remedied by a blank line that changes nothing; a carriage return
  alone in a header's or a delimiter row's line was "heads no table" where GitHub makes the table, and "its lines
  end with a carriage return alone" where only that line held one. Each is named as GitHub shows it now. The line a
  table ends at was named by its cells - "add the leading pipe" - where the column it stands at, its indentation or
  a carriage return in it ended the table, and that carriage return was printed raw, moving the terminal's cursor
  back over the words; a footnote definition, or a row past the 524,288 cells GitHub fills in, ended a table
  unnamed while each row below it was named as standing after a line "which is not a row". Each is named by what
  ends it now. The end of the file was refused in the words of a doubt below the first one; raw text only GitHub's
  markdown rendering reads was worded as the browser's; `corpus-shape`'s `capture-no-url` named no capture; and
  `duplicate-url` said "on the same day" of two rows dated apart. Each says what is so now.
- **Fixed: `audit` writes its bundle and its audits only in research/audits itself, under a name it can print, and
  prints each manifest field as one line; two lone surrogate escapes no longer join; an ellipsis after a URL no longer
  counts its parent folder as reached for; and the glued link's remedy names the place that works** (the re-review of
  90d6b4e, C41-F1 to C41-F5, and a pre-existing hole it saw in passing; ADR-0250, and ADR-0238, ADR-0218, ADR-0207
  and ADR-0203, amended). `audit --zip` named its bundle from the manifest - its key, version and date - and wrote it
  wherever that name pointed, and `research/audits/index.json` travels with the corpus: a key `../../../victim`
  replaced a .zip outside the project, a date or a version holding `../` did the same, a key `sub/x` made a folder,
  the render continued such a key where its record held the project's topic and wrote its audit outside, and a link
  at the name, or a folder link in it, was written through. Each name is judged before anything is written now - the
  bundle's, and a render's audits and manifest - and one that is not a file of research/audits itself, holds a
  character the kit prints escaped, has a link at it, or whose folder leads out of the project is refused, in words
  naming the key, the version and the date, exit 1; a manifest the kit wrote is never refused. `--list` printed a
  topic holding a line feed or a carriage return as lines beginning PASS, and `--zip` the bundle's name raw, a
  U+2028 in its key and, on Windows, a clipboard write in an uncaught error: every line but `--show`'s document
  prints its fields through `printableLine`, escaped, the joiners as typed. A lone surrogate escape is read as its
  code unit, and two with a character between them that the quote comparison drops later - a zero-width space,
  `_`, `*`, a backtick, a backslash, a link's brackets - joined into their character after the drop, so a quote of
  emoji or in an astral script written wholly in such escapes was found though GitHub shows none of its letters;
  the comparison drops every lone surrogate first now, and none of the 1,044,450 characters past U+FFFF so written
  compares as itself, while a quote copied to an excerpt cut inside a pair is still found. collection-attempts tried
  `.../billing/...` as `.../billing/..`, which the URL parser reads as the host's root, so a KNOWN-UNKNOWN naming a
  page never fetched read as reached for where the ledger held the root spelled otherwise; it tries no cut ending in
  a segment of dots, which GitHub never ends a link with, and such an unknown is warned again (a FAIL under
  `--strict`). The remedy for raw HTML a bare web address runs into offered a backslash before the address's `:` or
  before the dot after its `www` as equals: followed at the dot of an `https://www.` address or at a port's `:`,
  GitHub still hid the table and the reader refused again in the same words; it names the `:` after the scheme, or
  the dot after a `www` with no scheme, by where GitHub makes the link. `codeSpan`'s escaped fallback, which no
  caller reaches, is no longer said to show with nothing read: GitHub still makes its emoji shortcodes, mentions
  and bare addresses emoji and links. Over the repository's 44 corpora no quote verdict (557 quotes) and no
  collection-attempts finding moves. The re-review's pages, rendered in both modes 2026-11-09, are the evidence for
  the remedy; no page was rendered again. The entry below, for 90d6b4e's follow-ups, said the remedy may be followed
  at the `:` or the `www` dot alike, that each URL in an Evidence text is compared as GitHub shows it, and that only
  the kit's own escapes are read: corrected in place. Seven tests, and one changed.

- **Fixed: a reading another program refuses is no answer, a meter field the kit never writes is refused, and a lock a
  release left is removed by its own process** (round 3 of the phase-2 review of the locks and the daily page meter,
  2026-11-10, F1 to F3; ADR-0237, amended a third time). The collector hashed its own result by reading it back just
  after writing it, and a reading another program refused for a moment - a scanner or a sync client opening the file
  just written - left no record of it, so the next check took the collector's result for a builder's and collected the
  request again, its searches paid again; the cycle's trust check did the same with any reading it could not make, and
  a request it could not read was refused as one that "does not parse as JSON", a refusal written over the collector's
  own collected result and pushed to the builder. The record now binds the request as the check read it and the result
  as it was written, neither read back, and a request or a result that is there and cannot be read waits, its row naming
  the file and why, neither collected, refused nor rewritten. A daily page meter repaired by hand with a field the kit
  never writes - `"dailyPages": "5"`, today's spend as text, a negative cap - was read as that field's default, and the
  next write saved it, the cap back to 20 and today's spend to 0: such a meter is now refused, `METER_UNREADABLE`, naming
  the field, as one that does not parse is. And a meter lock left by a panel's release that another program refused
  stood until that panel's next meter write, which an idle panel never makes, while every other panel's meter write
  waited 10 s and was refused, the refusal naming the idle panel as a possibly reused pid: the panel now removes the
  lock itself within seconds of the other program letting go, and the refusal names the holder alive and says to wait
  or restart it, the check for a reused pid after.

- **Fixed: a dispatch whose answer was lost names its run as started and where to find it, never "retry";
  and the remote route's other words and remedies follow what happened** (what ADR-0232 named as not
  covered, among it the MCP server's half of independent audit 2026-11-04, FP-084; three faults found the
  same day while ADR-0232's words were written; ADR-0243, extending ADR-0232 and ADR-0223, one refusal
  under the freeze). A dispatch GitHub answered 200, whose answer the connection then dropped, was
  BAD_BODY "returned a body that is not JSON (terminated)" with "retry, then check api.github.com": the
  retry dispatched, and paid for, a second run, and nothing said the first had started. It is NO_RUN_ID
  now, "the run it started cannot be identified", and says that GitHub accepted the dispatch, where to find
  the run and which number picks it up. A 200 that is a page or names no run says the dispatch may have
  reached GitHub, where it said "retry" or "pin X-GitHub-Api-Version", which the kit always does; and every
  dispatch that may have started - the two a deadline cut off included - names the workflow's page, its
  address on github.com, and the number to pick the run up by, the one its own page's address ends with. A
  run read or an artifact list whose body the connection dropped is NETWORK naming the cause, not "not
  JSON". An artifact list entry with no name, a name that is not text, or an id that is not a whole number
  is BAD_BODY naming the entry, where a raw TypeError came out (collect-remote's UNKNOWN, the MCP server's
  error with no code). A 404 for a run picked up by its number names the run's page and what to do if the
  token cannot see it or no run has that number, where it said "check the number the dispatch printed"; a
  payload file whose body does not read says what to do if another download reads the same. The MCP
  server's PASS text says the manifest is self-attested, as `validate` and collect-remote do; neither calls
  a package whose collection stopped a COLLECTED CORPUS. collect.yml's public summary said "Three review
  steps remain" for every run, one that wrote no package included: it now reads the package, when there is
  one, with the consumer's validator, for its status and state alone, and says what is so. The search seam's
  RR-4 test stood in for spawnSync's timeout with an error that carries no code, so it never reached the
  named timeout it is about; its stand-in carries the code now.
- **Fixed: a tag of a table's part written raw in a cell, and a footnote definition that ends in a thematic break or
  an empty list item, no longer let the reader judge a table GitHub hides; the markup a remedy names is counted
  once; and the gate's frozen corpus takes the reader gate's first batch and the re-review's pages** (the reader
  gate's first batch of random pages; the re-review of c8ff62d, C37e-F1 to C37e-F3; ADR-0203, ADR-0207 and
  ADR-0239, amended). A `</tr>`, a `<td>`, a `</table>` or another tag of a table's part written raw in a cell is
  raw HTML GitHub writes as it stands, and the browser builds the table with it: one page of the batch's 2,000,
  `| U-01 | q | Note it </tr > ... | OPEN |  |`, showed U-01 cut short and its Status as a row of its own in both
  modes, while the reader judged the table and the writers would have written into it. The reader now notes the
  first such tag in a cell, as the browser reads it and as GitHub's markdown rendering does, and refuses the table
  with the remedy to write that tag's `<` as `&lt;` ("write `</tr` at line 7 as `&lt;/tr`"); `</td>`, the end tag
  of a row group the cell is not in, and a `<table>` the cell closes holding no row are judged, as GitHub shows
  them. The writers wrote such a tag escaped already. A footnote definition in a tight list item whose last block
  is a thematic break, or a list whose last item is empty, leaves the list tight past its blank last line, which
  cmark-gfm gives to that block, so GitHub writes the item's next paragraph inside the tag an HTML block left open
  and hides the table in both modes; the reader took the blank line for the definition's and judged the table. It
  now carries the tag's record past such a definition. Counting which of its spelling the markup a remedy names
  is, over the whole line at every block end, made one line of thousands of blocks a carriage return alone parts
  read in time its square (2.3 s for 4,000, where the parent of c8ff62d took 0.12 s); it is counted once, where
  the words are made (61 ms). A bogus comment's refusal said the comment ends at the text's first `>`, but GitHub
  writes a typed `>` as `&gt;`, which ends nothing: it says the first `>` GitHub writes after it now. The frozen
  GitHub corpus (ADR-0239) takes the batch's 2,000 pages and the re-review's 34 - 4,529 pages, 2.44 MB, scanned for
  paths and secrets - and reads with no false pass and 161 over-refusals, each named; its sentinel clause applies
  only where no other table led by an `ID` cell stands between the table read and the sentinel, and the 127 pages
  of the batch where the reader finds no table that both modes show are recorded as a known gap. The entry below,
  for the re-review of 4de067e, said the record stops at a definition whose last line is blank in it and that the
  comment ends at the text's first `>`: corrected in place, as are ADR-0203's sentences and the architecture map's.
  Each shape rendered in both modes, 2026-11-09 or 2026-11-10. Two tests, and three changed.

- **Fixed: a Raw cell, a capture's name and a ledger entry's `raw` are joined as one identity, and a
  spelling only some filesystems fold is named on every machine** (independent audit 2026-11-04, FP-035
  (B-5) and FP-049 (E-6); ADR-0248). The Raw cell was read with every backslash a separator and the
  ledger's `raw` as written, so an entry naming its capture with backslashes failed `fetch-entry-exists`,
  "a hand-written capture is not evidence", beside an intact chain, handoff called the ledger lost, and
  on Linux the chain check missed the capture. And the joins were exact strings while a filesystem that
  folds case answered "present": a Raw cell naming its capture in another letter case was
  `citations/raw-missing` plus `hygiene/uncited-capture`, and handoff said the capture was "on disk but no
  ledger entry records it" with the remedy to check an intact ledger out of git - where Linux called it
  missing and told the collector to push; a capture renamed to another case passed handoff on Windows
  while preflight failed it, and an entry naming its capture in another case was an integrity failure.
  Every join now reads a recorded path as `rawPath` - every backslash a `/`, `.` and `..` segments
  resolved, as the kit opens the file - and letter case and Unicode form are never joined: a spelling one
  `pathKey` apart is one finding, `raw-spelling` (`citations/raw-spelling`, the chain's `raw-spelling`
  judged from the folders' listings, `handoff-capture-misspelled` with `ledgerLost: false` and its own
  remedy), naming both spellings and the change to make - the Raw cell written as, and the file renamed
  to, the name the ledger records. The cache counts such a capture on record, and the validator reads a
  ledger name the same way. Also: a capture no fetch recorded that is dated after today ranks as undated
  for its page (ADR-0240, amended), so a stray dated in the future is no longer fetched again on every
  run; and handoff reads the corpus without sketching every capture (ADR-0220, amended). Nine tests.
- **Fixed: a refusal research.mjs makes before its first provider call pauses the queue again, a result
  record written at a later check binds what the collector wrote, and a check waits on the meter's lock
  once** (round 2 of the phase-2 review of the locks and the daily page meter, 2026-11-10, F1 to F3;
  ADR-0237, amended again, and ADR-0149 and ADR-0152 with it). Since research.mjs reports a measured 0
  when it refuses before its first provider call (F5 of the review of 2026-11-09, below), such a refusal -
  a search provider with no key, a ledger missing its last newline, conditions of the collector's that
  every queued request meets - charged nothing and paused nothing, so the same check went on to fail every
  queued request the same way, each for good, and Resume after the repair found nothing left to collect.
  It is still settled at 0 and failed in research.mjs's words, and the queue now pauses in them: the
  requests after it wait, and Resume collects them once the cause is fixed. (A topic request meets an
  unready search provider in decompose first, which still fails each queued topic request without a pause,
  as it did before 2026-11-09.) A result whose record could be written nowhere - the meter's lock held
  past its wait, and the file beside the meter refused - was recorded at a later check by hashing the
  request and the result as the pulls since had left them: a request the builder had changed kept the old
  answer, a result the builder wrote was trusted as the collector's, and a deleted one held the request
  back until a restart. The record now binds the hashes taken when the collector wrote the result, and one
  whose files changed since is dropped, so the request is processed again. And after one refused meter
  write, the next reservation in the same check still sat out the lock's whole 10 s wait, the panel
  unanswered for about 20 s, and its refusal rejected the check: a request the check would collect now
  waits for the next check.

- **Fixed: nine escaping follow-ups - the remedy for raw HTML a bare link runs into, a topic shown as given, a URL in an
  Evidence text read as GitHub shows it, a plan's URL read as asked for, `audit` printing escaped, a code span GitHub
  pairs, and the quote check reading only the kit's own escapes** (found while fixing the fresh-eyes re-review of
  ab08129, F1 and F2, the re-review of c0bdbbf, C36b-F3 and C36b-F5, the re-review of 2fe548f, C15-F2, and the re-review
  of 86ffe70; and the re-review of 74647cc, C15c-F1 to C15c-F3; ADR-0203, ADR-0207, ADR-0212, ADR-0218 and ADR-0238
  amended). A row written before the writers undid a bare link glued to raw HTML was refused with a remedy - a code
  span, or each `<` escaped - that left the table in doubt, and hidden on GitHub: the refusal now says that the address
  runs into the raw HTML and asks first for a backslash before the `:` after its scheme, or the dot after a `www` with
  no scheme, which, followed, gets the next row written. A topic holding a `<` showed a backslash in the audit and package manifests, in
  `audit --list` and in `new-project`'s line; they show it as given. `collection-attempts` matched a ledger URL in a
  KNOWN-UNKNOWN's Evidence text as written, so the URL with its `<` escaped, as `%3C` or as `&lt;` read as never reached
  for, a FAIL under `--strict`: the text is read as GitHub shows it and each URL in it compared as a URL, none cut to a segment of dots. Over a page
  with no title and no sentence, behind a redirect, an untouched row whose URL held a space and whose fetch recorded no
  URL in its command read as rewritten: a URL the plan asks for counts as asked for too. `audit --show` printed a page's
  ESC sequence, U+2028 and U+0085 raw: it prints each line escaped, the joiners as typed. `codeSpan` gave a text holding
  a run of 80 backticks or more a fence GitHub never pairs, and `decompose`'s failed query hid the rest of the map: the
  fence is one GitHub pairs. The quote check read any two surrogate escapes as the character they name, so a quote
  spelled wholly in escapes of mathematical bold letters was found (C15c-F1): only an escape the kit writes for a
  hidden character is read now, and a lone surrogate's compares as nothing. What a page's own escape text moves is named in ADR-0238 and pinned by a test
  (C15c-F2), and three texts that said a contract holding an emoji sequence reads as typed now say that its U+FE0F and a
  directional mark show as escapes (C15c-F3). Over the repository's 44 corpora no quote's verdict, problem,
  collection-attempts finding or review state changes. Twelve tests.
- **Fixed: a split row folds where its Status reads and is refused where GitHub shows another ID or
  Status, a near-miss ID is named and not read, and a retrieval date is an ISO day in every time
  zone** (independent audit 2026-11-04, FP-038 (B-9), FP-037 (B-7) with its cases T10 and T13, FP-012
  (B-3) and its open question 10; the gap audit of 2026-10-03, rank 13, its date half; the reader
  gate's first batch of random pages; ADR-0244). A row with an unescaped `|` folded its extra cells
  into the table's prose column, which in the contract and the map stands left of Status: a pipe in a
  contract's Evidence read `E-01 (pricing page` as the status, and the gate failed with
  `U-1 has status "E-01 (PRICING PAGE"`, never judging the row's citations; a pipe in a DISMISSED
  row's Covered by did the same in the map, and an empty cell typed after Status read it as blank. And
  GitHub shows a row's first cells, as many as its header has, and drops the rest, so a pipe left of
  Status - in Unknown or a Why cell, bare or in a code span - shows a fragment as the Status, while
  the gate passed the row on the Status as written, with a warning: six pages of the reader gate's
  first batch were judged OPEN where GitHub shows a fragment of the row as the Status (their smallest
  form, `| U-01 | a | b | w | OPEN |  |`, shows `w`).
  The reader now folds into the first column, the prose column first, that leaves a status word in
  Status (else the first that leaves it blank), and compares the fold's ID and Status cells with the
  ones GitHub shows. Where they agree - a pipe right of Status, as in the cases above - the row is
  read as folded, with its `table-arity` warning naming the column and saying that GitHub shows only
  the header's number of cells; where they differ, the row is refused: a `table-split`, which fails
  hygiene, naming the cell GitHub shows, the one the kit reads and the remedy, `\|`, and the writers
  refuse its table. The evidence table and the source list fold as before, so a pipe in a Finding
  keeps its Raw cell. `e-01`, or `E-01` written with an en dash, cited nothing, and
  `no-evidence` said the unknown "cites no E-## row" of a cell that showed one; such words stay no
  citation, and the finding now names them with the ID to write, as `covered-without-citation` does
  for the map. U-1's ID written with a non-breaking hyphen failed once as `malformed-id` and once
  more for each subtopic citing U-1 - six failures for one character; the subtopics are no longer
  failed for it. A Retrieved cell that is not an ISO day (`2026/09/20`, `Sep 20, 2026`, `2026-9-20`)
  was read at the machine's own midnight: east of UTC a correct row drew `date-mismatch`, a failure
  under `--strict`, and west of it the row was a day younger than the same date written ISO, so
  `stale-evidence` held or fell at `maxAgeDays` by the spelling alone; `2026-02-30` was March 2 and
  `foo 12` a date in 2001. A retrieval date is now `YYYY-MM-DD`, a day the calendar has, alone or
  followed by a time that names its offset (the full timestamps of captures written before 2026-09-19
  and of every ledger entry keep their ages); anything else is `unparseable-date`, which now says the
  form, in every zone. The 44 committed corpora are read and judged the same before and after, in UTC,
  Pacific/Auckland and America/Los_Angeles; on the reader gate, the batch's six false passes of this
  shape are refused, with no new false pass or over-refusal on its 2,000 pages or the frozen corpus's
  2,495. Nine tests; the time zone is set inside the test process.
- **Fixed: a meter write refused after a research run no longer loses the run's result, a daily page meter
  the kit cannot read is never written over, and the panel recovers a meter lock its own release left**
  (the phase-2 review of the locks and the daily page meter, 2026-11-09, F1 to F6; ADR-0237, amended, and
  ADR-0152 and ADR-0149 with it). Once the research child had run, a settlement or a trusted-result record the
  meter refused - its lock held past the 10 s wait - stopped the cycle before the run's result was written or
  committed, and after a restart, Resume and a commit the request was collected again, its searches paid
  again. Now the settlement is kept and written by a later check, the reservation's charge and pause standing
  until then, and the record waits in a file beside the meter, which the next meter write takes in. A meter
  with a syntax error, or one another program would not let the kit read, was read as an empty one, and the
  next write saved that: today's spend and the cap back to the defaults, the pause gone, and every request the
  collector had answered collected again. Every writer now refuses it, `METER_UNREADABLE` with its file and the
  remedy, and a check starts nothing until it is repaired or deleted. A release refused by a program holding
  the lock file gave up after about 100 ms, and at once when its reading was refused, and the panel then
  refused every meter write of its own, naming its own pid as one reused, until a restart. A refused reading is
  now tried again, for about 0.6 s; a lock this process's release left is recovered by its next write; and a
  lock naming its pid that it did not leave is refused in words that say the holder is this process and name
  the restart. A reservation refused after a topic's scaffold or a request's writes left them behind, and the
  topic was then refused for good as one that "already exists": the reservation now comes before the first
  write, and a failure before the research child starts settles it at 0. A refusal research.mjs made before
  its first provider call - a search provider with no key, a ledger missing its last newline - was charged as
  an unmeasured run and paused the queue; it now reports a measured 0. And two runs whose pauses had the same
  words no longer clear each other's: each pause carries a nonce of its own and names its project.
- **Fixed: a capture no ledger entry records and no evidence row cites is no cache hit, and its page is
  fetched again** (independent audit 2026-11-04, FP-019 (E-5); ADR-0240). The collector writes a capture,
  then appends its ledger entry, and the cache was built from the files on disk by their date alone, so a
  collector stopped between the two - killed, out of disk, or refused by a ledger whose tail was torn or
  whose chain was broken - left a capture that every later run took for a cache hit for `refreshDays`:
  after `doctor --fix-arity` had repaired a torn ledger, the next run answered `cached` for the very page
  the refused append had paid for, a run's budget gave the page no slot, a search held it as captured, and
  phase 0 counted it cached. It could never be cited (`fetch-entry-exists`), and only
  `hygiene/uncited-capture` warned. `cacheDecision` now asks the record - the ledger's entries and the
  evidence rows - and answers `unrecorded` for such a stray, and the collector, its dry run, the run's
  budget, a search and phase 0 all ask so. The page is fetched again: the same bytes on the same day are
  written to the stray's own name and recorded there; a page that changed is written beside it, recorded
  and current, and hygiene still names the stray. A capture a row cites stays a hit though no entry names
  it - that ledger lost entries, which handoff names with its remedy - so a corpus whose ledger was lost is
  not fetched again page by page once a new fetch starts a ledger. The log says why a stray's page was
  fetched: "refreshed: no ledger entry records the last capture, <file>".
- **Fixed: a table GitHub hides past a paragraph it writes inside a tag, after footnote definitions or link
  reference definitions in a tight list item, or past a text that shares its line with a footnote definition, is
  no longer judged; a block's remedy counts the markup over the whole line; and a bogus comment left open is named
  in words of its own** (the re-review of 4de067e, C37d-F1 to C37d-F6, and of ef0eb1c, C36f-F1 and C36f-F2;
  ADR-0203, amended). The reader looked for the paragraph that a tag an HTML block left open in a list item reads
  only on the item's next line, but GitHub writes a footnote definition below the body or not at all, and link
  reference definitions alone as nothing, so the paragraph after them is still the first block GitHub writes
  there - inside the tag, where the list is tight: the table below was judged and the writers wrote into it while
  GitHub hid it in both modes. The tag's record is now carried past them, but not past a definition whose last
  line is blank in it and in no thematic break or list it holds, which makes the list loose (corrected in place,
  2026-11-10: the entry above); and past the blank line after link reference definitions,
  which cmark-gfm marks on their paragraph and then drops with it, so the list stays tight (rendered). A text that
  a carriage return alone puts on a footnote definition's line was read under that line's footnote - skipped
  beside a definition nothing refers to, or read as the footnote's - so the `<title>` in a paragraph, a heading or
  a cell there hid the tables after it while the reader judged them; each text is now read as the owner the
  reader found it in: the body, a footnote GitHub shows, or, in one GitHub drops, not at all. A block's remedy
  counted which of its spelling the markup is in the part of the line a carriage return alone ends, so a line
  holding two `<br` got "write `<br`", which followed on the first left the table hidden; it counts over the line
  it names now ("write the second `<br` at line 5"). Where a block leaves the browser in a bogus comment (`<!x`),
  the refusal said the paragraph's text is read as the tag's attributes; it says the comment ends at the first `>`
  GitHub writes after it (corrected in place, 2026-11-10: this said the text's first `>`) and what follows is read
  as HTML, and asks for the comment closed with a `>`. A list made loose by a
  blank line between two of its items is refused as before, now named in ADR-0203 as read more strictly than
  GitHub. The C36e entry below said where an inline comment and a processing instruction end without saying the
  run is counted past the opener, which `<!---->` and `<??>` contradict: corrected in place, as is ADR-0203's
  sentence on the processing instruction; and tests now pin where each run is counted from, that a `]` closes the
  writer's bracket before a bare link, and the linear reading the flags of a processing instruction, CDATA and a
  declaration keep. The frozen GitHub corpus (ADR-0239) reads with no false pass, so its list of known false
  passes is empty, and the first batch of 2,000 random pages for its stopping rule has no page of these two
  classes left judged. Each shape rendered in both modes, 2026-11-09. Two tests, and five extended.

- **Fixed: evidence-context escapes a builder's request in the contract as it escapes a page's text, its
  joiners as typed; a sentence copied from its excerpt is found by the quote check; and a failed package write
  names an `--out` folder reached through a link as typed** (the re-review of 545851b, C15b-F1 to C15b-F5;
  ADR-0238, and ADR-0218 amended again). `evidence-context` printed an unknown's wording, why it blocks and its
  recorded status as typed, on the ground that the collector never writes the contract; but auto-collect
  writes a builder's request into it, and the intake asks of its `fact` and `blocks` only text of at most 300
  characters. A request holding U+2028, U+0085, a clipboard write (ESC ] 52 ... BEL) and a tag character was
  printed raw into the collector's reviewer's terminal and context, in the answer for that unknown and in
  `--all`: two lines beginning PASS (C15b-F1). Those lines are escaped now as a page's text is, but for the
  joiners U+200C and U+200D, so a word of Persian, an Indic conjunct or an emoji sequence they join still reads
  as typed, and an emoji's U+FE0F or a directional mark shows as an escape (corrected for the re-review of 74647cc,
  C15c-F3); `--json` was clean and is unchanged. Since the entry below for the re-review of 2fe548f, the excerpt,
  the Finding and the extractor's pick show a page's hidden characters as escapes, and a sentence copied from
  them into `[quote: ...]` - a zero-width space, a soft hyphen, a TAB, an emoji's variation selector or a
  Persian joiner in it - failed
  `citations/quote-not-found`, a FAIL under every policy, where it had been found (C15b-F4, a regression of
  that entry). The quote comparison now reads each escape the kit prints such a character as, on both sides,
  as the character: the repository's 557 quotes compare as before, and the help says that a sentence copied
  with its escapes is found. A package write that fails over a package already there names the folder by its
  real path, so an `--out` or `out_dir` reached through a junction or a symbolic link still printed escaped
  (C15b-F2): that spelling prints as typed too. A comment and ADR-0218 said the network's text reaches such an
  error only through a DispatchError; the package's file name, the artifact's as GitHub listed it, is in
  Node's error, and stays escaped because only the absolute folder is kept (C15b-F3). No test ran `--all` or
  `--all --json` over such text (C15b-F5); one does. Six tests.
- **Fixed: two processes can no longer both be admitted against the daily page meter, and no meter
  write puts back a meter another process changed** (independent audit 2026-11-04, FP-052 (E-9);
  ADR-0237). Auto-collect's reservation, its settlement, the settings save, Resume and the record of
  a trusted result each read `fetchproof.autocollect.json`, changed it and wrote it back with nothing
  held between processes - the panel's own lock serialises them only inside one process. Two
  processes reserving against a cap with room for one page were both admitted, each finding room and
  no pause, and the meter counted one: with barriers in every run, and released together in six
  rounds of six. Two settlements at once ended a page over what the runs used, with the later run's
  pause still holding the queue. Now every writer of the file reads, changes and writes it as one step
  under a lock of its own beside it, `fetchproof.autocollect.lock`, taken and recovered as the
  collector's lock is: a holder whose process is gone is removed at once inside a recovery claim, a
  live one is never broken and is waited on for up to 10 s, and a path that is not a file is refused
  at once - each refusal in the meter's own words, which the panel answers with 409 on every route,
  Resume and Check now included. The lock is held for one read and write, never across a collection,
  so the panel's settings and Resume answer while its own cycle runs. A lock's release refused for a
  moment by another program holding the file is now tried again, for the collector's lock too; each
  try reads the lock again first, so a lock another process took between two tries is left to it.
- **Tests: the reader is judged against GitHub's own rendering of 2,495 pages, frozen in the suite** (ADR-0239;
  the owner's "Yes" of 2026-11-09 to replacing the reader's shape-by-shape review rounds with a comparison
  against GitHub's rendering). Since 2026-11-08 each re-review of the reader's fixes - of c0bdbbf, e5d445e,
  86ffe70 and a638fba, and of 934a194, 09fba94, 04f91ef and 4de067e - found tables GitHub hides that the reader
  judged, in shapes no round before had named. Every page those rounds and the writers rendered with
  `gh api markdown` is now a fixture, once each by the SHA-256 of its Markdown, with what each of GitHub's two
  modes (`gfm`, `markdown`) showed of it: 2,495 pages swept from 65 probe folders, the missing mode rendered
  once (1,826 calls), kept as the Markdown and each mode's verdict rather than the HTML (1.37 MB, where the HTML
  is 4.0 MB), in `fetchproof/test/fixtures/github-renders/` with a provenance file. A path of the machine a probe
  ran on, copied into 57 pages from a command's output, is frozen with a neutral prefix, and those pages were
  rendered again: no verdict changed. `github-renders.test.mjs` reads each page as `appendRow` reads it and fails
  on a table the reader judges that a mode does not show with those rows, beyond today's known false passes -
  14 pages, all from the re-review of 4de067e (C37d-F1 and C37d-F2), on a list that only shrinks - and on a
  table the reader refuses that both modes show, unless an ADR, a review or the sweep names it (43; three by no
  ADR on the reader yet). On the reader at 4de067e it fails on 29 more false passes, C36e-F1's fpA, fpP and fpQ
  among them, and 10 more over-refusals. The class closes for a branch when the list is empty and 2,000 new
  random pages show no false pass either (N is the owner's to confirm). No artifact package holds the fixtures;
  the installer deploys them with the rest of `fetchproof/test/`.

- **Fixed: an inline comment, a processing instruction and CDATA end where GitHub's renderer ends them, so the
  code spans after one pair as GitHub pairs them; and a code span after a bare link holding a backtick is kept
  as it stands** (the re-review of a638fba, C36e-F1 to C36e-F3; ADR-0203 and ADR-0207, amended). cmark-gfm ends
  an inline comment only at a run of dashes of 2, 5, 8 ... before its `>`, counted past its `<!--` - not at a
  `--->` or `---->` after its text, a common way to close one, past which it runs on to a later `-->`, while
  `<!-->`, `<!--->` and `<!---->` end at once - CDATA only at a run of `]` of those lengths, counted past its
  `<![CDATA[`, not at a `]]]>` after its text, and a processing instruction only at an odd run of `?`, counted
  past its `<?`, not at a `??>` after its text, while `<??>` ends at once (corrected in place: the run's start was
  not said, the re-review of ef0eb1c, C36f-F2); where one finds no end its `<` is
  text, and after a comment with none, CDATA and a declaration are text too. The reader ended each at its first
  `-->`, `]]>` or `?>`, so a backtick GitHub reads past such an end, or inside where GitHub ends one later, was
  read otherwise, and since the entry "a code span is paired as GitHub pairs it ..." below the closer search's
  memo carried that to every later span of the text: a table written by hand below a paragraph or in a cell
  holding a comment closed with `--->` and then raw HTML in a span was judged while GitHub hid it and all after
  it in both modes - two such shapes the reader before that entry had put in doubt - and one GitHub shows was
  refused. A comment GitHub runs on past an attribute's quote mark hid a table with no backtick at all
  (`Note <!-- a ---> <a title=' --> end`). The reader now ends each as cmark-gfm does. And the writer read a
  backtick inside a bare URL GitHub links as an opener, so its search reached the end and refused a later span
  GitHub pairs: a gate warning or a known unknown's part wrote a backslash before the `<` of `<token>` in a
  day-one command's span, which GitHub showed. It now reads a bare link as the reader does. Each shape rendered
  in both modes, 2026-11-09; the repository's Markdown files read as before, and every project's preflight
  verdict and warnings are unchanged. Three tests.
- **Fixed: the research sequence is one line in both AGENTS.md copies and the skill, the prior named as
  optional; the template says which standing rule the commit gate enforces; and the comments, help
  texts, warnings and records that said more than happens say what does** (independent audit
  2026-11-04, FP-056 (F-9) and FP-078 (F-16); the other audit of that date, section 8, for the search
  comments; and findings of fixing FP-084, FP-004 (A-5), FP-083 (H-2) and FP-044 (D-2) - ADR-0221,
  ADR-0225 and the README's *When the commit gate cannot judge*). The root `AGENTS.md` and the
  template gave the sequence as "decompose -> contract -> collect -> gate -> brief", while the skill
  and the MCP's `collect` put the prior between the contract and the collection, so an agent reading
  `AGENTS.md` alone never heard of the one step possible only before the first page. All three now
  say "decompose -> contract -> prior (optional) -> collect -> gate -> brief", and both `AGENTS.md`
  copies give the prior its step: in the root's list the step 2 it never had - its steps were
  numbered 0, 1, 3, 4, 5, 6 since the file was adopted - and in the template's, whose sentence on
  the review now names steps 0, 4 and 6. The template called its five standing rules "Documentation,
  not enforcement" and, three lines on, rule 1 "Enforced"; it now says, as the root does, that rule 1
  is enforced by the commit gate, for staging only. The search session's and `runResearch`'s
  comments said a merge's providers are asked in parallel; they are asked one after another, in the
  order given. The kit README's section for a package's consumer now says that the manifest is
  self-attested and to check it against the source commit it names, as README-FIRST and `validate`
  do. Preflight's `gate-off` warning ended "and it is recorded", which preflight never does; it now
  says the commit and edit gates record each use when they can write the log. `lib/preflight.mjs`'s
  header and CONTEXT.md gave `runPreflight` three callers, where there are six, and CONTEXT.md gave
  the gate verdict "all three callers", where both gates call it. CONTEXT.md, the help of
  `install-hooks.mjs` and the root contract's locked decisions said `--fail-closed` inverts the
  fail-open posture; they now say that it writes `"failOpen": false` and that the commit hook
  reads the posture at each commit, from the file `FETCHPROOF_CONFIG` names or
  `~/.agents/fetchproof.config.json`, so a committer's environment can still let a commit through.
  ADR-0120, ADR-0081 and ADR-0093 said `git commit --no-verify` is recorded; each has a dated
  amendment: it records nothing. Nine tests; no verdict changes (preflight over this repository's
  corpus reads the same before and after).
- **Fixed: doctor records a repository-local `core.hooksPath` once and at each change, preflight counts each
  override once, a line of the override log that is no record is named, and the docs say only doctor records the
  hooksPath** (independent audit 2026-11-04, FP-018 (E-4) and FP-050 (E-7); a finding of 2026-11-09 after FP-083
  (H-2); ADR-0236, which corrects the archived ADR-0007; ADR-0131 amended). Doctor appended a `local-hooks-path`
  line to `research/overrides.log` on every run, and `gate-integrity` counted the log's lines, so three runs over
  one `.githooks` read "3 overrides recorded"; the edit gate, which writes a GATE_OFF line for every edit it
  judges while that file is there, grew the count the same way. Any line counted: `garbage` was an override of
  kind `undefined`, so one record and one such line read "2 overrides recorded", and doctor printed
  `GATE_OFF x1, undefined x1`. AGENTS.md, CONTEXT.md, ADR-0007 and ADR-0131 said preflight logs a local
  hooksPath; it warns and writes nothing. Now doctor records the value when the log's last `local-hooks-path`
  line names another, or there is none; a record is three tab-separated fields - an ISO 8601 UTC time on a day
  that exists, a kind, and a detail - and every other line that is not blank is named by its line number, by
  preflight as `gate-integrity/overrides-malformed` and by doctor as `overrides-malformed`, and counted as no
  override; and preflight counts each kind and detail once, with the lines that record it ("2 overrides recorded
  in research/overrides.log: GATE_OFF commit gate (40 lines), local-hooks-path .husky (1 line)"). The log is
  never rewritten: the lines already there stay, and doctor's count by kind still counts them.
  `preflight --strict` blocks as before - from the first record, as it did at three. Six tests.
- **Fixed: on Windows the commit hook looks for the kit and its config under `USERPROFILE`, the home
  node reads, where `HOME` names another folder** (the question ADR-0234 left open, probed 2026-11-09;
  ADR-0242, a bug fix under the freeze). With `FETCHPROOF_HOME` unset the hook looked under
  `$HOME/.agents`, while node's `os.homedir()` - and so the install, `core.hooksPath`, doctor, the edit
  gate and `gate.mjs --posture` - reads `USERPROFILE` on Windows and never `HOME`. The two part when an
  operator sets `HOME`, and when Git for Windows hands its hooks `HOMEDRIVE` and `HOMEPATH` as `HOME`
  because the environment has none and that folder exists (a domain's home share). There the hook said
  "the kit is not deployed" on every commit, so the gate judged none, and decided each by `HOME`'s
  posture file: a commit was allowed where `gate.mjs --posture` said fail-closed. Now, in a Windows sh,
  the hook takes `USERPROFILE` when it is a home `os.homedir()` returns and `homeDir()` keeps, else
  node's own answer, else `HOME` - for the kit it runs and for the posture it reads; `HOME` itself is
  left for git. Linux and macOS are unchanged. Three tests pin it, each with `HOME` and `USERPROFILE`
  apart and held to what node answers in that environment: end to end against `gate.mjs --posture` and
  the kit that runs, spelling by spelling against `configPath`, and by name for a `USERPROFILE` node
  does not keep. The README's "When the commit gate cannot judge" says which home `~` is.
- **Fixed: a package may not carry a folder git takes for a repository, and the validator writes no
  package that carries a repository out for its chain check** (the shape ADR-0205 named and left, found
  2026-11-08 while fixing a candidate finding of #441; ADR-0241, extending ADR-0205). A folder holding
  `HEAD` beside `objects` and `refs`, or beside `commondir`, is a bare repository to git with nothing
  named `.git`, and `safe.bareRepository` is `all` until Git 3.0. A package carrying one at `project/`,
  at its own root - which git run in the extracted `project/` walks up to - or in a folder below
  validated PASS with `buildAuthorized: true`, and after extraction `git status` in `project/` ran the
  fsmonitor the package's config named (reproduced 2026-11-09 with git 2.55, a probe whose only payload
  wrote a marker file); the kit's own producer packaged such a folder from `docs/`; and the validator,
  writing `project/` out for its chain check, had git read the package's config and an include it
  named - for a `.git` ADR-0205 already refused too. Now the validator refuses each such folder, by
  `pathKey` and whether `objects` and `refs` are files or folders, as `FILE-UNDECLARED` "must never be
  packaged", and does not write out a package carrying a repository; the producer leaves the folder
  out whole, as it leaves out a `.git`. A file merely named `config` or `HEAD` still travels.
- **Fixed: a `research/` the kit cannot look at is named, not read as no project - below the top level,
  in doctor, and in preflight and the six other commands that need a project** (two findings of fixing
  FP-033 (A-9), independent audit 2026-11-04, named in ADR-0214's Consequences, and a finding of
  documenting FP-014 (C-4, B-8) of the same audit; ADR-0235, ADR-0214 amended). ADR-0214 made a gate
  marker the filesystem will not show unknown at the top level and left three readers as they were.
  Below the top level `isProjectBelowTop` read a `research/` this user may not search, or an I/O
  error, as no project: the edit gate allowed a file in such a project as "not a gated project", on a
  fail-closed machine too, and so did the commit gate when git could not list the tracked contracts,
  or when a contract it lists is not one new-project rendered and `research/raw/` would not show.
  doctor said "no gate marker here - this project is not gated", READY, with "none recorded" and "does
  not exist yet" about the folder it had not read. preflight said the folder "holds none of the four
  gate markers" and exited 0 in both output modes, as `brief --state` and `audit --list` did in their
  words; audit, brief, export-warc, measure, prior and timeline refused, exit 2, with that false
  reason and new-project as the fix. Now such a folder below the top level is unknown: a project above
  it still judges what is below it, and its block or ask stands; when nothing judged answers other
  than allow, the machine's posture decides, naming the folder, the marker and the error - the commit
  gate exits 2, the edit gate allows with that note on a fail-open machine and answers in
  `editGate.mode` on a fail-closed one. doctor fails its project-gated finding, naming them, claims
  nothing of `research/`, and from a project below a root the gate cannot look at warns that the
  posture decides every commit there. The seven commands refuse, exit 2, naming the folder, the marker
  and the error, with nothing on stdout - preflight's `--json` included - through one function,
  `isGatedOrRefuse`; for preflight, 2 now also means no verdict was formed. Probed on Windows with an
  inheritable deny of list and read-attributes on `research/`, which fails access and stat inside it
  with EPERM; the tests make it unreadable through a preload or an in-process patch everywhere, and
  with chmod 000 on the ubuntu CI jobs. Six tests.
- **Fixed: the commit hook reads its posture from the file the kit's modules read, also when only
  `FETCHPROOF_HOME` is set** (a finding of 2026-11-09, made writing the README's "When the commit gate
  cannot judge"; ADR-0234, a bug fix under the freeze). The hook decides a commit by the machine's posture
  when node or the kit is missing, the watchdog kills the gate or the gate cannot start, and it read that
  posture from `FETCHPROOF_CONFIG`, else `~/.agents/fetchproof.config.json` - skipping the config beside
  the folder `FETCHPROOF_HOME` names, which `lib/machine.mjs`'s `configPath` puts between the two. So
  `FETCHPROOF_HOME=... install-hooks.mjs --fail-closed` saved a posture the hook never read, and with no
  kit at `FETCHPROOF_HOME` the hook allowed a commit fail-open while doctor and `gate.mjs --posture` said
  fail-closed. No test saw it: every pin of the hook against the module set `FETCHPROOF_CONFIG`. Now the
  hook names `configPath`'s file, resolving `FETCHPROOF_HOME` in sh as node does - a relative value
  against the top level git runs it from, `.`, `..` and repeated separators in the text, either
  separator and a drive letter in a Windows sh - and four tests pin it: end to end against
  `gate.mjs --posture` (fail-closed, fail-open, and no config beside the folder), and three tables of
  spellings against `configPath`. The README's sentence and two rows that stated the old reading (the
  entry below) now state this one. A committer's `FETCHPROOF_HOME` naming a folder that holds no kit and
  has no config beside it now leaves the hook fail-open by itself, as the modules already read that
  environment; the README says so.
- **Fixed: a map or a source list that is there and holds no table the reader reads is named, a plan.json
  that is not there or holds no object fails the gate, and a writer refuses a table header that lacks a
  column it writes** (independent audit 2026-11-04, FP-011 (B-2)'s residual, its harness cases S02 to S04
  and S21 and its open question 9; found while fixing a residual of #442; the owner's decision of
  2026-11-08, D5 b; ADR-0233, extending ADR-0199). `readCorpus` read a missing or unreadable file as an
  empty table, and only the evidence table's loss was named: a map whose table, a GAP row in it, was kept
  in a fenced code block or an HTML comment passed on the one "no coverage claim" warning a project
  without a map gets, and so did a map rewritten as prose, emptied or replaced by a directory; a lost
  source list was not named;
  and a `research/plan.json` holding an array, a string or null, or not there, passed while a truncated
  one failed. `alignToHeader` refused a header column the writer does not write but dropped one the
  header lacked, so a page collected into an evidence table without `Raw` got a row with no capture link,
  after the fetch was paid for. Now `subtopic-coverage` fails a map that is there and unread
  (`map-unparsed`, `map-unreadable`), pointing at the line hygiene names where a block never closed hides
  the table, and a map that is not there keeps its warning; `corpus-shape` warns of a source list that is
  there and unread (`sources-unparsed`, `sources-unreadable`) and fails a plan that is not there or not a
  readable file (`plan-missing`); a plan that parses to no object is `plan-unparsed`, as one that does
  not parse is; and a header lacking a canonical column is refused as `UNSUPPORTED_HEADER`, before a
  collection spends, a dry run too, exit 2. None of the 44 committed corpora is judged differently.
- **Fixed: a test file run on its own refuses where it passed having run nothing, thirteen tests that passed
  having skipped their case on a platform, or where the host refused a symlink, no longer do, the suite reads
  this repository's own corpus where it is, and 31 tests are no longer judged against an absolute clock**
  (independent audit 2026-11-04, FP-013 (C-1), FP-039 (C-2), FP-040 (C-3) and FP-042 (C-6), with the same
  clock bounds found in the corpus reader's and the quote search's tests; the headline corrected 2026-11-09,
  see the end).
  `test()` only queues and `bin/selftest.mjs` alone runs the queue, so
  `node fetchproof/test/provenance.test.mjs` printed nothing and exited 0, and `node --test` on the file
  printed `pass 1`, with no test run: the harness now refuses an entry module named `*.test.mjs`, or a
  process node's test runner drives, with exit 2 before the file's own code runs, and prints the
  `selftest.mjs` command for the file. The check that the
  repository's own SOURCES.md is not read as split read `/home/user/Fetchproof`, a folder no other machine
  has, and passed having read nothing, and evidence-context's test of the repository's own unknowns returned
  where it found none: both read the checkout beside the kit and fail if it holds no corpus. Thirteen tests
  skipped their case on a platform, or where the host refused a symlink, and printed ok: seven having
  asserted nothing there (on Windows the SIGTERM cleanup test, the transport's route and the artifact
  producer's backslash refusal; wherever case or Unicode forms fold, the producer's three collision
  refusals; an install through a dangling link where directory symlinks need a privilege), and six a half of
  what they claim (on Windows the FIFO refusal and a long scratch name; four links out of the project where
  the host refused the link). Each now asserts on every platform - a listing or a stat shown as a filesystem
  that holds the case would answer it, a junction where a dangling directory link was asked for, the signal
  raised in the process where Windows has no catchable one, the Windows command shim's route - a link half
  that needs the right is a test of its own behind `requireSymlink` (UNSUP, which blocks, where the host
  refuses it), a file and a folder differing only in Unicode form is UNSUP where the filesystem folds them,
  and a repo-hygiene scan fails on a new platform return or a swallowed symlink refusal. And 31 tests held
  absolute wall-clock bounds that a loaded host crosses on correct code: the corpus reader's 2 s read 2.4 s
  on two loaded cores, and the #325 delivery test, 29-38 s alone, timed out at the one 60 s watchdog every
  test shared. "Linear" is now timed against itself (`equalWork`, as http-linear.test.mjs times the extractor:
  eight runs over an eighth of the input against one over the whole, or sixteen of a sixteenth, reported only
  when over 4x at two readings 5 s apart; `withinCost` for two inputs that should cost alike); "not read",
  "stopped" and "once" are counted (the files opened, the inflations asked of zlib, the disk lookups, the
  spawns, the lock attempts, a marker a stand-in writes only if nothing stopped it); a test may ask for more
  than one watchdog period, and #325 has three, one per collection cycle. Counted and timed so, several of
  these tests now catch what their clock bounds let through: the workbook reader inflating an entry before
  its directory is judged, inflating to the per-entry limit rather than the size an entry declares, or
  reading a sheet of a workbook whose sheet count is refused; the corpus reader reading an oversized capture;
  a staged path looked up on disk one by one; a search spawned again after its child failed.
  Corrected 2026-11-09 (the fresh-eyes review of these fixes, finding 4): the headline said no test passes
  having skipped its case on a platform and none is judged against an absolute clock. Four tests still left a
  half unrun on Windows and printed ok there - export-warc's name over 255 characters, which crashed there
  (run on every platform since the fix for that review further up this list), a folder this user may not
  search (also skipped as root), and two proxy variables whose names differ only in case, in the browser
  guard's and the keyless route's tests - and three asserted a file's POSIX mode only where files have one.
  Four bounds still held a clock: three on the browser guard's launch allowance, and the 20 s a SerpAPI
  stand-in that never answers is given.
- **Fixed: a remote collection's remedies are in its caller's words, a download that fails is named for what
  failed, what remains after a PASS is said by the package's state, and the remote route offers `deep`** (three
  residuals of #442; the fresh-eyes review of #441 and #442, C5-F3 and M-L1; independent audit 2026-11-04, FP-074
  (F-11), FP-055 (F-8) and FP-084; two faults found 2026-11-09; ADR-0232, and ADR-0201 and ADR-0223 amended). The
  library's remedy for a dropped connection, and its problem for a package inside GitHub's wrapper that does not
  read, named collect-remote's `--run-id`, which the MCP server printed to a caller with no such flag: they name
  none now, or carry the caller's own words - "call fetch_corpus again with workflow_run_id N" for the MCP server.
  A 404 at the first poll of a run collect-remote dispatched ended the watch with "check the number the dispatch
  printed", a number GitHub had answered with, and no way back, which left the command that dispatches, and pays
  for, another run as the next step: it is retried as a 5xx is, then names the number as GitHub's, the workflow's
  page and `--run-id`. An artifact name too long for a file name failed at the write as UNKNOWN, with a way back
  whose next download meets the same name: a name over 255 bytes as UTF-8 is refused by name before anything is
  written. A proxy's page in place of the download said to "regenerate" the package, which is a paid
  re-collection; a 200 artifact list with no list in it was read as a run with no package, or threw a raw
  TypeError; and a connection that dropped while the download's body was read came out as UNKNOWN: each now names
  what failed and says to download again, with the way back. A payload file whose CRC-32 is wrong is the one
  problem the validator names, without the chain check's derived errors and their remedy to regenerate the
  package. `waitForRun`'s `intervalMs` of 0, a negative number, NaN or a value that is not a number - which only a
  library caller can pass - made the watch poll as fast as GitHub answered; it is refused (`INTERVAL_MS`), and no
  wait asks a timer for more than it holds. After a PASS, collect-remote and the MCP server said "Three review
  steps remain" to every package, one whose collection stopped included: both say what remains by its state, and
  collect-remote says, as `validate` does, that the manifest is self-attested. The MCP server's `isError` for a
  PASS, an expression that could not be true, is `false`. collect.yml, collect-remote and the MCP server offered
  three of research.mjs's four tiers, so a max_pages above 10 collected 10: they offer `deep` too, and each says
  that the tier caps max_pages. Thirteen tests; older ones now expect a dropped connection's remedy without
  `--run-id`, refuse `--depth thorough` where they refused `deep`, and give the watch an interval of 1 ms where
  they gave 0.
- **Fixed: the browser route launches the browser only for an http or https URL** (found while fixing the
  independent audit 2026-11-04, FP-045 and FP-046; ADR-0211, amended, a new refusal under the owner's lift of the
  freeze). The guard child judged the URL asked for only by its host, so a `file:`, `data:`, `chrome:`,
  `view-source:` or `javascript:` URL reached Chromium's command line after `--dump-dom`, under every
  internal-address policy - a browser loads the first three itself, where the guard sees nothing - and `scrape`
  kept the page that came back as a capture graded `partial`. No shipped caller sends one: each holds its URLs to http or https
  first. The child now refuses any other scheme before its policy's lookup and before any launch, as the keyless
  child refuses its first URL - `a file: URL is not rendered - the browser transport renders only http and https
  pages` - and the transport reports that as the refusal, not as a browser that could not start. A value that
  begins with `-` never reached the command line: no such value parses as a URL, and the child parsed the URL
  before launching, so it was refused as `Invalid URL`, and still is.
- **Fixed: a table GitHub hides past a paragraph it writes inside a tag, in a tight list item, or past a text a
  carriage return alone puts on an HTML block's line, is no longer read as shown; and the remedy of a block that
  leaves GitHub's two renderings apart names which `<` to escape** (the re-review of 04f91ef, C37c-F1 to
  C37c-F3; ADR-0203, amended). In a list item GitHub writes a paragraph with no `<p>` before it where the list
  is tight, so a tag an HTML block left open where it ended on the item's line - `- <?x ?> <div x` - reads the
  item's next line as its attributes, and an `a='` there opens a value no later quote mark closes: GitHub hid
  the tables after it in both modes, past a later block that brought the kit's readings back to text, while the
  kit read the text as past the `>` of a `<p>`, judged the tables and the writers wrote into them. Whether a
  list is tight depends on all of it, so the text of such a paragraph now makes what follows doubt, unless a
  blank line stands between it and the block - not a heading or a table, which GitHub writes after their own
  tags, nor link reference definitions alone; refused on purpose though GitHub shows the table: such a
  paragraph whose text leaves the tag at the item's end, as plain words do. A carriage return alone ends a
  line on GitHub, so a text can stand on the line of an HTML block or a closing fence; the kit took what hides
  it from that line, which named the block, so the text was not read and a `<title>` in it hid the tables
  after it in both modes, and a `-->` in it, which closes a comment the block left open, was not seen, so the
  next block was not read from text. Each text is now read under what hid it where the kit read it. The
  remedy "write the `<` at line N that opens it as `&lt;`" named a line, not which `<`: on a line holding
  three, escaping either wrong one left the table hidden in markdown mode. It now names the markup and, where
  its line holds more than one, which - "write the second `<!--` at line 5 as `&lt;!--`". Each shape rendered
  in both modes, 2026-11-09; the repository's Markdown files read as before. Three tests.
- **Fixed: doctor holds a Node to the floor the READMEs state, and selftest's comment names the commands
  that refuse an older one** (the review of #442, finding 1, its doctor half; independent audit 2026-11-04,
  section 14, item 30; ADR-0230, amending ADR-0159). Doctor's `node` finding failed a 22 only from 22.13.0
  to 22.22.0, the builds that lose windows-1252, so it said READY on 22.0.0 to 22.12.0, below the "Node
  22.22.1+ or 24+" both READMEs and CONTRIBUTING.md state - 22.0 and 22.1 among them, which lack
  `zlib.crc32`. It now fails any Node below 22.22.1 and names that floor; the builds that lose windows-1252
  keep their own reason, an odd line keeps its warning, and below 22 the finding names the same floor where
  it said "22 or newer", which takes in builds doctor now fails. The comment above selftest's own refusal
  said the kit's commands refuse below the floor by name: four of the 28 other entrypoints do - `artifact`,
  `collect-remote`, `disclosure` and `mcp-server`, exit 3 through `requireRuntime` - doctor reports, and the
  rest do not check. The comment names them now, a test keeps that list and the entrypoints in step, and
  ADR-0159's "every command refuses" is corrected the same way. `checkNode`, the floor those commands
  refuse below, stays at major 22: raising it to 22.22.1 is the owner's question.
- **Fixed: two collectors recovering one stale lock can no longer both enter the section, and a
  `.fetches.lock` that is a directory is refused at once** (independent audit 2026-11-04, U01 with its R08
  and E3, and FP-051 (E-8); ADR-0226). A collector that found the lock left by a process that had died
  judged it and removed the path with nothing in between, so two that judged one dead holder at once could
  both enter: the first removed it and took a fresh lock, and the second's removal, decided before that lock
  existed, deleted it - two writers paying for one cache miss, one `E-##` given twice, two tails for one
  ledger. Driven with barriers, that happened in every run. Now a stale lock is removed only inside a
  recovery claim of the collector's own beside it (`.fetches.lock.recover-<nonce>`): the collector stands
  back while another claim's writer may be alive, and reads and judges the holder again before removing it;
  a claim left by a process that died is removed by the next recovery. A recovery waited on until the wait
  runs out is named, with its claim to delete - never the lock. A claim is machine-local state as the lock
  is: git ignores it (`research/raw/.fetches.lock.recover-*`, a new line in the template's `.gitignore`,
  which `new-project` appends to an older project when run there again - until then doctor warns
  `shape-kit-rules-missing`), the package producer never packages one, and the validator refuses a
  package that carries one, as it refuses the lock. A `.fetches.lock` that is a directory read
  as a lock in mid-write and was waited on for the whole 120 s, or, once 30 s old, refused with a `del` that
  cannot remove a directory; it is now refused at once as a directory, with `rmdir "<file>"` (Windows) or
  `rm -r` to remove it.
- **Fixed: `doctor --fix-arity` drops a torn ledger tail whatever else the ledger's verification finds,
  names what it left, and ends a whole last entry that lacks only its newline** (independent audit
  2026-11-04, FP-017 (E-3), and one found beside it on 2026-11-09; ADR-0227). `repairLedgerTail` kept the drop
  only when the whole of `verifyLedger` was ok, so a genuine torn tail beside one edited or missing
  capture - or beside captures checked out with CRLF line endings, the common case on Windows without the
  `.gitattributes` pins - was refused with "no repair made: chain-broken-before-tail" and "the chain is
  broken before its tail", exit 1, while preflight and handoff kept sending the operator back to
  `--fix-arity`: a loop with no way out but editing the ledger by hand. Now, once the tail is gone, the
  chain alone decides - every line parses and `seq`, `prev` and `entrySha256` link, what an append asks -
  and what the drop did not touch is printed as "remaining, not repaired here", for preflight to fail as
  it did. A chain that does not link without its tail is still refused, the ledger written back as it
  was, and the refusal now names where it breaks: "(line 20: prev does not link to entry 19)". The same
  loop had a second door: a write cut at an entry's last byte, or an editor that strips the final newline,
  leaves a whole entry with no newline after it, which every append refused with `LEDGER_TORN_TAIL`,
  naming `--fix-arity`, while the repair answered "no repair made: tail-parses" and preflight, handoff and
  doctor passed the ledger. The repair now writes that one newline, keeping every byte before it - the
  chain hashes each entry's canonical JSON, so no entry, hash or link changes - under the same rule as a
  dropped tail, and says so: "repaired: added the newline the ledger lacked after its last entry".
- **Fixed: a code span is paired as GitHub pairs it, so a gate warning, a known unknown's part and a page's
  title carry no raw HTML GitHub reads, and the reader judges no table GitHub hides past one** (the re-review of
  86ffe70, C36d-F1 to C36d-F4; ADR-0207, amended a fourth time). GitHub's renderer, cmark-gfm, pairs no code span
  whose opening run is longer than 80 backticks (cmark's own limit is 1000, which the kit had taken), and its
  search for a closer keeps a memo that refuses more: after a run that nothing closes, a span holding a run of
  another length, or a span's own closer, leaves the next span of that length unpaired - in a LaTeX-style quote,
  or in a sentence that writes three backticks and then quotes one. The kit's writer and its reader each paired
  both. So the escape that the entry "no later URL is left glued past a vertical tab ..." below gave a gate
  warning and a known unknown's part kept a `<` raw in such a span: a server's `Content-Type` charset holding
  one, copied into the `partial-only` warning, hid the brief's verified table, its judged sections and all after
  them on GitHub in both modes, while preflight passed and the kit judged the brief, and the audits and the
  package's two files print the same warnings. A table written by hand holding raw HTML in such a span was
  judged while GitHub hid the next row; and a page's title with a URL glued to raw HTML in one was written into
  EVIDENCE.md and SOURCES.md with the URL glued, as the reader read it as code, and GitHub hid the next row and
  the sources table. The writer and the reader now pair through one function, as cmark-gfm does
  (`backtickCloser`): that `<` is escaped, such a URL is undone, and such a hand-written table is in doubt - but
  past an inline comment, a processing instruction or CDATA the reader ended where GitHub does not, the memo
  carried that reading to every later span, and a table GitHub hid was still judged, until the entry "an inline
  comment, a processing instruction and CDATA end where GitHub's renderer ends them ..." above; a span GitHub
  pairs, between runs of 80 or without what refuses it, is kept as before - but not one after a bare link holding
  a backtick, whose `<` was escaped, until that entry. No Markdown file in the repository holds a run of more
  than 7 backticks, the reader reads every one of them as before, and every project's warnings print as before.
  Not changed: `codeSpan`, which writes a text from outside between runs one longer than any it holds, gives a
  text holding a run of 80 or more a fence GitHub pairs none of; the reader now puts that page in doubt.
- **Fixed: a package write that fails names the `--out` folder as typed, and evidence-context escapes a
  collected page's text in its lines and its JSON** (the re-review of 2fe548f, C15-F1 to C15-F3; ADR-0218,
  amended). A package write can fail after the folder was checked - a folder at the package's name, or the old
  package held open by a ZIP viewer or a scan when the run is picked up again - and Node's error, which
  collect-remote and the MCP server report as `UNKNOWN`, names the scratch and the target path in the folder:
  both printed it escaped, so a folder spelled with a joiner was named as one that does not exist (C15-F1). It
  prints as typed there too now (where the folder is reached through a junction or a symbolic link, only by the
  entry above for the re-review of 545851b), and the MCP server names the system temp folder, its folder
  without `out_dir`, as it is. `evidence-context` printed a collected page's text as the page had it - the
  source's title, the row's URL and Finding, the excerpt, the extractor's pick - into the terminal and the
  agent's context it is read in, and its `--json` left U+2028, C1, the bidirectional controls and the tag
  characters raw: a page could write a clipboard command there, and lines beginning PASS (C15-F2). Now each
  field a cited row shows is escaped where its line is built, each excerpt line after the split, and `--json`
  carries such characters as JSON's own escapes, its values unchanged; the unknown's own wording printed as
  typed (escaped but for its joiners, and a quote copied from the excerpt found again, by the entry above for
  the re-review of 545851b). A page's joiners show as escapes in its lines, as in research's progress lines. No
  test ran collect-remote's result past the download, so `printable` moved into `say()` - which prints the
  blank lines before the problems and the status as escapes - would have passed them all (C15-F3); one does
  now. `audit --show`, which prints an audit as its file holds it, is named in ADR-0218 as not covered. Five
  tests.
- **Fixed: README.md says what a committer's environment can still do on a fail-closed machine, which
  variables point the kit at other files and what `READY` means, when Claude Code reads `AGENTS.md`, what
  installing deploys, which commands map their status to 0-3, and that doctor warns near the watchdog**
  (independent audit 2026-11-04, FP-044 (D-2), R10 with the doctor note of its section 4.1, FP-023 (F-5),
  FP-027 (G-4, D-10) and FP-014 (C-4, B-8); and a finding of fixing FP-082, ADR-0220). The README said
  `install-hooks.mjs --fail-closed` "inverts" the fail-open posture, but the commit hook reads that posture
  at commit time, from the file `FETCHPROOF_CONFIG` names when it is set, and a file that is not there is
  fail-open: with it, a `FETCHPROOF_HOME` that holds no kit, a `PATH` without node or a short
  `FETCHPROOF_GATE_TIMEOUT` let a commit through unjudged and unrecorded on a fail-closed machine, and a
  `FETCHPROOF_HOME` naming another copy of the kit hands the verdict to that copy. Its list of
  environment variables named four, where the kit also reads `FETCHPROOF_SEARCH_TRANSPORT`,
  `FETCHPROOF_CONFIG`, `FETCHPROOF_INSTALL_STATE`, `FETCHPROOF_EDIT_GATE_SETTINGS`,
  `FETCHPROOF_GATE_TIMEOUT`, `FETCHPROOF_BROWSER` and `FETCHPROOF_ALLOW_INTERNAL_REDIRECTS`, and it said
  only that doctor must end with `READY`: an audit's doctor pointed at another kit by `FETCHPROOF_HOME`
  still read the user's Claude Code settings, and failed. It said Claude Code needs nothing configured and
  reads `AGENTS.md`, where by the kit's capture of the Claude Code hooks reference (E-23) it reads
  `AGENTS.md` directly through its Project instructions setting, and the scaffold writes no `CLAUDE.md`.
  It did not say that installing deploys the `fetchproof/` folder `install.mjs` belongs to, as it is on
  disk and checked against nothing, as the hooks every commit and Claude Code edit on the machine run.
  And it said every validating command maps `PASS`, `FAIL`, `INCOMPLETE` and `BLOCKED` to 0 to 3, which
  the release-evidence validators do; preflight exits 0 or 1 - 0 for a folder that is not gated too - and
  2 when called wrongly, and other commands keep codes of their own. Now the README names those environments
  beside `--fail-closed` and in the `failOpen` row; gives each variable a row, with the files
  `FETCHPROOF_HOME` does not move and the commit hook's posture reader, which reads
  `~/.agents/fetchproof.config.json` whatever `FETCHPROOF_HOME` says; says `READY` means no check failed,
  that a warning such as a gate not installed does not stop it, and that it is about the files doctor
  read; states Claude Code's condition, with the setting or a one-line `CLAUDE.md`; says what installing
  deploys and that nothing checks it against a release; scopes the exit table to the validators and gives
  preflight its own line; lists the install record among what the install touches; and names doctor's
  `gate-watchdog` warning. Documentation only. A usage error exiting 2 in every command, and a posture
  baked into the deployed hook, are not done here.
- **Fixed: a use of `research/GATE_OFF` says whether it was recorded; a recorded hooks folder that is not
  there is said at commit; a builder's refusal names the collector machine only; the gate and machine
  modules and the map say what holds** (independent audit 2026-11-04, FP-083 (H-2), FP-086 (H-4), FP-024
  (F-6) for the builder's refusal, FP-032 (A-8), FP-004 (A-5) and FP-005 (A-6); F03's evidence notes in the
  other audit, AR-1; ADR-0225, which corrects ADR-0008's decision 4 and lifts the freeze for the hand-on's
  line). The GATE_OFF reason ended "and it is recorded" whatever happened: with `research/overrides.log` a
  directory, or in a read-only checkout, the write failed in silence and the commit and edit gates both
  claimed the record, and so did a caller that passed `record: false`. It now ends "this use is recorded in
  research/overrides.log", "this use could NOT be recorded - research/overrides.log could not be written
  (...)" with the error, or "this use is not recorded - this caller asked for no record"; the override
  allows in all three. A `fetchproof.previousHooksPath` naming a folder that is not there - mistyped, or
  removed after the install - ran nothing and said nothing; the commit gate's hand-on now writes one line on
  stderr, once a commit, naming the folder and `git config --global --unset fetchproof.previousHooksPath`.
  A relative value, which names a folder in each repository, a folder that lacks the hook, and the 27 other
  hooks that share `hand-on.sh` (a commit runs twelve hook calls through it) stay quiet. An operator who
  removed the old folder and kept the key sees the line on every commit until the key is unset or
  corrected. A builder's refusal ended with `install-hooks.mjs --role collector`, ready to run - the command
  that makes the machine collect; its remedy is now "collect on the collector machine", the role staying
  the operator's declaration (ADR-0010; `install-hooks.mjs --help`). `suiteOwed`'s comment described a path
  `evaluate` does not take - the map rule blocks an unknown staged list first (ADR-0154) - and now says so;
  the clause stays, as ADR-0120's answer for any other order. `lib/gate.mjs`'s header and ADR-0008 said the
  module held no repository-specific path, pinned by test: it names one, `KIT_DIR`, for the suite rule, and
  a repo-hygiene test now pins that it is the only one. The map gave `runPreflight` three callers, where
  there are six, and `lib/machine.mjs`'s header called it the only module that reaches past the project
  root. Six tests. FP-024's other half - `git commit --no-verify` in the block footer and the fix texts - is
  ADR-0007's decision, and waits for the owner.
- **Fixed: a table GitHub hides past raw HTML is no longer read as shown where an HTML block or a span leaves
  GitHub's two renderings apart, or where a paragraph the kit held hidden holds the raw HTML** (the re-review of
  09fba94, C37b-F1 to C37b-F6; ADR-0203, amended). The markdown-mode fix below weighed that rendering only
  where the browser was in text. A block that left the browser in a comment and markdown mode in a tag or a
  quoted value carried that mode's state as it stood to the next block, though the `<p>`, an apostrophe or a
  link's quote mark GitHub writes between ends it there; and a paragraph the browser hides, which markdown
  mode reads, was read by neither reading. Read as a class, the browser's own reading had the same hole: the
  raw HTML of a paragraph after a tag left open, which the `>` of the `<p>` GitHub writes ends, or after a
  comment the paragraph's own `-->` closes, was read by no check, and a `<title>` or a `<select>` there hid
  the tables after it in both modes, past a later block that brought the kit's reading back to text, while
  the kit judged them and the writers wrote into them (each shape rendered in both modes, 2026-11-09). Now a
  block or a span that leaves the two renderings in different states makes what follows doubt, but for
  markdown mode in a tag beside the browser's tag or quoted value, which the `>` of a tag GitHub writes next
  ends; a paragraph a tag or a comment left open hides is read in its owner's order, from text past a tag and
  from the comment in one, and one holding raw HTML past a quoted value is refused - but for a paragraph
  GitHub writes inside the tag, with no `<p>`, in a tight list item, and one a carriage return alone puts on a
  block's line, which the entry at the top of this list fixes; and any `-->` past a `<` on a hidden line may
  close the comment, where only the first `-->` counted. A line of many `<?` before a letter past ASCII
  is read in linear work (it was quadratic: about a second for 240,000 characters); past such a `<?`, a `<`
  the tagfilter writes out or one before no markup is text, so `<?é <title> ?>` as a block, which GitHub
  shows, is judged. The remedy for that `<?` in a block named its own `<`, which hands the hidden tag to both
  renderings, and now names each `<` between it and its `>`; the remedy for raw HTML in a paragraph asks for
  each of its `<` escaped, as escaping the first alone can leave a `<title` before a vertical tab hidden in
  markdown mode. Refused on purpose though GitHub shows the table: a block that leaves the two readings apart
  where the next block brings them together, and a comment a hidden paragraph's raw HTML leaves open that a
  later block's `-->` closes.
- **Fixed: a table header the collector cannot write is refused before the run, with exit 2; decompose
  judges a map by the rows the gate reads; `preflight --json` names a failure a promotion made** (a residual
  of #442; the review of #441, F01's other readers, and ADR-0224; independent audit 2026-11-04, FP-066
  (B-14)).
  `alignToHeader` refuses a table header holding a column the writer does not write (`UNSUPPORTED_HEADER`),
  but only as a row was written, after the fetch: the capture and its ledger entry stayed on disk with no
  evidence row, the next run took the capture for a cache hit and never wrote one, and `research.mjs` and
  `decompose.mjs` printed the refusal under a stack trace and exited 1, which reads as FAIL. The evidence and
  sources headers are now judged by that rule before anything is spent - beside the hidden-table check, in a
  research run and in phase 0 (dry runs too), under the lock before each fetch, and in auto-collect before it
  reserves a request's pages - and the refusal, which now names the file, is a named run refusal: its message
  and exit 2. A script that ran `research.mjs` or `decompose.mjs` over such a header got exit 1, and now gets
  exit 2. `decompose` decided that `MAP.md` already holds judged rows from its whole text, so a judged row in
  a fenced code block or an HTML comment refused the redraft without `--force`, and a status written
  `Covered`, which the gate reads as COVERED, let the redraft write over the judged rows and keep no backup.
  It now reads the subtopic table as the gate does, lets the text decide where the reader does not read the
  table whole, and keeps the map it replaces whenever the text looks judged. `preflight --json` mapped each
  finding to its severity, check, rule and detail, and dropped the `promoted` mark the verdict sets, so under
  `--strict` or `evidencePolicy=strict` a promoted warning read as a failure of its own; such a finding now
  carries two new fields, `promoted` (`strict` or `evidencePolicy=strict`) and `promotedFrom: "warn"`, and a
  finding nothing promoted keeps its four. Five tests.
- **Fixed: the dispatch, the artifact list and download, and the MCP server's read of a run end at a deadline
  of their own; a watch names a 200 cut off as answered, refuses a timeout that is not a positive number, and
  names a deadline under a second in milliseconds** (independent audit 2026-11-04, F06, the residual ADR-0201
  named; the review of #442, finding 5's part left and its check of F06's edge values; a note of the re-review
  of #442; ADR-0223, and ADR-0201 amended). ADR-0201 bounded the watch and left the other requests without a
  signal, so only undici's own timeouts bounded them: 300 s for the headers, and 300 s between two pieces of a
  body, so a body that trickled in held `collect-remote`, or the MCP server's tool call and every call queued
  behind it, for as long as it trickled, and a dispatch that got no answer failed after five minutes as
  NETWORK, whose remedy says a dispatch that never left is safe to repeat. Now the dispatch, the read of a run
  and the artifact list end within a minute and the download within ten, each in TIMEOUT naming whether its
  status had come; an answer that came stands as it is. A dispatch cut off says it may have reached GitHub -
  after a 200, that its run has started - and to look for the run before dispatching again, which starts, and
  pays for, a second run. In the watch, a 200 whose JSON was cut off at the deadline was said to have had no
  answer; it is named as answered, as a 403 was. A `timeoutMs` of 0, a negative number, NaN, Infinity or a
  value that is not a number - which only a library caller can pass - ended the watch before its first poll or
  fired its timer at once with a warning; it is refused before any request, as `TIMEOUT_MS`. A deadline is
  named as given, "250ms" or "1.5s", where it read "after 0s" and "after 2s". collect-remote's flags and exits
  are unchanged. Seven tests, and an older one now expects a 200 cut off to be named as answered.
- **Fixed: a quote holds at most 32 fragments, and the gate refuses one with more by name** (the fresh-eyes
  review of #442, finding 2; ADR-0217, a new refusal under the owner's lift of the freeze, taking the cap
  ADR-0202 set aside until its trigger). Once a quote's leftmost chain went past the 300-character bound, the
  search could read every occurrence of every fragment, so a crafted quote of 1001 fragments over a 200 KB
  capture took 1.6 to 2.6 s in each of `citations`, the quote recheck and `measure`, and the cost grew as
  fragments times occurrences, toward the commit hook's 120 s watchdog, whose kill a default (fail-open)
  machine allows. Now a quote of more than 32 fragments, counted as written, is
  `citations/quote-too-many-fragments`, blocking, asked before the short-quote floor and never compared, with
  the remedy to quote fewer pieces of the passage or split it into several markers; the quote recheck reopens a
  citation whose old row holds one; `measure` counts it as a quote not found; and `anchorFound` places nothing
  above the cap before it reads the body. None of the 557 quotes in the repository's 44 corpora holds more than
  three fragments, so no real quote is refused. Two more ways to the same watchdog, found while capping, are
  fixed with it. Each quote normalized its capture again, 0.1 to 0.5 s per 2 MB, so a hundred quotes over one
  capture took 9.1 s in `citations`: now `citations`, the quote recheck and `measure` read and normalize each
  capture once per call, however many quotes, rows and citations compare with it (140 ms for those hundred).
  And a cell's unclosed `[quote:` openers were read in time quadratic in their number, 3.0 s and 7.5 s for
  8000: now one pass matches the cell's brackets (14 ms). Still not bounded, and named in ADR-0217: the number
  of quotes - about 140 crafted quotes at the cap over one crafted 2 MB capture would still pass the watchdog.
- **Fixed: no later URL is left glued past a vertical tab or a form feed, the reader reads a bare link there as
  GitHub does, and the brief shows a code span a gate warning or a known unknown pairs itself as written** (the
  re-review of e5d445e, C36c-F1 to C36c-F3, and a finding of fixing the re-review of c0bdbbf; ADR-0207, amended a
  third time). GitHub's bare link runs on over a vertical tab and a form feed, which `cmark_isspace` does not
  hold, and takes in a `[` or a backtick after one, where the kit's reader ended its link: a page's title
  `Docs http://a.example/x`, a vertical tab, `[y http://b.example/z<?x > <!-- ?>` was written into EVIDENCE.md
  and SOURCES.md with its second URL glued to the escaped `<`, and GitHub hid the next row, the sources table and
  the brief's judged sections in both modes while the kit judged them; a cell written by hand with a URL glued
  so across either character, or a `www.` after either before a code span, was judged as well. A text holding
  either is now undone out of context (`unlinked`), and the reader's `urlMatch` and `wwwMatch` run a link past
  both and start a `www.` one after neither, so such a hand-written table is in doubt. And the escape the
  re-review of c0bdbbf gave the gate's warnings and a known unknown's split Evidence cell (the entry "the gate's
  warnings in the brief, ..." below) wrote a backslash GitHub shows before each `<` in a code span, and before
  the `:` of a URL running into one: a day-one
  `curl -H "Authorization: Bearer <token>" https://api.example.com/v1/users/<id>` read with three backslashes in
  the brief and failed when copied, and a warning quoting `<select>` showed one in the brief, the audits and the
  package's two files. A code span the warning or the part pairs itself is now written as it stands
  (`escapeAroundCode`): the rest is escaped, a bare URL that would take a span's backticks into its link is
  undone, and the result is read back by the reader - but the writer and the reader paired as code a run of more
  than 80 backticks, and a span GitHub's closer search refuses, which GitHub writes as text, and the `<` in it
  went out raw, until the fix for the re-review of 86ffe70 (the entry "a code span is paired as GitHub pairs it
  ..." above). An audit printed before with such a warning earns a new version when printed again. No corpus in
  the repository holds either character, and every project's preflight verdict is unchanged.
- **Fixed: in the default `ask` mode the edit gate's reason reaches the agent, not only the operator**
  (independent audit 2026-11-04, FP-020 (F-1), and P0-2's `additionalContext` half; the owner's decision of
  2026-11-08, D3 a, keeps `ask`; ADR-0222). The hook put its reason - the failing checks and the fix - only in
  `permissionDecisionReason`, which by the kit's own capture of the Claude Code hooks reference (E-23) reaches
  the user and not the agent for an allow or an ask; only a deny's reaches the agent. So with
  `editGate.mode: ask`, the default, the agent learned the operator's yes or no and nothing of why. Every
  ask, a failing verdict's and a fail-closed machine's for a call it cannot judge, now also carries the
  reason as `additionalContext`, which the same capture lists for PreToolUse as context beside the tool
  result: one sentence saying the operator was asked, then the reason the operator sees, word for word. The
  operator's prompt is unchanged, and an allow or a deny carries none. That the runtime honours the field
  beside an ask is the document's word, not a live run. AGENTS.md says what the agent sees in each mode. A
  `hard-block` default was not taken: it is the owner's to set.
- **Fixed: reading a package's verdict no longer writes into the producer's home, the validator says when a
  package claims less than the portable baseline gives, and a consumer is told the manifest is self-attested**
  (independent audit 2026-11-04, FP-002 (A-2), FP-085 (H-3) and FP-084 (the A13 note, H 6c); the owner's
  decision of 2026-11-08, D11 a; ADR-0221, amending ADR-0032, with the freeze lifted for the note). The
  producer derived its package's state with `env: {}`, said to keep the packaging shell out of the verdict;
  but `env` only chose the config file, so the producer's own `evidencePolicy` decided it: the same reviewed
  corpus was `APPROVED_BRIEF` from a default machine and `PREFLIGHT_BLOCKED` from a `strict` one, both
  validated PASS, and the strict one said nothing, because the validator re-derives only a claimed approval.
  The owner decided that the machine's policy deciding its package is intended - it only ever withholds an
  approval, and a claimed one is re-derived on the portable baseline - so the code comment, the map and
  ADR-0032 now say that the empty `env` keeps out the shell's overrides (`FETCHPROOF_CONFIG`,
  `FETCHPROOF_HOME`, its `GIT_*` variables) and not the machine's policy. A package that is valid, claims
  evidence and records a gate other than PASS is now re-derived on the baseline, and when the baseline's gate
  passes, `validate` adds the warning `BELOW-PORTABLE-BASELINE`, naming `evidencePolicy strict` and the
  findings it failed, and prints it as a `note:` line; the verdict is never upgraded. Reading the verdict had
  also refreshed `fetchproof.config.json.last-good` beside the machine config - a write as a side effect of a
  read, on a CI runner or a read-only home too; the package verdict's read writes nothing now, and every
  other config read still refreshes the snapshot. And nothing a consumer reads said that the manifest is
  self-attested - an `EVIDENCE.md` rewritten with a manifest rewritten to match validates PASS - so every
  README-FIRST and `validate`'s text for a PASS now say so, and to check the manifest against the source
  commit it names. A strict machine's packages now carry one more warning, and every README-FIRST one more
  paragraph.
- **Fixed: ledger verification costs one look at each file, not one per entry, and doctor warns when a
  project's verdict nears the commit hook's watchdog** (independent audit 2026-11-04, FP-016 (E-2), FP-082
  (H-1) and P1-5; ADR-0220, the doctor warning a new check under the owner's lift of the freeze).
  `verifyLedger` resolved, read and hashed the file behind every entry - about 7 ms each on NTFS - and, given
  no snapshot, read and sketched every capture for nothing: 10,000 entries took 75 s, and with 25,033 entries
  over the repository's 27 captures preflight took 131 s, the hook's default 120 s watchdog killed the commit
  gate, and the default, fail-open posture allowed the commit with one line on stderr - every commit from then
  on. Doctor neither measured it nor said so. Now each file is looked at once per call, keyed on the exact name
  an entry spells, and every entry is still judged against its own recorded hash; the project's real path is
  resolved once; given no snapshot only the ledger is read, while preflight's snapshot keeps its sketches. On
  the operator's host 5,000 entries over 20 captures verify in about a quarter of a second, where 1,000 took
  about 5 s. A corpus whose entries each name a capture of their own still costs time for each, so doctor now
  times the verdict it computes and warns (`gate-watchdog`) when a gated project's takes half the hook's
  budget or more - `FETCHPROOF_GATE_TIMEOUT` when set, else 120 s - saying what the posture does at the kill
  and naming the timeout to set for the commit.
- **Fixed: a table GitHub's markdown rendering hides past raw HTML it reads otherwise than the browser is no longer
  read as shown** (the re-review of 934a194, C37-F1 to C37-F3; ADR-0203, amended). The tagfilter fix further down
  (I-F1, I-F2) weighs a `<title>`, `<style>` or `<script>` where the browser reads one, but GitHub's markdown
  rendering - `gh api markdown`'s default mode - reads raw HTML as libxml2's parser did before HTML5: it drops a
  `<?` that starts no name, as in PHP's `<?= <title> ?>`, and a `</` that starts none, ends an end tag at its first
  `>` though a quote holds it, skips an attribute that starts with a quote mark or a digit up to a space or a `>`,
  ends a `<!DOCTYPE` past a quoted identifier, and opens a processing instruction at a `<?` before a letter past
  ASCII. There it opened a `<title>`, or was left in a quoted value or a comment, and hid the tables after it,
  which the kit judged and wrote into. Now the kit reads raw HTML that way too, beside the browser's reading, and
  a table either may hide past it cannot be judged - where a block or a span leaves the two readings apart, only
  since the fix for the re-review of 09fba94 further up this list, which closes the false passes of this sentence
  that re-review found, and since the fix for the re-review of 04f91ef at its top those that one found:
  `hygiene` fails it with the remedy, and the writers refuse with `TABLE_HIDDEN`. A `<title>` that
  rendering reads inside `<a>`, `<b>`, a `<div>` or a table cell is refused too, though GitHub shows the table,
  and so is a `<?` before a letter past ASCII with a `<` before its `>` (fewer of them since that fix), as no
  check knows which characters that rendering takes for letters. The remedy for raw HTML in a paragraph said
  "escape its `<`" after naming a tag, and a backslash before that tag is written as it stands: it now names the
  line the HTML starts at, and (since that fix) asks for each of its `<` escaped. The tagfilter fix's entry gave
  a shape GitHub shows as its example, and left one deliberate refusal out of its list; both are corrected.
- **Fixed: the gate's warnings in the brief, the audits and a package's README-FIRST.md and collection
  summary, a prior of several paragraphs and a known unknown's split Evidence cell no longer hide what
  follows them on GitHub; a page fetched from a URL holding a `<` is no longer warned as never reached
  for; the escape's time no longer grows with the square of the text** (the re-review of c0bdbbf, C36b-F1
  to C36b-F6; ADR-0207 and ADR-0212, amended). The brief, the audits and the package's two files printed
  the gate's warnings as given, and a warning copies text from outside: a server's `Content-Type` charset,
  which the keyless transport names in a capture's `omitted`, and a short quote it moves out of the
  brackets of its cell, where GitHub links nothing. `<?x > <!-- ?>` there hid the brief's verified table
  and judged sections, all three tables of the audit, which is never rewritten, the package's review steps
  and the summary's review state, in both of GitHub's modes, while the kit read them answered (C36b-F1).
  The prior was escaped as one run of text, and GitHub reads each of its paragraphs on its own, so a `[`
  left open or a backtick in one paragraph kept the escape from a URL glued to raw HTML in the next, and
  GitHub hid the rest of the brief (C36b-F2); a carriage return alone in a prior let a fence after it take
  the rest of the brief in. These, and the two parts of a known unknown's Evidence cell, which the brief
  prints apart, are now written so that no bare link takes in the backslash before a `<`, wherever GitHub
  reads them (`escapeAnywhere`; the warnings where they are rendered, `renderGateWarnings`); an audit
  whose warnings held such text earns a new version when it is printed again. `collection-attempts`
  compared a cited row's URL, which the writers write with its `<` as `%3C`, with the ledger's as a string,
  and warned that a page the kit had fetched was never reached for, a failure under `--strict` (C36b-F3); it
  compares them as URLs. The escape read the whole text again for each URL it undid - 8 s for a 21 KB title
  holding 1,000 of them, inside the corpus lock (C36b-F4) - and now reads it a few times at most, then
  once more. A URL whose run holds a vertical tab or a form feed, which GitHub's link runs over, was left
  glued to the `<` after it (found while fixing C36b-F4). Behind a redirect, an untouched row over a page
  with no title and no sentence whose URL asked for held a space read as rewritten (C36b-F5): it reads as the
  collector's draft, as the ledger's command names that URL.
- **Fixed: what the network or a package wrote is escaped in the JSON of collect-remote, `artifact validate`
  and the MCP server and in the lines they and research print, redacted in that JSON, and the `--out` folder
  a refusal about it names is the one typed** (two residuals of #442,
  named in ADR-0200's consequences; the fresh-eyes review of #441 and #442, C5-F1 and C5-F2; ADR-0218, and
  ADR-0200 amended). `collect-remote --json`, `artifact validate --json` and the MCP server's replies were
  written by `JSON.stringify`, which escapes C0 alone, so U+2028, C1, the bidirectional controls and the tag
  characters a package or the network wrote reached the terminal, log or line-splitting reader the JSON went
  through raw; and `collect-remote --json` and `structuredContent` were not redacted, where every line beside
  them was. collect-remote's `run N <page>`, `status:` and `poll failed (...)` lines, the MCP server's "The
  run is ..." and "The run finished ..." texts and `collect`'s text printed what api.github.com answered - or a
  proxy or captive page answering for it - raw: in the review's probe, four lines a reader took for a verdict
  beginning PASS, and ESC sequences. `research.mjs` printed each line of its run as it was built, and a page
  answering 503 titled `&#27;]52;c;...&#7;` wrote a clipboard command to the operator's terminal. Now each JSON
  text carries those characters as JSON's own escapes - the value a parser reads is the one sent - and
  collect-remote's payloads and every `structuredContent` are redacted string by string, but `file`, the path
  collect-remote wrote; the network's fields are escaped where each line is built, and research's run lines
  where research prints them. A refusal about the `--out` folder escaped the folder it quotes, so a folder
  spelled with a joiner (Persian's U+200C, an emoji sequence's U+200D) was named as one that does not exist:
  it prints as typed now, in collect-remote and in the MCP server's `fetch_corpus`, which names an `out_dir`
  it cannot use by its absolute path (a failed write of the package, which quotes it too, only by the entry
  above for the re-review of 2fe548f). A plan's query or URL holding a joiner shows it as an escape in
  research's progress lines. Other commands print as before - evidence-context's lines and JSON only by that
  entry; ADR-0218 names those not covered. Nine tests, and an older one that carried U+2028 to a refusal in
  the `--out` folder now checks that the folder prints as typed.
- **Fixed: a gzip page cut short is no longer a full keyless capture; a fetch child that runs out of time names
  its budget; a page named by its `<h1>` gets a one-line title** (independent audit 2026-11-04, FP-015 (E-1) and
  FP-053 (E-10); a residual of the re-review of 88fe19a, F1; ADR-0216). Node's fetch decodes a compressed body
  with a flush that reads a stream cut short to its end without an error, and the keyless child read it to its
  end, so a server that sent the first half of a gzip page as a whole HTTP message - its Content-Length matching -
  gave a 200 graded `completeness: full`: half the page, recorded as all of it. A keyless scrape now asks for the
  page uncompressed (`Accept-Encoding: identity`), so only the HTTP framing, which refuses a body cut short in
  transit, stands between the page and the capture; a page the server sends compressed anyway is kept and graded
  `partial`, the reason naming the coding, since whether it was cut cannot be told. Keyless search and map
  requests are unchanged. Pages now travel uncompressed: more bytes on the wire, and the 16 MiB bound counts the
  decoded bytes as before. When the keyless child's own 45-second budget ran out it reported fetch's "The
  operation was aborted due to timeout"; it now says `no answer within 45s - the request was abandoned; a retry
  may succeed`, as the parent does for its own 60-second wait. The SerpAPI, SearXNG and Wayback children, found
  saying the same while fixing it, now name their own budgets in those words (`could not reach the Wayback
  Machine: no answer within 15s - ...`). And a page with no `<title>` was named by its `<h1>` with any line break
  or tab the heading held; the name is one line now.
- **Fixed: a package is judged by one spelling of each path the kit reads, on every machine, and the producer
  leaves out every spelling of a machine-local path** (independent audit 2026-11-04, F03, the part ADR-0197 left
  open; the review of #441, finding 6; #441's follow-up on the producer's never-packaged list; ADR-0215, a new
  refusal under the owner's lift of the freeze). The validator writes a package out and runs the gate on the copy,
  which answered lookups as the machine's filesystem does: an approved package holding its brief only as
  `project/Research/brief.md` validated PASS with `buildAuthorized: true` where the filesystem folds case
  (Windows, and macOS by default) and FAIL where it does not (Linux), and the same held for the contract, the
  evidence table, the map, the plan and the kit config; on Windows the producer packaged a project holding
  `research/brief.md` as `APPROVED_BRIEF`, and a builder on Linux had no brief. A capture the ledger names,
  packaged in another case, verified on one machine and was missing on the other. Now an entry that is, or sits in, another spelling of `project/`, `project/research/` or one of the
  corpus's own paths, and a packaged file the ledger names under another spelling, are `ZIP-PATH`, naming the path
  it stands for, and no copy is written out after either, so the report is the same everywhere; the producer
  refuses both before it writes (`UNPACKAGEABLE_NAME`). The never-packaged paths were matched by exact spelling in
  the producer, so `research/gate_off` - the gate override itself where case folds - `research/raw/.USAGE.jsonl`
  and a `research/Gate_Off/` folder were packaged and refused by the package's own read-back; they are left out
  under every spelling now. And `pathKey` gave the capital sharp s (U+1E9E) the key "ß" while ß and "ss" had
  "ss": it folds twice now, so the three are one name, and every key is a fixed point of it.
- **Fixed: an error while the commit gate judges a gated project blocks the commit on every machine; a kit
  that cannot load no longer blocks every repository; a `research/` the gate cannot read is no longer "not
  gated"** (independent audit 2026-11-04, FP-001 (A-1), the part #441 left, FP-033 (A-9) and P0-1; review
  of #441, its A-1 note; the owner's decision of 2026-11-08, D3 a; ADR-0214, superseding ADR-0020's rule 4
  for that case). `bin/gate.mjs` exited 2 for any error the verdict threw, and the hook hands 2 to the
  posture, so a default (fail-open) machine allowed a commit the gate had not judged, with one line on
  stderr; after #441 `evaluate` still called `materialize` with no try, and its two git-failed branches
  removed their scratch with a bare `rmSync`, which EPERM or EBUSY makes throw. Now such an error is a block,
  exit 1, whatever `failOpen` says: the reason names the error and the fix the overrides, a throw from
  `materialize` is the unread-index block, and the two removals are best effort. The other way round,
  node's own exit 1 for a kit module that would not load, or for an error while the gate looked for the
  projects a commit touches, read as a block in every repository on the machine; the kit's modules now load
  inside a try, and those cases exit 2 for the posture, as node or the kit missing and the watchdog's kill
  already did. `isGated` read a marker it could not look at - a `research/` this user may not search,
  EACCES on Linux and macOS - as no marker, and answered "not gated" on a fail-closed machine too. Now
  `presence` (lib/core.mjs) keeps ENOENT and ENOTDIR as absent and any other error as unknown, and `isGated`
  answers true, false or null: the commit gate hands an unknown top level to the posture (exit 2, naming the
  marker), the edit gate does the same for the project an edit belongs to, and `evaluate` blocks an unknown
  project a caller found another way. A block that judged nothing no longer closes with "Phase 1 is not
  done". README.md says one thing, in its three places, about what fail-open covers.
- **Fixed: a URL glued to raw HTML, a URL holding a `<` and a topic holding raw HTML no longer put the kit's own
  tables in doubt** (the fresh-eyes re-review of ab08129, F1 to F5, and a lead it found outside its task;
  ADR-0207, amended, and ADR-0212). The escape of the entry below on a page that shows HTML in its text was
  undone after a bare URL: GitHub's autolink runs `http://localhost/<?php if ($a > 1) echo "<!--"; ?>` up to the
  `<` and takes the backslash before it into the link, so the `<` opened raw HTML again, the table was in doubt
  and the next page was refused (F2), and a harmless `/v1/users/<user_id>` showed a backslash, in a link to
  `%5C` (F4). Now a backslash goes before such a URL's `:`, or the dot after its `www`, and GitHub shows the text
  as the page had it, with no link. A URL was written as given, and one from a builder's request, a remote
  agent's `collect` or a search result holding `<?x><!--?>` put both its tables in doubt (F3): its `<` is now
  written as `%3C`, which the checks read as the same URL. The topic was written as given into the contract's
  heading, the map and the brief's title, so `Styling the <select> element` put both tables in doubt and in CI
  failed the gate after the paid collection (F1): it is now written as one line of Markdown that shows it, and
  `plan.json` keeps it as given. The rest of what the kit writes from outside is written so too: the map's rows,
  a search's titles, a page's headings and a vendor's errors, the brief's quote of a prior and the timeline's
  details carry no raw HTML (a prior of more than one paragraph, the gate's warnings and a known unknown's
  split Evidence cell only by the entry above), and a host, a query or an owner is written in a code span
  that holds it whole.
  Behind a redirect, an untouched Finding over a page with no title and no sentence read as rewritten, a
  fail-open toward approval: it now reads as the collector's draft. A topic holding a `<` shows its backslash in the
  manifests and in `new-project`'s "already a project about" line. A machine that derives approval over a
  corpus this version collected must run this version or later: an older kit reads an escaped row as
  rewritten (F5). Rows written before keep their `<`; where a bare URL runs into one, the refusal's remedy
  does not work there, and a backslash before the URL's `:` does.
- **Fixed: the browser route sends each request to the proxy Node's fetch would use, and doctor names it**
  (independent audit 2026-11-04, U02 and its remaining unknown 7; the review of #441, its F02 check;
  ADR-0213). The browser route took the first set of `HTTPS_PROXY`, `https_proxy`, `HTTP_PROXY`,
  `http_proxy` for every request, where the keyless route - Node's fetch - reads the lower-case name first
  and picks the proxy per scheme. With `HTTPS_PROXY=" "` beside `https_proxy=http://proxy:8080` a render
  went direct, around the proxy keyless pages used, and doctor said the masked `HTTPS_PROXY` carried the
  kit's requests; with `HTTPS_PROXY` alone a render sent its http:// requests to it, which Node sends
  direct. Now both routes read one rule: an https request takes `https_proxy`, then `HTTPS_PROXY`, then
  the http pair; an http request takes `http_proxy`, then `HTTP_PROXY`, and goes direct when neither is
  set. Each proxy gets only its own credential. Doctor names the variable for each kind of request and
  says when http:// requests go direct. An http variable the guard cannot speak to (`https:`, SOCKS) now
  refuses the render beside a plain-HTTP https one, naming it, and the refusal states the order for its
  kind. A variable is named as the operator wrote it: on Windows the warning for a value Node cannot use
  had named `https_proxy` for `HTTPS_PROXY`.
- **Fixed: an internal address written inside NAT64, 6to4 or IPv4-compatible IPv6 is internal; the keyless child
  fetches only http and https; the Firecrawl CLI is given no URL or query that begins with `-`** (independent audit
  2026-11-04, FP-070 (D-6), FP-045 (D-5) and FP-046 (D-7); ADR-0211, two new refusals under the owner's lift of the
  freeze). The internal-address guard decoded IPv4 written as IPv6 only as `::ffff:`, so `64:ff9b::7f00:1` (NAT64),
  `2002:7f00:1::1` (6to4) and `::7f00:1` (IPv4-compatible) were the public web to the keyless redirect check, the
  guarded lookup, the browser guard and a builder request's URL check, and a redirect to `[64:ff9b::7f00:1]` was
  attempted. Now the IPv4 each of those forms carries - and the local-use prefix `64:ff9b:1::/48`'s, read in its /96
  form - is judged as IPv4, however the address is spelled, and a public one stays public, so a DNS64 answer for a
  public site still connects. The keyless child judged only a redirect's scheme: a `data:` job came back `ok: true`,
  HTTP 200, with the body the job carried, which `scrape` kept as a capture graded `full`. Any first URL but http or
  https is now refused - `a data: URL is not fetched` - as a redirect to one is. The Firecrawl adapter gave the URL
  or query to the CLI as its positional with no `--` before it, so `scrape('--help')`, a query `-o out.json` or a
  `- ` list item pasted into a dispatch reached the CLI's option parser. `scrape`, `map` and `search` refuse such a
  value before the spawn, with the remedy (begin the query with a word); a `-` after the first character is still
  sent.
- **Fixed: two pages too short to compare are no longer called independent witnesses** (independent
  audit 2026-11-04, FP-010; ADR-0210). The similarity sketch is null for a capture with too little text
  to fingerprint, and the kit says null means "cannot tell" - but each such row was counted as a document
  of its own, so two byte-identical 20-word captures on two sites, cited by one closed unknown, graded
  `corroboration/independent`, the check's best grade, while the same text at 44 words graded `mirror`.
  Under `evidencePolicy=strict` or `--strict` the short pair passed and the longer one failed. A row whose
  capture was missing was counted the same way. Now a row with no sketch is counted as no document. When
  the rows that were compared show distinct documents on two sites, the unknown is `independent` as
  before, and the finding counts only those and names the others as not counted; otherwise it is the new
  `corroboration/unjudged` warning, which says which rows could not be compared and why (too little text,
  no capture, or not fingerprinted), and which a reasoned `[single-witness: ...]` note settles. No
  corpus in this repository changes grade; one finding's wording does.
- **Fixed: a full stop does not rewrite a Finding, deleting the TODO markers does not answer the brief, and
  `brief.mjs --state` names the gate's verdict** (independent audit 2026-11-04, FP-021 (F-2), FP-022 (F-3)
  and FP-057 (F-10); ADR-0208). Two of the four approval conditions rested on an edit that does nothing. A
  Finding counted as rewritten on any byte difference from the extractor's sentence, so the sentence with a
  full stop appended, or in capitals, approved the package; now it is compared in its letters and digits,
  spacing, punctuation, case and formatting aside, and a word or a figure changed is still a rewrite. A
  judged section of the brief counted as answered once its `**TODO**` marker was gone, so deleting the two
  markers left the drafter's prompts read as answers and the brief `authored`; now a section holding
  nothing the reviewer wrote - blank, or only the prompt, however rewrapped - is `empty`, one opening with a
  bare `TODO` or `TBD` is still to do (as ADR-0014 said and the reader never did), and the brief is a draft
  until both are answered. "None." still answers. `brief.mjs --state` printed the brief's state and never
  the verdict, so `authored` read as progress on a project whose gate failed: it now prints
  `authored (gate FAIL, 2 blocking)` and each section as `answered`, `still TODO` or `empty`. The drafted
  brief is unchanged, and no committed corpus reads differently.
- **Fixed: a `<title>`, `<style>` or `<script>` GitHub writes as it stands no longer leaves the table below it read
  as shown** (the fresh-eyes review of #441 and #442, I-F1 and I-F2, the first partly a regression of #441's reader;
  ADR-0203, amended). GitHub's tagfilter writes nine tag names out as text - `title`, `textarea`, `style`, `xmp`,
  `iframe`, `noembed`, `noframes`, `script`, `plaintext` - but weighs raw HTML in a paragraph only at its first `<`,
  and takes no vertical tab or form feed after the name. The reader weighed every `<` and took both, so a `<title>`
  inside a PHP-like `<?php if ($a > 1) echo "<title>"; ?>`, `<style` before a form feed, or `<title/x>` in an HTML
  block read as text, where GitHub writes it as it stands and the browser's raw text takes in the rest of the page:
  the table GitHub hides was read and written to, and an archived CLOSED copy above the live table passed as the
  contract. Now the tagfilter is weighed where GitHub weighs it, and such a tag - its name read as either of GitHub's
  renderings reads one - makes every table after it one that cannot be judged: `hygiene` fails it with the remedy,
  and the writers refuse with `TABLE_HIDDEN`, writing nothing. A raw-text element closed in the same span or by a
  later block's `</style/x>`, `<textarea` before a vertical tab and `<title` before one in an HTML block are refused
  too, though GitHub shows the table. The comments and the ADR's words that said the tagfilter writes a filtered name
  out as text before any line end are corrected.
- **Fixed: a page that shows HTML in its text no longer puts its own evidence table in doubt** (the fresh-eyes
  review of #441 and #442, M-H1, a regression of #441; ADR-0207). The keyless converter decodes `&lt;` in a
  page's prose, and the collector wrote the sentence into the Finding cell, and the page's title into the
  sources table, as they stood: a PHP, XML or HTML page whose text reads `<?php if ($a > 1) echo "<!--"; ?>`
  left the browser in a comment, so the reader put that cell's own table in doubt, the gate's hygiene failed,
  and every later collection was refused with `TABLE_HIDDEN` - in CI the paid run was lost, and under
  auto-collect the whole reservation was charged. Now the writers put a backslash before each `<` in a cell
  that no backslash escapes yet, every cell but a URL, which GitHub shows as `<`; an autolink stays a link,
  and a quote of the text still matches its capture. A builder's request written into the contract is
  written the same way. A Finding nobody rewrote still counts as unrewritten, and `evidence-context` offers no
  row its own sentence as a suggestion: both compare the cell with the extractor's sentence with the `<` of
  both escaped. Rows written before keep their `<`; a table one of them put in doubt still fails hygiene until it
  is escaped by hand, as the refusal says.
- **Fixed: a second table GitHub shows with a corpus table's columns is named, and no row is written beside it**
  (independent audit 2026-11-04, F01's residual, and a residual of #441's reader; ADR-0206, a new
  refusal under the owner's lift of the freeze). The reader stopped at the first table GitHub shows with the
  header, so a second one below it - after a heading or a blank line, in a footnote, a list item or a block
  quote, without outer pipes, its columns reordered - was never read and nothing was named: its OPEN unknown
  passed the gate, and the collector numbered its next row from the first table's ids, which could repeat one
  the second holds. Now the first such table after the one read, with exactly its columns and a row, is a
  `table-split` problem naming both header lines, which `hygiene` fails, and every writer refuses beside it
  (`TABLE_HIDDEN`), before a collection spends, with the remedy: move its rows into the first table, or put a
  copy kept for the record in an HTML comment. One a tag or a comment hides that GitHub may show cannot be
  judged; a table of other columns, one with no row and one GitHub hides are left alone. A copy of the contract
  kept in a footnote GitHub shows below the body is refused too. And the stray-row scan no longer takes a `# `
  line in a `<div>` - an HTML block, which GitHub writes out as text - for a heading: it ended the section above
  an OPEN row written below the block, which was dropped with no problem named.
- **Fixed: a package may not carry a `.git`, `node_modules` or `.firecrawl` segment** (a candidate finding of
  #441; ADR-0205, the freeze lifted per the owner's 2026-11-06 instruction and 2026-11-08
  decision D4). The producer always left these three directories out, but the validator had no matching
  rule, so a crafted package carrying `project/.git/config` validated PASS with `buildAuthorized: true` -
  and README-FIRST tells a consumer to unzip and work in `project/`, where a `.git` makes the folder a git
  working tree whose `config` can name a `hooksPath` or `fsmonitor` the next git command run there executes.
  Now one shared list (`FORBIDDEN_SEGMENTS`, compared by `pathKey`) refuses any entry - file, folder entry
  or folder prefix - that carries one of the three segments, as `FILE-UNDECLARED` "must never be packaged",
  and the producer skips it through the same function. A `.gitignore`, `.gitattributes`, `.gitkeep` or
  `.github/` name still travels.
- **Fixed: an `https` proxy written without its slashes is refused too, and the refusal says what to change**
  (review of #441, finding 2 and notes 5a, 5b; ADR-0198, amended). `HTTPS_PROXY=https:user:pw@proxy:8443` has
  no `://`, so the browser route put `http://` in front of it, read user `https` and password `user:pw`, and
  sent the CONNECT with that credential in clear to the TLS port. A value without `://` is now read as the
  keyless route reads it: an `https:` or SOCKS URL is refused, slashes or not, and a bare host:port
  (`proxy:3128`, `user:pw@proxy:3128`) is still plain HTTP. The refusal names the variable it read and the
  order the four are read in, and says that a NO_PROXY host list does not exempt a render (only
  `NO_PROXY=*` does).
- **Fixed: the edit gate honours `failOpen: false` when it cannot judge** (independent audit 2026-11-04,
  FP-006: A-7 and F-4). A hook payload it could not read, and an error inside the verdict, were allowed
  whatever the machine's posture, where the commit gate blocks on a fail-closed machine (ADR-0020). Both are
  still allowed, with a note, on a fail-open machine (the default). On a fail-closed one, both are answered
  as a failing verdict is, by `editGate.mode` (`ask`, `deny` under `hard-block`, allowed under `off`), wherever
  the hook runs: with no payload it cannot tell which file is edited, and `research/raw/` and `GATE_OFF` are
  denied even on a passing gate. The README's `failOpen` row says
  which surface each case is.
- **Fixed: the remote watch ends at its deadline, even with a poll in flight** (independent audit 2026-11-04,
  F06). `waitForRun` checked its deadline only once a poll had answered: a request that never answered - no
  headers, or a body that never finished - held `collect-remote` past `--timeout` for as long as it hung, and a
  completed run it released late was returned as if in time. One signal per watch, aborted at the deadline,
  now goes to each poll's fetch and body reads and cuts off what is still unanswered then: the watch ends with
  TIMEOUT (exit 4), naming the run, the status it last had and `--run-id`. A wait ends at the deadline at the
  latest, and no poll starts after it; a failure being retried at the deadline is still reported as itself
  (ADR-0201). A 403 whose body is cut off there answered in time: its TIMEOUT says so, with the refusal's own
  remedy first - the rate limit's wait when a header names it, else both causes, the wait and then the token's
  "Actions" permission, since a secondary limit is named only in the body that was cut off; a 403 from the
  dispatch or a run read whose body could not be read names both too. An error that ends the watch is
  followed by the way back to the run (`--run-id`), which may be fine, unless its remedy names it already or
  the run's number is in doubt (a 404 before any poll read the run): "wait ... before retrying" sent the
  operator to a command that dispatches another run. A 404 after a poll read the run is about a number that is
  right - the token lost sight of the run, or it was deleted - and names the way back too, where it said to
  check the number. `collect-remote` gives an error that ends the download the same way back, unless the
  artifact itself is the problem (none, several, a name that is not a file name, too large, expired): "retry"
  after a proxy's HTML page or a dropped download, and a folder to fix, did the same. Seven tests, and one now
  expects no poll after the deadline.
- **Fixed: a ZIP whose local header disagrees with its directory, or whose bytes miss their CRC-32, is
  refused** (independent audit 2026-11-04, F05). The artifact reader took each entry's name, method, sizes and
  CRC-32 from the central directory alone: a package whose local header named `README-ALTER.md` where the
  directory lists `README-FIRST.md`, and one whose CRC-32 fields were zeroed, validated PASS and stayed
  `buildAuthorized`, while Python's `zipfile` refuses both and a streaming extractor writes another file. The
  local header must now agree with the directory on the name, the method, the encryption and UTF-8 name bits
  and - unless bit 3 defers them to a data descriptor - the CRC-32 and sizes, judged before anything is
  inflated, and a local header giving its sizes as ZIP64 is refused as ZIP64, as the directory's already
  were (such an entry was read before); each body's CRC-32 is checked when it is read, from a table on a
  Node without `zlib.crc32` (22.0 and 22.1); a `manifest.json` or `manifest.sha256` that does not read is
  FAIL, not BLOCKED. A GitHub wrapper whose package does not read - a CRC-32 now among the reasons - is
  reported with that reason and a remedy to download again (`--run-id`), where the validator could only say
  the wrapper holds no `manifest.json` and to regenerate it. All `ZIP-READ` (ADR-0200). `collect-remote` and
  `artifact create` now print that remedy, and every package problem's, as a `fix:` line, through the renderer
  `artifact validate` uses: collect-remote printed no remedy and its messages unescaped, and create no remedy.
  collect-remote redacts each problem, and the saved file's name, before it is escaped: an escape such as
  `\x09` ends in a word character, and a credential's pattern starts at a word boundary. What `artifact` and
  `collect-remote` print from a package escapes, beyond C0 and DEL, every control, the characters a reader may
  take for a line end (U+0085, U+2028, U+2029) and every character that hides or reorders text - each format
  character, a lone surrogate and each one Unicode lets a renderer draw as nothing, the tag characters,
  variation selectors and Hangul fillers among them - as `\xNN`, `\uNNNN` or `\u{NNNNN}`. A refusal
  `collect-remote` prints is escaped so too, and so is the text the MCP server's `fetch_corpus` gives the
  agent - a package's diagnostics, an error, the saved file's link name: an artifact named with U+2028 wrote a
  line of its own in either, and a manifest key holding a line feed wrote the server's own PASS sentence on a
  line of its own. The saved file's folder prints as the operator gave it: escaped with the name, one spelled
  with a joiner (Persian's U+200C) named a folder that does not exist. Eighteen tests, and an older one now
  expects the reason.
- **Fixed: a quote of repeated fragments is judged in bounded time** (independent audit 2026-11-04, F04).
  `anchorFound` searched where a quote's fragments lie by recursion over every chain of their occurrences, so a
  quote repeating one phrase over a page that repeats it, ending in a fragment the page lacks, took time
  exponential in the fragment count: twenty copies of `alpha beta gamma` over 680 characters did not finish in
  3 s, and the citations check - which preflight and the commit gate run - waited on it. The leftmost
  placement is now tried first, one search per fragment, and decides a quote it places within the bound and
  one with a fragment that does not occur after it; otherwise the placements are carried as a set, fragment
  by fragment, over only the occurrences a placement can reach, each fragment's listed once per distinct text
  when the set first needs them (ADR-0202). Every placement the search
  accepted is still accepted, a later occurrence of any fragment still counts (ADR-0162), and the
  300-character bound is unchanged. A crafted quote whose leftmost placement goes past the bound still costs
  up to one read of every occurrence per fragment. Three tests.
- **Fixed: a lost evidence table is named, and no check passes over it** (independent audit 2026-11-04, FP-011,
  alias B-2). `readCorpus` read a missing `research/EVIDENCE.md`, a directory in its place, or a file holding no
  evidence table as an empty table, with no problem recorded: `corpus-shape` said "the corpus parses cleanly",
  `citations` said "0 evidence rows, each with a cached page", the only failures were the citations that now
  dangled, and a corpus whose unknowns were all KNOWN-UNKNOWN passed. `citations` now returns one
  `evidence-missing` or `evidence-unparsed` fail and nothing else, and `corpus-shape` names the same beside
  `raw-missing`, in every gated project; the dangling citations are still named (ADR-0199). Four tests.
- **Fixed: the browser route refuses a proxy it cannot speak to, instead of sending it the credential in
  clear** (independent audit 2026-11-04, F02). The guard proxy writes its requests and CONNECT lines to the
  upstream in plain HTTP, and `parseUpstream` read an `https://` proxy URL as such a proxy on port 443: behind
  `HTTPS_PROXY=https://user:pass@proxy:8443` the CONNECT line and its `Proxy-Authorization` header went in clear
  to a port that expects TLS. Any scheme but `http:` is now refused before the guard listens, so the render
  answers `GUARD` before a browser is launched and nothing reaches the proxy; the refusal never falls back to a
  direct connection, its message never contains the credential, and under `NO_PROXY=*` the upstream is not read
  (ADR-0198). A scheme-less `host:port` is still plain HTTP. Two tests.
- **Fixed: a ZIP entry name another platform reads as a different name is refused** (independent audit
  2026-11-04, F03). The artifact reader judged a name by its spelling while an extractor writes it by its
  meaning: `project/research//BRIEF.md` validated PASS beside the reviewed brief and extracted onto it,
  `research/gate_off` and `research//GATE_OFF` carried the gate override past the never-packaged check, and a
  trailing dot, an NTFS stream, a device name or a case-folded file-folder pair each meant another file on
  Windows. `checkEntryName` now also refuses an empty segment, a character Windows does not allow, a segment
  ending in a dot or a space, a device name and an 8.3 short-name shape; duplicates, collisions and the
  never-packaged paths are compared by one key that folds case and Unicode form, and the never-packaged paths
  are matched as folders too. The producer refuses the same names before it writes (ADR-0197). Thirteen tests.
- **Fixed: a table in an HTML comment or a code block is no longer read as the contract** (independent audit
  2026-11-04, F01; review of #441, 2026-11-06). The header search took the first table with the header wherever
  it stood, so an archived CLOSED copy of the unknowns table, commented out or kept as a fenced example above the
  live one, was read in its place: a visible OPEN unknown passed preflight and the portable state derived
  `buildAuthorized: true`. The header search, the stray-row scan and the heading above a table now share one
  reading of what GitHub shows as code or hides, `hiddenLines`, which follows cmark-gfm's block parser, the one
  GitHub renders with, line by line: fences, indented code, HTML blocks and comments - a comment reopened by a
  `<!--` after its `-->` - inside list items, block quotes and footnote definitions (ADR-0203). Read at first
  from trimmed lines, an indented example of a fence or a comment hid every
  table below it, and an archived copy after a list marker or in a reopened comment was still read. `appendRow`
  writes into the table the reader reads, and refuses (`TABLE_HIDDEN`), writing nothing, where its row would be
  hidden: below a fence or a comment never closed it started a new table inside the block, read by nothing, and
  numbered its row E-01 again on every run (ADR-0204). A collection, phase 0 and a dry run ask the same before
  anything is spent, and `collectOne` again before each fetch; `decompose.mjs` now answers the kit's named
  refusals with their message and exit 2, where it printed a stack under exit 1. The re-review of the fix found five
  more departures from GitHub's reading, each since checked on GitHub's renderer: with a byte-order mark before it,
  a fence or a comment opened on the first line was not seen; an empty list item stayed open across a blank line,
  and a heading's `===` or `--` was read as paragraph text, so a copy indented four below either was read; a list
  item's lazy continuation line ended the item, so a table indented in it, which GitHub shows, was read as code;
  and a line of 40,000 list markers took 18-23 s to read. Auto-collect now refuses a request into a project whose
  evidence or sources table is hidden before it reserves anything: it had charged the pages and paused the queue.
  The re-review of that fix (2026-11-07) found its own shortcuts reading six more shapes otherwise than GitHub, and
  the reading was ported to cmark-gfm's rules: an item it ended early let a comment or a fence below it be read as
  text, so an archived CLOSED copy there passed preflight again and `appendRow` wrote into it; a header and
  delimiter row written as lazy lines below an item, which GitHub makes no table of, were read as a table, and
  rows at column 0 below a table in an item as its rows; a footnote definition held nothing, and one nothing
  refers to, which GitHub leaves out, was read; a carriage return alone, a line end on GitHub, hid a fence's
  opener; two scans took time in the square of their input; and a comment cut off by its item, which leaves the
  rest of the page hidden, was taken as closed. A header GitHub makes no table of, and a row it shows apart from
  its table, are now named with why, the writer refuses in the same words, and a row is written at the
  indentation of the row it follows. The re-review of the port (2026-11-07) found the writer numbering past
  where the reader stops: in a table it found but stopped in above rows GitHub still shows, a new row went in
  above the stop with the next id there, a second U-2 beside one no check read. A write into a table the reader
  does not read whole is now refused - evidence, sources, and the contract a request is applied to - and a dry run
  of `decompose` leaves such a map, which it wrote over; `escapeCell` writes a carriage return alone, a line end
  on GitHub that split the sources table under a fetched title holding one, as a space. A table in a footnote
  definition, which GitHub shows below the body, is read only when the body holds none, and one in a definition
  GitHub drops for repeating a label not at all; a comment reopened after its `-->` is closed only by a `-->`
  GitHub writes as it stands; each line of nested footnote definitions is marked once, where they took 3.9 s
  on 200,000 lines; and a lazy header and lazy lines below a footnote definition are named in their own words.
  The re-review of that fix (2026-11-07) found comments read in the file's order, though GitHub shows the
  footnotes below the body: below a comment the body never closed, an archived CLOSED contract in a footnote
  passed preflight where GitHub shows no table or the live OPEN one, and a comment reopened in a footnote hid
  the body's table. A comment the body leaves open now hides the footnotes too, and one a footnote leaves open
  only what GitHub shows after it; a `[^label]` in a code span, a link or raw HTML no longer keeps a definition
  GitHub drops; nested definitions are each read in their own place; and a file ending inside a `<pre>` or a
  `<script>` never closed takes no table at its end. A table GitHub shows that no check reads - with no outer
  pipes, in a block quote, or ended by carriage returns alone - got a second table beside it, numbered from U-1
  or E-01 again; the writers now refuse beside it, naming the shape to fix. The re-review of that fix (2026-11-07)
  found such a table named only where no table was read: with an archived copy of its header further down, the
  copy was read as the contract, and preflight passed while the table GitHub shows first held an OPEN unknown. It
  is now a `table-split` problem wherever it stands before the table the checks read, and the writers refuse; one
  ended by carriage returns alone is named as a table no check can place, not as one GitHub shows. A `[^label]` is
  read by cmark-gfm's inline parse, with the link references the file defines: three rules had dropped references
  GitHub reads, so a definition it shows was left out and a later one's archived copy read in its place; one in a
  cell past the header's count, or followed by a `[ref]` the file defines, was counted; a bare URL or a `www.` link
  takes in a `[^label]` written straight after it; and a label is case-folded with its escapes and entities read,
  while one holding an entity name the kit does not know leaves its footnotes unjudged. The body and each footnote
  definition read their own comments and tags, so a definition's reopened comment is no longer dropped while the
  body's is open, and a comment or a tag left open in an HTML block of any type hides what follows. GitHub's page
  is one HTML stream, and what it writes between two HTML blocks can end a tag or a comment the kit keeps open: a
  table it may then show first, and every table read after an HTML block the browser may read from text, cannot
  be judged and are named so, where preflight passed on a CLOSED copy below the OPEN table GitHub shows, and the
  writers refuse beside them. The re-review of that fix (2026-11-08) found inline HTML opening what the kit never
  saw: GitHub writes a paragraph's, a heading's or a cell's raw HTML as it stands, and the browser ends a
  processing instruction or a CDATA section at a `>` inside it, and a comment at `--!>`, so a `<!--` or a quoted
  value after one hid the table below, and a `<select>` left open drops the tables after it: an archived CLOSED
  copy below either passed preflight again, and a request went into it. The tables after them, and the end of a
  file they leave in doubt, now cannot be judged, and the writers refuse there. The re-review of that fix found
  raw HTML over a line end read without it, where the browser takes a line end for white space: a quoted value
  or a comment opened on the next line still hid the table below, and a CLOSED copy was read; and the texts in
  doubt marked the lines in time quadratic in the file. Both are fixed, but for a filtered tag's name further
  into the raw HTML, which read as text until the tagfilter fix above. Three rules of the inline parse
  differed from cmark-gfm's: a link deactivated the brackets around it for good, where a later bracket opens them
  again; a label was case-folded by Node's Unicode, newer than GitHub's fold tables; and an inline link whose
  destination leaves a `(` open was taken for none. `upsertRow` of a new key reads the file once. Sixty-eight tests.
- **Fixed: the commit gate blocks when it cannot make the folder it reads the index into** (independent audit
  2026-11-04, A-1). A `TEMP` that does not exist made `mkdtempSync` throw out of `materializeIndex`; the hook
  reported an internal error and, fail-open by default, allowed the commit, while a git failure in the same
  function blocked it. It is now an unreadable index (`scratch-failed`) and blocks, with a fix that names the temp
  folder. One test.
- **Fixed: the gate reads the address a fetch asked for when that URL holds whitespace** (PR #440 review round 5,
  BR5-1 and its fix review, ADR-0193 decision 8). Every transport writes an argument holding whitespace
  JSON-quoted, and `requestedUrl` split the command on whitespace before it removed quotes, then tested the scheme
  on the raw text, so it read such a URL - and one led by a space, a tab or a control character - as none or as a
  corrupt one, and the gate took the fetch as asking for where it landed: BR4-1's gone read and BR3-1's onward
  read passed a citation that base failed, and decision 8's through-join stayed silent. It now reads a quoted
  argument whole and unescaped, and takes as an http(s) URL what the plan check takes as one, returned as the plan
  wrote it; a quote no transport writes is read as no URL. The capture index's redirect alias reads the same
  function, so a plan URL holding whitespace that redirected is a cache hit instead of a fetch on every run. No
  committed command holds a quote or reads differently. Eight tests.
- **Fixed: a superseded citation no longer passes on a refresh whose old address was found gone since** (PR #440
  review round 4, BR4-1, ADR-0193 decision 8). A row first captured through a redirect, refreshed once through its
  old address (a pass), after which that address answered 404 or 410, kept passing `quote-survived-refresh` on the
  refresh's capture: the failure is filed under the address it asked for, which the row's URL never sees. The
  ordinary path now also reads gone at the address the replacing row's own fetch asked for, after that fetch, as a
  move does at the address it asked for (R2-3): the citation reopens `cites-superseded-row`, naming that address as
  found gone. A 404 at an old address the replacing row did not come through still passes. Not covered yet (a
  follow-up, as at base): a move whose landed page was later fetched through another address that then answered
  404. Three tests.

- **Fixed: a superseded citation no longer passes on a refresh whose page has moved since** (PR #440 review
  round 3, BR3-1, ADR-0193 decision 8). A row first captured through a redirect, refreshed once through its old
  address (a pass), and then re-pointed to another page kept passing `quote-survived-refresh` on the refresh's
  capture, while a citation of that refresh was judged by the move. The ordinary path now asks whether the
  replacing row has moved since, as a move of a move does: if it has, the citation reopens `cites-superseded-row`,
  naming the move, and that capture is not rechecked. A gone page is named first. A refresh that was itself
  superseded by a direct fetch of the row's URL still passes. Three tests.

- **Tests: every guard on the gone path, and each listed comparison and print branch of the movement
  diff, now goes red alone** (PR #440 review rounds 1, 3 and 4). The gone-page test for a 404 recorded
  before the row's own scrape stayed green with its "after" guard removed, because its copied scrape still
  asked for the row's URL; it now asks for the URL it is filed under, and a new test pins the "is a fail"
  guard. Three tests cover `movement.mjs`'s diff: the verdict, the refresh pairs and, in one table-driven
  test, each other comparison and print branch that the inventories of review rounds 1, 3 and 4 (r1 fix
  review; r3 review and its fix review; GA4-1) listed; a branch no inventory listed is not claimed. Round 3
  (GA3-1) found ten mutants (eleven comparisons) that still stayed green when switched off: the quoted-row
  and anchor counts; an anchor's `tooShort`, quote and capture; an anchor, a corpus, a refresh or a
  refresh's anchor removed; an anchor or a refresh added. Its fix review found more: a refresh anchor's
  `tooShort` going back, a citer or replacing row swapped, the anchor and refresh identity keys, a value an
  added or removed entry prints, and the order lines print in. The table now has a row for each, `tooShort`
  in both directions on both tables; it also covers a finding's repeat count going up, an excluded finding,
  a value printed as `none` and a clipped quote. Round 4 (GA4-1) found four more that stayed green, each
  changing only how a line prints: dropping the `(2 -> n)` suffix from a repeat count going down (2 -> 0,
  2 -> 1), and printing `null` for `none` on the refresh table for an anchor added with no new capture and
  for the baseline side of a moved anchor; four rows pin them. AGENTS.md now states ADR-0192's real scope
  (the space before `. , ; : ! ? % ) ] }` and after `( [ {`), and ADR-0194 no longer says the collector's
  tests were untouched.

- **Fixed: the refresh baseline's movement script records every field of a finding but its prose and line**
  (PR #440 review round 2, BR-1). `movement.mjs` recorded and compared a fixed list of fields - check, rule,
  severity, row, file, superseded/by - so a field a check added later was dropped: a `cites-gone-page` that moved
  from E-01 to E-02 under the same unknown, a 404 that became a 410, a moved citation's asked or landed address,
  the capture a `quote-survived-refresh` rests on, the transport of a `transport-not-metered` warning and the kind
  of a `body-unmodified` failure could all change with "no movement". It now records every field except the two
  it names as not identifying (`detail`, `line`), so a later field is recorded without an edit, and prints each in
  the movement line. Re-measured at ab2e605, `verdicts.json` gains `transport` on 57 warnings in 12 corpora and
  nothing else moves; the other three files are byte-identical. Two tests.

- **Fixed: tracked docs no longer cite the uncommitted run folder** (PR #440 review round 2, BT2-3). ADR-0193,
  ADR-0194, the decisions index, the first quoted refresh's `REFRESH-RECORD.md` and the recheck study's `MAP.md`
  cited the 2026-10-25 quote-level-refresh run folder, which is never committed and so in no clone; they now cite
  PR #440 and say in words what the requirement and Mandate IDs meant. No decision changed. The recheck study's
  `PROTOCOL.md` keeps its provenance line, because its amendment rule does not cover it; that line is recorded for
  later.

- **Fixed: a refresh that landed on another URL no longer leaves its citation green** (ADR-0193
  decision 8). When a later scrape asked for a cited row's URL and landed elsewhere,
  `evidence-supersession` rechecks the quote against the current row of the landed URL; for a row
  first captured through a redirect it also reads the address that row's own fetch asked for, but
  only when the row's URL has not been fetched since. It passes only on full survival, and says so.
  Otherwise it reopens `cites-superseded-row` with "asked for X ... and landed on Y, a different
  page"; a reopen also follows when the landed page, or the address the move came through, was
  found gone (404/410) since, or when the landed page has itself moved on. A 404 followed by such a
  move is judged as the move, not as `cites-gone-page` (ADR-0194). The collector's 30-day "gone"
  memory is unchanged, so it can still skip that URL. Silent: a trailing slash, a redirect that
  lands on the row's URL again, a failed fetch anywhere else (a 404 or 410 at the address an
  ordinary refresh's replacing row asked for withholds the pass: the BR4-1 bullet above). Two new
  `KNOWN GAP` tests: a quote inside a struck-through span, and a change inside an ellipsis gap.

- **Added: `evidence-supersession/quote-survived-refresh`** (ADR-0193). A citation of a superseded
  row passes when every usable quote of the old row is found in that row's own capture and in the
  replacing row's own capture. That capture must be readable, must not be an error page, and must
  not be followed by a refresh that found the page gone, whatever the old row's Finding says. Every
  other state still fails `cites-superseded-row`, which now says why and gives a drift attribution
  for a lost quote. The pass and every such failure end "Refresh confirmation detects whether the
  quoted words are still in the new capture, never whether the claim is still true." The pass, with
  its advice to re-read the new row, shows with `--show-pass` and in `--json`. No citation is moved.
  The attribution is unmeasured: no real refresh has yet lost a quote (ADR-0193).

- **Fixed: the quote-level recheck reopens a replacement whose HTTP status is not a number**
  (`404 Not Found`, `HTTP 404`). Before, it counted as no status and could pass (ADR-0193).

- **The quote matcher ignores the spacing beside punctuation** (ADR-0192, plan 5.3 B2; lifts the
  hold and the freeze for this one item by the owner's ruling of 2026-10-25). A `[quote: ...]`
  copied from a Firecrawl capture now matches a keyless capture of the same page, and the reverse,
  where the two differ only by the space the keyless converter writes beside a stripped inline tag.
  `normalizeForMatch` removes whitespace before `. , ; : ! ? % ) ] }` and after `( [ {`, never after
  a closing mark: `1.5`/`1. 5`, `15`/`1,5`, `1000`/`1,000` stay distinct. Lenient for matching; a
  few short fragments can newly warn quote-too-short, and at the floor's edge one can stop being
  compared (ADR-0191's floor reads the same text). No verdict of the 41 baseline corpora moves.

- **Added: `measure.mjs` reports quote coverage.** It counts how many CLOSED unknowns cite at least
  one row with a usable quote found in its capture (`quoteCoverage` in `--json`). A report line; it
  never gates. Across the 41 baseline corpora, which are private, it was 108 / 183 on 2026-10-25 (ADR-0195).

- **Fixed: a quoted `>` in an attribute no longer ends a tag in keyless captures** (plan B3). A `>`
  inside a quoted attribute value (`title="Tier 3 > unlimited API requests"`) no longer ends a tag.
  That holds in the tag stripper and in every pass that reads a tag by name: list items, headings,
  cells, bold, italic, code, links, the content block and the title. A link whose quoted `>` comes
  before its href is still a link. A quote opens only after `=`, and only inside a tag that starts
  the way HTML starts one, so `a <= "x > y"` keeps its sentence. A quote that never closes falls
  back to the old rule, and the converter stays linear.
  A comment is no tag: `<!--` ends at its `-->` and nothing in it opens a quoted value; any other `<!` (a
  DOCTYPE, CDATA) and any `<?` end at their first `>`; and a tag written inside a comment, or inside a
  `<textarea>`, `<title>`, `<xmp>`, `<noembed>`, `<noframes>`, `<script>`, `<style>`, `<noscript>` or
  `<iframe>` - where, as in HTML, nothing opens another element before that one's own closing tag, and
  none opens inside a comment, a `<!` or a `<?`, though one, or a `<!--`, written inside a quoted
  attribute value still does - reads no quoted value either, so an unclosed `="` or `='` in any of them
  no longer swallows a page's content, hides it from the completeness grade, or takes a search result
  with it (a `<!--` with no `-->` ends at its first `>`, as before B3).
  Existing captures are not rewritten. Known
  limit, as before B3: a closing tag written inside a quoted value (`<span title="</td> ...">`)
  still ends the element a pass reads.

- **Added: `evidence-supersession/cites-gone-page`** (ADR-0194). A cited row fails when a refresh
  after its scrape found the page gone (HTTP 404 or 410). This holds under every policy; a Finding
  that names the status is exempt; the failure names that Finding and the words that clear it. A
  Finding that names the status as content is never flagged (8 cited rows here), recorded as a blind
  spot. The failure classifier now lives in `lib/fetch-failure.mjs`, shared by the collector and the
  gate.

- **Changed: lead-orchestrator's kit note carries the research rules to builders and reviewers**
  (ADR-0196). Its section 5 makes every builder brief in a Fetchproof project carry the unit's
  E-## rows and the `cite-in-code` and `contract-tests` rules. It adds a research reviewer, which
  checks quote support, scope, clipped qualifiers, numbers and source ownership, with no gate
  token and no approval condition. It also gives the Phase 4b spec reviewer a research-conformance
  duty. The router names `build-from-brief` with `day-one-tasks`, `cite-in-code` and
  `contract-tests` as the default build path, and marks lead-orchestrator optional, for parallel
  units.

- **Fixed: the short-quote floor reads the text the matcher reads** (ADR-0191).
  `citations/quote-too-short` now counts words, weight and length on the compared text. Before,
  `[quote: [Free plan](https://…#free-plan-details)]`, `**Free** plan` padded with zero-width
  spaces, and a formatting-only fragment beside `free plan` all cleared the floor while anchoring
  two words; they now warn. A quote that is short only on its compared text warns and is still
  compared, so an invented one still fails `quote-not-found`: no failure is removed (corrected the
  same day, review of ADR-0191). The warning says the count is taken on the compared text. A few
  contrived quotes that NFKC lengthens (`㍿㍿㍿`) are no longer warned, but compared instead. The
  unused `quoteChars` export is removed.

- **Added: decision research on punctuation spacing**
  (`docs/decisions/2026-10-25-punctuation-spacing/`, for ADR-0192). It measures, on the same pages,
  what the keyless converter and Firecrawl write around punctuation beside inline tags. Keyless
  spaces nine closing marks (`. , ; : ! ? ) ] }`) and `( [ {`; `%` is in the rule because Firecrawl
  drops the no-break space a page writes before it (E-02 against E-09). Firecrawl spaces only after
  `(` or `[` before a link or emphasis, and drops whitespace held in a span. The brief lists what
  the proposed rule does not cover and where it merges text.

- **Added: the pre-registered study of the quote-level recheck**
  (`docs/decisions/2026-10-25-refresh-recheck-study/`, plan §12). It fixes the question, the arms,
  the six tasks over five page-change kinds, the three headline numbers and the decision rules
  before any trial runs. The hidden suites are listed as "to write before trial 1".

- **Added: a refresh baseline and a movement script** (`docs/measurements/2026-10-refresh-baseline/`,
  plan §4.2-4.3). It records what the gate says about every corpus at `ab2e605`: 41 corpora, 417
  rows, 517 quote anchors and 27 refreshes. `movement.mjs` prints every anchor, finding or verdict
  that a later matcher or gate change moves. Importing `movement.mjs` (for `measureAll` or `movement`)
  no longer throws when the process's argv[1] names no file, as with `node -e "..." an-argument`
  (found 2026-10-26 by the Stage 6 break-test).

- **Breaking: the kit is renamed Fetchproof** (ADR-0186). The folder `research-kit/` is now
  `fetchproof/`, so every command is `node fetchproof/bin/<script>`; the deployed kit lives in
  `~/.agents/fetchproof`, its machine configuration in `~/.agents/fetchproof.config.json`, and every
  `RESEARCH_KIT_*` environment variable is `FETCHPROOF_*`. Packages declare the format
  `fetchproof-artifact`, the accounting packet is `fetchproof-accounting`, the MCP server is named
  `fetchproof`, and the collector's artifacts are `fetchproof-corpus-v1-*`. The old names are not
  read as fallbacks. To migrate a machine, in this order:
  1. Remove the old gates with the old kit, before installing the new one:
     `node "$HOME/.agents/research-kit/bin/install-hooks.mjs" --uninstall`. The new installer knows
     its own earlier gate by the header `fetchproof commit gate`; the old hook's header says
     `research-kit`, so installing over it records the old gate as a foreign hook folder and runs
     it after the new one on every commit.
  2. Rename the three files the old kit kept beside it: `~/.agents/research-kit.config.json` to
     `~/.agents/fetchproof.config.json`, `~/.agents/research-kit.install.json` to
     `~/.agents/fetchproof.install.json` (it records the project bound last with `--into`; without it
     the new install does not update that one), and
     `~/.agents/research-kit.autocollect.json` to `~/.agents/fetchproof.autocollect.json` (the
     auto-collect settings and daily meter); each file is there only if the old kit wrote it. Rename
     any `RESEARCH_KIT_*` variable you set to `FETCHPROOF_*`.
  3. Clone `https://github.com/StepenkoAnatoli/Fetchproof` and run `node fetchproof/bin/install.mjs`,
     then `node fetchproof/bin/install-hooks.mjs` (with `--git-only` or `--edit-only` if you had only
     that gate), then `node fetchproof/bin/doctor.mjs` until it says `READY`. Delete
     `~/.agents/research-kit`, and `~/.agents/research-kit.config.json.last-good` if it is there: it is
     the old kit's copy of its configuration, and the new kit keeps its own.
     If the install says it `left <project>/.claude/skills/research-first as it is`, that copy was
     changed since the old kit wrote it, and it keeps commands that name the deleted folder: rename
     or remove it, then run `node fetchproof/bin/install.mjs --into <that project>`. Run that for each
     other project you had bound too: the old record names only the last.
  4. In an MCP client's configuration, point the server at `~/.agents/fetchproof/bin/mcp-server.mjs`,
     and rename any `RESEARCH_KIT_*` key in its `env` block to `FETCHPROOF_*`: the server reads its
     token from `FETCHPROOF_GITHUB_TOKEN` or `GITHUB_TOKEN`, not `RESEARCH_KIT_GITHUB_TOKEN`.
  5. In each project an older kit scaffolded, change the kit's folder in the path the scaffold
     wrote, `.agents/research-kit`, to `.agents/fetchproof`. On Windows the path is spelled
     `.agents\research-kit`, and `.agents\\research-kit` inside `research/kit.json`; a project made
     with `--kit` holds the spelling it was given. The path is in `research/kit.json` (`kitPath`),
     `AGENTS.md`, `START_HERE.md`, `research/DISCOVERY.md`, `research/MAP.md`,
     `research/TIMELINE.md`, and the fourth line of a `research/BRIEF.md` not drafted yet (the
     scaffold); none of those lines is an input of a brief's stamp. In
     `research/BRIEF.md`, replace `research-kit:brief` with `fetchproof:brief`; the hashes in a
     draft stamp cover the text above it, so the stamp stays valid. A drafted brief's next steps
     keep the old command until the brief is drafted again; editing them by hand marks the brief
     edited. Leave `research/raw/` as it is.
  6. In a repository that runs `collect.yml`, such as your fork, first bring its workflows to this
     version (GitHub's "Sync fork", or merge this repository's `main` and push), then, in the same
     sitting, rename the GitHub environment variable `RESEARCH_KIT_COLLECTION_ENV` to
     `FETCHPROOF_COLLECTION_ENV` (and `RESEARCH_KIT_LIVE_ENV` to `FETCHPROOF_LIVE_ENV` for
     `live-collection.yml`). The old `collect.yml` reads the old variable and uploads
     `research-kit-corpus-v1-*`, which the new kit does not fetch: `collect-remote` and
     `fetch_corpus` answer `NO_ARTIFACT` for a run that has already collected.
  A `research-kit-commit-*` folder in the system temp folder is a checkout copy the old gate left
  when a commit was interrupted; the new gate sweeps only its own `fetchproof-commit-*` folders, so
  delete old ones by hand. The kit's other temporary folders now start with `fp-` (`fp-render-*`
  for a render); an `rk-render-*` or `rk-netlog-*` folder there was left by an older kit and can
  be deleted by hand.
  A package written by an older kit declares `research-kit-artifact` and is refused; package the
  corpus again with the new kit. A package's ID starts with `FP-` (was `RK-`). The schemas' identifiers are `fetchproof/<name>-v1`, and an FI
  sidecar conformance packet must name `fetchproof/fi-signoff-sidecar-v1` and
  `fetchproof/fi-evidence-manifest-v1`.
- The 44 planning documents of the archive received on 2026-09-17 that spelled the kit's former
  name are renamed too (ADR-0189, superseding ADR-0028 and ADR-0186 in part), and nothing else in
  them changed. `BUNDLE_INDEX.md`'s 44 rows for them now hold the digests of the renamed files;
  the received digests are in its history (`git show 7470287:BUNDLE_INDEX.md`). `bundle.mjs` and
  `doctor` report what they did before: 66 of 80 unchanged, 14 changed as expected. One path is
  kept as written, `e7f4d76:research-kit/lib/finding.mjs`, because it names a commit's tree.
- The shipped lead-orchestrator skill is version 2.0 (ADR-0190), the owner's later text of the
  skill the kit vendored as 1.x. It keeps an on-disk run ledger (`RUN.md`, described in
  `references/run-ledger.md`), so a run that stops is resumed from its last checkpoint instead of
  being done again, and it adds careful execution, a pre-mortem per unit, pipelined review and a
  failure-recovery table. It also ships `references/project-facts-template.md` and
  `references/report-templates.md`, which 1.x named without shipping. The shipped auto-build
  already ran lead-orchestrator's Phase R and kept its stage table in `RUN.md`, neither of which
  1.x had; its ledger pointer now names `references/run-ledger.md`. The kit's own
  `references/fetchproof.md` still governs the kit protocol, and in a Fetchproof project the
  project's conventions come before the templates. break-test now says that shell commands
  issued in parallel share one working directory, so every path is written absolute. Run
  `node fetchproof/bin/install.mjs` to update the deployed copies; a skill folder whose
  `SKILL.md` you changed is left as it is and listed as a conflict.
- `handoff OK` now says how old the snapshot is: the line ends with `captures fetched
  2026-09-13..2026-10-02 (oldest 37 days)`, the first and last days on which the captures the
  evidence rows name were fetched, and the age of the oldest. A row a later capture of the same
  page superseded is history and is left out, so a re-checked page shows as younger. Each row is
  dated as `stale-evidence` dates it: by the capture its Raw cell names, which the ledger's hash
  covers, and by its Retrieved cell only when the Raw cell names no capture. `--json` carries it as `fetched`. The age is never a
  finding and the exit code does not change: the handoff checks that the corpus arrived
  intact, and whether the pages are still current is the collector's to re-check. Discussion
  #413; ADR-0187 lifts the feature freeze for this one item.
- The README now says what `handoff OK` does not prove. It means the corpus arrived intact
  and consistent, not that the pages still say the same thing: a builder cannot fetch, the
  fetch dates are in `research/EVIDENCE.md`'s `Retrieved` column, and a builder who suspects
  a fact has changed reports it for the collector to re-check. The five-minute example points
  there. The `freshness-recheck` skill says that `--refresh-days 0` does not re-collect a
  capture made today, and that a same-day re-check is `--force`, which re-fetches every page
  the plan names and runs every search again, those for closed unknowns included (`--only`
  narrows only the searches). Prompted by discussion #413.
- A page the browser rendered whole is kept when Chromium is slow to die after the guard kills it
  at its deadline. On the operator's Windows PC Chromium printed the whole page, did not exit, and
  took 15 s to more than 35 s to go after the kill. The guard child waited for that exit, past the
  10 s the transport allows it to kill the browser and report (ADR-0119), so the transport gave
  the child up and the page with it: "the guard child did not finish within 70 s". The child now
  waits 3 s for a killed browser's exit, then reports the page it has read (ADR-0188). The LIVE
  `/stalled` test failed this way in 5 of 6 runs on that PC, with or without other load. The
  render's folder, which a browser not yet gone still holds, is tried again: the transport tries
  a folder it could not remove once more, without waiting, before each later render and as the
  process exits, and only folders it made itself; one still held at exit is left. The guard's
  own close no longer waits on a CONNECT the browser kept open, and the browser's launch
  allowance now runs from the guard child's own start: under load, the child's boot was counted
  by the transport and not by the child.
- Moving the top level's project below it - `git mv research packages/x/research`, turning a
  one-project repository into the nested layout - commits again. The gate counted the top level as
  always staying, so it called the move a deletion: "research/raw/.fetches.jsonl is in HEAD and is
  being deleted ... restore it", a fix that undoes the move. When one other folder's staged ledger
  holds every entry of HEAD's ledger, every capture HEAD holds sits beside it unchanged, and no
  part of the top level's `research/` stays tracked, the top level is not judged for it, and the
  project is judged where it went. A ledger copied with a capture dropped or edited, or a
  `research/` left partly tracked at the top, still blocks. A move that leaves the old `research/`
  on disk holding only untracked files - the gate's own log after a copy and `git rm -r research` -
  blocks, naming them, with `git clean -f -d -x -- research` as the fix; with it gone, the project
  is judged where it went (check (c) of the 2026-10-19 review, F2, and check (e), E1 and E2;
  ADR-0184 amended).
- `researcher-release constructor --root x` prints the usage and exits 2, as any unknown
  subcommand does, and so do `toString`, `__proto__`, `hasOwnProperty` and the other
  `Object.prototype` names. The per-subcommand flag lists that refuse an unknown flag were
  looked up by plain index, so such a word found an `Object.prototype` member and crashed with
  a stack and exit 1, the code for FAIL; they are now read by own member only (review of the
  2026-10-19 sweep's fixes, F4).
- A file hidden with `git update-index --skip-worktree` and present on disk is in the commit's
  scratch again, as the commit holds it. The sparse-checkout fix below marked every entry
  `ls-files -t` tags `S` as skipped in the scratch, but the bit has a second writer: the user,
  keeping local edits out of `git status` in a full clone. Such a file was left out of the tree
  the suite ran on, so a test that read it failed and the commit blocked on a file it holds.
  Only the entries absent from the working tree, a sparse checkout's, stay skipped (check (c)
  of the 2026-10-19 review fixes, ADR-0183 amended).
- A spaced quote in Chinese or Japanese - `[quote: 每月 20 美元]`, `月額 1,980 円`,
  `API 料金 limits` - is checked against its capture again. The weight that let an elided quote
  of full sentences be checked replaced the count on spaces, and such a fragment weighs one
  word and a few characters, so it warned `quote-too-short` and was never compared: a quote
  with an altered figure passed with that warning instead of failing `quote-not-found`. A
  fragment is now short only when it is short by both counts, so every quote checked before
  the weight is checked still (second review of the 2026-10-19 sweep, ADR-0162 amended).
- Two `collect-remote` tests no longer fail for a contributor whose temp folder holds the word
  "token" (`C:\...\gittoken\...`). They proved that a refusal came before the token check by
  the first line's lack of "token", and the `--out` refusal names the folder; they now assert
  that the first line is the refusal itself. README's long-path row names `git clone` and
  `checkout` too, where a deep folder first meets `MAX_PATH`, and the one-clone
  `git clone -c core.longpaths=true` (break-test pass 9, Windows).
- A browser render no longer leaves its profile or its net log in the temp folder. Chromium
  ran without `--user-data-dir`, so each render left a `HeadlessChrome*` profile there - killed
  or not, on the operator's PC - and a guard child the transport killed at its allowance never
  removed its `fp-netlog-*` folder: 1841 profiles (656 MB) and 72 net-log folders had built up
  in `%TEMP%` there. Each render now has one `fp-render-` folder, made by the transport,
  holding the profile (`--user-data-dir`) and the net log; the guard child removes it, and the
  transport removes it again once the child is gone, however it ended. A removal Windows holds
  is retried for about 1.6 s, and a folder that will not go is left without changing the
  render's result (ADR-0185, break-test of the 2026-10-19 review, B1); one whose browser the
  kill did not end in time is tried again later, and can be left at exit (ADR-0188, above).
  Folders already in the
  temp folder stay; remove them while no headless Chrome is running, e.g.
  `rm -rf "$LOCALAPPDATA"/Temp/HeadlessChrome* "$LOCALAPPDATA"/Temp/rk-netlog-*` on Windows (the
  kit that made those folders named them `rk-netlog-*`; see the rename entry above).
- A commit that removes a project's `research/` is judged by #312's rule again. `rm -rf research
  && git add -A` at the top level left no gate marker, so the gate answered not-gated and the
  commit took the corpus and turned the gate off with no record; `git rm -r research`, with the
  gate's own ignored `.diagnostics.jsonl` left on disk, was told "no part of research/ is
  tracked" and a `git add research/` that exits 128; and below the top level, removing
  `packages/a/research` while `packages/a`'s code stayed was allowed. Each now blocks naming the
  ledger HEAD holds, with `git checkout HEAD --` as the fix and `research/GATE_OFF` as the recorded
  override. A project below the top deleted or moved whole is not judged where it was, as before
  (ADR-0184; review of the 2026-10-19 sweep).
- The commit's scratch repository, where the suite rule runs the suite, builds in a sparse
  checkout of a partial clone and in a repository with Git LFS. The build dropped the sparse
  checkout's skip-worktree bits and asked for every blob outside the cone, which a blobless
  clone never fetched, so every kit commit there blocked; it now keeps the bits and skips those
  files, as the working tree does. Its checkout ran git-lfs's smudge filter, which made a
  network request from the commit hook for an object the clone did not hold and then blocked;
  the build now leaves LFS pointers in place (`GIT_LFS_SKIP_SMUDGE=1`, for the build only). A
  scratch that cannot be built quotes git's `fatal:` or `error:` line, not a progress line
  (review of the 2026-10-19 sweep, ADR-0183 amended).
- A builder request whose search failed or found nothing on keyless search or SearXNG is
  recorded `failed`, as #321 meant, not `collected` with 0 pages and "pull and read the
  captures". The run wrote its usage row only for a page spent or a search a provider reported,
  and those routes report none, nor does any provider on a failed ask, so auto-collect never
  read the search's outcome. A search outcome now writes the row on its own; it carries
  `searchesUsed: 0` and moves no meter (review of the 2026-10-19 sweep).
- `researcher-release` refuses a flag its subcommand does not read, an argument no flag takes
  and a flag given twice (all but `--file`) by name, exit 2, before any file is read.
  `conform --fiel a.json` had been stored and never read, so every file under the root was
  judged; a stray word was dropped; and a repeated `--schema` or `--root` was replaced by the
  last, in silence - the contract #286 and #289 gave the other CLIs (review of the 2026-10-19
  sweep, F2).
- An elided quote in Japanese, Chinese or another script without word spaces is checked
  against its capture again (review of the 2026-10-19 sweep). The short-quote floor, measured
  per fragment since ADR-0162, counted words on spaces, so a Japanese sentence was one word
  and under 40 characters: two full sentences joined by an ellipsis warned `quote-too-short`
  and were never compared with the capture, and one with an invented figure passed with that
  warning instead of failing `quote-not-found`. A fragment is now weighed as `similarity.mjs`
  weighs text (ADR-0176), a character of such a script with its marks counting a third of a
  word, so nine characters reach the three-word floor. A quote in any other script is judged
  as before (ADR-0162 amended).
- `researcher-release validate` names a ledger record, an envelope or a pointer that canonical
  JSON refuses (an unpaired surrogate, the escape `\ud800`) instead of crashing. The #340 fix
  guarded the ledger's payload hash but not the record hash on the next line or the record
  schema's const/enum comparison, and the envelope's record hash and the pointer's hashes were
  never guarded, so such a line ended `validate`, with or without `--ledger`, with a stack, exit
  1 - FAIL's code - and nothing on stdout. Each is now the finding of the hash it has no
  canonical bytes for (`LEDGER-RECORD-HASH`, `ENV-RECORD-HASH`, `PTR-LINK`, `PTR-HASH`, FAIL;
  `PTR-SIGNATURE`, INCOMPLETE) or `LEDGER-SCHEMA-SCHEMA-CANONICAL` (FAIL), and a throw left in
  validation is `VALIDATE-ERROR`, INCOMPLETE, exit 2, with a report, as in `path-authority`
  (review of the 2026-10-19 sweep).
- The commit hook finds a kit checkout below the top level under `git --literal-pathspecs
  commit` too. That option hands the hook `GIT_LITERAL_PATHSPECS=1`, the hook's glob for the
  tracked runners then matched nothing, and the watchdog stayed at 120 s - so the suite the gate
  still ran was killed and the commit decided by posture, allowed on a fail-open machine. The
  hook's one `git ls-files` now sets `GIT_LITERAL_PATHSPECS` and `GIT_NOGLOB_PATHSPECS` to 0, as
  the gate's own lookup already dropped them (review of the 2026-10-19 sweep).
- A builder request whose id holds `u-<digits>` (`fact-u-9`, `u-3-pricing`) no longer blocks
  its project. The collector tags the plan entries it adds `U-1 request fact-u-9`, and #291's
  check read the id's `u-9` as an unknown the contract does not declare: `research` refused the
  project's own plan, dry run included, until the `why` was edited by hand, and auto-collect's
  run exited before its accounting, so the request was recorded failed, its pages were charged
  to the daily cap and the collector paused. A tagged `why` is now read by its tag, for the
  plan check and for the closed-unknown search skip alike (review of the 2026-10-19 sweep).
- `disclosure --topic "<text>"` looks for the subject again. Merging #303 with #286/#289 left
  a second `checkFlagValues` call that did not name `--topic`, and a flag a call does not name
  takes no value, so every topic - `--topic x` or `--topic=x`, as README and `collect.yml` spell
  it - was refused with exit 3, and `--topic no` (`false`, `0`, `off`) or `--topic yes` probed
  without the subject, "not checked". One call now names `--repository`, `--run` and `--topic`
  (review of the 2026-10-19 sweep, F1).
- The commit gate's suite rule runs the suite on the commit, not the working tree. It had run
  the checkout's `bin/selftest.mjs` in place, so an unstaged red edit blocked a green commit (a
  25-40 minute run on the operator's PC), and a red file staged and then fixed only on disk was
  allowed - a partial commit too. The suite now runs in a scratch repository built from the
  index being committed, in the commit's object format, at the real HEAD, and removed
  afterwards (a killed gate's leftover is removed by a later run after a day). A scratch that
  cannot be built blocks and names the step and git's error, an unmerged index blocks, an
  intent-to-add entry is left out as the commit leaves it, and a green suite blocks when the
  index changed while it ran (ADR-0183, superseding ADR-0120 in part). The deployed kit must be
  refreshed for the hook to use it.
- The commit hook widens its watchdog for a kit checkout below the top level too. The gate
  runs the suite there (#309, ADR-0182), but the hook recognised the kit only at the top level,
  so it killed that suite at 120 s and the commit was decided by posture - allowed on a
  fail-open machine. The hook now lists the runners the index tracks and widens when a folder
  holding one has the whole checkout.
- The MCP `fetch_corpus` link is built with the platform's own encoder
  (`pathToFileURL(path.resolve(file))`) instead of pasting `file:///` onto the path. A `#` in a
  package name became a fragment and a `?` a query, so the link addressed a file that does not
  exist; a space was left unencoded; and a relative path was anchored at the filesystem root
  instead of the working directory (rank 13, `docs/review-2026-10-04-gap-audit.md`).
- Near-duplicate detection reads a **word in any script**: the Latin-ASCII `[^a-z0-9]` class
  stripped every non-Latin letter, so a page in Russian, Arabic, Hebrew, Greek or Devanagari
  shingled to nothing, `sketch` returned null for it, and a republished copy of it was reported
  as an independent witness - the one finding this module exists to make, inverted. Accented
  Latin no longer collapses to its ASCII skeleton, and canonically equivalent text is one word
  (rank 17, `docs/review-2026-10-04-gap-audit.md`; rank 14 of `docs/review-2026-10-03-gap-audit.md`).
  ASCII input is unchanged, so `MIRROR_THRESHOLD` still rests on the corpus it was measured
  against (ADR-0163).
- Near-duplicate detection also reads Chinese, Japanese, Thai, Lao, Khmer and Burmese, the
  scripts that put no space between their words. A page in them was one "word" per clause, or
  one per page, so it shingled to too little, `sketch` returned null for it, and a republished
  copy of it was an independent witness again. In those scripts a character is a token and a
  shingle is fifteen of them: the length at which real Chinese, Japanese and Thai text scores
  on the scale `MIRROR_THRESHOLD` was measured on, where the plain character 5-gram put two
  different Thai texts at 0.18. `MIN_SHINGLES` asks the same amount of text of a page in every
  script. Every other page shingles as before (#333, ADR-0176).
- The collector stamps a fetch's ledger `at` with the moment it happened instead of midnight
  of its day; a failed fetch already did, so the two sorted against each other wrongly, and the
  day the capture was retrieved is unchanged in `retrieved` (rank 9,
  `docs/review-2026-10-04-gap-audit.md`).
- The WARC export's metadata record names the resource block's own hash (`body-sha256`)
  beside the capture file's, a ledger `scrape` entry with no date is left out instead of
  writing a record with an empty mandatory `WARC-Date`, a partial export exits 2
  (`INCOMPLETE`), and the file it wrote is re-read (rank 7,
  `docs/review-2026-10-03-gap-audit.md`; rank 15, `docs/review-2026-10-04-gap-audit.md`).
- The `citations` check reads a `[quote: ...]` marker however deeply its brackets nest (a
  Markdown link whose own text held brackets was not a marker at all, so the quote went
  unchecked), holds every fragment within one passage instead of anchoring words scattered
  over a page, and measures the short-quote floor over each fragment rather than the joined
  text (rank 4, `docs/review-2026-10-03-gap-audit.md`).
- A `[quote` the gate cannot read - no closing bracket, a space before the colon, no colon - is
  `citations/quote-unreadable`, blocking: it was not a marker at all, so an invented sentence
  in that shape passed where the same sentence written `[quote: ...]` failed, and `measure`
  counted its row as unanchored. `measure` now counts it as a quote not found. A `[quote` in a
  code span, a URL or Markdown link text is not an attempt (#319, ADR-0175).
- `collect-remote` refuses empty repository, topic, client-ref, prior and prefer
  values by name before creating an output directory or reading a token (#287).
- Invalid `--snapshot-max-age-ms` values are usage errors with exit 2. Library callers
  receive `INPUT-SNAPSHOT-MAX-AGE` / `INCOMPLETE` rather than a false stale-snapshot
  verdict; finite non-negative allowances, including zero, retain their meaning (#343).
- `decompose --limit` consistently requires a whole number of at least 1 before
  transport selection. `--max-scrapes 0` remains supported (#320).
- Auto-collect Git failure diagnostics quote the first `fatal:` or `error:` cause,
  retaining the final-line fallback for output without either marker (#326).
- A leading ledger byte-order mark is tolerated while reading, without changing the
  evidence file or its entry hashes. Tail repair leaves an intact BOM ledger alone
  and preserves the prefix when dropping a torn append. Handoff gives unreadable lines the tail-repair
  or restore-from-git remedy; secondary chain failures no longer imply failed travel
  or lost entries while parsing is unresolved (#296).
- Finding extraction remembers the winning paragraph start and builds its excerpt
  forward only until truncation is established. Long unbroken captures avoid the
  quadratic array insertion while retaining the same finding and excerpt (#334).
- Recipe loading refuses existing files without dimensions and blank dimension labels,
  naming the source and line. Decompose reports invalid recipe content with exit 2
  before writing the map (#356).
- Oversized panel requests receive the intended 413 JSON refusal before the
  connection closes. Overflow discards retained body chunks and later data, while
  a complete JSON body at the existing byte limit remains accepted (#324).

- ZIP archives declare UTF-8 names in both headers, so ordinary extractors preserve non-ASCII paths declared by the package manifest (#345).

- Machine config saves preserve unpatched raw role and posture values, including typos
  that diagnostics must still report. An unreadable config without a usable last-good
  snapshot refuses an unrelated save rather than persisting the restrictive fallback;
  an explicit valid `--role` can repair it. `install-hooks` names the refusal with exit 2
  and the panel key endpoint returns HTTP 409 without echoing the key (#364).

- `path-authority` and `researcher-release` name a value flag with no value and print usage with exit 2 before resolving paths, including when another flag follows (#288).

- `property-replay --all` refuses a missing regression directory with exit 2 and
  names it; an existing empty directory explicitly reports no captured regressions.
  JSON results identify the directory and zero count (#307).

- The legacy approval compatibility regression keeps its historical hash reference
  on the recorded probe date while exercising fresh approval packages, so crossing
  midnight does not invalidate the test's reference assertion.
- FI sidecar conformance accepts array indices after zero in both patch traversal
  and removal; a synthetic two-entry packet pins Node/Python agreement (#337).

- ADR body links are checked by the existing hygiene test, ADR-0121 links resolve,
  and a current guide explains unshipped artifacts named by dated plans (#292).

- GitHub request helpers refuse repository components outside `[A-Za-z0-9._-]+`,
  including `.` and `..`, before any request is made (#379). Query/fragment
  delimiters, encoded separators, whitespace and control characters cannot alter
  the API path.

- Each collection query and URL is refused when it contains CR or LF before trimming
  or joining into workflow input (#376). MCP and `collect-remote` cannot turn one
  declared item into extra searches or page fetches on the runner.

- Rejected collection URLs pass through the existing credential redactor before
  MCP tool results or `collect-remote` stderr can echo them (#378). Regression
  coverage includes caller credentials in URL userinfo and query parameters.

- Dispatch responses with a successful HTTP status and a non-JSON body now report
  `BAD_BODY`, with the existing proxy/maintenance-page remedy (#377). `NO_RUN_ID`
  remains reserved for JSON responses without an integer workflow run ID.

- Proxy URLs containing a non-root path, query or fragment take the existing
  invalid-proxy path rather than enabling Node proxy support and crashing in
  Undici (#380). Requests remain direct, the existing diagnostic names the
  variable and accepted spelling, and `doctor` warns. A bare trailing slash stays
  valid.

- `doctor` warns when an explicit Node startup choice leaves a configured proxy
  off (#381): `NODE_USE_ENV_PROXY` accepts only `1`, and `--no-use-env-proxy`
  disables it. The diagnostic shares the runtime choice reader and respects
  command-line flag precedence over `NODE_OPTIONS` and the environment variable;
  it never overrules the operator or echoes the variable value.

- Machine config snapshots accept only non-array JSON objects (#368). Scalar or
  array configs cannot create or replace a good snapshot; unreadable configs with
  unusable backups fall back to fail-closed and role unknown.

- MCP collect and collect-remote refuse unsafe client references before dispatch
  (#375), using the existing shared identifier rule. The CLI also refuses a bare
  --client-ref, and the checker rejects trailing line breaks.

- Corpus download folders resolve to absolute paths before writes and links (#372),
  so relative MCP out_dir values return a link to the file actually saved.

- MCP fetch_corpus renders non-PASS validation findings and remedies in its text
  result and omits the resource link instead of describing corrupt or unsupported
  downloads as a collected corpus awaiting review (#371).

- Fetch and search registries refuse inherited object members as provider names
  at every precedence level (#349), before a run or doctor can treat them as adapters.

- Timeline details fold multiline errors into one table row before pipe escaping
  (#354). Regenerated the root timeline without changing its provenance ledger.

- Scoped hooksPath reads expand Git include and includeIf directives, preserving the previous hooks folder through installation and removal (#369).

- selftest refuses each unmatched group before starting tests, including when another requested group matches (#332).

- Default corpus downloads use a fresh private temp folder and refuse symlinks at the package filename, preventing shared-name overwrites and redirected writes (#373).

- Install-state reads reject non-object records and ill-typed paths; doctor reports a named deploy warning instead of a raw path stack (#365).

- Artifact ledger checks follow actual capture entries and evidence rows, even when the manifest relabels captures and declares zero; genuinely empty failed-collection scaffolds remain valid (#358).

- Evidence context refuses Raw cells outside research/raw and names directories before reading; the ADR-0109 trigger also moves corpus and artifact recorded-path readers to projectFile (#351).

- Artifact validation no longer trusts an `APPROVED_BRIEF` manifest by itself (#357, ADR-0160). It re-derives approval from checked package contents with a portable baseline, preserves false claims, and accepts only verified format-1 pre-0069 stamp hashes.

- GitHub rate-limited 403 responses from dispatch and run reads report the wait and reset time instead of a token-permission remedy (#374).

- Broken machine-config diagnostics name the actual config and distinguish settings held by a last-good snapshot from fail-closed fallback (#366).

- Missing, malformed and below-oldest artifact format versions are invalid manifests; only newer numeric majors receive the upgrade remedy (#361).

- The artifact CLI drains stdout and stderr before ending its reports, preserving large piped JSON and text results on POSIX (#359).

- Artifact validation hides malformed manifest metadata and escapes control characters in text diagnostics, so package-supplied strings cannot forge verdict lines (#360).

- `artifact validate` rejects ZIP entries where a file is also an ancestor directory of another entry, before extraction, with a stable `ZIP-PATH-COLLISION` failure (#362).

- The README opens with an accessible workflow preview and linked CI, license,
  last-commit and stars badges. A contributor guide explains setup, verification,
  issue labels and the existing commit/PR protocol.
- Fixed `AGENTS.md` corpus description to use evergreen relative references rather than stale hardcoded entry counts (#299).

- The suite's "every CLI refuses a flag it does not know" table now covers `measure`,
  `export-warc`, `artifact` and `panel`, and fails by name when a file under `bin/` calls
  `refuseUnknownFlags` without a row (#271). Tests only; no CLI changed.

- `doctor` reports Node 22.13.0 through 22.22.0 as a failing Node line (#282, ADR-0159):
  those builds' `TextDecoder` reads `windows-1252` as Latin-1 (nodejs/node#60888), so a
  page's euro signs, curly quotes and dashes were captured as control characters with no
  warning, and the suite's G7 decoding tests went red on them. The finding names the
  defect and the first good build; the README's requirement is now Node 22.22.1+ or 24+.
  The hard floor every command refuses below stays at 22. Measured 2026-10-11: 22.12.0
  right, 22.13.0 to 22.22.0 wrong, 22.22.1 onward right.

- `artifact create` and `artifact validate` refuse a value flag given no value (`--<name>
  needs a value`, exit 3) before anything is read or written (#280). The flag parser reads
  a bare flag as `true`, and `create` only asked whether a required flag was present: a
  bare `--ref` went into the manifest as the string "true", a bare `--run-id` as 1, a bare
  `--output` wrote a package literally named `true`, and the package re-validated PASS. A
  bare `--file` on `validate` tried to open a file called `true`. Every value flag of both
  commands now goes through `checkFlagValues`; `--run-id` and `--run-attempt` are also
  refused by name when not a whole number of at least 1, where `writeArtifact` had refused
  them later with its own wording.

- `collect-remote --out`, `--workflow` and `--ref` given no value are refused (`--<name>
  needs a value`, exit 3) before anything is created or dispatched (#270). The flag parser
  reads a bare flag as `true`, and these three were not among the checked values: a bare
  `--out` became the folder `true`, created in the working directory before the token was
  even asked for, and with a token a bare `--workflow` or `--ref` would have dispatched a
  run against the literal file or branch "true". They now go through `checkFlagValues`
  with the five values the workflow checks.

- `decompose --max-scrapes` and `--limit` given no value are refused (`--<name> needs a
  value`) instead of becoming 1: the flag parser reads a bare flag as `true`, and the
  CLI's own `Number()` check let it through, so `--dry-run --max-scrapes` reported "scrape
  up to 1" and a real run paid for a page nobody asked for (#269). Both flags now go
  through `checkFlagValues` with the other value flags; a non-number such as `--limit abc`
  is still refused, now as "must be a whole number of at least 0".

- The `browserPath` machine-config key is read. The browser transport's errors and ADR-0088
  name it, but the config was loaded and saved without it: a fetch through the collector
  never consulted it, and any save, `install-hooks --role` among them, erased a value set
  by hand. `scrape` and `status` called without a config now read the machine's.

- `researcher-release validate --genesis` and `--checkpoints` are verified. Both were
  advertised and parsed, but `validateRelease` had no parameters for them, so they were
  dropped before the ledger check and an operator who supplied a signed genesis believed it
  was checked. Each must now exist below the record root, as `--ledger` and `--head` must,
  and either one without `--ledger` is refused as INCOMPLETE instead of ignored.

- Under an explicit refusal of this machine's network (`allowInternalRedirects: false`,
  or `FETCHPROOF_ALLOW_INTERNAL_REDIRECTS=0`) a name asked for is now judged by what it
  resolves to - at the browser guard even when it is the page's own host, and before any
  fetch or browser launch - so a resolver cannot turn the page asked for into this
  machine's network (ADR-0155). A literal address the caller spelled out, and the default
  policy for a URL the operator typed, are unchanged (ADR-0110).

- Three decisions recorded, no code changed: direct internal access keeps ADR-0110's
  default, with ADR-0155's trigger for reopening it (ADR-0156); the PR #266 queue's
  conditional feature and ranking work stays held until the ADR-0145 comparison reports
  (ADR-0157); the small-core extraction the 2026-10-10 audit sketched stays a proposal
  until those results and a measured dependency review exist (ADR-0158). The suite covers
  ADR-0155's literal-address rule across every internal range without sending a packet
  into one (inventory 1786).

- QUICKSTART names the applicable trusted-PEM `NODE_EXTRA_CA_CERTS` remedy before
  starting Node on a network with TLS inspection, with missing/malformed-file warnings,
  setuid/Linux-capability and explicit TLS/HTTPS `ca` limits (break-test evidence
  E-03/E-06). A client setting does not configure a remote collector; no environment
  or trust store is changed by the documentation.

- Builder handoff guidance states the existing complete/current review rather than
  treating PASS, BRIEF presence or a Git request's `collected` result as permission
  (ADR-0150). The builder reads/judges returned evidence; the collector records Git
  Findings, closures, map and brief. Local received-package review/re-packaging and
  authored unstamped compatibility remain available. Keyless role tables and installer
  next steps now match doctor's existing chosen-transport behavior; no config is changed.

- Maintenance corrects the shipped auto-build summaries to match ADR-0146: current
  design approval and completed-head merge approval are separate; changed artifacts
  need their applicable reply, standing preferences never supply it, and gate/hook
  checks do not verify every prose duty or owner consent. The six adapted upstream
  files have dated notices, with receipt hashes preserved. Scoped freeze exceptions
  and cwd-scoped gate/corpus commands are described without removing the panel's
  accepted project flag.

- The collector serves builder requests (ADR-0148, lifting the freeze for that one item).
  A builder pushes `research/requests/<id>.json`: one fact, why it blocks, and the owner
  pages or search queries. The desktop panel's auto-collect runs on a collector only. It
  pulls and checks each request as untrusted input (fixed fields, http(s) only, no internal
  address, within the per-request cap). It then adds the contract row and plan entries, runs
  the same `research.mjs` and preflight, commits the corpus with its ledger and
  `<id>.result.json`, and pushes. Per-request and daily page caps apply. When credits run
  out it pauses and never passes `--fallback`. A request with a topic gets a new project,
  under a folder the operator approves. New modules: `lib/requests.mjs`,
  `lib/auto-collect.mjs`. The panel shows the queue, the modes (off or automatic), the caps,
  Check now and Resume. A failed commit or push is retried without collecting the request again.
- The desktop panel (ADR-0147, lifting the freeze for that one item): `bin/panel.mjs` opens a
  page served from 127.0.0.1 for keys, doctor, update, the topic and the builder hand-off.
  It runs doctor, handoff, preflight and install with fixed arguments; ADR-0148 adds
  capped collection of validated builder requests, not a general collection command.
  It saves the SerpAPI key to the machine config, refuses to save it inside a repository,
  and never shows it again. Its builder section gives the collector's push, ledger included,
  and the builder's own steps. Host, Origin, JSON-only POSTs and a per-launch token in the
  URL fragment guard every request. `transport.mjs` exposes `SEARCH_KEY` so the vendor stays
  named only in the registry.
- The kit ships a skill set and a role-aware router (ADR-0146, lifting the freeze for that
  one item): `fetchproof/skills/<name>/`, deployed by `install.mjs` to every skill root
  beside research-first and `--into` a project. Ten skill directories are vendored from
  StepenkoAnatoli/SkillsMDs (Apache-2.0); thirteen are the kit's own (build-from-brief,
  fact-request, cite-in-code, day-one-tasks, contract-tests, commit-report, map-classifier,
  finding-rewriter, source-grader, brief-writer, freshness-recheck, adr-writer,
  resume-from-disk); `skill-router` routes by role and gate state and never sends a
  builder to a skill that collects. Doctor's deploy check measures the set like the skill.
  A skill of the same name that is not the kit's is left as it is and named, never
  overwritten. Each set skill the kit owns is mirrored, so a file a later kit no longer
  ships is removed and, until then, reported as drift. Five vendored auto-build files
  were adapted on 2026-10-06; the 2026-10-08 maintenance also adapts stage-handoffs
  and corrects the remaining summaries (ADR-0146 decision 3). Each modification is
  marked; the Mandate waits, and merge requires the owner's completed-head reply.
  Researched in `docs/decisions/2026-10-06-builder-skills/`.
- Auto-build runs the kit's way (ADR-0146): `skills/auto-build/references/fetchproof.md`
  starts every run from the router, replaces the research stage on a builder with
  handoff, build-from-brief and fact-request, ties requirements, the Mandate, code
  constants and tests to `E-##` rows, and tightens merging - the commit gate, a green suite
  and `preflight` on the merged head, no override ever. It asks the owner every question
  only he can answer and stops for his reply at the Mandate, costly or irreversible
  decisions, secrets and permissions, anything destructive or critical, and the merge; a
  standing mandate no longer approves any of them. The merge approval names the PR's head
  commit and lapses on any change to it; a resumed run re-checks that sha, the gate, the
  suite and `preflight` before merging. A builder also needs no open fact request and no
  stale evidence under a requirement. Unattended runs stop at the Mandate. Requirements
  resting on a price, limit, quota, API or schema version, or tier boundary are volatile
  automatically and need evidence within the project's `refreshDays`; stale facts nothing
  rests on are listed in the merge summary and must be acknowledged in the approval.
- A matched-arm evaluation of the kit against a strongly prompted agent with the same
  tools and budget is adopted (ADR-0145) and scaffolded as the nested project
  `docs/decisions/2026-10-06-kit-vs-prompt-evaluation/`, its protocol and grading rubrics
  frozen before any trial runs. Evaluation only: no command, check or format changes, the
  feature freeze (ADR-0117) is not lifted, and ADR-0089's semantic boundary stays in force.
- The pre-merge audit of ADR-0143 closes two remaining handoff defects: a failed or
  unevaluated brief qualifies CLOSED claims as declarations, and returning to an earlier
  warning state earns a new audit version so the default bundle reflects the latest
  observation (ADR-0144). Historical snapshots remain immutable. Public gate wording
  describes path-based enforcement in gated projects and bounds PASS to checked conditions.
- Handoffs preserve the configured gate's cautions (ADR-0143): the brief no longer turns
  PASS into a claim that every unknown is closed or that independent sources agree.
  Briefs, full and subtopic audits, package reading guides and collection summaries carry
  all evaluated warning reasons and remedies. The MCP approval text directs the builder
  to those cautions. An unavailable warning observation is distinct from an evaluated zero.
  Audit version selection includes the rendered gate result, so a changed warning earns
  a new immutable snapshot. The public description states these limits and makes no claim
  of a measured reduction in downstream errors; gate policy and package formats are unchanged.
- The nested-bare-repository handoff test accepts either Git's older “not a work tree” response
  or newer Git's `safe.bareRepository=explicit` refusal; both must avoid printing an unusable
  checkout command.
- The commit gate's suite budget in the kit's own checkout is 65 minutes, twice the slowest honest
  run measured on a supported host, and `FETCHPROOF_GATE_TIMEOUT` now governs it as well as the
  hook's watchdog: the suite gets the watchdog less 120 s, never more than half a short one, and the
  hook's widened watchdog is the budget plus 120 s (4020 s), so the gate stops an overrunning suite
  and blocks before the watchdog fires (ADR-0142). On the operator's Windows PC the green suite takes
  about 1825 s, and the 20-minute budget blocked every commit touching `fetchproof/`, leaving
  `--no-verify` as the only way through; the variable reached only the watchdog, and set below the
  budget it let the watchdog kill the gate first, so a fail-open machine allowed a commit whose suite
  never reported (reproduced here with a hung runner, 2026-10-05). A suite stopped at its budget now
  names the variable, with the default's margin, before the override. The hook and the gate read the
  variable in one grammar (seconds, an optional fraction and unit), and the hook names and ignores a
  value outside it: timeout(1) also takes a sign, an exponent or hex, and for `+40` the watchdog
  fired first again. The narrowing reaches every gated project's hook: `+600` or `6e2` now falls back
  to the 120 s default with a warning, and a malformed value no longer makes timeout(1) exit 125 and
  block every commit. Nine digits at most before the point: Git for Windows' timeout(1) reads 2^63 s
  or more as already expired. `0` disables the watchdog and leaves the suite's default budget. The gate stops
  the runner with SIGKILL, since the harness's SIGTERM listener kept a synchronously blocked runner
  alive past its budget on POSIX (review of the change, the same day).
- The installer records no hand-on to another copy of the kit's gate, on a first install or a
  re-install (ADR-0141): doctor's remedy for that hand-on, `git config --global --unset
  fetchproof.previousHooksPath` (ADR-0134), lasted one session on the operator's machine
  (2026-10-04), because `installCommitGate` kept the folder in the install state as well and the
  next `install-hooks` run - every kit update runs one - wrote it back into git config, so the
  previous implementation's gate blocked commits again on its outdated checks. `handOnState`
  moves from `doctor.mjs` to `installer.mjs` (doctor re-exports it) so the install judges what
  it records by the rule doctor judges it by; the state file and git config agree once an
  install has run. A folder that is gone stays recorded, for the uninstall restore.
- The ADR-0119 launch-allowance test scales its budget with the host's Node boot, measured
  once (`max(2 s, 5 × boot)`), so Node always has twice its measure to start: on the operator's
  Windows PC the fixed 2 s budget left it 800 ms and the test failed 2 runs in 10 (GPT's review,
  2026-10-04); a Node made to boot 900 ms slower reproduced it here. The shape the test pins -
  launch and page together past the timeout, apart inside it - is unchanged, and its failure
  message now carries `startupMs`, `elapsedMs`, the boot measure and the budget. The guard LIVE
  test's over-20 s line names the browser's first-request time, as the transport's /stalled
  line already did (break-test pass 6 follow-up).
- The browser transport's parent waits for the guard child as long as ADR-0119 allows the
  browser - the launch allowance plus the render budget, `2 × timeout`, and 10 s to report -
  instead of `timeout + 10 s`. A Chromium that took most of its launch allowance to make its
  first request and then rendered inside its budget was killed by the parent mid-render, the
  child's record of where the time went was lost, and the verdict read "the browser never made
  a request in 0 s" (the operator's Windows PC, 1 run in 3; reproduced here with a fake browser
  that launches in 13 s and renders in 13.5 s under a 15 s timeout). A child the parent gave up
  on is now said to be that, with the time it was given (break-test pass 6, F1, 2026-10-04);
  the transport reads a `gaveUp` flag on that result, not the message's wording (GPT's review
  of the fix, the same day).
- The MCP server refuses an input line over its 4 MiB cap while a tool call is in flight,
  as it already did between calls. The cap had been checked only after the call ended, so
  150 MB sent without a newline during a hung `fetch_corpus` stayed in memory (526 MB RSS)
  until then. The buffer now holds at most the cap plus one chunk (#346).
- The MCP server answers `ping`, `tools/list` and other non-call requests while a tool call
  is in flight. They had waited behind the call, so the keep-alive went unanswered for as
  long as `fetch_corpus` took. Tool calls still run one at a time and in order, and a closed
  stdin still waits for every outstanding answer (#347).
- `researcher-release` names a file given where a directory is expected - `conform --root`,
  `validate --pointers`, `--checkpoints`, or a `--ledger` directory's `segments/` or
  `checkpoints/` - as `INPUT-ROOT`, `PTR-MISSING` or `LEDGER-PATH`
  with exit 2, instead of an `ENOTDIR` stack with exit 1, its code for FAIL; a `--pointers` file
  is refused even for a package with no pointer entry, where it had been PASS. `validate --root`
  requires a directory, and `conform --root` on a missing directory says it does not exist (#342).
- `validate` holds `--pointers`, `--ledger`, `--head`, `--genesis` and `--checkpoints` inside
  the record root by realpath as well as by name, so a link below the root that leads outside
  it is refused - and so are a ledger directory's own `genesis.json`, `checkpoints/` and
  `segments/`, which the verifier reads unnamed. A refused path is no longer read after the
  refusal is reported (#344).
- The release schema subset applies `additionalProperties` when it is a schema, and `false`
  without `properties` refuses every member. The `externalRoots` maps in the artifact-registry
  and qualification-ledger-genesis schemas now refuse a non-hash value under `conform` and
  `validate`. The predecessor check tells a malformed external root from a missing one (#335).
- The release JSON reader keeps a `"__proto__"` key as an own member, as `JSON.parse` and
  Python do, so Node and Python canonicalise and hash it alike. The schema checker tests
  membership with `Object.hasOwn`: an extra `constructor` member is `SCHEMA-ADDITIONAL`, and
  a record holding only `"__proto__"` fails `SCHEMA-REQUIRED`. The FI sidecar runner's patch
  paths walk own members only, so a vector patch `/__proto__/polluted` is refused as absent
  instead of setting `Object.prototype.polluted` for the process, and the ledger history
  summary skips a promotion whose package is `constructor` or `__proto__` instead of throwing
  on every `validate --ledger` (#336).
- `path-authority validate` judges a null row or a non-array section FAIL with the schema's
  `SCHEMA-TYPE`, exit 1, as `conform` does. The semantic pass reads only array sections and
  object rows, and the CLI reports `JSON-READ` only for a file it could not read. The
  validator returns a verdict for any snapshot: an unpaired surrogate is `SNAP-ENVELOPE-HASH`
  or `SNAP-CANONICAL`, and a member that cannot become a string is shown as JSON. A throw
  from validation itself is `VALIDATE-ERROR`, INCOMPLETE, exit 2. `path-authority conform` and
  `researcher-release conform` report a lone surrogate in an enum or const field as FAIL
  (`SNAP-CANONICAL`, `SCHEMA-CANONICAL`), exit 1, with a report. `validate --ledger` reports
  a ledger record without a payload as `LEDGER-PAYLOAD-HASH` instead of crashing (#340).
- A flat promotion pointer (`{ artifactId, promotion }`) that passes the pointer schema
  reaches the promotion and ledger checks. Only a pointer with an envelope package compares
  it with the registry; the flat form is judged by `promotion.package` (#341).
- The Python FI sidecar conformance runner answers as the Node validator does on schema
  patterns and numbers: `$` matches only at the end of the value (a hash with a trailing
  newline is SCHEMA-PATTERN), `.` stops at U+2028/U+2029, `\d` matches only 0-9, `maxLength`
  counts UTF-16 code units, a one-item `uniqueItems` array is not canonicalised, `1e400` is a
  JSON-PARSE "non-finite number" in every Python runner, and `0.0` is an integer. A patch path
  takes only a canonical ASCII array index (not `00` or `\u0660`), and a refused patch path is
  VECTOR-PACKET, as in Node, rather than JSON-PARSE. The Python
  runners write `--json` reports as UTF-8, so a Windows cp1252 pipe no longer turns a non-Latin-1
  character into an error. The shipped FI packet pins the trailing newline, the digit, `1e400`
  and `0.0` (#338).
- The Python property-vector runner computes descendant invalidation by Node's rule: a
  pointer's closure includes its own targetHash, identity is (package, generation,
  recordId) so pointers may share a target, an empty set is `descendants.none`, R26/R27
  rank before R28, and an integer past 2**53 is the double Node holds. Node's
  `computeDescendantInvalidation` ranks a recordId `__proto__` and a package `constructor`
  like any other name. The shipped packet records the rule in `sourceCases` and pins an
  own-target root, a leaf's own target, a shared target and no roots (#339).
- `fi-validate` reads the completed workbook through the artifact package reader's bounds:
  an entry over the per-entry ceiling or the 200:1 ratio, an entry whose declared size lies,
  and an entry running past the end of the file are `WB-PACKAGE-UNTRUSTED` with the ZIP
  reason, before anything is inflated. A 1 MB workbook holding 1 GiB of zeros had taken
  15 s and 3 GB before failing on V8's string limit. Each entry is inflated and each sheet
  parsed at most once, and the workbook's XML is read in linear time: 256 KiB of unclosed
  `<c>` in an 871-byte file had taken 55 s (#318).
- `fi-validate` reads a self-closing workbook element as empty. A styled empty cell such as
  `<c r="G5" s="1"/>`, the form spreadsheet writers use for one, was read as an opening that
  ran to the next cell's `</c>`: G5 took H5's value and the status in H5 read as missing.
  `<si/>` and `<t/>` are read the same way (#318).
- The remote client's artifact download is bounded at the package ceiling plus the wrapper's
  headers: a declared `content-length` over it is `TOO_LARGE` before the body is read, and a
  chunked body is cut when it passes it; nothing is written. `unwrapArtifact` takes the
  download for GitHub's wrapper only when its one `.zip` is at the root and there is no
  `manifest.json`, so a package carrying an audit bundle is no longer replaced by it (#329).
- `buildZip` refuses by name more than 65,534 entries before any entry is hashed or
  deflated, a name over 65,535 bytes or an entry of 0xFFFFFFFF bytes or more before that
  entry is, and an archive offset or central directory reaching 0xFFFFFFFF as soon as it is
  reached, so the kit no longer writes an archive its own reader refuses as ZIP64 or fails
  with a raw `ERR_OUT_OF_RANGE`. A `Uint8Array` payload is stored as its bytes; any other non-string
  payload is refused instead of stored as its text (#348).
- `export-warc --out` and `artifact create --output` refuse, by name and before anything is
  read or packaged, a path that lands on the ledger, on a capture an evidence row cites,
  anywhere in a `research/raw/`, or on one of the corpus's own files (`EVIDENCE.md`,
  `DISCOVERY.md`, `BRIEF.md` and the rest) - in `--root`'s project, the working folder's, or any
  project enclosing the path: they wrote there, said "wrote" and exited 0, and the commit gate
  refusing the altered evidence was the first anyone heard of it (#330).
- A table row written without its leading `|` is read as GitHub renders it, a row of the table,
  when it splits to the header's cells; a pipe-bearing line that does not is named once, at its
  own line, as the place the table ended, and one below a blank line is a `table-split` like a
  piped one. Every later row was reported as standing after a blank line that was not there,
  and every unknown citing one as a dangling citation (#331).
- `prior` decides its refusal on the ledger it appends to, inside one section of the lock, and the
  success line reads the entry's position instead of asserting it. A registration that waited on a
  collector holding the lock was appended after that collector's scrape and reported as made
  "before any page was collected" with exit 0; it is now refused with exit 2 (#352).
- `prior` refuses a corpus whose ledger is missing or empty while captures or evidence rows are on
  disk, naming the files and both remedies; `provenance/prior-precedes-collection`, `prior`'s
  read-back and the brief no longer present a prior on such a ledger as made "before anything was
  collected". A stray capture beside scrapes on record stays a hygiene warning (#353).
- `prior ""` (or a blank positional) is a registration attempt refused by the length floor with exit
  2, not the read-back path with exit 0; `--file` over the 10 MB capture bound is refused by name
  before it is read, so the brief no longer inlines a prior of any size (#355).
- `decompose --dry-run` no longer writes the seeded map over a map that is already drafted -
  subtopic rows, judged or not, or gathered candidate material, `--force` or not. It prints
  the searches it would make and the rows it would seed (a recipe's rows by name), says the
  map was kept, and exits 0; a fresh scaffold's template map is still replaced by the seeded
  one (#305).
- `research --dry-run` and `decompose --dry-run` refuse an explicitly chosen search provider
  that cannot run (no SerpAPI key, no SearXNG instance) with the real run's message and exit
  2, instead of previewing searches on it and exiting 0; `decompose --dry-run` also refuses an
  unknown search provider or transport name, as its real run does (#311).
- A failed search on a provider chosen explicitly (`--search-transport`,
  `FETCHPROOF_SEARCH_TRANSPORT` or `searchTransport` in the machine config) is a failed
  search, counted on that provider and logged as "not degraded"; it is no longer sent to the
  fetch provider's own search - for SearXNG on the keyless route, lite.duckduckgo.com. An
  automatically selected provider still degrades once (RR-1) (#317).
- `research` refuses a plan url whose `type` is not P, S or L (read trimmed and in any case, as
  the gate reads it; a blank type is absent and runs as P), and a query or url whose `why` names
  an unknown `research/DISCOVERY.md` does not declare, before anything is fetched and on
  `--dry-run`: both were collected and recorded, and only the gate - after the spend - said the
  row was unusable. A `why` is judged once the contract declares an unknown, and only the
  contract is read to judge it; a missing `why`, or one naming no unknown, is said on a `note:`
  line ("the row will not support any closure"), not refused, since an exploratory query is
  allowed. The browser-transport decision project's plan named an undeclared `U-04` for the
  ArchiveBox page its contract cites under U-03, and now names U-03 (#291).
- `research` searches a query listed twice in a plan once - compared trimmed and case-folded -
  and names the copy (`skipped   search "Same Question" - same query as "same question",
  searched once`), on `--dry-run` too: each copy was a paid call on a metered provider whose
  results the first had already returned. Each later copy is still ranked from that one answer
  with its own `prefer` and `why`, so it takes pages of its own for its own unknown, as before;
  a copy skipped because its unknowns are closed, or whose search failed, does not stand in for
  the next (#300).
- A URL carrying a user name or password is refused in a plan (`planProblems`, naming the host,
  never the secret; a URL that does not parse is repeated with its user information masked),
  dropped as a search result (`isWebUrl`, so `decompose` and `research` neither list nor scrape
  it), and refused by `collect-remote` and the MCP `collect` tool before dispatch (`queriesInput`)
  in either list - `collect.yml` fetches any line that is an http(s) URL, a query included - and
  when it only looks like one: it was queued, and a real run would have written the credential
  into the ledger, which is never edited, and handed it to the fetch transport (#308).
- On the keyless and browser routes an HTTP 429, or a 503 that carries `Retry-After`, is
  waited out instead of recorded as failed: the server's delta-seconds or HTTP-date is handed
  to the collector's and the search's wait loop as `retryAfterMs`, capped at the minute the
  Firecrawl path uses, and a 429 with no header waits that minute. A server that asks for
  longer than the cap is tried once more after the cap, then recorded. A host or search
  provider that ran out of retries is not waited on again in the same run, so the waits do
  not add up per page and per query; a `Retry-After` that is neither seconds nor a date is
  treated as absent (#313).
- Behind a configured proxy the browser transport honours `NO_PROXY`/`no_proxy`, which the
  keyless route already did through Node: a listed host is connected to directly and judged
  as with no proxy, and the rest still go to the proxy. The list is read as curl reads it (a
  name and its subdomains, an IP, a CIDR range, `:port`, or `*`); Node's own reading, on the
  keyless route, ignores CIDR ranges and unbracketed IPv6 addresses and matches a bare name
  exactly (#314).
- The browser transport reads the document response's Content-Type and the net error its
  read ended in from Chromium's net log. A PDF or other binary response is refused by name,
  as the keyless route refuses it (ADR-0105); a JSON or text response is kept as its text, and one that rendered no text is a failure; a
  body Chromium could not decode or one cut off is a failure naming the error, not a partial
  capture of what arrived (#315).
- A page the kit refused for what it is - over the size a capture may hold, or a binary
  response - is remembered as `refused` within the refresh window and not fetched or paid for
  again; a standing 4xx such as a 401, 402 or 403 is remembered for the transport that got
  it, so another route still tries the page. A rate limit (a 403 naming one included) and a
  proxy's 405 or 407 are never remembered; `--force` retries anything. A keyless 404
  or 410 is now remembered as gone too. A Firecrawl payload with `success: false` is
  reported with the vendor's own error instead of "no page text" (ADR-0174, #316).
- A target page that answers 402 with "Insufficient credits" in its title is a failed page,
  no longer read as Firecrawl's own exhaustion: the run neither stops nor asks for a top-up,
  and the pages after it are still fetched (#350).
- An auto-collect request with nothing to read - its fetches failed, its page is gone by
  the ledger, or its searches returned nothing - is recorded as `failed`, naming why part by
  part (never only because nothing new was fetched), committed as `research: request <id> failed`, and its `next`
  says what to change; a run that collected some pages stays `collected` with `pages`
  counting only collected pages and a `failed` count beside it. A request whose pages
  were all already captured - named, or found by its searches - is `collected` with a
  `cached` count and a `next` naming them; the run's usage line now records what each
  search returned for this. Another run's ledger entries are not attributed to the request. The panel still shows pages used, and the
  daily meter still charges the measured page attempts (ADR-0149) (#321).
- A builder request processed again - edited, or its result untrusted on this collector -
  reuses the contract row its earlier run made and replaces that run's plan entries,
  instead of adding another OPEN row for the same fact; a row CLOSED since is refused as
  before. Searches a request adds now carry `U-n request <id>` in `why`, as its pages
  did, and only tagged entries are reused or replaced: the builder's `<id>.plan.json`
  decides nothing, and a search the operator had already planned is kept (#322).
- A topic request on a collector with no approved topics folder waits, with the reason,
  instead of receiving a final refusal; it runs unchanged once the operator sets the
  folder (ADR-0173). A topic request already refused under the old rule keeps that result;
  editing the request queues it again (#323).
- A restarted panel no longer re-delivers results that are already upstream: a delivery is
  retried only when git shows something to deliver. A committed result is pushed, never
  re-staged, and only while the upstream has not moved past HEAD; an uncommitted one is
  staged alone, or with its run's corpus while that is still exactly what the run left
  (a delivery fingerprint, as partial results carry), and otherwise waits with a sentence
  naming it - so the operator's unfinished edits are never committed under an old
  request's subject, and a request held back by an earlier failed push still arrives (#325).
- `install` no longer mirrors into a folder the install state records as the kit's home when
  that folder holds none of the kit's marker files: a removed kit whose path was reused for
  other files is refused as any unrecorded folder is (ADR-0111), naming the stale record and
  saying to move those files out, instead of having them pruned as retired. A recorded deployment that lost one marker
  is still updated (#327).
- A plain `install` refreshes every project bound with `--into`, as ADR-0006 says. The install
  state lists them under `boundProjects`; `bound` stays the last-bound path an older kit reads,
  and a project an older kit bound is folded into the list. A research-first or set skill copy
  the project edited is left as it is and named; a project
  deleted, or whose skill folder was removed by hand, is dropped; one whose folder cannot be
  reached at all (an unmounted drive, an offline share) is kept and skipped; one that cannot be
  read or written is reported and the install goes on, and the state is written with what was
  written even when an explicit `--into` fails. `doctor` run inside a bound project compares that project's copy too, and
  warns with `install.mjs --into .` when it differs (#328).
- `install-hooks` refuses the commit gate, exit 1 with git's own message and no install state
  written, when git cannot run or write its global config (one it cannot parse, a directory, a
  held `.lock`), the dry run included; it had reported the gate installed. `--uninstall` refuses
  the same way, exit 1, and keeps the install state, instead of clearing it while
  `core.hooksPath` still named the kit's gate. `doctor` says "git is not on PATH" only when git
  cannot be started, and otherwise "git cannot run here" with git's message (#363).
- A machine-config key present with the wrong type - a list for `transport`, a string for
  `skillRoots`, a number for `serpapiKey`, any other typed key - still takes its default, and
  is now named by doctor's `config-ill-typed` line with what it should hold (ADR-0180). An
  `editGate` that is not an object (`"editGate": "hard-block"`) is the mode ill-typed: named,
  and resolved to `hard-block` rather than `ask`. A config that parses to an array, a string or
  another non-object is unreadable (held from the snapshot, or fail-closed with role unknown)
  instead of an empty config reported readable, and doctor says it is not a JSON object rather
  than that it does not parse (#310).
- A relative `FETCHPROOF_CONFIG` is resolved against the repository's top level, where git
  runs the commit hook, or the working directory outside a repository, so every folder of a
  repository reads one file: a declared builder no longer becomes the collector default one
  directory down. A trailing `/` or `\` no longer reads as an absent config, in the module or
  the hook. Doctor's `machine-config` line names the resolved file and warns about a relative
  value (#367).
- A config read rewrites `.last-good` only when the snapshot differs and the config still has
  the size, mtime, ctime and inode seen before the read, so a reader that started before `saveConfig`
  no longer replaces the saved role in the snapshot; unchanged reads no longer write (#370).
- A project below the repository root is judged by the commit gate (ADR-0182). git runs the
  hook at the top level, and an ungated top level answered "not-gated" before reading a staged
  path, so code staged in a failing `packages/a` committed. Each staged path is now judged by
  its nearest project below the top level - a folder whose tracked `research/DISCOVERY.md` is
  the contract new-project wrote, or sits beside `research/raw/`, so a data folder, an
  experiment plan or a vendored kit template in a repository without the kit is not one, and a
  clone whose repository ignores `raw/` still is - from the index, and the verdict names it ("BLOCKED in
  packages/a"), with the fix and the `GATE_OFF` override spelled for that project. The edit gate
  judges a file by the same project instead of by the agent's cwd, asks a gated top level alone,
  and keeps its `research/raw/` and `GATE_OFF` refusals for every project above the file; doctor
  says where the commit gate runs when the project is below the root (#309).
- The commit gate blocks a commit that removes evidence HEAD holds: a staged deletion, or the
  deleting half of a rename, of a capture HEAD's or the staged ledger names; the ledger itself
  deleted (`git rm -r research/raw`); or a ledger entry dropped with its capture. It names the
  file or seq and `git checkout HEAD -- <file>`. These had committed as phase-1 work while an
  edit to the same capture was refused (ADR-0093), and the builder's handoff then reported a
  corpus that "did not travel". A capture never committed, or not yet staged, stays
  committable, as does the sanctioned ledger migration (#312).
- A flag given twice is refused by name (`--out was given twice`) by every CLI that refuses
  unknown flags, `artifact` and `disclosure` included, unless it repeats by design
  (`preflight --check`, `research --only`, `gate --staged`, `collect-remote --query`/`--url`).
  It had been joined with a comma or replaced by the default: `collect-remote --out a --out b`
  created a folder named `a,b`, `artifact create --ref a --ref b` wrote `"ref": "a,b"`, and
  `new-project --topic a --topic b` scaffolded "Untitled topic" (#286).
- A positional argument a command does not take is refused by name, with exit 2 (3 for
  `collect-remote` and `disclosure`) and nothing written: `doctor /other/project` had described
  the current directory in silence, and `timeline stray-word` wrote TIMELINE.md (#289). A word
  after a flag that takes no value is an argument too: `doctor --json /other/project` and
  `research --dry-run word` are refused, and `new-project --force dir` scaffolds `dir`, where
  it had scaffolded the current directory. `--force=false` (or `=0`, `=no`, `=off`) leaves such a
  flag off - it had read as true, so `new-project --force=false` overwrote files - and a value
  other than those or true/1/yes/on is refused. `prior --file x extra` and `evidence-context U-1
  --all` name the flag the argument conflicts with instead of saying to change directory.
- `FETCHPROOF_ALLOW_INTERNAL_REDIRECTS` with any value but exactly `1` or `0` resolves to the
  refusal (`0`), and `doctor` names it as `config-ill-typed`; `=false`, `=no` or `= 0` had read
  as unset, which fetches an internal URL the plan names; `research` and `decompose` print the
  same line as a warning when they start (#290).
- `new-project`, `decompose` and `collect-remote` refuse a `--topic` that is blank after
  trimming (`--topic needs a value`) or holds a line break (`--topic must be one line`), and
  store a padded topic trimmed; the MCP `collect` tool and builder requests refuse a two-line
  topic at intake, where the runner's `new-project` would have refused it after the dispatch (#293).
- `collect-remote --json` reports a refused flag value, an unknown or repeated flag and a stray
  argument as the JSON payload its later failures use (`code: "BAD_FLAG"`, with a remedy),
  where stdout had been empty and the reason only on stderr (#294).
- `collect-remote` and the MCP server's `fetch_corpus` check the output folder without creating
  it; the download creates it, so a run refused for a missing token, a failed dispatch or an
  unreadable run leaves no empty folder behind; the check creates and removes the folder, so a
  name no folder can have (a part past 255 characters) is still refused before a paid run, and
  `fetchCorpus` creates it only once the run has one package, not for an expired artifact (#295).
- Eight `lib/` exports nothing referenced are removed (`stagedPathsFromStdin`, `PROTOCOL_VERSION`, `loadCorpus`, `truncate`, `bullet`, `SUBTOPIC_STATUSES`, `ROLE_STATES`, `requestExample`), the architecture map's `gate.mjs` and `mcp.mjs` rows say what the code does instead, and a repo-hygiene test fails by name on an export nothing references; ADR-0012's `RETIRED_FLAGS` and `RETIRED_PROJECT_SKILL_DIRS` stay, allow-listed (#297).
- `new-project --force` and `decompose --force` keep what they replace as `<file>.bak-<date>[-n]`, as `brief --force` already did, through one `keepBackup` helper - scaffolding outside `research/` (AGENTS.md, .gitignore) under `research/backups/`, so the result still commits in phase 1, and nothing that is still exactly the template; `new-project --force` on a project whose ledger holds entries exits 2 and writes nothing - a different topic is a different project - and the hint without `--force` no longer offers it there (#301).
- `disclosure` refuses a non-integer, non-positive or repeated `--run` and a `--repository` that is not one OWNER/REPO with exit 3, before any request; a run whose every probe was refused with 404 no longer reads "Only the SHAPE of the run is public" but says nothing was readable and that a private repository and a missing run both answer 404, another refusal is named by its status, and run metadata refused with 403 or 429 (the anonymous rate limit) is NOT MEASURED, exit 3 (#303).
- `audit` continues a manifest record whose slug the current `makeSlug` no longer produces when it is the same topic - one holding the same topic text, or a record written before topic text was stored that is keyed by the old spelling of the topic or names it in its main audit - instead of starting a second topic at v0.1, so `--zip` and `--show` need no `--topic` afterwards; a record of another topic is never continued (#304).

## 0.9.5 — 2026-10-04

Forty-one entries under the freeze (ADR-0117), with scoped exceptions recorded by their
ADRs: bug fixes from the fourth
and fifth break-tests, from the architecture pass, the output-reliability audit, the gap audit
and the outside audit's rounds of 2026-10-03, and from three external reviews of the handoff
remedies, with the decisions they produced recorded as ADR-0133 to ADR-0140; one vendor update
(the tested Firecrawl CLI is 1.25.3); two internal reorganisations (the search session,
ADR-0135, and the run's exhaustion policy in `lib/credits.mjs`). The suite is 1603 tests,
offline.

- The suite's machine-readable result (`FETCHPROOF_RESULT_FILE`) names the failing tests beside their
  count, so two runs compare as sets: a count alone cannot show one test starting to fail while another
  starts to pass (break-test pass 5, 2026-10-04).
- When git refuses to read a repository that is there (`fatal: detected dubious ownership`), the
  handoff remedies say so and to fix that first, instead of "no git metadata, re-copy the corpus from the
  machine that has the repository" (found 2026-10-04 by the third external review).
- Without git on PATH, handoff's fallback walks the project's physical path for a `.git` entry (a
  junction's lexical parents are not where git looks) and reads `GIT_CEILING_DIRECTORIES` as git does:
  absolute entries only, resolved until an empty entry (found 2026-10-04 by the third external review).
- For a capture name a shell or git would read, the handoff remedies no longer say "quote it for your
  shell and prefix `:(literal)`" - cmd expands `%NAME%` inside double quotes - but have the operator list
  the names in `handoff-names.txt` and run `git --literal-pathspecs checkout HEAD
  --pathspec-from-file=handoff-names.txt`, which types no name (found 2026-10-04 by the third external
  review).
- The handoff remedies classify every affected capture name, not only the five the text lists: an
  unsafe sixth name got no note and the instruction to handle it "the same way" (found 2026-10-04 by
  the third external review).
- `handoff` asks git whether the project is inside a work tree before printing the runnable remedies:
  the walk up for a `.git` entry walked past a bare repository the project sat inside and printed a
  checkout git refused. Without git on PATH the walk remains, stopping at a `GIT_CEILING_DIRECTORIES`
  entry (found 2026-10-04 by the second external review).
- The handoff remedies print a capture path inside a git command only when it is letters, digits,
  `.`, `_`, `-` and `/` - the collector's own alphabet. Any other name is named but not printed as a
  command, with a note on how to type it (quoted for the shell, prefixed `:(literal)`): double quotes
  left PowerShell expanding `$copy` to nothing and git reading `[12]` as a glob, and either restored a
  neighbouring file and discarded its uncommitted work (found 2026-10-04 by the second external review).
- `createTempFolder` keeps its record deepest-first as it goes: a mkdir that failed part-way (ENOSPC
  on the third missing ancestor) threw before the sort that ordered the removal, and an ancestor the
  run had created was left behind, empty (found 2026-10-04 by the second external review).
- The handoff remedies recognise the enclosing repository: a nested decision project under
  `docs/decisions/` has no `.git` of its own and was told it had "no git metadata" and given no
  checkout command, although the repository above it restores its captures like any other tracked
  file (found 2026-10-04 by an external review).
- The altered-capture remedy no longer claims a dirty `git status` proves the committed copy is the
  fetched one (a capture committed altered and edited again is dirty too): the checkout is followed
  by handoff again, and the committed case points at `git log` for the commit that held the fetched
  bytes. Re-collecting with `--force` is no longer offered as a repair: a new fetch writes a new
  capture beside this one and the ledger still names this one (found 2026-10-04 by an external
  review).
- The handoff remedies quote a capture path that holds whitespace in every printed git command:
  unquoted, `git checkout HEAD -- research/raw/topic copy.md` is two pathspecs and restores two
  unrelated files, discarding their uncommitted work. The collector's own names hold none; a ledger
  rewritten by hand can (found 2026-10-04 by an external review).
- `createTempFolder` in the test harness records a folder as the run's only when its own mkdir created
  it: recording from the existence check before the mkdir let a folder another process created in
  between be removed at exit (found 2026-10-04 by an external review of the F3 fix).
- `handoff` gives a capture changed after its fetch its own remedy: restore it from the committed copy
  when the change is local to the checkout, else the collector restores or re-collects it. It got the
  push remedy ("something did not travel"), which sends the same bytes again when the change was
  committed and sends an operator to another machine when the fix was one `git checkout` away
  (break-test pass 4, F5b, 2026-10-04).
- The suite removes a temp folder it had to create: a `TMPDIR` naming a folder that does not exist yet
  is still created (a CI job exports `RUNNER_TEMP` before creating it), and the created chain now goes
  with the scratch at exit - only the folders the run itself made, each by a non-recursive rmdir, so a
  folder that existed or that holds somebody else's file is never touched (break-test pass 4, F3,
  2026-10-04).
- The `uncited-capture` warning says "was collected" only of a file the ledger records a fetch of; a
  file under `research/raw` that no fetch produced is named as such (break-test pass 4, F5a,
  2026-10-04).
- The suite's `requirePython` names the interpreter it rejected (`python3 3.8.10; the conformance
  runners need 3.11+`) instead of "no python or python3 on this host" whatever was found
  (break-test pass 4, F2, 2026-10-04).
- `verifyLedger` refuses a ledger entry that names a source sibling without its `sourceSha256`
  (`body-unmodified/unhashed`) instead of skipping the check as it does for the first ledgers'
  hashless captures: a rechained entry could name an altered sibling and pass (break-test pass 4,
  F4, 2026-10-04).
- The installer's tree walks skip `__pycache__`: the conformance runners' Python bytecode cache was
  deployed with the kit and `doctor` then reported the deployed kit as stale on every machine that
  had run the suite first (break-test pass 4, F1, 2026-10-04).
- `doctor`'s committed-key scan skips `research/raw` at any depth, not only the root's: a nested
  decision project's captures are page content like the root's, and CI had scanned the second gap
  audit's corpora and reported a Google page's source sibling (ADR-0140), which carries Google's own
  public Maps keys, as a committed `google-api-key` (found 2026-10-04 by the archive-tree leg).
- The text a capture was converted from is kept beside it as `<capture>.source.html`:
  Firecrawl's `rawHtml` (asked for beside the Markdown, at no extra credit), the keyless
  transport's decoded HTML, the browser's rendered DOM. The ledger entry names and hashes it
  and `verifyLedger` checks it like the capture, so an edited source is refused; it is never
  a capture itself. Until now the converted Markdown was all the corpus kept, so a
  conversion defect (G3) was permanent and the ledger certified it (ADR-0140, gap audit
  2026-10-03, rank 3). The review of that change: a source given and not kept is named on the
  ledger entry as `sourceOmitted` (over the size cap, a sibling with other content, a sibling
  name that cannot be written), the fetch is ledgered even when the sibling cannot be written
  (a planted link had left an orphan capture), and a `*.source.html` no entry names is a
  `source-unnamed` corpus problem.
- A Firecrawl scrape is a live fetch: the adapter passes `--max-age 0`, because the vendor
  serves a cached copy up to two days old by default and a capture stamped `retrieved: today`
  could be yesterday's page - a `--force` or `--refresh-days` re-fetch meant to see a change
  could not. A cached answer, if the vendor sends one anyway, is written into the capture's
  front matter (`cacheState`, `cachedAt`) and the ledger entry (ADR-0139, gap audit
  2026-10-03, rank 2).
- A table row written after a blank line is recorded, not dropped: a blank line ends a
  Markdown table (GitHub renders the rows after it as prose), and `parseTable` had dropped
  them in silence, so a blocking unknown written below a blank line left the gate, which
  printed PASS. Every row-shaped line between a table's end and the next heading is now a
  `table-split` problem naming its line, and `hygiene` fails it; a second table with its own
  header is not one (gap audit 2026-10-03, rank 1). The review of that change made the scan
  run to the end of the table's section (a deeper heading does not end it), skip fenced code
  and HTML comments, ignore a lone separator, and name a second table with a malformed
  separator once, as that.
- The browser transport reads the origin's HTTP status and final URL from Chromium's own net
  log (`--log-net-log`, written to a private folder the guard child deletes after reading):
  an origin's 403 page had been graded `full`, because `--dump-dom` reports no status and
  the collector's >= 400 rule reads a number. A non-2xx answer is now a failed fetch as it is
  on the keyless transport, a redirect into this machine's network is refused, a capture
  carries `statusCode` as a number and the URL it ended on, and a render whose log gave no
  status - an older Chromium, a log that could not be written - is graded `partial` naming
  the unobserved status, never guessed from the page's text (ADR-0137, output-reliability
  audit G5, 2026-10-03).
- Two decisions recorded from the output-reliability audit: one page's identity is its host
  and path and the merge of spellings stands (ADR-0136, its G6); a browser capture records the
  origin's HTTP status from Chromium's net log, or is graded partial saying it could not
  (ADR-0137, its G5; the transport change is the bullet below). `AGENTS.md` gains an
  "Orchestrator facts" section for an agent that plans and delegates work here.
- A fetched page is decoded in the charset its server declared (a byte-order mark first), so
  a `windows-1252` page keeps its euro sign where every body had been read as UTF-8 and the
  capture's hash then proved a page the server never sent; a label the decoder does not know
  falls back to UTF-8 and the keyless capture is graded partial naming the charset; a legacy
  label over bytes that are valid UTF-8 is read as UTF-8 (output-reliability audit G7,
  2026-10-03). The review of that fix found four readings to correct: bytes that are not
  valid UTF-8 under a UTF-8 label, or none - the page whose charset is named only in a
  `<meta>` tag - were still silent U+FFFD graded full, and are now a named fallback graded
  partial; a UTF-16 label over an 8-bit body (no byte-order mark, no NUL byte) decoded to CJK
  garbage with no fallback, and is now read as UTF-8; an unknown label over pure ASCII was
  graded partial though the decode was exact, and a stray quote (`charset="utf-8`) reached
  the decoder as part of the label; and `boundedText`, the JSON reading, had started to
  honour a legacy label where RFC 8259 makes JSON UTF-8 - it reads UTF-8 again.
- Which of two same-day evidence rows for one URL is current follows the fetch ledger, as the
  collector already decided it, instead of the rows' order in the table: with A fetched, then
  B, then A again, the gate had said B superseded A, and reordering two rows changed the
  verdict (output-reliability audit G4, 2026-10-03). The review of that fix found the
  order still read the editable table cell first, so one edit to an older row's date failed
  the gate on the genuinely newest row; both rows are now ordered by their captures' dates.
- Freshness is judged by the capture's own date, not the hand-editable table cell: editing an
  evidence row's Retrieved date alone had removed its stale warning while the capture on disk
  kept the real date. `unknown-closure` ages a row by its capture (the cell is the fallback
  when the capture carries no date), and `hygiene` warns `date-mismatch` when the two name
  different days (output-reliability audit G8, 2026-10-03). The review of that fix found a
  row with a blank Raw cell judged by the URL's latest capture - a later fetch it never read -
  so it borrowed that fetch's date, lost its stale warning and drew a date-mismatch with the
  wrong remedy; a row is judged by the capture it names, or by its cell when it names none.
  A future date in the capture now fails `future-date` as one in the cell does, and the
  stale hint's "fresher capture" is found by capture date.
- A table row whose ID is mistyped (`U_99`, `E_7`, a subtopic without its letters-dash-number
  form) is a hygiene FAIL naming the file, the line and the form, where it had silently
  vanished from the corpus - no unknown, no problem, no finding - and a blocking question with
  it (output-reliability audit G2, 2026-10-03). The review of that fix found an empty ID
  cell kept silent on a row that holds a URL, a finding and a capture - the typo's twin; a
  row empty in every cell stays silent, one with content is recorded.
- A package's `buildAuthorized` requires the brief to be complete and current: every judged
  section present and answered, and a stamped brief drafted from the corpus as it is now. A
  drafted brief with no review sections had been approved (a missing section holds no TODO),
  and one whose evidence changed after the draft had stayed authorized. A brief with no draft
  stamp - every brief authored before ADR-0055 - keeps its approval, its currency unchecked
  (output-reliability audit G1, 2026-10-03). The review of that fix found the stamp anchored
  to the end of the file, so a line appended after it - the `Reviewed by: agent` line - made
  a stale brief read as unstamped, re-approved the build and silenced `brief-stale`; the stamp
  is found wherever it stands, and text after it is an edit. The unchecked approval is no
  longer silent either: `hygiene/brief-unstamped` warns on a drafted brief with no stamp and
  names the redraft that stamps it (ADR-0138, which records the compatibility choice).
- The keyless and browser transports' HTML conversion keeps comparison text inside list
  items, table cells and headings: `x &lt; 5 and y &gt; 2` had come out as `x 2`, and a link
  label inside an item lost everything from its `<` to the item's end, because the block
  pass decoded entities and the page-level pass then stripped the decoded `<...>` as a tag.
  Entities are decoded once, at the end (output-reliability audit G3, 2026-10-03). The
  review of that fix found a link's label still decoded on its own before the tag-stripping
  pass, so `<a>limit &lt; 10 and burst &gt; 2</a>` in a paragraph came out `[limit 2](/x)`
  and `&amp;lt;` was decoded twice; the label is no longer decoded apart, a `&nbsp;`-only
  link is dropped in a list item as in a paragraph, and `&#38;lt;` decodes once, to `&lt;`.
- A search provider whose `search()` throws is a failed search that says so (`<provider>
  threw: <message>`), degraded and recorded like any other, so the run and its accounting
  finish: re-thrown, it ended `research` and `decompose` mid-run, and the searches paid for
  before it never reached the usage row, which is written at the end - `--status` would have
  under-counted real spend (found 2026-10-03, probing; no adapter throws by contract today).
  The review of that guard found an `async search()` slipping past it: the Promise reached
  the `ok` test as a failure with no error text, and its rejection ended the process after
  all. A Promise-returning adapter is now a failed search saying adapters are synchronous,
  and a thrown value that cannot be rendered as text is named as such.
- The search session (ADR-0135) was probed with hostile inputs the day it landed, and three
  things it did not say by name it now does: a provider's `null` row, or results that are not
  an array, end neither `research` nor `decompose` (both had died on `row.url`, research also
  on `.some`); a session built with no provider at all is a named failed search, not a
  TypeError; and a not-ready provider anywhere in a merge is refused before anything is
  spent, not only one on the search side. None is reachable from the CLIs with today's
  adapters and selection (2026-10-03).
- The standing protocol's commit report (rule 2, `AGENTS.md` and the scaffold's template)
  takes two devices from Anthropic's careful-coding skill: each verification claim carries
  one of three status words - verified, untested, expected - and a mistake is reported in
  six fields - mistake, where, impact, cause, fix, verified. The rest of that discipline the
  protocol already carried; the skill itself is not shipped (it is phase-2 discipline, and
  the freeze, ADR-0117, is not lifted for a second installed skill).
- The tested Firecrawl CLI is 1.25.3 (from 1.25.2): the release is one fix, `--objective`
  optional for alexandria feedback (firecrawl/cli#301), with nothing on scrape, search or
  `--status`; its output was captured from the real CLI anyway (three credits) and is read
  unchanged by the adapter's parsers (`fetchproof/test/fixtures/*-1.25.3.*`). `doctor`, the
  install line and the workflows' install spec name 1.25.3.
- Internal: one search session (`lib/search-session.mjs`, ADR-0135) owns how a query is put to
  the search providers - the merge, the one degrade to the fetch provider, the rate-limit
  patience, the meters, the failure rows and the refuse-before-spend readiness gate - and
  `research` and `decompose` both ask it; each had carried its own copy, and read side by
  side the copies had drifted in six places. What moves with it, deliberately: `decompose`
  now refuses a search provider that cannot run before anything is spent (only its CLI had),
  logs `searched` / `search found N` / `search failed on every provider` as `research` does,
  and its usage row names the paying provider under a merge, counts every failed ask in
  `searchFailures` and only an answered degrade in `degraded`, as `research`'s does; in
  `research`, usage a provider reports on a failed ask is counted whether or not the degrade
  answers (today's providers report none), and a search that failed without degrading counts
  in `searchFailures` as it already did per provider.
- `doctor`'s hand-on check resolves a relative previous hooks folder from the repository's
  top level, where git runs its hooks from; from a subdirectory it had called a working
  `.custom-hooks` missing, with the unset as remedy (outside audit, fourth round, 2026-10-03).
- The running collector and the reopened corpus agree on the current capture in two more
  cases: a refetch whose bytes match an earlier capture (A, B, A again) makes that reused
  capture current again in the run as on reopen, and a direct capture of a URL stays current
  over a redirect alias of it through the refresh, as the reopen already had it (outside
  audit, fourth round, 2026-10-03).
- `doctor`'s hand-on check reads the recorded folder the way the hooks do, with git's
  `--type=path`, so a value written `~/custom-hooks` resolves to the folder that runs; the raw
  value had it reported as missing, with an unset as the remedy that would have removed a
  working hand-on (outside audit, second round, 2026-10-03).
- A collector whose snapshot predates another writer's captures now sees the last of them as
  current, on the same date by the ledger's order and then by revision: the refresh under
  the lock read without the ledger's rank and remembered each capture as current in filename
  order, so the reopen fix of the same day was undone during a run - `.r9.md` as the cache hit
  where the disk held `.r12.md` (outside audit, second round, 2026-10-03).
- `doctor` warns when the hooks folder the install replaced - what every kit hook hands on to
  (ADR-0112) - is another copy of this kit's gate, or no longer exists, and names the
  one-line remedy (ADR-0134). On the maintainer's machine that folder was the previous
  implementation's own `githooks/`: every commit ran two gates and the older one crashed and
  failed open while doctor said READY (2026-10-03).
- Internal: a run's exhaustion policy (switch or stop) lives in `lib/credits.mjs`, `canSearch`
  beside the other transport capabilities in `lib/transport.mjs`, and one line-ending fold in
  `lib/core.mjs` serves the capture body, the scaffold-template comparison and the brief's
  draft stamp; the last two now fold a lone CR as well as CRLF, so a brief holding a lone CR
  reads as hand-edited once until re-stamped (ADR-0133, from the architecture pass of
  2026-10-03).

## 0.9.4 — 2026-10-03

Fifteen entries from the fourteen pull requests after 0.9.3 (#212 to #225): bug fixes under the
freeze (ADR-0117), the licence (ADR-0130), four decisions (ADR-0127 to ADR-0129, ADR-0131), the
README rewrite and `QUICKSTART.md`. Tagged `v0.9.4` on GitHub on 2026-10-03 at `f5d581a`, with
release notes generated there. At that commit `KIT_VERSION` still read 0.9.3 and this changelog
had no entry for 0.9.4, so from that release (published on GitHub on 2026-10-03) until 0.9.5
the tag and the constant disagreed, against ADR-0116.
This entry records the release after the fact; the tag stays where it was made, and 0.9.5 is
the first release cut by the rule again.

- Reopening a corpus keeps the LAST same-day capture of a URL current. The index broke a
  tie on the retrieval date by filename order, so twelve same-day revisions reopened with
  `.r9.md` current (it sorts after `.r12.md`) and a page re-titled "API v10" reopened under
  its "API v9" capture; the collector's own run had it right and the disk disagreed with it.
  Same date: the ledger's order decides, then a higher revision of the same name (outside
  audit, 2026-10-03).
- `decompose.mjs` refuses a ledger that cannot record a fetch before it asks any provider,
  as `research.mjs` has since ADR-0122: on a damaged ledger phase 0 made four searches and
  one fetch, spending, before the refusal came from inside the collector (outside audit,
  2026-10-03).
- The README, AGENTS.md, the project template, CONTEXT.md and the gate's own fix lines no
  longer say that `git commit --no-verify` is recorded in `research/overrides.log`: git skips
  the hook, so nothing can record it, as `checks.mjs` has said since ADR-0035. The other two
  overrides are recorded as before (outside audit, 2026-10-03).
- A repository-local `core.hooksPath` is detected from any subdirectory of the repository,
  by `install-hooks.mjs`, `doctor` and preflight alike: the probe looked for `.git` beside
  the working directory and reported nothing below the root, so a nested decision project
  and an install run from a subfolder missed the displacement warning (outside audit,
  2026-10-03). The map's `machine.mjs` row, broken across three lines with its first cell
  separator missing, is one row again.
- `install-hooks.mjs --dry-run` writes nothing on any path. It read the flag after the role,
  the posture and the uninstall had already run, so `--dry-run --role builder --fail-closed`
  saved both and `--dry-run --uninstall` removed the installed commit gate - a preview that
  disabled the enforcement the operator relied on (outside audit, 2026-10-03). Every preview
  now says what it would do and touches neither git config, the machine config nor the
  settings file.
- `install-hooks.mjs` reports, at install time, a repository-local `core.hooksPath` in the
  directory it is run from - what husky, lefthook, simple-git-hooks and pre-commit set, which
  displaces the machine-wide gate in that repository - on stderr with the remedy, and still
  installs (ADR-0131). The installer had read and written only the global path and said
  "installed" from inside such a repository; the displacement was found at check time, by
  `doctor` or preflight, if at all (outside review, 2026-10-02).
- A test that needs a file symlink reports `UNSUP` where the host refuses to make one,
  instead of going red: on Windows a file symlink needs Developer Mode or an elevated shell,
  and five tests made one unguarded, so the collect group read `FAIL ... EPERM` on such a
  machine while the code under test never ran (outside review, 2026-10-02). The harness's
  `requireSymlink` names the privilege as the reason, like a missing Python (ADR-0108); CI's
  Windows runner has it and still runs the tests. The root README now links the reading
  map, `docs/README.md`, from its Documentation section.
- A plan query whose `why` names unknowns that are all CLOSED is not searched again
  (ADR-0127): a search has no cache, so every run of a finished project paid it - found
  running the kit five times over MoonAliza's seven projects, where one query would have
  cost two credits a run forever. The skip is said on the terminal and in the results, the
  dry run previews it, and `--force` runs it as it re-fetches a page.
- The keyless transport's failure quotes the server's own reason beside the status - a
  JSON `message`, an HTML title or the first line of a text body, one line and bounded -
  so a refusal explains itself in the ledger and on the terminal. A github.com page had
  been recorded as `HTTP 403` alone; the body named the refuser (a sandbox proxy, not
  GitHub), and it took a second tool to learn that
  (`docs/decisions/2026-10-02-github-plain-fetch-refusal`, 2026-10-02).
- The secret scan treats a binary as a binary (ADR-0128): a file with a NUL byte in its
  first 8000 bytes is skipped and counted in the coverage line, in `doctor` and in the
  package validator, instead of having credential patterns matched against an executable's
  string table. `doctor` run on a Windows home folder had reported fourteen committed keys,
  every one the PEM marker OpenSSH and libssh2 parse or random bytes spelling `sk-`
  (2026-10-02). A `.pem` is text and stays caught.
- The front page `README.md` is rewritten as a structured guide: how it works, requirements,
  install, the five-minute try, a real project step by step, working with Claude Code,
  Gemini CLI and other agents (with a MoonAliza example), the builder handoff, keys and
  cost, the GitHub collector, a command reference, the machine configuration, and a
  troubleshooting table. The kit reference (`fetchproof/README.md`) is unchanged apart
  from the links into it.
- A local run stops when Firecrawl reports its credits exhausted (ADR-0129, superseding the
  default of ADR-0086): the remaining searches and pages are reported `uncollected`, never
  failed, the summary says what is left, and the CLI prints the decision - top up and run
  the same command, or run it with `--fallback` - and exits 2. `--fallback` keeps the old
  switch to browser or http-keyless; the unattended collectors (`collect.yml`,
  `live-collection.yml`) pass it. `--no-fallback` still means the default. One flag added
  under the freeze, by that ADR.
- `QUICKSTART.md`: the two-minute setup through the MCP server - the kit on the agent's
  machine, one Actions token in the agent's own settings file, the Firecrawl key kept in
  the repository's environment - then one prompt, and the four-step loop the agent runs
  (`collect`, `fetch_corpus`, review, a targeted `collect` for what is missing). Linked
  from the front page.
- A capture is written with LF line endings only, whatever the transport received
  (2026-10-02). The scaffold's `.gitattributes` makes git store every capture as LF, so a
  keyless capture written with the CR bytes a server sent hashed one way on the collector
  and checked out another way on every other machine, failing handoff on a capture nobody
  had touched.
- Licensed (ADR-0130): the code, tests and documentation under the PolyForm Shield License
  1.0.0 - install, run, modify and distribute for any purpose except a competing product -
  replacing "all rights reserved", which the README's own install instruction contradicted.
  The captured pages under every `research/raw/` are excluded by `NOTICE`, `REUSE.toml`
  and a `LicenseRef-Captured-Page` marking: copyright stays with their owners, no licence
  is granted over them, and no fair-use claim is made.

## 0.9.3 — 2026-10-02

Nine bug fixes under the freeze (ADR-0117) and one vendor update, all from the third
break-test and from running the kit on its own decision project the same day. Nothing new
is added.

- The Firecrawl adapter reads the first complete JSON value in the CLI's stdout, whatever
  is printed around it - a banner with a bracket before it, a credit receipt after it - and
  `scrape` refuses an exit of 0 that printed nothing, no readable JSON, or a page with no
  text, as a named failure. Each of those had become a "collected" capture holding 0
  characters, with a ledger entry and an evidence row behind which there was no page
  (break-test pass 3, 2026-10-02, with a fake CLI on PATH; the 1.25.0 CLI prints credit
  receipts, so the trailing case is one release away).
- A page whose text exceeds the capture size limit (10 MB) is a failed fetch, named with
  its size and the limit, and nothing is written: the collector had accepted a 40 MB
  answer as a capture, a ledger entry and an evidence row that the corpus reader then
  refused as `capture-too-large`, blocking the gate (break-test pass 3, 2026-10-02).
- A Firecrawl CLI of an unsupported major is refused with its sentence and exit 2: the
  refusal carried the code `CLI_INCOMPATIBLE` but the named-refusal set did not know it,
  so `research.mjs` printed it under a stack trace and an object dump with exit 1, which
  reads as checked and wrong (break-test pass 3, 2026-10-02).
- `doctor` judges the installed Firecrawl CLI the way the run does: an unsupported major
  is a fail with the remedy on a collector that needs it (information on a builder or a
  keyless collector), a newer minor passes and names the tested version. It had printed
  `pass 2.0.0` for a CLI the run then refused before spending (break-test pass 3,
  2026-10-02).
- `citations/quote-too-short` warns under three words AND under 40 characters, across the
  fragments (ADR-0126): two rows of the kit's own decision project quoted a 130-character
  dependency map - one whitespace-separated "word" - and were warned as anchoring almost
  nothing, which was false of a quote that anchors one exact line (2026-10-02).
- A page is a cache hit under any spelling of its URL - `www.`, a trailing slash, a
  fragment, http for https - and a plan that names one page in several spellings fetches it
  once, naming the other spellings as skipped. The cache looked a URL up by its exact
  spelling, and the plan's own URLs were never compared with each other, so such a plan
  paid for the page once per spelling, with a ledger entry and a row each (break-test pass
  3, 2026-10-02).
- `doctor` run from the deployed kit itself says the deploy was not measured (`info`, with
  the command that does measure) instead of `pass ... matches this tree`: a tree compared
  with itself always matches, and a line appended to the deployed `lib/core.mjs` passed that
  way. The drift is measured against the home the install state recorded, which the message
  already named (break-test pass 3, 2026-10-02).
- `--force` on a page that comes back byte-identical records the fetch in the ledger and
  lets the row that cites the reused capture stand, saying so in the reason; it had appended
  a second row that superseded the first, so every unknown citing unchanged content failed
  `evidence-supersession` and had to be re-cited for nothing (break-test pass 3, 2026-10-02).
  A changed page is still a second capture with a row of its own.
- The collector's refresh before every fetch reads only the captures its snapshot does not
  hold and sketches none of them (`readCaptures(root, { known, sketches })`), and a capture
  is remembered once: it had re-read, parsed and MinHash-sketched every capture on disk
  inside the lock on every fetch, and pushed every entry into the index again. Per-capture
  cost at 400 rows: 74 ms before, 13 ms after; a 2000-page run had spent 41% of 585 s
  sketching pages it had already indexed (break-test pass 3, 2026-10-02).
- The tested Firecrawl CLI is 1.25.2 (from 1.24.6): its `--status`, search and scrape output
  were captured from the real CLI and read unchanged by the adapter's parsers before the move
  (`fetchproof/test/fixtures/*-1.25.2.*`; `docs/decisions/2026-10-02-firecrawl-cli-1-25`).
  The scrape receipt the 1.25.0 changelog introduced goes to stderr, stdout stays one JSON
  value; search's `data.tools` is now populated and reaches no result. `doctor`, the install
  line and the workflows' install spec name 1.25.2.

## 0.9.2 — 2026-10-02

Two bug fixes under the freeze (ADR-0117), found the same day 0.9.1 was cut: one by
running the kit on MoonAliza, one by the second break-test. Nothing new is added.

- A page whose fetch redirected is a cache hit under the URL the plan asked for. The capture
  index (`readCaptures`, `rememberCapture` in `lib/corpus.mjs`) also answers to the asked-for
  URL, read out of the capture's command line; it had known only the URL the bytes came
  from, so every later run fetched the page again, paid for it, and appended it to the ledger
  and `EVIDENCE.md` a second time as a "first capture". Found running the kit on MoonAliza
  (2026-10-02): two docs.github.com pages, every run.
- `handoff` refuses a corpus whose `research/EVIDENCE.md` is absent or holds no evidence
  table (`handoff-evidence-missing`, `handoff-evidence-unparsed`), with the "did not travel"
  remedy, and its OK line counts the evidence rows beside the ledger entries. With no rows
  there were no citations, so "every cited capture on disk" held vacuously and handoff
  said OK - over an absent table, a binary one, and one whose header a filter had
  rewritten (break-test, 2026-10-02).

## 0.9.1 — 2026-10-02

Bug fixes under the freeze (ADR-0117), from two break-tests, an arena and real use on
MoonAliza; six decisions recorded as ADR-0120 to ADR-0125. Nothing new is added; what the
kit promised is now true on more machines - a host with a template dir or a posture config,
a tree unpacked under another repository, a Chrome that phones home - and its suite says the
same thing on all of them.

- The browser guard survives a CONNECT the browser resets while the guard answers it: the
  socket had no error listener on the dropped and refused paths, and an ECONNRESET killed the
  guard child mid-render ("the browser exited null" on three CI legs, 2026-10-02).
- The browser guard drops every request made before the page asked for has been requested
  (ADR-0125): CI's Chrome stable preconnected to `www.gstatic.com` before the page, a host real
  pages use too, so the service-host list could not settle it; the order can.
- A `FETCHPROOF_RESULT_FILE` that cannot be written makes a green `selftest.mjs` run exit 2, where
  it exited 0 and left CI's summary reading "crashed before reporting" beside a green step.
- `selftest.mjs` refuses below the Node floor before any test runs (exit 2, naming the floor), where
  on Node 20 it ran and reported 28 red tests each saying "this kit needs 22 or newer".
- The drafted finding keeps an underscore inside a word: `return_run_details` had been drafted as
  "returnrundetails", a parameter no page carries, and a quote copied from the draft could never
  be found in the capture (found running the kit on MoonAliza, 2026-10-02).
- The browser guard drops Chromium's own service traffic (ADR-0124). Rendering a plain page,
  Chromium 141 made nine connections no page asked for - the component updater's clock, the
  default-search preconnect, `accounts.google.com`, the Cloud Messaging check-in and push
  channel - and the guard carried them as external; on a no-network host the last of them
  became a LIVE test's verdict. A request to one of `BROWSER_SERVICE_HOSTS` is now answered
  403, logged `dropped`, and never judged, carried or counted as a refusal; the page asked for
  is exempt by host and port. Flags and profile preferences were measured first and left most
  of the traffic.
- `selftest.mjs` describes the kit, not the machine (ADR-0123): the run gets a scratch home and
  loses every `FETCHPROOF_*` variable but the ones that describe the host or the run, and
  the vendor keys. The tests that spawn kit commands read the operator's machine config, deployed kit and
  Firecrawl login, so a `strict` posture config turned 18 tests red, `role: builder` 7, and a
  Firecrawl CLI installed and not logged in turned two `cli` tests red that a `transport:
  http-keyless` config had been hiding. Those two now run on a PATH without the CLI. Fixture
  repositories are initialised with an empty `init.templateDir`: a host whose global git config
  names a template with hooks (what `pre-commit init-templatedir` writes) turned 9 hook and
  handoff tests red.
- `selftest.mjs` no longer calls a run with zero failures a red suite. When every blocker is a
  test the host could not run (no Chromium, no Python), it ends "No test failed. N tests could
  not run on this host, and an incomplete run is not a pass (ADR-0108) - this is not a red
  suite", names `FETCHPROOF_ALLOW_UNSUP=1` for a local run, and still exits 1. "A red suite
  stops work" is the standing protocol's stop-the-line sentence, and an agent that read it
  over "0 failed, 2 unsupported" stopped a whole break-test at its baseline (2026-10-02).
- The collector refuses to spend on a ledger whose chain is broken (ADR-0122). A ledger that
  parsed but whose hashes no longer linked was appended to without a word, so a run paid for
  fetches that `handoff` and `preflight` then refused with the rest of the chain.
  `assertAppendable` now refuses a broken chain (`LEDGER_CHAIN_BROKEN`) beside an unparsed
  line and a torn tail, `runResearch` asks it before the first fetch - dry runs included -
  and `research.mjs` prints it as a sentence with exit 2. The remedy restores the ledger that
  verified; the kit never rewrites a hash (arena break-test #198, F-1-2).
- A posture key that is present and not of its type resolves to its restrictive state
  (ADR-0121): `"failOpen": "false"` is fail-closed, `"evidencePolicy": "STRICT"` is strict,
  `"editGate": {"mode": "HARD-BLOCK"}` is hard-block, as `role` already resolves to
  `unknown`. `doctor` names the key and the state it resolved to (`config-ill-typed`), and the
  hook's sh posture reader agrees: it looked for the bare word `false`, so a quoted `"false"`
  read as fail-open. Absent keys keep their defaults (arena break-test #198, F-2-1).
- `editGate.settingsPath` is taken from the machine config only when it is a non-empty string;
  anything else falls back to the runtime anchor, as every other wrong-typed key does. It was
  the one key `shape()` still passed through raw, and `{"editGate":{"settingsPath":42}}` in a
  hand-edited config reached `path.dirname` and killed `install-hooks` - the command whose job
  is to bind the gates - with a raw `ERR_INVALID_ARG_TYPE` stack (arena break-test #198,
  2026-10-02, redone on main; the sibling of the `skillRoots` check).
- `install-hooks --dry-run` reports the refusal the real run would give. On a machine where
  the kit was not deployed it printed "would set core.hooksPath=..." and "would register in
  .../settings.json: ..." and exited 0, while the real run refused both gates and exited 1:
  `installCommitGate` answered the dry run before its deployed-hook check, and
  `installEditGate` exempted the dry run from its own. Both previews now carry `ok: true`,
  and the CLI tests `ok` before `dryRun`, so a refusal prints as a refusal with the real
  run's exit code. The sibling of the 2026-09-29 `install --dry-run` prune fix, never swept
  to (arena break-test #196, 2026-10-01, redone on main).
- `research.mjs` names the refusals the kit wrote instead of re-throwing them. A torn ledger
  tail - what an interrupted collection leaves behind - printed its own remedy under a source
  line, a caret, six frames and Node's version footer, and a damaged chain dumped its internal
  `problems` array as an object literal; both exited 1, which this kit reserves for FAIL,
  checked and wrong. `NAMED_RUN_REFUSALS` in `core.mjs` is the four codes (LEDGER_DAMAGED,
  LEDGER_TORN_TAIL, LOCK_HELD, LOCK_STUCK), answered with their message and exit 2, as
  `prior.mjs` and `doctor --fix-arity` already answered them (break-test 2026-10-01, PR #193,
  redone on main).
- A lock the kit judges stale and cannot remove is a named refusal (`LOCK_STUCK`), not a
  livelock. The failed removal fell through to `continue`, which skipped both the deadline and
  the sleep, so a read-only `research/raw` holding a dead pid's lock - or a `.fetches.lock`
  that is a directory - spun at 100% of a core forever, printing nothing and unreachable even by
  `--report-on-signal`, because a synchronous loop never returns to the event loop. The held
  case is coded `LOCK_HELD` too (break-test 2026-10-01, PR #193, redone on main).
- `skillRoots` is checked as a list of paths, not only as an array. A number or a null left in
  a hand-edited machine config reached `path.join` and killed `doctor` with a raw
  `ERR_INVALID_ARG_TYPE` stack - the one command whose job is to name every problem and print
  its fix. An entry that is not a path is dropped, and with nothing left the documented defaults
  are in charge (break-test 2026-10-01, PR #193, redone on main).
- `fetchFailure` cuts a URL to its host in the failure's own message, not only in its cause.
  Node throws some refusals with no cause and the whole URL in the message - a URL carrying
  credentials, one that will not parse - so a signed URL in a plan was printed to the terminal
  and written into `research/raw/.fetches.jsonl` as that entry's error: the file that must
  travel, in the one directory `doctor`'s secret scan excludes (break-test 2026-10-01, PR #193,
  redone on main).
- A quote anchor no longer misses a passage over a character nobody can see. Unicode's format
  characters - the zero-width space a docs site puts inside a heading's anchor link, a soft
  hyphen from a PDF extractor, a word joiner - survive NFKC and `\s`, so
  `[quote: ## Bundled skills]` was quote-not-found against the heading that displays it, in a
  capture this repository holds. `normalizeForMatch` drops `\p{Cf}` on both sides, which can
  only shorten what is searched for, so an invented passage stays invented (break-test
  2026-10-01, PR #193, redone on main).
- The extractor's `comparison-row` rule is three linear scans, not one backtracking regex.
  `\b(plan|tier)\b.*\b(month|year|user)\b.*\d` was quadratic in a table row's length, and a
  row's length is the captured page's own doing: a 309 KB row, the size of a line this
  repository's corpus already holds, took 15 s in `firstFinding`, which the collector runs over
  every page. The same row now costs milliseconds, and the rewrite is pinned against the old
  pattern over 4,000 generated rows (break-test 2026-10-01, PR #193, redone on main).
- In the kit's own checkout a commit staging anything under `fetchproof/` is allowed
  only when the suite is green (ADR-0120, which lifts the freeze for this one check). The
  commit gate runs `bin/selftest.mjs` and reads its result file: an unsupported test is
  not red, a runner that produced no result is a block, and a docs-only commit owes
  nothing. The gate says the suite is about to run, strips git's hook environment from it,
  and stops it after 20 minutes; the hook widens its watchdog to 1500 s there. Found by committing twice on a
  red suite in one afternoon, both times from a chain that misread the exit code.
- The render timeout starts at the browser's first request through the guard, and the
  launch is allowed as long again (ADR-0119). On the CI runners Chromium's process startup
  took 4 to 43 s before any request, out of the render budget, so the page was killed
  before it had been asked for. A timeout now says what the launch cost.
- The guard records every request it carried and reports the ones still unanswered when
  the render ends. A page Chromium printed before every load was answered, or at its
  deadline, is graded partial and names those loads, or says every request had been
  answered and the wait was inside the browser; a refusal's message carries the same note.
- Chromium is given its own deadline (`--timeout`), ten seconds under the transport's kill
  timeout. With the virtual-time budget alone, one resource that never answered froze the
  budget, so headless never dumped and was killed with nothing to show: the intermittent
  "did not finish rendering" on CI, reproduced with a page whose image never arrives. At
  the deadline Chromium dumps the DOM it has, so such a page is captured as it stands.
- The browser transport judges a timeout by what Chromium printed, not by its exit: a whole
  DOM dump after the render timeout is the render, a dump holding the guard's refusal is
  the refusal, and a timeout with no dump names the last thing Chromium said on stderr.
  Found on CI, where the suite's first Chromium launch ran its 45 s out three times in one
  afternoon with the dump and the cause thrown away.
- `makeSlug` never returns a name Windows reserves (`con`, `aux`, `lpt1`, ...): such a
  result is prefixed `name-` inside the slug alphabet, on the fallback path and after a cut
  too. Latent: no caller hands a bare slug to the filesystem (break-test PR #188).
- `runChecks` appends findings one at a time. The spread passed every finding as an
  argument, and a corpus of about 66,000 evidence rows pushed one check past the engine's
  limit: preflight, doctor, brief and audit died with a raw RangeError instead of a verdict,
  and the commit gate answered internal error (break-test PR #188).
- `tolerateClosedStdout` answers the callback of every write it drops. The write that
  replaced stdout's after EPIPE returned without calling back, and `exitAfterFlush` waits on
  exactly that callback: `selftest.mjs | head -n 1` finished green, then exited 13 on an
  unsettled top-level await after its result file had recorded 0 (break-test PR #186).

## 0.9.0 — 2026-10-01

The first tagged release. Fetchproof is feature-frozen from here: changes are bug fixes,
until a new ADR lifts the freeze for a named item (ADR-0117).

**What it is.** A zero-dependency Node toolkit that makes research a blocking phase before
an agent builds anything:
- unknowns are named in a contract (`research/DISCOVERY.md`);
- primary pages are fetched into a hash-chained, append-only ledger;
- claims are tied to quotes the gate finds in the captured pages;
- a commit gate refuses product code until preflight passes;
- the result is handed to the builder as `research/BRIEF.md`.

**Collection.** Firecrawl (metered), a keyless HTTP transport, and a local-Chromium browser
transport, with SerpAPI, SearXNG and DuckDuckGo-lite for search. Remote collection runs on
GitHub Actions (`collect-remote`, with `--run-id` to pick a run up again).

**Hardening in this release.** Dozens of break-test rounds. The latest:
- the commit hook judges a commit even when `git diff` fails;
- every hook git knows hands on to what git would have run without the kit (ADR-0112,
  ADR-0113);
- `install` refuses to mirror into a folder that is not a kit (ADR-0111);
- the keyless fetch judges the address it connects to, closing DNS rebinding (ADR-0114);
- the browser transport renders through a guard proxy the kit runs, so every request Chromium
  makes - redirects, script navigation, meta refreshes, images, frames - is judged before it is
  sent (ADR-0118);
- writes retry a rename Windows holds for a moment.

**Found by a cold end-to-end trial.** A fresh agent with only the docs took a real question to
PASS and a brief. On the way:
- a Firecrawl CLI with no key now fetches while the keyless route searches for it, because
  Firecrawl stopped answering keyless searches;
- quotation marks around a `[quote: ...]` passage no longer make it fail;
- the walkthrough gained the step where findings are rewritten.

**Found by break-test PR #185, redone here.**
- identifiers - slugs, file names, ids, dates - sort by code unit on every machine; they
  sorted by the machine's locale, and two machines listed one corpus in two orders;
- the edit gate answers a terminal stdin at once instead of waiting for input forever.

**Supported.** Linux and Windows, Node 22, 24 and 26, all tested on every commit. macOS is
best-effort with no CI leg (ADR-0101).

**Known limits.**
- The gate proves evidence was fetched and quoted, not that it was read correctly: the
  review is the agent's own declaration (ADR-0107).
- The edit-time gate is a Claude Code hook; other agents meet only the commit gate.

**License.** All rights reserved (`LICENSE`).
