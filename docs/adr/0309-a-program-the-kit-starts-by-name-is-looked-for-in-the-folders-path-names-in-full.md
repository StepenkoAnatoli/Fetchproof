# ADR-0309 — A program the kit starts by name is looked for in the folders PATH names in full

- **Date:** 2026-12-26
- **Status:** accepted
- **Area:** `lib/programs.mjs` (new), every module that starts a program, `lib/firecrawl.mjs` (`resolveProgramPath`),
  `lib/browser-transport.mjs` (`findBrowser`), `githooks/`, `bin/selftest.mjs`
- **Extends:** ADR-0112 (what a hook of the kit hands on to), ADR-0148 (a pushed request is untrusted input) and ADR-0088
  (the browser's path)
- **Prompted by:** the phase-2 review of the collection, 2026-12-26, F1

One refusal is new: a browser named by anything but a full path. The freeze (ADR-0117) is lifted for it by the owner's
decision of 2026-12-24 to fix everything the review found.

## Context

Windows looks for a program named without its folder in the folder it is started in, and only then on PATH. For the kit that
is the project's folder, and whoever can push to the project fills it. Tried with harmless marker programs, from a shell as
Windows opens it:

- A `git.exe` committed at the top of a project was the next git the kit ran there: in `doctor`, `preflight`, `handoff`, both
  gates, and auto-collect right after its own `git pull`, with the provider keys in its environment. The commit gate then
  could not list the staged paths, and allowed the commit.
- A `node.cmd` beside it ran for the `node` that npm's `firecrawl.cmd` calls by name, and supplied the page.
- A PATH entry that is no full path names that folder on every system: `.`, `node_modules/.bin`, and on Linux and macOS an
  empty one.

Windows has a switch for the first two, the variable `NoDefaultCurrentDirectoryInExePath`. An agent's shell may set it, and
the defect is then not seen; an ordinary shell does not. `cmd.exe` reads it from its own environment. Node reads it only
since libuv 1.48, so Node 20.12, which both gates still run on (ADR-0230), does not.

## Decision

1. **The kit starts a program by its full path**, found in the folders PATH names in full. A name found in none of them
   fails as a missing program, and nothing looks for it again.
2. **What it starts is given an environment that says the same**: PATH with its full folders alone, and on Windows the
   variable. That reaches the `node` of a shim and what git itself starts.
3. **One module starts programs.** `lib/programs.mjs` has `spawn`, `spawnSync` and `execFileSync`; no other module takes them
   from Node, and `test/repo-hygiene.test.mjs` holds that.
4. **The sh hooks hold the same rule**, in `githooks/hand-on.sh`, which each of them reads before it starts anything. git
   runs a hook from the top level of the repository, so by a `.` on PATH its `node` or `sed` was a file committed there. The
   repository's own hook is given PATH as git gave it.
5. **`browserPath` and `FETCHPROOF_BROWSER` count as full paths alone.** `chrome.exe` was a file of the project a run works in.
6. **The test runner takes the rule into its own environment**, for what the tests start by name.

Pinned in `test/programs.test.mjs`, which takes the variable out first and plants marker programs, in `test/hook.test.mjs`
and in `test/requests.test.mjs`, whose round trip has the builder push such a `git`.

## Rejected alternatives

- **The variable alone, set once where every command begins.** Node 20 does not read it, and it says nothing of a relative
  PATH entry. A module that is imported without its command would not have it.
- **Refusing to run where PATH holds such an entry.** Many a shell has `node_modules/.bin` on it. The kit does without it.
- **A full path in each module.** Sixteen places to forget.

## Consequences

- A batch file in the working folder is not found by its bare name in what the kit starts, a hook of the project's own that
  git runs for auto-collect's commit among them.
- What a person types in `cmd.exe` in such a folder, `node` or `git`, is found by `cmd.exe` before the kit runs.
- A folder that PATH names in full is the operator's word, inside the project too.

## Trigger to revisit

A program the kit has to start that no folder on PATH holds.
