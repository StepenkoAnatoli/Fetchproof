# ADR-0223 — Each request outside the remote watch ends at a deadline of its own, a body cut off is named by its status, and a watch's timeout is a positive number named as given

- **Date:** 2026-11-09
- **Status:** accepted
- **Area:** `fetchproof/lib/dispatch.mjs` (the new `abortAfter`, `duration`, `checkTimeout`,
  `withDeadline`, `bodyCutOff`, `REQUEST_TIMEOUT_MS` and `DOWNLOAD_TIMEOUT_MS`; a `timeoutMs` for
  `dispatchCollection`, `getRunSummary`, `listArtifacts` and `downloadArtifact`; `readJsonBody`,
  `boundedDownload` and `waitForRun`), `fetchproof/lib/mcp.mjs` (comments only)
- **Prompted by:** the independent audit of `532c696` (Codex, 2026-11-04), F06: the residual
  ADR-0201 named as not covered - the dispatch, the artifact list and download, and the MCP server's
  read of a run have no deadline - which the review of #442 (2026-11-06) also named in its check of
  F06. The same review's finding 5, the part it left: a deadline under a second reported "after 0s".
  Its check of F06's edge values: a `timeoutMs` of 0, a negative number or NaN reaches `waitForRun`
  unguarded. And a note of the re-review of #442 (2026-11-06): a 200 whose body is cut off at the
  deadline still says the poll "had no answer".
- **Extends:** ADR-0201 (decision 6 and its rejected alternative "a deadline for the other
  requests", by the route its second trigger names; decision 3's "`readJsonBody` rethrows an abort as
  it is"; amended the same day)
- **Freeze (ADR-0117):** two items are new and the freeze is lifted for them: a deadline on four
  requests - a limit, which ADR-0201's trigger says needs an ADR - and the refusal of a `timeoutMs`
  that is not a positive, finite number, with its code `TIMEOUT_MS`, which only a library caller can
  meet. Lifted by the owner's instruction of 2026-11-06 to do every fix the audits and the reviews
  found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's
  decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the
  lift per item). The other two are bug fixes in wording. No flag, exit or file format is added, and
  TIMEOUT is the code the watch already gives.

## Context

ADR-0201 made the watch keep to `--timeout` while a poll hangs, and left the other requests as they
were (decision 6): the dispatch POST, the artifact list, the download, and `getRunSummary`, the MCP
server's one read of a run, passed no signal. It named that as not covered, and set aside a deadline
for them because they were outside what the audit confirmed, because a dispatch that may have been
accepted must not be retried blindly - a second dispatch is a second paid run - and because a budget
for them is a new limit under the freeze. Its trigger: a request outside the watch found to hang an
operator's run gets a budget of its own, through an ADR.

Nothing else bounded them but the HTTP client's own timeouts. Node 24.20.0's fetch is undici 7.29.0,
whose source, bundled in the Node binary, gives 300 s for the headers (`headersTimeout`, `3e5`) and
300 s for the body (`bodyTimeout`, `3e5`), and refreshes the body's timer on every piece of data it
reads (checked in that source, 2026-11-09). So a server or proxy that took a request and sent nothing
held the command for five minutes, and then failed as NETWORK - whose remedy, for the dispatch, says
that a dispatch that never left is safe to repeat; and a body that trickled in held it for as long as
it trickled. The MCP server answers tool calls one at a time (`createStdioLoop`), so a hung read of a
run held every call queued behind it too.

Three smaller faults sat in the watch. A `timeoutMs` of 0 or a negative number ended it before its
first poll, the second with a TimeoutNegativeWarning, and NaN fired its timer after 1 ms with a
TimeoutNaNWarning, its message then reading "after NaNs"; collect-remote parses `--timeout` as a
whole number of seconds, at least one, so only a library caller could pass one. The deadline was
named in whole seconds, rounded: a 250 ms watch ended "after 0s", one of 1500 ms "after 2s". And a
200 whose JSON was cut off at the deadline came back from `readJsonBody` as the bare abort, with no
status, so the watch said the poll "had no answer", where a 403 cut off the same way was named as
answered. Each was reproduced on `2fe548f` with stub fetches (Node 24.20.0, 2026-11-09).

## Decision

1. **Each request outside the watch has a deadline of its own**, covering its answer and the reading
   of its body: one minute (`REQUEST_TIMEOUT_MS`) for the dispatch, `getRunSummary` and the artifact
   list, whose answers are a few kilobytes of JSON, and ten minutes (`DOWNLOAD_TIMEOUT_MS`) for the
   download, which may hold up to `MAX_ARTIFACT_BYTES` - 129 MiB, which reaches the kit whole in ten
   minutes at about 1.8 Mbit/s; a corpus package is usually tens of kilobytes. Each function takes a
   `timeoutMs`; collect-remote and the MCP server give none, so the defaults are theirs. The deadline
   is one timer, cleared when the request settles, made by the watch's own helper (`abortAfter`,
   re-armed past the 2^31-1 ms a timer holds), and its signal goes to `fetch` and races each await on
   the response, the body included, as in the watch (`unlessAborted`). undici's own timeouts stay; the
   earlier of the two ends a request. A poll of the watch keeps the watch's deadline alone.
2. **Cut off, a request ends in TIMEOUT, naming what had come**: "`<the request>` had no answer when
   its deadline of 60s passed", or "... answered HTTP 200, but its body was still being read when its
   deadline of 60s passed" (`withDeadline`). An answer that came stands as it is, though the deadline
   passed while its body was read: a refusal is the refusal - a 403 whose body was lost names both
   causes, as `forbiddenError` already did (ADR-0201 decision 3) - and a body read whole and found
   wrong is that error.
3. **A dispatch cut off is never called safe to repeat.** With no answer: "the dispatch may have
   reached GitHub before it was cut off: look for a new run on the workflow's page on GitHub and pick
   it up by its number; dispatch again only if none started, since a second dispatch starts, and pays
   for, a second run". After a 200, GitHub accepted it and the run has started, but the answer naming
   it was cut off: the remedy says so. The other requests' remedies say that the run, or the artifact,
   is not affected, and to check the connection or the proxy, then try again. None names a flag:
   collect-remote's download stage adds its way back to the run (`downloadRemedy`, ADR-0201 decision
   8), and the MCP server's caller holds the run's number. collect-remote's exits are unchanged: 3
   for a dispatch that failed, 2 for its download stage.
4. **A body cut off carries its status.** `readJsonBody`, and the download's read of its body, throw
   TIMEOUT with the response's status (`bodyCutOff`), not the bare abort. The watch names it as it
   named a 403's: "the status poll for run N answered HTTP 200, but its body was still being read
   when the watch ended after ...", with the watch's own remedy, a 200 having none. This amends
   ADR-0201 decision 3 in one respect: a cut-off body is TIMEOUT with a status, not the abort; it is
   still never NETWORK or BAD_BODY, which the watch would retry.
5. **A `timeoutMs` that is not a number, finite and above 0, is refused** by every function that
   takes one - `waitForRun` and the four above - before a timer is armed or GitHub is asked: a
   DispatchError, `TIMEOUT_MS`, naming what it got ("got NaN", "got a value of type string").
6. **A deadline is named as given**: under a second in milliseconds ("250ms"), else in seconds with
   the fraction kept ("1.5s", "1800s") (`duration`). collect-remote's whole seconds print as before.

## Rejected alternatives

- **One deadline for the whole of `fetchCorpus`, or for an MCP call.** A slow list would eat the
  download's time, and one deadline per request names the request that hung.
- **A stall (idle) deadline for the download instead of a total one.** It is what undici's
  `bodyTimeout` already is, at 300 s, and it does not end a body that trickles in; it would also reset
  a timer for every piece of the body.
- **The download's deadline scaled by the length it declares.** A chunked download declares none, and
  `MAX_ARTIFACT_BYTES` already bounds the size; ten minutes covers it at about 1.8 Mbit/s.
- **A longer deadline for the dispatch, to make a cut-off rarer.** Its answer is a few kilobytes
  either way, a minute is many times what one takes, and a dispatch cut off now says what to do.
- **The watch's `--timeout` for these requests too.** It is how long to wait for a run to finish, and
  the MCP server has none to give.
- **A flag or a configuration key for the deadlines.** A new flag under the freeze, for numbers
  nobody has needed to change; `timeoutMs` is in the library for its callers and its tests.
- **`AbortSignal.timeout`.** Its timer is not cleared when the request ends early, and the watch's
  helper - one cleared timer, re-armed past what a timer holds - now serves both.
- **A dispatch cut off reported as NETWORK**, as `callApi` reports a fetch that failed. Its remedy
  says a dispatch that never left is safe to repeat, which one cut off may not be.
- **Exit 4 for a dispatch cut off after a 200.** Exit 4 promises the run's number on stdout, and the
  number was in the body that was cut off.
- **A refusal whose body was cut off reported as TIMEOUT**, as the watch reports a 403's. The watch
  does so to keep exit 4 and its own decision 3; outside it no exit depends on it, and the refusal is
  the answer that came.
- **A `RangeError` for a bad `timeoutMs`.** Every error this module throws is a DispatchError, and
  both callers report anything else as UNKNOWN. TIMEOUT for it would read as "the watch ended".
- **`Infinity` taken as "no deadline".** Neither caller offers a watch without an end, and the timer
  would be re-armed every 24.8 days for nothing; it is refused like NaN.
- **Seconds with one decimal ("0.3s").** It rounds a 250 ms deadline; milliseconds name it exactly.
- **The new tests on the real clock with short deadlines**, as ADR-0201's are. A deadline of 1 ms over
  an answer that never comes ends the same way however loaded the machine is, and a fake clock drives
  the watch's messages: no test here has a time to beat.

## Consequences

- collect-remote's dispatch ends within a minute, and its download stage within eleven - a minute
  for the list, ten for the download - plus the time an abort takes to settle; the MCP server's
  `collect` within a minute and its `fetch_corpus` within twelve. A request that hangs is TIMEOUT,
  where it was NETWORK after five minutes, or nothing at all for a body that trickled in.
- A dispatch cut off may have started a run: its remedy sends the operator or the agent to look for it
  before dispatching again, and collect-remote exits 3, as for any dispatch that failed.
- A package near the 129 MiB bound, over a link slower than about 1.8 Mbit/s, is cut off at its
  deadline, and this kit cannot fetch it. None has been seen.
- A library caller giving `timeoutMs` 0, a negative number, NaN, Infinity, null or a string gets
  `TIMEOUT_MS` before any request; it got a TIMEOUT before any poll, a warning, or a watch whose
  timer never ended it.
- The watch names a 200 cut off as answered, and a deadline under a second in milliseconds.
- Cost: one timer per request, cleared when it settles, and one abort listener per await on it.
- Not covered, named so it is not taken as fixed: `getRun` called directly with no signal; a
  download whose connection fails mid-body, which is not cut off by a deadline, surfaces as before,
  not as a DispatchError (collect-remote reports it as UNKNOWN); the remedies that name `--run-id`,
  which the MCP server prints as they are, are unchanged here.

## Trigger to revisit

- A request to api.github.com that answers, slowly but within reason, is cut off at its minute - a
  proxy or a slow link: raise the budget, with the timings in hand.
- A package that downloads whole elsewhere is cut off at its ten minutes: give the download a deadline
  by its declared length, or a stall deadline beside the total one, with the size and the link in hand.
- A caller is found needing a watch with no end: accept it by name, not as Infinity.

## Amendment, 2026-11-09 - two of the items not covered are covered (ADR-0232)

Of the consequences' "not covered", a download whose connection fails while its body is read is now
NETWORK, naming its status and its cause, with "download it again" as its remedy (`boundedDownload`),
and the remedies that named `--run-id` - the NETWORK remedy of `getRun` and of `listArtifacts`, and
`fetchCorpus`'s problem for a package inside the wrapper that does not read - name no flag, or carry
their caller's own words. Decision 5's refusal now covers the watch's wait between polls too: an
`intervalMs` that is not a positive, finite number is refused before the first poll, as `INTERVAL_MS`
(found 2026-11-09, while this record's deadlines were written). `getRun` called directly with no signal
is as it was. The rest of this record stands.

## Amendment, 2026-11-09 - the dispatch's remedies say where the run is found and which number picks it up (ADR-0243)

Decision 3's two remedies for a dispatch cut off now give the workflow's page its address when the API
is GitHub's own, and say which number picks the run up: the one its own page's address ends with. The
same words go to a dispatch whose 200 came and whose answer the connection then dropped - NO_RUN_ID,
naming its run as started, where it was BAD_BODY with "retry" - and to a 200 that is not GitHub's JSON
or names no run, which say that the dispatch may have reached GitHub (ADR-0243). The rejection of
NETWORK for a dispatch cut off holds for one cut by its connection too. The rest of this record stands.
