# ADR-0151: Bounded Git output cannot authorize delivery

- **Date:** 2026-10-08
- **Status:** accepted
- **Area:** the auto-collect listener's existing Git inspection and delivery boundary;
  a bug fix within ADR-0148. No public command, option, key, result format or provider is
  added. ADR-0149's private collection accounting and reservations remain separate.

## Context

The listener retained a bounded prefix of combined child output and returned only its
exit code and that prefix. It used Git output as both a diagnostic log and an answer:
the repository and metadata paths, upstream, ahead count, commit subject and changed
paths, dirty state, and the binary diff used to fingerprint a pending partial delivery.

A real local-Git probe reproduced a false match with two tracked files. A fixed large
change in `research/a.txt` filled the retained prefix; a later change from A to B in
`research/z.txt` changed the complete binary diff while the retained diff, porcelain
status and resulting delivery fingerprint stayed identical. The complete diff was
400,326 bytes. A successful Git exit therefore did not establish that the answer used
to authorize staging or pushing was complete.

Refusing the fingerprint also exposed an interruption boundary: the listener writes a
partial result before computing its fingerprint, but previously recorded collector
trust only afterward. If inspection failed at that point, a new loop could treat the
already written result as untrusted and collect the request again.

## Decision

1. `execFile` retains a bounded byte buffer and reports a private `truncated` boolean.
   Output larger than the retained buffer still drains; it is not accumulated without
   a bound. The human-readable truncation notice is not the machine signal.
2. Every Git output used for a path, scope, eligibility, pending-commit inspection or
   delivery fingerprint is refused when this flag is true. It is not hashed or parsed
   as if it were a complete answer. The listener names the failed inspection and asks
   for manual inspection or delivery. Commands whose output is diagnostic only still
   use their exit status: bounded pull or push logs do not by themselves invalidate a
   successful operation. An invalid ahead count or absent quiet-diff exit likewise
   cannot establish delivery eligibility.
3. The partial result's collector trust is recorded immediately after it is written,
   before attempting the fingerprint. A refused fingerprint leaves the result, spend,
   remaining allowance and paused state intact; it stages nothing and performs no
   further collection. Trust is updated again if a complete fingerprint is stored.
   On restart, delivery remains pending until the data can be inspected completely or
   the operator completes it manually.
4. The nine offline regressions use real local Git and fixed child stand-ins, including
   an oversized two-file binary diff and a restarted partial request. Other cases
   inject the private truncation flag at each data boundary. No provider is contacted.

## Rejected alternatives

- **Hash or parse the retained prefix.** It omits later changes and can authorize an
  unrelated path or incorrectly treat a dirty tree as clean.
- **Remove or greatly increase the output bound.** An unattended loop must not keep an
  arbitrary Git diff in memory. A larger limit only moves the same failure boundary.
- **Add a streaming digest path now.** A streamed digest could cover a large diff,
  but path and status inspections also need complete answers and would still require
  refusal or a separately bounded structured parser. The current authorized repair is
  explicit refusal; a future need for unattended large-corpus delivery can justify a
  separately tested design for all of these boundaries.
- **Discard the new partial result on inspection failure.** The request already spent
  pages; discarding its trust would let a restart collect it again.

## Expires when

The owner needs unattended delivery of a corpus whose Git inspection exceeds the bound.
That change must retain bounded memory and test later-file and changed-path completeness
across every consumer, plus interruption before result delivery.

## Amendment, 2026-12-23 - git's answer is its standard output alone, and its pathspecs are read as written

Found beside the phase-2 review of the tests and harness, round 6 (2026-12-23), whose task was the runner. A bug fix under
ADR-0117, done under the owner's instruction of 2026-11-06 and decisions of 2026-11-08: no command, option, key, result
format or provider is added.

The decision refuses an answer that is not whole, and the answer it read was git's standard output and standard error
together. So what git wrote beside an answer, with exit 0, was part of it: a trace (GIT_TRACE=1), or a warning, as of an
unreadable `~/.config/git/ignore` under every `git status`. The project's folder was then not found; a clean `research/`
read as uncommitted work, and every request waited; the count of commits ahead was no number; and a fingerprint held the
trace's times, so a pending delivery never matched its own. And on Windows, which starts no program in a folder of more
than 260 characters [more than 258, as the amendment below says; corrected 2026-12-24, the phase-2 review of the docs,
round 4, finding 19] - that trace and path together - each pipe of the child that did not start raised a read error that
nothing heard, and it ended the panel.

1. **`execFile` resolves `stdout` beside `output`**, and the cycle reads every answer of git's from it. `output`, both
   streams, is for a person: git's reasons are quoted from it, as before. Decision 2 stands, and `truncated` still speaks
   of the two together, so an answer beside too much noise is refused, not cut.
2. **The cycle's git is given none of git's four pathspec switches**, in any letter case (git(1)). The cycle leaves a
   result out of what it compares by `:(exclude)`, which GIT_LITERAL_PATHSPECS makes a file's name: a refusal whose commit
   had failed once was then never delivered, its own result read as "something else under research/ changed".
3. **A read error on a child's pipe is heard.** Where the child did not start, its own error says why; where it did, the
   output is marked truncated. The panel's own command runner had the same gap, and in such a folder any button ended the
   panel; it says that the command could not start.
4. **Pinned** by real git: `test/git-output-trust.test.mjs` - a collection whose commit and then whose push is refused
   once, each git writing a line to its standard error; and a refusal's delivery under GIT_LITERAL_PATHSPECS - and by a
   process of their own, as the error ended one, in `test/requests.test.mjs` and `test/panel.test.mjs`.

A fingerprint an earlier kit stored while its git wrote to standard error is not the one this kit computes, so that
delivery waits for the operator, as one beside a change does.

Rejected:

- **Not reading standard error at all.** git's reason for a failure is there, and the panel and the result carry it.
- **Taking git's trace variables out of the cycle's environment.** A warning comes without one.
- **Refusing an answer with anything beside it.** A host whose one fault is an unreadable ignore file would collect
  nothing, and the note would name git's output, not the file.

## Amendment, 2026-12-23 - a program that did not start names its folder, and the cycle's git writes no trace

The phase-2 review of the tests and harness, round 7 (2026-12-23), findings 7, 8 and 14. A bug fix under ADR-0117, done under
the owner's instruction of 2026-11-06 and decisions of 2026-11-08: no command, option, key, result format or provider is
added.

1. **What is said of a program that did not start names the folder it was to start in, and its length** (finding 14). Item 3
   of the amendment above left the reason to the child's own error, which names the program: `spawn node.exe ENOENT`, where
   node.exe is there and the project's folder is too long for Windows to start anything in (258 characters start, 259 do not,
   by run). The panel's button and the check's note both say it, and the note no longer calls such a project one that is in no
   git repository.
2. **git's traces and redirects are out of the cycle's environment** (findings 7 and 8; `askingGit`, ADR-0296). The amendment
   above rejected that as the fix for a trace read as an answer, and the answer is still read from standard output alone. But
   git's reason for a failure is quoted from both streams, where a trace stands before it, and GIT_REDIRECT_STDERR puts a
   warning into the answer.
