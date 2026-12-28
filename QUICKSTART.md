# Two-minute setup: the agent collects, you only hand over a token

This is the shortest path. The agent does the research. GitHub does the fetching, with
your Firecrawl key kept there. You set up once, in three steps, and after that the only
thing you type is the question.

```
you: "research X"  ──►  agent calls collect  ──►  GitHub runs the collector  ──►  agent calls fetch_corpus
                                                                                         │
         brief for you  ◄──  agent reviews; for a missing fact, one run of all pages  ◄──┘
```

To see what the gate does before you set anything up, with no account and no install:
[See it refuse a commit first](README.md#see-it-refuse-a-commit-first).

The full guide is [`README.md`](README.md). Nothing here replaces it; this page is the
subset you need to get the first result back.

## One time, by you

**1. Put the kit on the machine where the agent runs** (one minute). The MCP server is a
file inside the deployed kit, so the agent needs the kit on its own machine, even though
the collection runs on GitHub.

```bash
git clone https://github.com/StepenkoAnatoli/Fetchproof.git
node Fetchproof/fetchproof/bin/install.mjs
```

**2. Give the agent one token** (one minute). Create a fine-grained personal access token at
[github.com/settings/personal-access-tokens/new](https://github.com/settings/personal-access-tokens/new):
repository access limited to the repository that holds the collector, and the single
permission **Actions: Read and write**. Nothing else. With that it can start a collection
and read the result; GitHub also lets it cancel, re-run, approve and delete that repository's
workflow runs, delete their logs, artifacts and caches, turn workflows on and off, and start
the other workflows that take a manual start. Give it an expiry.

Paste it into the agent's own settings file in your home folder (`~`), the one place it
lives. Never into a repository, never on a command line.

- Claude Code: `~/.claude.json`. Claude Code writes to this file itself, so close Claude Code
  before you edit it.
- Gemini CLI: `~/.gemini/settings.json`.

Do not use `.mcp.json` in a project folder, which Claude Code reads too: that file is meant to
be committed. Add this block to what the file already holds. It is the same in both, and where
the file has an `mcpServers` already, only the `fetchproof` entry goes into it:

```json
{
  "mcpServers": {
    "fetchproof": {
      "command": "node",
      "args": ["/home/you/.agents/fetchproof/bin/mcp-server.mjs"],
      "env": { "FETCHPROOF_GITHUB_TOKEN": "github_pat_...your token..." }
    }
  }
}
```

Replace the path with the deployed kit on this machine: `~/.agents/fetchproof` on Linux
and macOS; on Windows, written inside JSON, `C:\\Users\\you\\.agents\\fetchproof`. MCP
clients do not expand `~` or `$HOME`.

**3. The Firecrawl key lives in the repository that runs the collector, not with the
agent.** If that repository is this one, and you own it, this is already done. For your
own fork, once: open its **Actions** tab and enable workflows, which GitHub leaves off in a
fork. Then **Settings → Environments → New environment** named
`research-collection`, open to the branch `main` alone, with the secret `FIRECRAWL_API_KEY`
and the variable `FETCHPROOF_COLLECTION_ENV` set to `research-collection`. The README section
[Run the collector on GitHub](README.md#run-the-collector-on-github) has the detail and
the one place not to put it.

That is the setup. Restart the agent so it loads the server.

## Every time, by the agent

Open the agent and say what you want to know. One prompt is enough:

> Research this before we design anything: `<the question>`. Use the fetchproof tools:
> collect on `OWNER/REPO`, then fetch_corpus, then review the package. If a fact is still
> missing, collect once more with every page the brief needs in `urls`, the first package's
> too, and review that package instead. Stop when preflight passes, the brief is written and
> the project is packaged again, as README-FIRST says. Do not build while that package's
> buildAuthorized is false.

What the agent does with the two tools, in order:

| Step | Tool | What happens |
|---|---|---|
| 1 | `collect` with `repository` and `topic` (and `queries`, `urls`, `prefer`, `max_pages`, `depth` when it knows them) | GitHub starts the collector; the agent gets a run id at once |
| 2 | `fetch_corpus` with that `workflow_run_id` | While the run is going it says so. When done, it downloads the package, validates it, and returns a link to the ZIP on the agent's machine with `buildAuthorized: false` |
| 3 | no tool | The agent unpacks the ZIP, reads `README-FIRST.md`, classifies the map, rewrites every finding with a quote from its page, runs `preflight` until it prints PASS, writes the brief, and packages the project again with the line `README-FIRST.md` prints: that package says `buildAuthorized: true` |
| 4 | `collect` again, when needed | A fact the gate says is unproven takes a new run. A package is one corpus: a page of another run cannot be added to it. So `urls` names every page the brief rests on, the first package's too, with `depth` and `max_pages` high enough for all of them; each is paid for again. Then steps 2 and 3 on that package |

Your part in all of this is reading `research/BRIEF.md` when the agent says it passed.

## What it costs, and what it refuses

- A run costs about one Firecrawl credit a page, and two for every ten results a search asks
  for. A PDF costs one credit more for each of its pages, and counts as one page of `max_pages`.
  The collector asks a search for three times `max_pages`, ten at least: up to 6 credits a search
  at the default 8 pages, up to 16 at 25. Depth `quick` collects at most 4 pages, so the defaults
  come to about ten. A run of three web pages as `urls`, with no `queries`, is about three.
- The free tier is 1,000 a month and, with no automatic top-up set on the account, stops at zero
  rather than billing. What Firecrawl then refuses goes to a free route: a search to DuckDuckGo,
  a page to a browser or a plain request. The package's ledger names the transport of each page.
  A free search can find nothing; the run then fails, or its package holds no page.
- `buildAuthorized` is `false` for every freshly collected package, on purpose. The review
  in step 3 is what turns research into something a build may rest on, and the agent does
  it, not the collector. A package keeps the value it was made with: the one made at the end
  of step 3 says `true`.
- The topic is visible to anyone who can read the repository, in the run's log. For a
  question you would not publish, run the kit locally with the key on the machine
  ([README: Run it on a real project](README.md#run-it-on-a-real-project)), or use a private
  repository on GitHub Pro, Team or Enterprise: on GitHub Free it has no environments, which the
  collector takes its key from, and a fork of a public repository stays public.
- The token holds the one permission of step 2, none on code, secrets or settings. Revoke it at
  GitHub when the agent is done, and make another next time.

## If something does not work

| You see | Do |
|---|---|
| the agent says the server refuses: "no GitHub token in the environment" | the `env` block is missing or the agent was not restarted after you saved the settings |
| `collect` or `fetch_corpus` answers HTTP 401 | GitHub refused the token: it has expired, was revoked or was mistyped. Make a new one (step 2 above), put it in the settings and restart the agent |
| `collect` answers 403 or 404 | the token lacks **Actions: Read and write** on that repository, or the repository name is wrong. In a fork, check too that its workflows are enabled, in its **Actions** tab |
| `fetch_corpus` says the run finished `failure` | open the run link it gives; the first failing step names the cause, most often the Firecrawl environment not yet set up in that repository, or a search that found nothing |
| the agent wants to build and the package says `buildAuthorized: false` | it skipped step 3, or the packaging that ends it: tell it to finish step 3 and read the new package |

### A certificate error on a network with TLS inspection

If Node cannot verify a certificate and your network uses TLS inspection, obtain its
approved CA certificate from the network owner. When that trusted root is what is
missing, set `NODE_EXTRA_CA_CERTS` to its PEM file in the environment of the Node
process **before starting it**. For the MCP server above, add it to that server's `env`
block and restart the agent. The file must exist on the machine running Node; a client
setting does not configure a collector running on GitHub.

Node reads this variable only at process launch. A missing or malformed file produces
a warning once, with other extra-certificate errors ignored. The variable is ignored
for setuid-root execution or Linux file capabilities; an explicit TLS/HTTPS `ca`
option bypasses the default and extra certificates. This addresses a missing approved
trust root, not every certificate error. Keep certificate verification enabled.
See the [Node v24.20.0 CLI reference](https://raw.githubusercontent.com/nodejs/node/v24.20.0/doc/api/cli.md);
the retained evidence is E-03/E-06 in `docs/decisions/2026-10-07-break-test-external-facts/`.
