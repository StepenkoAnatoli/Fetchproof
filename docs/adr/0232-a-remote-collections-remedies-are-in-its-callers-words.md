# ADR-0232 — A remote collection's remedies are in its caller's words, a failed download is named for what failed, and the remote route offers every depth

- **Date:** 2026-11-09
- **Status:** accepted
- **Area:** `fetchproof/lib/dispatch.mjs` (`getRun`; `waitForRun`, its new `dispatched` and the new
  `checkMs`; `listArtifacts`; `boundedDownload`; `unwrapArtifact`; `fetchCorpus` and its new
  `downloadAgain`; the new `whatRemains` and `MAX_FILE_NAME_BYTES`), `fetchproof/lib/mcp.mjs`
  (`collect`'s `depth` and `max_pages`; `fetch_corpus`'s PASS text and `isError`),
  `fetchproof/bin/collect-remote.mjs` (`--depth`, the watch, the download and the PASS text),
  `fetchproof/lib/artifact-validator.mjs` (the guard before the chain check),
  `.github/workflows/collect.yml` (the `depth` input)
- **Prompted by:** three residuals #442 left (its progress notes, "Residuals"): an artifact name too
  long to write fails as UNKNOWN, with a `--run-id` remedy that fails the same way; the `--run-id`
  wording reaches the MCP server's text; a 404 at a dispatched run's first poll, unchecked offline.
  The fresh-eyes review of #441 and #442 (2026-11-08), C5-F3 (two download outcomes send the operator
  to a paid re-collection) and M-L1 (a CRC-32 refusal is followed by derived errors with the paid
  remedy). The independent audit 2026-11-04, FP-074 (F-11) (`fetch_corpus`'s PASS text says three
  review steps whatever the state, and its `isError` cannot be true), FP-055 (F-8) (the remote route
  refuses `deep`) and FP-084 (collect-remote's text does not say what `validate`'s says since
  ADR-0221: the manifest is self-attested). And two faults found on 2026-11-09 while ADR-0223's
  deadlines were written: a download whose connection fails while its body is read comes out as
  fetch's raw TypeError, and `waitForRun` takes its `intervalMs` as given.
- **Extends:** ADR-0201 (decisions 7 and 8; amended the same day), ADR-0223 (decision 5's refusal,
  for the wait between polls, and two items of its "not covered"; amended the same day), ADR-0221
  (decision 4's sentence, in collect-remote's text too)
- **Freeze (ADR-0117):** three items are new, and the freeze is lifted for each: the refusal of an
  `intervalMs` that is not a positive, finite number, with its code `INTERVAL_MS`, which only a
  library caller can meet; the refusal of an artifact name longer than 255 bytes as UTF-8, a check
  under the code the name's other refusal has, `ARTIFACT_NAME`; and `deep` as a value of collect.yml's
  `depth` input, collect-remote's `--depth` and the MCP server's `collect.depth`, which the remote
  route did not take. Lifted by the owner's instruction of 2026-11-06 to do every fix the audits and
  the reviews found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and
  the owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the
  freeze, record the lift per item). The rest are bug fixes: remedies that sent the operator to the
  wrong place, with a 404 retried as a 5xx is where the run's number is GitHub's own; a raw TypeError;
  a wait longer than a timer holds; a text false for most states; and a sentence the package's other
  reader already prints. No flag, exit or file format is added; `--json` and `structuredContent` keep
  their shape.

## Context

Remote collection has two callers of one library: collect-remote, a command whose way back to a run
is its `--run-id` flag, and the MCP server, whose caller holds the run's number and calls
`fetch_corpus` with it. ADR-0201 kept collect-remote's flag out of the library's download errors -
`downloadRemedy` adds it in collect-remote - and ADR-0223 wrote its deadlines' remedies with no flag.
Three remedies still named it: the NETWORK remedy of `getRun` and of `listArtifacts`, "check
connectivity, then retry with --run-id N", and `fetchCorpus`'s own problem for a package inside the
wrapper that does not read, "download it again with --run-id N". The MCP server printed each to a
caller with no such flag. Every fault below was reproduced on `0870800` with stub fetches (Node
24.20.0, Windows, 2026-11-09) unless it says otherwise.

The watch ended at the first 404 before a poll had read the run, with "no run N on R, or the token
cannot see it - check the number the dispatch printed" and no way back: ADR-0201 decision 7 leaves a
404 before any poll read the run without one, because the number is what is in doubt. That holds for
a number typed with `--run-id`. For a run collect-remote dispatched, the number is the one GitHub's
dispatch answered with: the operator was asked to check a number they had not typed, and with no way
back the next step left was the command that dispatches, and pays for, another run. Whether GitHub
answers 404 for a run it has just started was not checked: there is no network here.

Four outcomes of the download named the wrong thing.

- An artifact whose name is too long for a file name failed at the write. collect.yml cannot
  make one - its names are `fetchproof-corpus-v1-` and a client reference of at most 64 characters -
  so it takes something else uploading to the run. On Windows the write failed with a raw ENOENT at
  the rename, which collect-remote reported as UNKNOWN, followed by the way back to the run, whose
  next download meets the same name (a 300-character name). On Linux the look before the write fails
  with ENAMETOOLONG, which `fetchCorpus` reports as OUT_DIR, "choose a writable output folder" (by
  the POSIX limit on a name; not run here). A 425-byte name of 200 two-byte characters was written on
  Windows, whose NTFS counts a name in UTF-16 units.
- A download that is not a ZIP at all - a proxy's or a captive portal's page answering in GitHub's
  place - was handed to the validator, whose problem for it says "download the artifact again, or
  regenerate it from the original corpus"; regenerating is a paid re-collection (C5-F3, its first
  case).
- A 200 artifact list whose JSON holds no `artifacts` array was read as an empty list: NO_ARTIFACT,
  "the run produced no package, or its artifact has expired; check the upload step, or re-collect",
  the artifact's own error, which gets no way back. A `null` body, or a list that is not an array,
  threw a raw TypeError (C5-F3, its second case).
- A download whose connection failed while its body was read came out as fetch's TypeError,
  "terminated", which collect-remote reported as UNKNOWN and the MCP server as an error with no code
  or remedy. ADR-0223 named it as not covered.

The validator does not write out a payload file whose body did not read (ZIP-READ: its CRC-32, its
length or its deflate stream wrong), and it then ran the chain check without it. A capture's damaged body
added CAPTURE-MISSING and LEDGER-INVALID, and the ledger's added LEDGER-MISSING, "the corpus arrived
without its ledger", each with "regenerate the artifact from a project that passes `handoff.mjs`",
beside the one problem that another download may well fix (M-L1).

`waitForRun` took `intervalMs` as given. NaN, a negative number, 0, null or a string made each wait a
1 ms timer, the first two with a TimeoutNaNWarning or a TimeoutNegativeWarning, so the watch polled as
fast as GitHub answered - nine polls in a watch of 60 ms, for NaN - and spent the token's rate limit
on one run. An interval longer than a timer holds (2^31-1 ms), beside a longer deadline, fired after
1 ms the same way. collect-remote has no flag for it; a library caller can pass one, and nine of the
kit's own tests passed 0.

After a PASS, collect-remote and the MCP server said "Three review steps remain" whatever the
package's state. A package whose map was classified has two; one whose three steps are done but whose
gate has not passed has none of them left, only the gate; and one whose collection stopped before it
collected anything has nothing to review. The kit's own fixture of a collected project
(`collectedProject`) is REVIEW_IN_PROGRESS, with two (FP-074 (F-11)). And the MCP server's
`isError: validation.status !== 'PASS'` stood after an early return that answers every status but
PASS, so it could not be true.

ADR-0221 put the self-attested sentence in README-FIRST and in `validate`'s text for a PASS.
collect-remote validates the same package and prints PASS, and did not say it (FP-084).

And the remote route offered three of research.mjs's four tiers. collect.yml's `depth` choice,
collect-remote's `--depth` and the MCP server's enum were probe, quick and normal, while `--max-pages`
and `max_pages` go to 25, and research.mjs, the plan template and `DEPTH_SCRAPES` offer deep, 25
pages. A run's budget is the smaller of the two (`research-run.mjs`), so a remote max_pages above 10
collected 10, with no word of it (FP-055 (F-8)). No ADR or decision record was found that excludes
deep (searched 2026-11-09).

## Decision

1. **No remedy of the library names a flag; its callers' words carry the way back.** The NETWORK
   remedy of `getRun` and of `listArtifacts` is `callApi`'s own, "check connectivity, then retry".
   `fetchCorpus` takes `downloadAgain`, its caller's words for downloading the run's artifact again,
   which the problems it adds to a validation carry: collect-remote gives "download it again with
   --run-id N", the MCP server "call fetch_corpus again with workflow_run_id N", and a caller who
   gives none gets "download it again from run N". The watch's remedies stay collect-remote's words,
   since it is the watch's one caller, and the watch's way back now follows a dropped connection's
   remedy too, which named `--run-id` itself. collect-remote's download stage adds its way back to
   an error as before (`downloadRemedy`). This is not ADR-0201's rejected "way back added in
   `fetchCorpus`": `fetchCorpus` adds nothing to an error, and the words in the problems it writes
   are its caller's.
2. **A 404 before any poll read a run its caller dispatched is retried, as a 5xx is, then names the
   way back.** `waitForRun` takes `dispatched`, which collect-remote passes unless it was given
   `--run-id`. The 404 is retried up to `MAX_POLL_RETRIES` times within the deadline; if it stays,
   the watch ends with "run N is the number GitHub's dispatch answered with, not one typed, but no
   poll could read it: GitHub may not show the run yet, or the token cannot see R's runs - look for
   it on the workflow's page on GitHub", then the way back: "the run may be fine - pick it up again
   with --run-id N rather than dispatching another". A run picked up by a number someone typed still
   ends at its first 404, as ADR-0201 decided: there the number is what is in doubt.
3. **A watch's `intervalMs` that is not a positive, finite number is refused** before the first
   poll, as its `timeoutMs` is (ADR-0223 decision 5): a DispatchError, `INTERVAL_MS`, "intervalMs must
   be a positive, finite number of milliseconds, got NaN". And no wait asks a timer for more than it
   holds: a wait is at most `MAX_TIMER_MS`, about 24.8 days, after which the watch polls.
4. **An artifact name longer than 255 bytes as UTF-8 is refused by name**, before anything is
   written: ARTIFACT_NAME, "the artifact's name is too long to be a file name: 304 bytes as UTF-8,
   where a file name holds at most 255; it begins" and its first 40 characters, with the remedy the
   name's other refusal has: "nothing was written. The corpus artifact must be named
   fetchproof-corpus-v1-<id> - check what uploaded it". It is the artifact's own error, so
   collect-remote adds no way back: another download meets the same name. The bound is counted the
   same way on every host, as the separators are: 255 is what ext4 holds, and a name within it is
   within the 255 UTF-16 units NTFS holds, since no character takes fewer UTF-8 bytes than UTF-16
   units. A wrapper's inner name is judged the same way, once flattened to its file name.
5. **A download that does not read as a ZIP is named as the download.** `unwrapArtifact` hands it on
   with why (`unreadable`, naming no entry). `fetchCorpus` writes it and validates it as before, and
   its FAIL stands, but the validator's problem for it, matched by its code and message, is replaced
   by "the download does not read as a ZIP, and GitHub sends an artifact as one (why)", whose remedy
   is the caller's way back, then "if it comes back the same, check the connection or the proxy - one
   answering in GitHub's place, or a captive page, sends a page instead - and re-collect only if a
   download over another network fails the same way".
6. **A 200 artifact list with no list of artifacts is BAD_BODY**, with its status: "could not list
   artifacts for run N: HTTP 200 returned JSON with no list of artifacts", whose remedy is "GitHub
   answers with the list, so this answer is likely a proxy's or a cache's - retry, then check
   api.github.com", and collect-remote follows it with its way back. An empty list is NO_ARTIFACT,
   as before.
7. **A download whose connection fails while its body is read is NETWORK**, with the response's
   status and the cause, redacted: "could not download artifact N: HTTP 200 came, but the connection
   failed while its body was read (terminated (other side closed))", and "nothing was written, and
   the artifact is not affected: check the connection or the proxy, then download it again", which
   collect-remote follows with its way back. A body cut off at its deadline stays TIMEOUT (ADR-0223
   decision 4), and a DispatchError the read throws, TOO_LARGE, stays as it is.
8. **No chain check runs after a payload file's body did not read.** ZIP-READ joins the hash and
   size mismatches after which the validator does not materialise the project (`DERIVED_AFTER`).
   The FAIL keeps its ZIP-READ, "download the artifact again", with none of the chain check's errors
   after it.
9. **What remains after a PASS is said by the package's state** (`whatRemains`), in collect-remote
   and the MCP server alike. REVIEW_REQUIRED, a package none of whose review is done: "Three review
   steps remain, and README-FIRST.md inside the package lists them." COLLECTION_FAILED: "Collection
   stopped before anything was collected, so there is nothing to review: reports/problems.json inside
   the package says why." Any other state: "README-FIRST.md inside the package lists the three review
   steps, and its manifest's nextActions names what is still to do." The MCP server's `isError` for a
   PASS is written `false`.
10. **collect-remote's PASS says the manifest is self-attested**, in `validate`'s two lines (ADR-0221
    decision 4), for every PASS, authorized or not. `--json` is unchanged.
11. **The remote route offers every tier research.mjs has.** collect.yml's `depth` choice,
    collect-remote's `--depth` and the MCP server's `collect.depth` take `deep`, and each one's
    description, and collect-remote's help, say that the tier is the most pages a run collects -
    probe 2, quick 4, normal 10, deep 25 - and that max_pages can only lower it. The default stays
    quick.

## Rejected alternatives

- **The MCP server rewriting the library's remedies**, `--run-id N` into a call of `fetch_corpus`.
  A text substitution over words the library may change, and the library would still speak for one
  of its callers.
- **The way back added to the download's problems by each caller, after `fetchCorpus` returns**, as
  `downloadRemedy` adds it to an error. The problems are in the validation result, which the MCP
  server returns as `structuredContent` too; editing a remedy there after the fact is the
  substitution above. A parameter puts the caller's words where the problem is written.
- **The watch's remedies without a flag as well.** The watch has one caller, collect-remote, whose
  operator needs the flag; the MCP server reads a run once and never watches.
- **Words alone for a dispatched run's first 404, with no retry.** The way back saves the paid run,
  but makes the operator do by hand what the watch can: if GitHub is a moment behind its own
  dispatch, another poll is all it takes. When the 404 is real, the retries cost at most
  `MAX_POLL_RETRIES` waits, within the deadline, and then the same remedy.
- **Every first 404 retried, a typed number's too.** A typed number is the likely cause of its 404,
  and the retries would hold back the remedy that says so for up to five intervals.
- **The run looked up in the workflow's list of runs after a 404**, to tell a lag from a token that
  cannot see the run. Another request and another remedy, for a case not seen.
- **An interval of 0 taken as "poll at once", or kept for the tests that passed it.** Polling as fast
  as GitHub answers is the fault; the tests wanted no wait worth the name, which 1 ms gives.
- **A RangeError for a bad interval.** Every error this module throws is a DispatchError (ADR-0223),
  and collect-remote reports anything else as UNKNOWN.
- **A name's length judged by the host's own limit**, UTF-16 units on Windows and bytes elsewhere.
  The same artifact would be written on one host and refused on another, and a package's name goes on
  to folders on any filesystem.
- **The write's error mapped to ARTIFACT_NAME**, ENAMETOOLONG on Linux and ENOENT on Windows.
  Windows' ENOENT also means a folder that went away, so the cause cannot be told from it; and a check
  of the name before the write costs nothing.
- **A long name shortened, or replaced by a hash.** The name carries the client reference a caller
  looks for, which `checkClientRef` refuses rather than rewrites; a package written under a name
  other than the one GitHub lists is a quiet rewrite.
- **A download that is not a ZIP refused before it is written**, as an error. A new refusal of what
  the validator already judges, and the file left on disk is what shows whose page came in GitHub's
  place.
- **The validator's own remedy for a file that is not a ZIP reworded to "download it again".** The
  validator judges a file, which may be a package someone built rather than a download, and for that
  "regenerate it" is right; the download's context is the one that knows it was a download.
- **A list without `artifacts` read as empty**, as before. The list is what the request asks for: a
  200 without it is not an answer to the request, and calling the run empty sent the operator to
  re-collect a run that has its package.
- **A body that fails mid-way as TIMEOUT, or as UNKNOWN with a better message.** No deadline passed,
  and UNKNOWN reads as a fault of the kit; NETWORK is what `callApi` calls a fetch that fails, and its
  remedy is the one that works.
- **The chain check's derived errors kept, marked as derived.** They would still carry "regenerate",
  the paid remedy, beside the one that fixes it; the hash and size mismatches stop the chain check
  for the same reason.
- **The count of the manifest's `nextActions` in the text, as the audit proposed.** The validation
  result does not carry `nextActions`, and adding them is a format change under the freeze; reading
  the manifest again in both callers is a second reader of the package beside the validator. The
  state fixes the count for REVIEW_REQUIRED, and README-FIRST.md and the manifest name the rest.
- **`isError: validation.status !== 'PASS'` kept, for a status that may come between PASS and
  FAIL.** Such a status reaches the early return; the expression only suggested that a PASS could be
  an error.
- **`deep` left out, with the reason in each description.** No reason was recorded, and none was
  found: max_pages already allowed 25 pages, so `deep` allows no spend that the bound did not, and a
  max_pages above 10 was cut to 10 with no word of it.
- **A cost cap of its own for `deep` on GitHub's runners** (a note of the audit). max_pages, 1 to 25,
  is the cap collect.yml and ADR-0033 name, with the vendor's own.

## Consequences

- The MCP server's caller is never told to use a flag it does not have: a dropped connection says to
  retry, and a download to repeat is a call of `fetch_corpus`.
- A run collect-remote dispatched outlasts a 404 that passes before its retries run out
  (`MAX_POLL_RETRIES`, five); one that stays names the run's page and the way back, with the same
  exit, 2. A run picked up by `--run-id` behaves as before.
- A library caller's `intervalMs` of 0, a negative number, NaN, null or a string is refused before any
  poll, as `INTERVAL_MS`; the kit's own tests now pass 1.
- An artifact name over 255 bytes as UTF-8 is refused on every host, Windows included, where a name
  of up to 255 UTF-16 units was written. collect.yml's names are at most 89 bytes, so no package the
  kit uploads is refused.
- A proxy's page as the download, a list with no list in it, and a connection that drops mid-body
  each say to download again, with the way back, where they said to re-collect, called the run empty,
  or came out as UNKNOWN. A package whose body does not read FAILs with that one problem.
- The PASS text is true for every state, and collect-remote's PASS says what PASS does not show.
- A remote run can be `deep`. The descriptions say what was already true: max_pages counts only up to
  the tier's pages, so the defaults, max_pages 8 and depth quick, collect at most 4. A repository whose
  collect.yml predates this one has no `deep` among its options: GitHub is expected to refuse a value
  outside a choice input's options when the run is dispatched, which was not checked here (no
  network), and max_pages bounds the pages either way.
- Not covered, named so it is not taken as fixed: the MCP server's PASS text does not say that the
  manifest is self-attested, nor does fetchproof/README.md's section for a package's consumer (another
  change's); a dispatch whose 200 body fails mid-way is BAD_BODY, whose remedy says to retry, which
  starts, and pays for, a second run; `readJsonBody` calls any body that fails mid-way "not JSON"; an
  artifact list's entry with no string `name` throws a raw TypeError; the remedy for a typed number's
  404 still says "check the number the dispatch printed".

## Trigger to revisit

- A run collect-remote dispatched is seen to end in a 404 after its retries while the run went on:
  look it up in the workflow's runs, or wait longer, with the timings in hand.
- An artifact the kit should read is seen with a name over 255 bytes, on a filesystem that holds it:
  judge the name by its host, with the case in hand.
- A second caller of the watch: its way back becomes a parameter, as `fetchCorpus`'s `downloadAgain`
  is.
- A cost cap is asked for `deep`: a limit, through an ADR.

## Amendment, 2026-11-09 - the items not covered are covered but one (ADR-0243)

Of the consequences' "not covered", ADR-0243 covers all but the README's. A dispatch whose 200 body
fails mid-way is NO_RUN_ID, naming its run as started and where to find it, and no longer says to
retry; any body read as JSON that fails mid-way is named as cut - NETWORK, with its status and its
cause, as decision 7's download is - not "not JSON"; an artifact list's entry that is not an object
with a string name and a whole-number id is BAD_BODY, as decision 6's list with no list is, not a raw
TypeError; the MCP server's PASS text says that the manifest is self-attested, as decision 10 has
collect-remote say; and a typed number's 404 names the run's page and a way on for either cause.
ADR-0243 also carries decisions 8 and 9 further: a payload file's ZIP-READ names the way on if another
download reads the same, and a package whose collection stopped is not called a COLLECTED CORPUS.
fetchproof/README.md's section for a package's consumer is as it was. The rest of this record stands.

## Amendment, 2026-12-25 - the way back to a run is printed before the wait, a value that is no token is passed over, and nothing dispatched begins like an option

Prompted by the review from six points of view, 2026-12-24, F-55, F-57, F-58 and F-116.

1. **With `--json` collect-remote writes the run's line to stderr before it waits.** It printed nothing until the wait was
   over. An agent whose shell stopped it earlier held a paid run it could not name, and the next step was to pay for
   another. Stdout stays one JSON value. With `--no-wait` that value comes at once, and stderr is left alone. The wait is
   50 minutes by default (ADR-0301).
2. **A token variable whose value holds a line break, a space or a character past ASCII is passed over by name**, as one
   that holds the text of a reference is. A token pasted in two lines went into the request's header. Node's refusal
   quotes the header, and `redact` knows a token by its shape, so the second line was shown under "check connectivity".
3. **A topic or a prior that begins with `--` is refused before a dispatch.** The collector handed each to a command as a
   word of its own: `--file=<path>` as the prior registered a file of the runner's. collect.yml ends the options before
   it now too.
4. **Decision 4 is amended**: the entry in GitHub's wrapper names no file, so its length is not judged (ADR-0301).

Rejected: **a refusal of a broken token in place of the next variable**, as a good one may stand there; **the run's line in
the JSON**, which is one value at the end. The rest of this record stands.
