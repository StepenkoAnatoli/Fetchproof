# ADR-0243 — A dispatch whose answer was lost names its run as started and where to find it, and the remote route's words follow what happened

- **Date:** 2026-11-09
- **Status:** accepted; amended by ADR-0301 (a stopped run may offer what it had collected, and its words say so)
- **Area:** `fetchproof/lib/dispatch.mjs` (`dispatchCollection` and the new `findTheRun`,
  `startedRemedy` and `mayHaveStartedRemedy`; `readJsonBody`'s new `notJson` and `cut`; `getRun`'s
  404; `listArtifacts`), `fetchproof/lib/mcp.mjs` (`fetch_corpus`'s PASS text),
  `fetchproof/bin/collect-remote.mjs` (the PASS text of a package whose collection stopped),
  `fetchproof/lib/artifact-validator.mjs` (a payload file's ZIP-READ remedy),
  `.github/workflows/collect.yml` (the sanitized summary)
- **Prompted by:** what ADR-0232 named as not covered, the day it was written (2026-11-09): a
  dispatch whose 200 body fails mid-way says to retry, which starts, and pays for, a second run;
  `readJsonBody` calls any body that fails mid-way "not JSON"; an artifact list's entry with no
  string name throws a raw TypeError; the MCP server's PASS text has no self-attested sentence (the
  independent audit 2026-11-04, FP-084, its other half); the remedy for a typed number's 404 says
  "check the number the dispatch printed". And what was found the same day, while ADR-0232's words
  were written: collect.yml's summary says "Three review steps remain" for every run; a package
  whose collection stopped is called a COLLECTED CORPUS; and the validator's ZIP-READ remedy for a
  payload file stops at "download the artifact again"
- **Extends:** ADR-0232 (decisions 6 and 7, to an entry of the list and to every body read as JSON;
  decisions 8 and 9, their words; amended the same day), ADR-0223 (decision 3: the dispatch's
  remedies name the page's address and which number; amended the same day), ADR-0221 (decision 4's
  sentence, in the MCP server's text too)
- **Freeze (ADR-0117):** one refusal is new, and the freeze is lifted for it: an artifact list holding
  an entry that is not an object with a string name and a whole-number id is BAD_BODY, the code a
  list with no list has (ADR-0232 decision 6). Lifted by the owner's instruction of 2026-11-06 to do
  every fix the audits and the reviews found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`,
  "The owner's words") and the owner's decisions of 2026-11-08
  (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item). The
  rest are bug fixes: remedies that led to a second paid run or had no way on, a raw TypeError, and
  words that did not match the package. No flag, exit, code or file format is added: NO_RUN_ID,
  NETWORK and BAD_BODY are codes these requests already throw, and `--json` and `structuredContent`
  keep their shape.

## Context

Every fault below was reproduced on `5c0e852` (Node 24.20.0, Windows, 2026-11-09) with stub fetches,
a loopback server that drops the socket mid-body, or collect-remote under a fetch stand-in; no
request went to GitHub.

GitHub's 200 to a dispatch is GitHub accepting it: the run has started, and the answer names it
(`workflow_run_id`, with `html_url` ending `/actions/runs/` and that id, in GitHub's REST reference
captured in `docs/decisions/2026-09-21-delivery-architecture`). When the connection dropped while
that answer was read, undici's "terminated (other side closed)" reached `readJsonBody`, which called
every failure there a body that is not JSON: BAD_BODY, "dispatch: HTTP 200 returned a body that is
not JSON (terminated)", with "a JSON API answering with HTML is usually a proxy or a maintenance
page - retry, then check api.github.com". collect-remote printed it and exited 3, with no run line; the
MCP server's `collect` returned it as its text. Retrying dispatched, and paid for, a second run, and
nothing said the first had started. A dispatch cut off at its deadline after its 200 already said
so (ADR-0223 decision 3); one whose connection failed did not. Two neighbours said the same: a 200
that is a page and not JSON got the same "retry", and a 200 whose JSON holds no `workflow_run_id`
got "pin X-GitHub-Api-Version: 2026-03-10", which the module always does, so the remedy could only
be acted on by dispatching again. And where a remedy did say to find the run - ADR-0223's, "on the
workflow's page on GitHub and pick it up by its number" - it left the reader to tell which number
picks a run up.

`readJsonBody` read the run's polls and the artifact list too, so a run read or a list whose body
the connection dropped was "not JSON" as well; the watch retried it, as it retries BAD_BODY.

`fetchCorpus` matched each listed artifact by `a.name.startsWith(...)`. An entry with no name, a name
that is not a string, a `null` or a string entry threw a raw TypeError: collect-remote's UNKNOWN,
followed by the way back to the run, whose next download met the same list, and the MCP server's
"error: Cannot read properties of undefined (reading 'startsWith')" with no code or remedy. An entry
whose `id` is not a whole number went on into the download's address.

A 404 for a run picked up by its number - typed after `--run-id`, or given to `fetch_corpus` - said
"no run N on R, or the token cannot see it - check the number the dispatch printed": two causes, no
next step for either, and a dispatch the MCP server's caller never saw print.

A payload file whose body does not read is the one problem the validator names (ADR-0232 decision 8),
"download the artifact again", with nothing after it if the next download reads the same.

A package whose collection stopped validates PASS. collect-remote said "This is a COLLECTED CORPUS,
not an approved brief", then "Collection stopped before anything was collected"; the MCP server said
"This is a COLLECTED CORPUS (COLLECTION_FAILED)". Its README-FIRST says it holds no usable corpus.
And the MCP server's PASS text did not say what `validate` and collect-remote say of a PASS (ADR-0221,
ADR-0232): the manifest is self-attested.

collect.yml's public summary ended "**This artifact is a COLLECTED CORPUS, not an approved brief.**
... Three review steps remain, for the agent" for every run: one that wrote no package and no ledger,
one whose collection stopped, one with two steps left, and one whose package did not validate. Its
artifact row named the artifact before one was written, the name being decided before anything is
collected.

## Decision

1. **A dispatch whose 200 came and whose body the connection then dropped is NO_RUN_ID, the run named
   as started.** "the dispatch was answered HTTP 200, but the connection failed while the answer
   naming its run was read (terminated (other side closed)), so the run it started cannot be
   identified", status 200, and "GitHub answered HTTP 200: it accepted the dispatch, and the run has
   started, but the answer naming it was lost with the connection - find the run on" where it is
   found (decision 3), then "dispatching again starts, and pays for, a second run". NO_RUN_ID is what
   a 204 already is: the run started and cannot be identified. collect-remote exits 3, as for every
   dispatch that failed (ADR-0223).
2. **A dispatch's 200 that is not GitHub's JSON, or holds no `workflow_run_id`, says the dispatch may
   have reached GitHub.** BAD_BODY and NO_RUN_ID as before, each with the remedy of a dispatch cut off
   before any answer: look for a new run where it is found (decision 3), and "dispatch again only if
   none started, since a second dispatch starts, and pays for, a second run". A page where JSON was
   due may have answered in GitHub's place after the dispatch reached it, or kept it from GitHub;
   GitHub names the run in its answer to a dispatch that pins the version and asks for
   `return_run_details`, as this one does (measured 2026-09-21), so an answer without it is likely
   another's.
3. **Every remedy of a dispatch that may have started names where the run is found and which number
   picks it up**: "the workflow's page on GitHub" - and its address,
   `https://github.com/<owner>/<name>/actions/workflows/<workflow>`, when the API is GitHub's own -
   "and pick it up by its number, the one its own page's address ends with". ADR-0223's two remedies
   for a dispatch cut off at its deadline say it too (`findTheRun`, `startedRemedy`,
   `mayHaveStartedRemedy`).
4. **A body whose connection fails before it ends is NETWORK, naming its status and the cause**, as a
   download's is (ADR-0232 decision 7): "could not read run N: HTTP 200 came, but the connection
   failed while its body was read (terminated (other side closed))", with "check connectivity, then
   retry". `readJsonBody` names a body that is not JSON - a SyntaxError from the parser - as before,
   and anything else that fails the read as cut; its caller may give the cut body an error of its own
   (`cut`, the dispatch's decision 1) and the not-JSON body a remedy of its own (`notJson`). A body
   cut off at a deadline stays TIMEOUT (ADR-0223 decision 4). The watch retries a NETWORK poll, as it
   retried the BAD_BODY one.
5. **An artifact list holding an entry that is not an artifact as GitHub sends one is BAD_BODY**,
   naming the entry: "could not list artifacts for run N: HTTP 200 returned a list of artifacts whose
   entry 2 has no name" ("has a name that is not text", "is not an object", "has no whole-number
   id"), with the remedy of a list with no list (ADR-0232 decision 6), which collect-remote follows
   with its way back. Every entry of GitHub's list is an object with a string `name` and a
   whole-number `id`. Nothing is downloaded, and no folder is left.
6. **A 404 for a run picked up by its number names the run's page and a way on for either cause**:
   "no run N on R that the token can see - open the run's page, https://github.com/R/actions/runs/N:
   if it shows a run, the token cannot see it, and needs "Actions" set to read and write on R; if
   not, N is no run of R: pick up the run meant by the number its own page's address ends with".
   Without GitHub's own API the page is named by what its address ends with. It names no flag:
   `getRun` is the MCP server's read of a run too (ADR-0232 decision 1). A dispatched run's 404 keeps
   ADR-0232 decision 2's words.
7. **A payload file's ZIP-READ names the way on**: "download the artifact again; if it fails the same
   way, the package itself is damaged - regenerate it from the original corpus". Another download
   first, since the damage may be the transfer's; the paid remedy only once that has failed.
8. **A package whose collection stopped is not called a COLLECTED CORPUS.** collect-remote says "This
   package holds no usable corpus. It does not authorize building.", the MCP server "This package
   holds no usable corpus (COLLECTION_FAILED).", each before what remains (`whatRemains`, ADR-0232
   decision 9); every other state keeps its words.
9. **The MCP server's PASS text says the manifest is self-attested**, after a blank line, in
   `validate`'s words joined into one line, for every PASS, an approved brief's included.
10. **collect.yml's summary follows the package.** With no package written: "**No package was
    written.** The run stopped before its package step, and its log names the step that failed: there
    is nothing to review or build from." With one, the summary reads it with the validator a consumer
    runs, for its status and state alone: a package that did not validate is named as that, with its
    status; an approved one as an approved brief; a package whose collection stopped as one that holds
    no usable corpus; any other as a COLLECTED CORPUS; each but the first two followed by what remains
    in collect-remote's and the MCP server's words (`whatRemains`) and "`manifest.json` carries the
    authorization state". The artifact row names the artifact only once the package is written. A
    package that cannot be read for the summary is said so, without the error.

## Rejected alternatives

- **The cut dispatch body as NETWORK**, as a download's and a run read's are (decision 4). NETWORK on
  the dispatch is a dispatch that never left, and its remedy says it is safe to repeat; a caller that
  reads the code would repeat one whose run has started. ADR-0223 set NETWORK aside for a dispatch
  cut off at its deadline for the same reason.
- **As BAD_BODY, with words that say the body was cut.** BAD_BODY is an answer that is not the one
  asked for, a proxy's page among them, which may not have reached GitHub; this one is GitHub's, cut.
- **As TIMEOUT**, as one cut off at its deadline is. No deadline passed, as ADR-0232 said of the
  download.
- **A code of its own** for an answer lost after a 200. A new code under the freeze, where NO_RUN_ID
  already says that the run started and cannot be identified.
- **The library finding the run after a lost answer**, by listing the workflow's runs and taking the
  newest one created after the dispatch. That is ADR-0031's retired fallback, which races other
  dispatches; ADR-0232 set aside a lookup of the workflow's runs after a 404 for the same reason.
- **Retrying the dispatch, or reading its answer again.** The request is not idempotent, so a retry
  is the second paid run, and a body the connection dropped cannot be read again.
- **Exit 4 for a lost answer.** ADR-0223 set it aside: exit 4 promises the run's number on stdout, and
  the number was in the answer that was lost.
- **The workflow page's address built for every API.** Only GitHub's own API has a known web host;
  under another the page is named, with the number to pick the run up by.
- **"Retry" kept for a 200 that is not JSON**, since a captive page may never have passed the
  dispatch on. Which it was is not known here, and the remedy that checks for a run first costs one
  look at a page; a wrong "retry" costs a paid run.
- **An entry that is not an artifact skipped**, the rest of the list read. The list is one answer, and
  an entry GitHub never sends says the answer is not GitHub's; a skipped entry may be the corpus,
  which would read as a run with no package and send the operator to re-collect.
- **The name checked alone**, as the finding asked. The id goes into the download's address, and one
  that is not a whole number - a string holding path segments - would address another endpoint of
  the API, with the token.
- **The 404's words kept, with the token added.** The run's page tells which of the two causes it
  is, and each has its own way on; telling them apart by another request was set aside in ADR-0232.
- **The validator's other ZIP-READ wording, "download the artifact again, or regenerate it".** The
  "or" puts the paid remedy beside the one that may well work, which ADR-0232 decision 8 took out of
  this problem's company; "if it fails the same way" puts them in order.
- **The manifest's `kind`, COLLECTED_CORPUS, as the reason to keep the words for a package whose
  collection stopped.** `kind` says which of two kinds a package is, approved or not; README-FIRST,
  written from the same derivation, says this one holds no usable corpus.
- **The self-attested sentence as a text item of its own.** The PASS words are one item, so a client
  that reads one item reads them all.
- **Words in the summary true of every package, without reading it** ("README-FIRST.md inside the
  package says what it is"). They would still call a package whose collection stopped, and none at
  all, a COLLECTED CORPUS, or say nothing of what remains; the validator is the consumer's own
  reader, already on the runner.
- **The manifest read by hand in the summary.** A second reader of the package beside the validator,
  as ADR-0232 said of `nextActions`.
- **The validator's problems in the summary.** Their paths and messages can name what was researched,
  and the summary is public: hostnames and counts only, as the step says.

## Consequences

- No remedy of a dispatch whose 200 came says to retry. A lost answer names its run as started, and
  every dispatch that may have started names where to look and which number picks the run up. The
  library never dispatches twice; each dispatch is one request.
- An agent reading `structuredContent` sees NO_RUN_ID with status 200, not BAD_BODY, for a lost
  answer; BAD_BODY on a dispatch now means an answer that was not GitHub's.
- A run read or an artifact list whose body the connection dropped is NETWORK, its cause named; the
  watch retries it as before.
- An artifact list whose entry has no name, a name that is not text, or an id that is not a whole
  number is refused before anything is downloaded, with the way back in collect-remote.
- A typed number's 404 and a payload file's ZIP-READ each name a next step if the first does not
  work.
- The PASS text is true of a package whose collection stopped, and the MCP server says what
  `validate` says of every PASS.
- The summary validates the package a second time on the runner, after the step that validates it;
  a package is tens of kilobytes, and this is seconds.
- Not covered, named so it is not taken as fixed: a 204's NO_RUN_ID remedy, which diagnoses the
  server's two routes to a run id and does not say to dispatch again, is unchanged; a dispatch cut off
  at its deadline after its 200 stays TIMEOUT (ADR-0223), whose remedy, not its code, says that the
  run has started; whether a package that validated was uploaded is not read by the summary (the
  upload step's own result says it); fetchproof/README.md's section for a package's consumer (ADR-0232,
  another change's).

## Trigger to revisit

- A dispatch's answer is seen lost in use: whether its remedy found the run, with the case in hand.
- GitHub's answer to a dispatch that pins the version and asks for `return_run_details` is seen
  without `workflow_run_id`, or its artifact list with an entry without a string name or a
  whole-number id: what GitHub sends has changed, and decisions 2 and 5 with it.
- A caller of the library with an API other than GitHub's own: give it the page's address.

## Amendment, 2026-11-10 - a run read that is not a run is BAD_BODY, and four more of the remote route's words follow what happened

Prompted by the phase-2 review of the remote route, 2026-11-10, F2, F4, F5 and F7. Each was
reproduced on 39ca53f with stub fetches and the summary script run as the shell hands it to node; no
request went to GitHub.

1. **A 200 run read whose JSON is not a run is BAD_BODY, with its status** (F2). `getRun` took any JSON
   for a run: `{}` or a cache's `{"message": ...}` was a run whose status is "undefined" - the MCP
   server answered "The run is undefined. Nothing to fetch yet - call again shortly." at every call,
   and the watch waited out its deadline on a run "still undefined", then said it was still going - and
   a `null` was a raw TypeError, "Cannot read properties of null", with no code. GitHub's run always
   carries its status, so an answer that is not an object, holds no status, or holds one that is not
   text is "could not read run N: HTTP 200 returned JSON with no run status" ("JSON that is not an
   object", "a run status that is not text"), with "GitHub answers with the run and its status, so this
   answer is likely a proxy's or a cache's - retry, then check api.github.com", as an artifact list with
   no list is (ADR-0232 decision 6). The watch retries it as it retries a body that is not JSON, five
   times in a row at most, then gives its way back to the run; `fetch_corpus` returns it as an error. A
   run whose status is text is read as before, whatever else it holds.
2. **`fetch_corpus`'s 404 says first that a run `collect` has just started may not be shown yet** (F5):
   "if collect started run N a moment ago, GitHub may not show it yet - call fetch_corpus again in a
   moment; if it still answers 404: " and then decision 6's words. A 404 for the number `collect` has
   just returned got a typed number's words alone - a token that cannot see the run, or no such run -
   though collect-remote's watch retries the same 404 for a run it dispatched (ADR-0232): an agent was
   sent to change a token that was fine, or told the number was no run, with `collect`, a second paid
   run, the call left to it. The server cannot tell that number from a typed one, so its words cover
   both, the likelier first. Every other refusal keeps its words, and `getRun`'s own are unchanged.
3. **Exit 3 is said to cover a dispatch whose answer was lost or cut off** (F4): collect-remote's
   `--help` ("A 3 after a dispatch whose answer was lost or cut off may leave a run started: read the
   remedy before running this again, which dispatches, and pays for, another run."), its header, and
   the README's table of its exit codes, where 3 was "could not start" alone and a script that reads
   the code took it for a run never started (decision 1; ADR-0223).
4. **The summary names the artifact only once the upload step took it, and the step whose log holds a
   package's problems** (F7). `artifact create` writes a package and refuses it at its own read-back -
   a captured page holding a token-shaped example is enough - and the run stops there: the steps that
   validate and upload it are skipped. The summary found the file, named the artifact, which was never
   uploaded, and said "The step that validates it names its problems", a step that never ran; and a
   run cancelled before its package step was told its log names the step that failed. The package,
   validate and upload steps carry ids now, and the summary is given their outcomes and the job's
   status (`steps.<id>.outcome`, `job.status`): the artifact row says "(a package was written and not
   uploaded)" unless the upload succeeded; a package that did not validate is said to have its problems
   in the log of the step that validates it when that step ran, and of the step that packages the
   corpus otherwise, "and it was not uploaded" when it was not; a cancelled run, and a package step
   that failed without writing a package, are each said so. This covers the item "whether a package
   that validated was uploaded is not read by the summary", named as not covered above.
5. **`artifact validate`'s PASS text says what remains by the package's state** (F7), in collect-remote's
   and the MCP server's words (decision 8): "It holds no usable corpus." for a collection that stopped,
   "A collected corpus is evidence, not an approved brief." for any other state, each followed by what
   remains (`whatRemains`), where it said "A collected corpus is evidence, not an approved brief. Read
   README-FIRST.md." of every package that does not authorize building.

**Freeze (ADR-0117).** Item 1 is a new refusal, and the freeze is lifted for it, as for decision 5's: a
200 run read whose JSON is not a run is BAD_BODY, a code this request already throws. Lifted by the
owner's instruction of 2026-11-06 to do every fix the audits and the reviews found (the brief
`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item). Items 2 to 5
are words. No flag, exit, code or format is added: `--json` and `structuredContent` keep their shape.

Rejected:

- **A run with no status read as still queued**, and polled on. Such an answer never ends: the watch
  would wait out its deadline and the MCP server's caller would call for ever, as before.
- **TIMEOUT, or a code of its own, for a run read that is not a run.** No deadline passed, and BAD_BODY
  is what an answer that is not the one asked for already is, an artifact list's included.
- **Not retrying it in the watch.** A proxy's or a cache's answer may pass on its own, as a page does.
- **`fetch_corpus` retrying a 404 itself, or `collect`'s number marked as its own.** The server cannot
  tell a number `collect` returned from one typed, so a retry would hold a typed wrong number's call
  for as long as it waits; marking the number is an input of its own, under the freeze.
- **`getRun`'s 404 words changed instead.** They are collect-remote's too, whose watch already retries a
  dispatched run's 404 and words a typed number's as they are.
- **A new exit code for a lost answer.** ADR-0223 set exit 4 aside for it, and a new one is a format
  change under the freeze; the words say what the code covers.
- **The upload read from GitHub's API in the summary.** The step's own outcome is GitHub's, on the
  runner, and the summary holds no token.
- **"Read README-FIRST.md." kept after the state's sentence.** A stopped collection's README-FIRST says
  there is nothing to review, and `whatRemains` names the file to read for each state.

Not covered: the words of a completed run read whose `conclusion` is missing, which GitHub's schema
allows; they are as before. The rest of this record stands.

## Amendment, 2026-11-13 - a run read is the run asked by its id, exit 2 says what it covers, and a package not uploaded is said to be so

Prompted by the phase-2 review of the remote route, round 2, 2026-11-13, R2-F2, R2-F3 and R2-F4. Each was
reproduced on e7f6c80 with stub fetches - collect-remote over a fetch its preload replaces - and the summary script
run as the shell hands it to node; no request went to GitHub.

1. **A 200 run read whose `id` is not the number asked is BAD_BODY** (R2-F2). The amendment of 2026-11-10 read a run
   whose status is text "as before, whatever else it holds", so a gateway's `{"status": "error"}`, a health check's
   `{"status": "ok"}` or JSend's `{"status": "fail"}` was a run still going: `fetch_corpus` answered "The run is
   error. Nothing to fetch yet - call again shortly." at every call, and the watch waited out its deadline on a run
   "still error", then called it still going. GitHub's run carries its own `id`, the number its address ends with:
   GitHub's REST documentation for "Get a workflow run" (API version 2026-03-10, read 2026-11-13) answers with run
   30433642, whose `url` ends `/actions/runs/30433642` - the schema's list of required fields is drawn by the page's
   script and could not be read. So `getRun` refuses an answer with no `id` ("JSON with no run id"), an `id` that is
   not a number ("a run id that is not a number"), or another run's ("run 8, not run 7"), with the remedy a run with
   no status has. It is asked after the status, so an answer that lacks both is named as before. `fetch_corpus`
   returns it as an error; the watch retries it, then gives the way back to the run.
2. **Exit 2 is said to cover a watch or a download that ended on an answer it could not read, or on a refusal**
   (R2-F3). Since decision 1 of the amendment of 2026-11-10, such an answer six times in a row ends the watch in
   BAD_BODY, and collect-remote exits 2 - as six dropped connections, six 5xx or 429 answers, and a 401, 403 or 404
   after the run started always did - while its table said 2 is "the run failed, or the package is incomplete" and
   the remedy said the run may be fine: a script that took the table at its word dispatched again, a second paid
   run. Exit 2 is kept, and collect-remote's `--help` ("A 2 after the watch or the download ended on an answer it
   could not read, or on a refusal, leaves the run as it was, which may be fine: read the remedy - --run-id <n> picks
   it up again without dispatching another."), its header and the README's table say so, as item 3 of the
   amendment of 2026-11-10 did for exit 3.
3. **A package that validated and was not uploaded is said to be that** (R2-F4). The summary's last words came from
   the validation alone, so a package whose upload failed - the artifact store's error, a private repository at its
   storage quota - or whose run was cancelled or stopped before the upload got "This artifact is a COLLECTED CORPUS
   ... README-FIRST.md inside the package lists the three review steps", or "This package is an APPROVED brief.
   `README-FIRST.md` inside it says what to read before building", with nothing to download. It says "**A package was
   written and not uploaded:** there is nothing to download from this run." now, then why - the run was cancelled
   before its upload step took it, the step that uploads it failed and its log says why, or the run stopped before
   its upload step - and what it validated as.

**Freeze (ADR-0117).** Item 1 is a refusal, and the freeze is lifted for it as for decision 1 of the amendment of
2026-11-10: a run read whose JSON is not the run asked is BAD_BODY, a code this request already throws. Lifted by the
owner's instruction of 2026-11-06 to do every fix the audits and the reviews found (the brief
`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of 2026-11-08
(`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item). Items 2 and 3 are words.
No flag, exit, code or format is added: `--json` and `structuredContent` keep their shape.

Rejected:

- **A closed list of GitHub's run statuses**, the review's other answer. It breaks the day GitHub adds a status, and
  a gateway answering one of the listed words would still be a run.
- **Any number as the id**, not the one asked. A cache keyed wrongly answers with another run, which is no more this
  run than a gateway's JSON is.
- **Exit 4 for a watch that ended on answers it could not read** - the parent's exit for the shapes of the amendment
  of 2026-11-10, reached by its deadline. Exit 4's way on is a longer `--timeout`, which an answering proxy does not
  change; the download's own failures, after which the run may be fine too, are exit 2, so the watch's would be the
  one ending of that kind on another code; and a refusal, which needs a person's fix, on a code whose way on is to
  pick the run up again invites a loop. A code of its own is a format change under the freeze.
- **Exit 3 for a refusal of the watch**, as "no permission". It moves one of the endings exit 2 covers, where the
  words cover them all.
- **The summary asking GitHub whether the artifact is there.** The upload step's own outcome says it, on the runner,
  with no token.

Not covered: `--json` tells the endings of a 2 apart by its `code` alone - BAD_BODY, NETWORK or HTTP for a watch's or a
download's, none for a run that finished other than success.

Trigger to revisit: a caller is seen dispatching again after an exit 2 that a watch's failure ended - give that ending
a code of its own, the owner's change under the freeze; or GitHub's run answer is seen without its `id`, or with
another run's - item 1 rests on it. The rest of this record stands.
