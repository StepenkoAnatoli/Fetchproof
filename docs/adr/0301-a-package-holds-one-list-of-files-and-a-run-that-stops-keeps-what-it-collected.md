# ADR-0301 — A package holds one list of files, a page that prints a key's shape does not fail it, and a run that stops keeps what it collected

- **Date:** 2026-12-25 (amended 2026-12-26 and 2026-12-28, below)
- **Status:** accepted
- **Area:** `fetchproof/lib/artifact-validator.mjs` (`PACKAGE_HOLDS`, `credentialsIn`), `fetchproof/lib/artifact.mjs`
  (`writePartial`, `packedFolder`), `fetchproof/bin/artifact.mjs` (`partial`), `fetchproof/lib/machine.mjs` (`heldKeys`),
  `fetchproof/lib/doctor.mjs` (`scanForSecrets`), `fetchproof/lib/dispatch.mjs` (`fetchCorpus`, `WAIT_MS`,
  `keyShapedInput`), `fetchproof/lib/mcp.mjs`, `.github/workflows/collect.yml`
- **Amends:** ADR-0032 (which files travel, and a credential in one), ADR-0045 (which address is dispatched), ADR-0221 (a
  second warning read aloud), ADR-0232 (decision 4: what names a saved package) and ADR-0243 (what a stopped run's words
  say)
- **Prompted by:** the review from six points of view, 2026-12-24, F-19, F-43, F-56, F-57, F-59, F-99 and F-118

Six refusals, one code for a problem, two for warnings and a command are new. The freeze (ADR-0117) is lifted for them by
the owner's instruction of 2026-11-06 to do every fix the audits and the reviews found
(`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decision of 2026-12-24 to fix
everything this review found.

## Context

- **What a package holds was known to the producer alone.** The validator asked that each file be declared, and the
  manifest is the package author's. An approved package holding `project/.claude/settings.json`, which can name a command
  for an agent's host to run, or a `project/CLAUDE.md` of its own, validated PASS and authorized building.
- **A page may print a key's shape**, as its example or its own public key. A capture is never edited, and the collector
  itself drafts the page's sentence and title into `EVIDENCE.md` and `SOURCES.md`. Every package of such a corpus failed,
  with "rotate it, then regenerate the artifact without it", and the collector lost what it had paid for. `doctor` called
  the drafted text a committed key, and named the first line alone.
- **A run asked for such text ended the same way.** A `--url` with a `?token=` in it stands in `plan.json`: the run paid for
  the page, and then its package failed.
- **A collection that stopped was thrown away.** Every step behind the collect step can fail, and the job had 30 minutes.
  Nothing was uploaded then: the captures, and the ledger that says what was bought, went with the runner. And
  collect-remote waited 30 minutes, no longer than the job.
- **A fetched package was not compared with the run it was asked of.** One made elsewhere came home PASS, and both callers
  wrote the run asked for over the package's own.
- **It was saved under a name the artifact chose**, the entry's inside GitHub's wrapper, over any file there.
- **A package written into `docs/` was packed into the next.** Four times over, 20 KB had grown to 113.

## Decision

1. **One list says what a package holds** (`PACKAGE_HOLDS`): the six files the producer makes; of the project
   `AGENTS.md`, `START_HERE.md`, `.gitattributes` and `.gitignore`, and all below `research/` and `docs/`, but for
   machine-local state and credential files by name. The producer collects by it. The validator refuses a declared file
   outside it, FILE-UNDECLARED, of a kind of its own. No producer has written one since the format began.
2. **A key's shape in text a page prints is a warning**, CREDENTIAL-SHAPED-TEXT, that names the file, its lines and the
   pattern, never the text. That is every match below `research/raw/`, and a match in a file the kit writes from there where
   the body of a capture in the same package holds that very text: `EVIDENCE.md`, `SOURCES.md`, `MAP.md`, `BRIEF.md`,
   `TIMELINE.md`, `witnesses.jsonl`, `audits/`, the copies a redraft keeps of them, and what the producer makes. A capture's
   front matter and the ledger are no page's text: they hold the address it was asked for at, which may carry the
   operator's own token. Each match is judged by itself. The two texts are compared without Markdown's marks and invisible
   characters, which the kit leaves out of a sentence it drafts. A PEM header marks a key and is none, so each long line of
   the key below it is asked for too. Any other match fails the package, as before. `create`, `validate`, collect-remote and
   the MCP server print the warning, and `doctor` judges each project of a repository by the same function: a warning for
   such text, critical for any other, with every line of it.
3. **A key the running machine holds fails a package wherever its value stands**, captures, binaries and large files among
   them. The caller reads the keys (`heldKeys`: the four variables the kit takes one from and the config's search key, of 16
   characters or more) and hands them in; the validator still reads no environment. The remedy is one a capture allows:
   revoke the key and set a new one.
4. **`create` refuses an `--output` in the project's `research/` or `docs/`**, links followed.
5. **`artifact partial --root <project> --output <folder>`** writes, as files, what a package would hold of the project,
   but each file a package fails for. It writes no manifest and gives no verdict; it exits 1 where no page was captured.
6. **The collector keeps that when it stops after its collect step**, as an artifact named `fetchproof-partial-<id>`, for
   the same 7 days. `fetchCorpus` takes no such name for a package. The collect step ends at 30 minutes and the job at
   40, so no run that had time before has less, and there is time to upload. The summary says what the artifact is.
   collect-remote waits 50 minutes by default (`WAIT_MS`), longer than the workflow lets its two jobs take.
7. **A fetched package must name the run and the repository it was fetched from**; one that does not is FAIL,
   SOURCE-MISMATCH. Names are compared without letter case. Where they differ GitHub is asked for both, and one
   repository under a former name passes. Where GitHub cannot be asked the package is not failed: a warning,
   SOURCE-NOT-COMPARED, says so. Both callers give the package's own run and repository, and what was asked for as
   `requested`. Of an approved package they say that the collector never makes one.
8. **It is saved under the artifact's own checked name, and replaces no file.** The same bytes there are the same
   package. Beside any other file it takes the next name, `-2` and on, and says so. The MCP server refuses an `out_dir`
   that names a share or a device, before anything is asked of GitHub.
9. **Of a run's artifacts of one name the newest is fetched**: a run started again lists those of each attempt.
10. **Nothing of a key's shape is dispatched.** collect-remote and the MCP server's `collect` ask the same function of each
    text they would send - the topic, the queries, the addresses, the prior, the domains to prefer and the reference - and
    refuse before anything is asked of GitHub. By run, each stands in a file its package fails for: `plan.json`,
    `DISCOVERY.md`, `PRIOR.md` or `README-FIRST.md`. The refusal names the input by its place, and an address by its host and
    path where those hold no such text. It quotes none.

## Rejected alternatives

- **Refusing agents' folders by name** (`.claude`, `.cursor`, `CLAUDE.md`). The next agent has another name; the list of
  what the kit writes is closed.
- **`.claude` and `CLAUDE.md` refused below `docs/` too.** An older package may hold them there. An agent that works in
  `project/` takes no settings from there, though it may read a `CLAUDE.md` beside a file it opens. Left to the owner.
- **A key's shape as a warning everywhere.** A key pasted into a brief is the operator's own, and can be taken out.
- **A warning in the captures alone.** The collector drafts such text into its tables, so the corpus failed all the same.
- **A warning for all that stands in those files.** A person edits them too: what no page prints is not the page's.
- **An address as its page's text.** The ledger holds it, and so does the capture, but the kit knows only the keys it reads
  itself, so a token there may be the operator's own.
- **Leaving a capture that prints one out of the package.** The ledger names it, and the evidence may cite it.
- **Packing a stopped run as a package that says it failed.** The step that failed may be the packaging itself, and a
  package with a hole in its chain is what the validator exists to refuse.
- **A time limit inside `research.mjs`.** GitHub's own, on the step, needs no code and no flag.
- **Failing a fetch whose repository could not be compared.** GitHub's hourly limit would then lose a paid corpus.
- **Overwriting an older package of the same name**, as before: the name is the caller's reference, which two runs may
  share.

## Consequences

- A package an older kit wrote validates as it did, by run: twelve, made by six kits of 2026-10-21 to 2026-11-26, approved
  and collected, with files of every kind in `docs/`.
- Three runs still end without a package, and their partial artifact holds the captures and the ledger. One whose search
  finds a page at an address with a `?token=` in it, which stands in `EVIDENCE.md` and `SOURCES.md`. One started on
  GitHub's own page with such text, which no client of the kit asks. And one with a page's text the comparison does not
  know for it: in the page's title and not in its body, or with an entity or a percent-encoded character in one of the two.
- A key of the operator's that the kit does not hold is a warning there too, where a page prints it. The remedy says to
  revoke it if it is in use.
- `sk-` and words joined by hyphens are no key any more, as a capture named after a page titled "SK Hynix reports its
  results" failed its package; a run of sixteen letters and figures as the mark of a key would have missed one in seven of
  LiteLLM's, and all of Helicone's and Langfuse's.
- The patterns stand in the validator, which had loaded `doctor`, and every transport through it, to read them.
- The steps that pack, and that keep what a stopped run had, are given both keys, for the comparison alone. A key only the
  Firecrawl CLI holds is not compared: the kit never reads it.
- A consumer that read `workflowRunId` as the run it had asked for finds it in `requested`.

Pinned in `artifact-validator.test.mjs`, `artifact-producer.test.mjs`, `artifact-cli.test.mjs`, `doctor.test.mjs`,
`dispatch.test.mjs`, `mcp.test.mjs`, `cli.test.mjs`, `collector-workflow.test.mjs` and
`workflow-embedded-scripts.test.mjs`.

## Trigger to revisit

The kit writes a file outside the list: add it there. A real package is refused by it. Or a page's text still fails a
package in a file the kit writes: that file is not on the list of decision 2, or the comparison misses a way it is written.
Or runs often end with the partial artifact alone, for an address a search found.

## Amendment, 2026-12-26 - what the comparison with the captures may cost

Decision 2 looks in every capture for each match. The cost was bounded by the length of the pages times the number of texts, and a
long text over a page that repeats itself takes the page times the text: a package of 24 KB, or one page with a long `?token=` in
its title, held `validate`, `create`, `partial` and the MCP server by the minute (the phase-2 review of the collection,
2026-12-26, F5). Each look is paid from one purse now (`holdsWithin` in `lib/core.mjs`). A text not found by the time it is empty
counts as one no page prints, and fails the package, as it did past the old bound.

## Amendment, 2026-12-28 - a run started on GitHub's own page is asked too

Decision 10 left it out, as no client of the kit asks there: such a run paid for its pages and ended without a package. The
workflow asks `keyShapedInput` now of the topic, the prior, the domains to prefer, the reference and each line of the queries,
before anything else is done with them, and stops. It names the input, and prints none of the text. It reads the inputs from the
event's file: GitHub prints a step's environment into the log. Whether the text is a key that is in use nobody can tell, so it says
to revoke it if it is one: who can read the repository can read what a run was given.

Rejected: **comparing the inputs with the keys that the runner holds.** The run does that itself, before it sends a text to anybody
(ADR-0306), and one more step would be given the keys.
