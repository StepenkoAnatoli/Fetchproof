# ADR-0218 — A command's JSON carries the network's and a package's text redacted and as JSON's own escapes, its lines escape every field the network wrote, and the operator's own folder prints as typed

- **Date:** 2026-11-08 (amended twice on 2026-11-09, three times on 2026-11-10, three times on 2026-11-13, once on 2026-11-14, once on 2026-11-15 and once on 2026-11-27, below)
- **Status:** accepted
- **Area:** `fetchproof/lib/render.mjs` (`printable`'s `asGiven`; the new `printableJson` and
  `cleanStrings`), `fetchproof/bin/collect-remote.mjs` (`--json`, `die`, the run, status and retry
  lines), `fetchproof/lib/mcp.mjs` (`ok`, `text`, `shown`, the run-state texts, `fetch_corpus`'s
  folder refusal, the stdio loop's writer), `fetchproof/bin/artifact.mjs` (`validate --json`),
  `fetchproof/bin/research.mjs` (the run's log lines, the stopped line, the vendor meter); by the
  amendment, the download's catch in `collect-remote.mjs` and `fetch_corpus`'s in `mcp.mjs`,
  `fetchproof/lib/evidence-context.mjs` (`renderContext`) and `fetchproof/bin/evidence-context.mjs`
  (`--json`); by the second amendment, the same two catches again and `renderContext`'s lines for the
  unknown itself; by the third, `bin/audit.mjs` and `printableLines` in `render.mjs`; by the fifth,
  `renderFindings` in `render.mjs` and the printers of `bin/` and `hooks/` it names; by the sixth, the
  remedies of `lib/handoff.mjs`, the refusals of `lib/provenance.mjs`, `lib/prior.mjs`, `lib/decompose.mjs` and
  `lib/research-run.mjs`, and `bin/doctor.mjs`, `bin/research.mjs` and `bin/decompose.mjs`; by the seventh,
  `cannotStart`, the Fix and GATE_OFF lines in `fetchproof/bin/gate.mjs`, the edit hook's "Judged by" and its JSON,
  `printsAsTyped` in `render.mjs`, `evidenceAt` in `fetchproof/lib/corpus.mjs` and the refusals of
  `fetchproof/bin/export-warc.mjs` and `fetchproof/bin/artifact.mjs`; by the eighth, `printsInCommand`, `UNTYPED` and the
  `asGiven` of `printableLine` and `printableLines` in `render.mjs`, the Fix line in `fetchproof/bin/gate.mjs` and the
  restore fix in `fetchproof/lib/gate.mjs` (`shellWord` removed), `evidenceAt` again, the lock refusals' commands in
  `fetchproof/lib/provenance.mjs` and their printers (`bin/research.mjs`, `bin/decompose.mjs`, `bin/prior.mjs`,
  `bin/doctor.mjs`, `bin/audit.mjs`), `research --status`'s providers, `misspelledRemedy` in `fetchproof/lib/handoff.mjs`
  and the edit hook's "Judged by"; by the amendment of 2026-11-14, `UNTYPED` and `printsInCommand` in render.mjs and
  `misspellingFix` in `fetchproof/lib/corpus.mjs`; by the amendments of 2026-11-15 and 2026-11-27, the commit hook's Run
  line (`decide_without_gate` in `fetchproof/githooks/pre-commit`), and by the latter the timeline's cells (`cell` in
  `fetchproof/lib/timeline.mjs`)
- **Prompted by:** two residuals of #442, named in ADR-0200's consequences and carried into the
  brief of 2026-11-06 (`fetchproof-audit-rest-brief-2026-11-06.md`, the known open items from
  `fetchproof-p1-fixes-progress.md`, "Residuals"): `collect-remote --json` and the MCP server's
  `structuredContent` carry a package's text neither escaped nor redacted; a refusal that quotes the
  operator's own path escapes a joiner in it. And the fresh-eyes review of #441 and #442
  (2026-11-08), C5-F1 (collect-remote's own lines and the MCP server's run-state text print network
  text raw) and C5-F2 (research.mjs prints a fetched error page's title raw).
- **Extends:** ADR-0200 (decisions 6 and 7, and the consequences this closes; amended the same day),
  ADR-0201 (the watch whose status and retry lines these are)
- **Freeze (ADR-0117):** a bug fix. Every value a JSON parser reads is unchanged: JSON's escapes
  decode to the same text. Redaction was already the rule of every message collect-remote prints
  ("Every message this program prints is redacted on the way out", its header) and of the MCP
  server's errors, and `--json` and `structuredContent` were the places it did not reach. No flag,
  check, refusal, code, exit or file format is added. Done under the owner's instruction of
  2026-11-06 to do every fix the reviews found (the brief, "The owner's words") and the owner's
  decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4).

## Context

ADR-0200 decided that what a command prints from a package is escaped by Unicode property where it
is printed (`printable`), and that `structuredContent` and `--json` carry the text as it came, "as
data a JSON parser reads, not lines". Its consequences named what that left: the two JSON outputs
neither escaped nor redacted, and a refusal that quotes the operator's own folder showing a joiner
in it as an escape.

JSON is read by a parser at the end, and on the way it passes through terminals (an operator who
runs `--json` by hand), CI logs, an agent's tool output and the MCP server's stdio stream, whose
framing is one message a line. `JSON.stringify` - and `canonicalJson`, which uses it - escapes C0,
`"`, the backslash and a lone surrogate, and nothing else `printable` escapes: DEL, C1 (U+0085,
which Python's `splitlines` takes for a line end; U+009B, a terminal's 8-bit CSI), U+2028 and
U+2029, the format characters (the bidirectional overrides, the zero-width characters, U+FEFF), the
tag characters and the variation selectors went out raw (checked on Node 24.20.0). And `die()`
wrote its `--json` payload with no redaction at all, while its human line redacted the same text: an
error quoting a proxy's body (`BAD_BODY` quotes what V8 could not parse), a conclusion or a page
holding a token-shaped string went out in clear, as a package's problems did in `structuredContent`.

The fresh-eyes review of #441 and #442 found the lines a person reads short of the same rule, C5-F1
and C5-F2.
`collect-remote`'s `say()` redacts but does not escape, and its run line (`run N <html_url>`), its
status line and its retry line (`poll failed (<message>)`) printed what api.github.com answered -
or whatever answers for it: a TLS-inspecting proxy, a captive page. The MCP server's "The run is
<status>" and "The run finished <conclusion> ... open <html_url>", and `collect`'s text, a
`JSON.stringify` of the dispatch's answer, did the same. The review's probe wrote four lines a
line-splitting reader took for a verdict beginning PASS, and ESC sequences - an OSC 52 clipboard
write, cursor movement - into stdout. `research.mjs` wrote every line its run logs as it was built,
and a page that answers 4xx or 5xx carries its title into its failure line; the keyless and browser
routes decode `&#27;` to ESC, and their whitespace collapse leaves ESC, C1, the bidirectional
controls and the tag characters. Search results' URLs, a vendor's error and a snapshot's address
ride those lines too. No middlebox is needed for this one: any page a plan names or a search finds
can answer so.

`printableFile` had fixed the joiner case for the saved file's line alone: the `OUT_DIR` refusal
quotes the `--out` folder (`usableOutDir`), and `die()` escaped the whole line, so a folder spelled
with Persian's U+200C or an emoji sequence's U+200D was named as one that does not exist.

## Decision

1. **Machine-readable output writes each character `printable` escapes as JSON's own escape.**
   `printableJson(text)` takes what `JSON.stringify` or `canonicalJson` wrote and writes each such
   character as `\uNNNN` - a surrogate pair of them past U+FFFF - and leaves the white space between
   the tokens, which is all a raw C0 character can be in that text. A parser reads the same value;
   the text holds nothing that begins a line, drives a terminal or hides. It writes every payload of
   `collect-remote --json`, refusals included, `artifact validate --json`, every line the MCP
   server's stdio loop writes, and a tool result's text when it is a JSON value (`collect`'s).
   `canonicalJson` is unchanged.
2. **`collect-remote --json` and the MCP server's `structuredContent` are redacted string by
   string** (`cleanStrings(value, redact)`), at any depth, before they are serialized - the order
   `renderProblems` keeps, because `redact` reads words and in a JSON text an escape such as `\t`
   before a token leaves no word boundary in front of it. The MCP server does it in `ok()`, where it
   builds every result, as `err()` redacts its message. The one string kept as it is is
   collect-remote's `file`, the path it wrote, which a consumer opens: its name is the artifact's,
   which GitHub shows anyone who can read the repository, and the saved line a person reads redacts
   it. `artifact validate --json` is escaped and not redacted, as its human output is: a problem
   never quotes a secret's value.
3. **A line a person or an agent reads escapes each field the network wrote, where the line is
   built:** collect-remote's run, status and retry lines (`printable(redact(...))`; `say()` keeps the
   line feeds the kit's own lines mean), and the MCP server's run-state texts (`shown`).
4. **`research.mjs` escapes every line the run logs, where it prints them.** Each is one line by
   construction and carries what pages, search providers and vendors answered, so one `printable` in
   its log callback covers the lines `research-run.mjs`, `collect.mjs`, `search-session.mjs` and
   `credits.mjs` build. The summary's `stopped ... during` (a query or a URL) and the vendor meter's
   error and renewal date are escaped the same way.
5. **The operator's own folder prints as typed.** `printable(text, { asGiven })` leaves each place
   the text quotes one of `asGiven` as it is and escapes the rest. collect-remote passes its `--out`
   folder, resolved, to the refusals about that folder, before the dispatch and after the download;
   the MCP server resolves `out_dir` before it checks it, so the refusal quotes the absolute folder,
   and passes it for an `OUT_DIR` refusal. Redaction still runs first, over the folder too. This is
   the saved line's rule (`printableFile`, ADR-0200 decision 7), now in the refusal that names the
   same folder. In `--json` the folder needs nothing of its own: its value is unchanged.

The choice the plan left to this record - the JSON's characters as JSON escapes or as printed text
- is decision 1: `--json` is a scripted contract, and an escape that changes a value breaks its
consumers.

## Rejected alternatives

- **`printable` over each value before it is serialized** (the escapes written as text; the review's
  "build collect's text from shown fields"). It changes the value a consumer reads: `file` would name
  a path that does not exist where the artifact's name or the folder holds a joiner - the case
  `printableFile` was written for - a consumer comparing a code or a message with the package's own
  text would meet escapes, and the escape cannot be undone, since a package's literal six characters
  `\u2028` and a real U+2028 print alike. A consumer that prints the value through its own
  escaper would show it escaped twice. JSON's escapes protect the terminals, logs and line readers
  the bytes pass through, and leave the value; a consumer that prints a value it parsed is a printer,
  and escaping is its job there - ADR-0200's "escaped where it is printed".
- **The escape inside `canonicalJson`.** It renders the ledger's entries and the conformance vectors
  byte for byte, and every hash in a ledger depends on that rendering: an entry holding such a
  character would hash differently, and a ledger already written would stop verifying.
- **Redacting the JSON's text after it is serialized.** The keyword rule would run over the JSON's
  own quotes and keys, and an escape such as `\t` before a token leaves no word boundary in front of
  it, so a credential after a control character would print in clear - what `renderProblems` found
  for its own escapes.
- **Redacting `file` too.** A redacted path names a file that does not exist, for a name anyone who
  can read the repository sees, and the line a person reads redacts it already.
- **Narrowing the docs instead** (the review's other fix, and ADR-0200's "not covered"). The JSON
  reaches the terminals and logs the lines reach, and the owner asked for the residuals to be fixed.
- **The operator's folder escaped for the characters that end a line or drive a terminal alone, its
  joiners printed as typed.** The saved line prints the same folder as given (ADR-0200 decision 7),
  so one folder would print two ways in one run; and the operator's own text is not what ADR-0200
  guards against - it holds what the operator wrote, and a folder holding such a character prints it
  in the saved line already.
- **The operator's text left as given wherever any message quotes it, or the folder as the caller
  spelled it.** Only the refusals about the folder quote it, and matching it in every error would
  leave raw any text of the network's that happened to equal it. The folder kept is the absolute
  one, which an artifact's name, holding no separator, cannot contain.
- **A refusal built in parts, the error carrying which part is the operator's** (a field on
  `DispatchError`). A structured message is a shape of its own for one refusal that every caller of
  the error would have to learn, where the printer already holds the folder it was given.
- **research's lines escaped field by field where they are built** (the review's first fix). A dozen
  sites in four modules, and one missed prints raw: ADR-0200's reason for escaping where text is
  printed. The cost is named below: the operator's own query or URL on such a line shows a joiner as
  an escape, since it stands beside the network's text there, and a progress line is read, not typed.
- **The title escaped where `collectOne` builds the reason** (the review's test). The reason is also
  the ledger's `error` and the run result's `reason`, data that travels, and the ledger is never
  edited: an escape written there would stay there.

## Consequences

- `collect-remote --json`, `artifact validate --json` and every line the MCP server writes hold no raw
  character `printable` escapes, and every value parsed from them is the one sent. A consumer that
  compares the bytes across kit versions sees escapes where such characters were; a parser sees no
  difference. `artifact validate --json` stays canonical: two runs over one package write the same
  bytes.
- `collect-remote --json` and `structuredContent` carry a credential-shaped string as `<redacted>`, as
  the lines beside them do - a package's own value spelled like one, a client reference shaped as a
  GitHub token, among them; `file` is the path as written.
- A consumer that prints a value it parsed from them still prints what the network or the package
  wrote: escaping is its job there.
- The MCP server's `fetch_corpus` names an `out_dir` it cannot use by its absolute path; it echoed the
  path as given.
- A refusal about the output folder prints it as typed, joiners and whatever else it holds included,
  as the saved line does.
- research's progress lines show a joiner or a control in a plan's query or URL as an escape.
- Not covered, named so it is not taken as fixed: text the checks quote from the corpus - preflight's
  findings over EVIDENCE.md, research's `TABLE_HIDDEN` refusal - other commands' JSON (`preflight`,
  `doctor`, `measure`), and `decompose.mjs`'s progress lines, which carry search results, print as
  before.

## Trigger to revisit

- A consumer is found reading `--json` or the MCP stream by its bytes rather than its values - a grep
  for a name in another script, a hash across kit versions: document the escaped set beside the
  format, with the consumer in hand.
- A folder in use is found that the as-typed rule prints misleadingly (one holding a line separator):
  narrow decision 5 with the case in hand.
- The checks' quotes of corpus text, or decompose's lines, are found printing what a page wrote where
  it matters: extend the rule to them.

## Amendment, 2026-11-09 - a failed package write names the folder as typed, and evidence-context escapes a page's text

The re-review of 2fe548f (2026-11-09) found decision 5 and this record's words short of the code in two
places, and the tests short in a third: C15-F1 to C15-F3, all low, none a regression. A bug fix under
ADR-0117, as the decisions it amends are: no flag, check, code, exit or file format is added.

1. **A package write that fails names the folder as typed** (C15-F1). Decision 5 reached the refusals
   about the folder (`OUT_DIR`) alone. A package write can fail after the folder was checked: a folder
   at the package's name, as the tests make it fail; on a machine, the old package held open by a ZIP
   viewer or an antivirus scan when the run is picked up again, or Controlled Folder Access refusing
   node.exe (both traced, not run). Node's error, which collect-remote and the MCP server report as
   `UNKNOWN`, names the scratch path and the target path inside the folder, and both printed the folder
   escaped. Now both pass the folder as `asGiven` for an `OUT_DIR` refusal and for any error that is not
   a DispatchError. Such an error is in Node's or V8's own words: an answer's text reaches a message only
   through a DispatchError (`callApi`, `readJsonBody`, the status checks), so no text of the network's is
   matched against the folder. Without `out_dir` the MCP server's folder is the system temp folder
   (`tempBase`), and its refusal of that folder, and a failed write under it, name it as it is. The code
   stays `UNKNOWN`, and collect-remote's remedy the way back to the run. collect-remote's `--json` needed
   nothing: its `error` held the folder as typed already.
2. **evidence-context escapes what a cited row shows** (C15-F2). The list of what this record does not
   cover did not name it, and it printed a collected page's text as the page had it - the source's
   title, the row's URL and Finding, the excerpt, the extractor's pick - into the operator's terminal and
   an agent's context, where its output is meant to land (ADR-0076); its `--json` was
   `JSON.stringify`'s. In the re-review's probe a page held a clipboard write (ESC ] 52 ... BEL), U+2028
   and U+0085, two lines beginning PASS for a reader that splits lines on them. Now `renderContext`
   escapes each field a cited row shows where its line is built (`printable`), each excerpt line after
   the split so that the excerpt keeps its own line feeds, and a related row's line and a gap's the same
   way; `--json` is written through `printableJson`, its values unchanged and its bytes the same for one
   corpus. The unknown's own lines - its wording, why it blocks, its recorded status - are the
   contract's, which the collector never writes, and print as typed, as the operator's folder does.
3. **A test runs collect-remote's human result past the download** (C15-F3). The saved line, the
   problems and the status line were pinned by source greps alone, so `printable` moved into `say()` -
   which prints each line feed the kit's own lines mean as an escape - would have passed every test, and
   so would `file` redacted in `--json`. The new test fetches a package that does not validate, under a
   name shaped like a token, and asserts the blank lines, the problems and the status as lines, and
   `file` as written.

The rejected alternative "the operator's text left as given wherever any message quotes it" said "Only
the refusals about the folder quote it": a failed write quotes it too, and the folder is matched there
now. Its reason stands for the network's text, which reaches a message only as a DispatchError, and no
DispatchError but `OUT_DIR` has the folder matched.

Rejected alternatives:

- **The failed write turned into an `OUT_DIR` refusal in `fetchCorpus`** (the re-review's smallest fix:
  both callers' `asGiven` would then apply unchanged). It changes what the error says, not only how it
  prints: its code, which a consumer of `--json` and `structuredContent` reads, and its remedy -
  `OUT_DIR`'s "pass an existing writable folder" is the wrong advice for a package another program holds
  open, in a folder that is writable - and a remedy of its own for a failed write is a change of its own.
  The printer holds the folder already, this record's reason against a refusal built in parts.
- **The folder matched in every error the download ends with.** A DispatchError carries the network's
  text - an artifact's name, a server's message - and matching the folder there would leave raw any of
  it that happened to equal the folder: this record's reason, which holds.
- **evidence-context named as not covered, and the CHANGELOG narrowed** (the re-review's other fix). Its
  output lands in an agent's context by design, the fix is one renderer and one writer, and the owner's
  instruction of 2026-11-06 is to do every fix the reviews find.
- **Every evidence-context line escaped, the unknown's wording too.** The contract is the project's own
  text, written by its agent or operator and never by the collector; escaped, a contract worded in
  Persian would show its joiners as escapes in the one place it is read whole.
- **A rewritten Finding printed as typed, the collector's draft alone escaped.** A rewrite quotes the
  capture word for word (`[quote: ...]`, ADR-0087), so it carries the page's characters too, and which
  Findings were rewritten is a judgement this command does not make.

Consequences:

- A failed package write names the folder as typed in collect-remote and in the MCP server, and the MCP
  server names the system temp folder as it is.
- evidence-context shows a page's joiners - Persian's U+200C, an Indic conjunct's U+200D, an emoji
  sequence's - and every other character `printable` escapes as an escape in its lines, as research's
  and collect-remote's lines do. `--json` carries them as JSON's escapes, which a parser reads as the
  same text; a consumer comparing its bytes across kit versions sees escapes where such characters
  were.
- Not covered, as before: the checks' quotes of corpus text, the JSON of `preflight`, `doctor` and
  `measure`, and decompose's progress lines. Found while fixing C15-F2 and not fixed here:
  `audit --show` prints an audit as its file holds it (`bin/audit.mjs`), and an audit holds the
  evidence rows' Findings and URLs. (Covered by the third amendment.)

Trigger to revisit, added: a failed write is found where `UNKNOWN` and the way back to the run are the
wrong advice - a package held open that picking the run up again meets again: name the write in
`fetchCorpus`, with a remedy of its own.

## Amendment, 2026-11-09 - the unknown's own lines are escaped but for their joiners, a folder reached through a link prints as typed, and the network's text in a failed write is named

The re-review of 545851b (2026-11-09), the first amendment's commit, found that amendment short in four
places and the tests in a fifth: C15b-F1, medium and not a regression; C15b-F2 and C15b-F3, low; C15b-F4,
low and a regression of the first amendment; C15b-F5, low. Its breaker's report holds each finding's
probe. A bug fix under ADR-0117, done under the instruction and decisions this record cites: no flag,
check, refusal, code, exit or file format is added.

1. **evidence-context escapes the unknown's own lines as it escapes a page's text, but for the joiners
   U+200C and U+200D** (C15b-F1). The first amendment's item 2 printed the unknown's wording, why it
   blocks and its recorded status as typed, as "the contract's, which the collector never writes", and
   its rejected alternative "every evidence-context line escaped" gave the same ground: "written by its
   agent or operator and never by the collector". Both are false. auto-collect (ADR-0148) turns a
   builder's request, which arrives over git and which `requests.mjs` calls untrusted input, into a
   contract row (`applyRequest`), and the intake asks of its `fact` and `blocks` only non-blank text of
   at most 300 characters; the cell writer changes only `<`, the line ends and `|`. In the re-review's
   probe a request holding U+2028, U+0085, a clipboard write (ESC ] 52 ... BEL), a tag character and
   U+202E was taken in, written as U-1, and printed raw by `evidence-context U-1` and by `--all`, into
   the collector's reviewer's terminal and context: two lines beginning PASS for a reader that splits on
   them. A received package's own contract, in the local review ADR-0052 keeps, is a second such source
   (traced by the breaker, not run). `--json` was clean. Now `renderContext` prints the three lines
   through `printable`, run by run between the two joiners (`contractText`): they print as typed - so a
   contract worded in Persian, or holding an Indic conjunct or an emoji sequence, reads as it was
   written, the rejected alternative's other reason, which holds - and every other character
   `printable` escapes is escaped. Split on the joiners, not passed as decision 5's `asGiven`, whose
   search starts again at each match: over a long cell of joiners, a received package's, that is
   quadratic. (A word or a sequence the joiners join reads as written; an emoji's U+FE0F and a
   directional mark show as escapes: the third amendment, item 2.)
2. **A failed package write over a package already there is named by the folder's real path as typed
   too** (C15b-F2). `writeBytes` resolves a target that exists through `fs.realpathSync` and writes its
   scratch beside the real path, so Node's error names the folder by it: where `--out` or `out_dir`
   passes through a junction or a symbolic link, another spelling than the one typed, which `asGiven` did
   not match, so it printed escaped, as before the first amendment. A target that exists is that
   amendment's own scenario and its tests' trigger. Both catches now keep the folder's real path too,
   when the folder exists; decision 5's printer takes several and keeps the longest at a place.
3. **The network's text does reach such an error, and stays escaped** (C15b-F3). The first amendment's
   item 1 said that an answer's text "reaches a message only through a DispatchError", its correction of
   the earlier rejected alternative that the network's text reaches a message "only as a DispatchError",
   and collect-remote's comment said the first. Node's write error names the package's file name, which
   is the artifact's as api.github.com listed it, or a wrapper's entry name: in the re-review's probe a
   name holding U+2028 and PASS stood in that message. It stays escaped for the reason this record gave
   first, in its rejected alternative "the operator's text left as given wherever any message quotes it":
   the folder kept is the absolute one, which a file name, holding no separator, cannot contain. The
   comment says so now.
4. **A sentence copied from the excerpt is found by the quote check** (C15b-F4, a regression). The first
   amendment's escapes reach the excerpt, the Finding and the extractor's pick, the text an agent copies
   a quote from, and a sentence copied with a zero-width space, a soft hyphen, a TAB, a variation
   selector or a joiner escaped in it failed `quote-not-found`, where it had been found. Decided in
   ADR-0238: the quote comparison reads each escape `printable` writes as the character it names. The
   first amendment's consequence that the excerpt shows such characters as escapes "as research's and
   collect-remote's lines do" left out that cost.
5. **A test runs `--all` and `--all --json` over such text** (C15b-F5). The first amendment's tests ran
   the answer for one unknown and its `--json` alone, so `printableJson` kept to that answer would have
   passed them all.

Rejected alternatives:

- **The request refused at intake** (`requestProblems`: a `fact` or `blocks` holding a character
  `printable` escapes, the joiners aside; the re-review's other fix). A refusal of its own, which the
  freeze would have to lift; and it covers the request alone, not a received package's contract nor a
  contract an agent misled by a page wrote. ADR-0200 escapes where text is printed because a check at
  each writer misses the next writer.
- **The joiners escaped too, the three lines through `printable` as they are.** The first amendment's
  second reason stands: a contract worded in Persian would show escapes in its words, in the one place it
  is read whole. A joiner begins no line, drives no terminal, and spells nothing alone.
- **The docs qualified instead** ("unless the folder is reached through a link"; the re-review's other
  fix for C15b-F2). The fix is one expression in each catch, and the case is the first amendment's own.
- **Node's message rewritten with the folder as typed**, in `writeBytes` or in `fetchCorpus`. The message
  names where the write went; rewritten in `writeBytes`, every caller's error would change, and in
  either it would name the path through the link, which is not where the write went - where the two
  printers can hold both spellings.

Consequences:

- evidence-context's lines hold no raw character `printable` escapes but the joiners of the contract's
  words; the unknown's wording, why it blocks and its status show the rest as escapes, as a page's text
  does. `--json` is unchanged.
- A failed package write names the folder as typed, or as its real path, joiners included, whichever
  spelling Node's error carries: the first amendment's consequence holds through a link too.
- A quote copied from the excerpt as printed is found (ADR-0238).
- Not covered, as before: the contract's other printers - preflight's findings quote DISCOVERY.md, as
  this record's "the checks' quotes of corpus text" - and `audit --show`. (`audit --show`: covered by the third
  amendment.)

Trigger to revisit, added: a contract is found that the escapes make unreadable beyond its joiners - a
script that needs another default-ignorable character to be read: keep that one as typed too, with the
case in hand.

## Amendment, 2026-11-10 - `audit` prints what it reads from the audit folder escaped, and the contract's other hidden characters are named

Two items the amendments above left: `audit --show`, which both name as not covered, and three texts the second made
false (the re-review of 74647cc, 2026-11-09, C15c-F3, low, words). A bug fix under ADR-0117, done under the instruction
and decisions this record cites: no flag, check, refusal, code, exit or file format is added.

1. **`audit` prints what it reads from the audit folder escaped, line by line** (found while fixing the re-review of
   2fe548f, C15-F2; the first amendment's Not covered). `audit --show` printed an audit as its file holds it, and an
   audit holds the evidence rows' Findings and URLs, a page's text: its ESC, BEL, U+2028, U+0085, U+202E and tag
   characters reached the terminal raw, and a reader that splits lines on them read three lines beginning PASS. Now
   `--show` prints the file through `printableLines` (render.mjs) - each line through `printable`, run by run between
   the joiners U+200C and U+200D, which print as typed, the rule `contractText` keeps for the unknown's lines, as an
   audit holds the contract's, the map's and the brief's words beside the page's with no field to tell them apart; each
   line feed, and the carriage return before one, kept as the line end it is. `--list` and the run's own lines print a
   topic, a version, a slug and a failure's reason the same way (each as one line since the fourth amendment, below,
   which found a line end in one printed as a line).
2. **The contract's other hidden characters show as escapes, and three texts said otherwise** (C15c-F3). `contractText`
   keeps the two joiners as typed and nothing else, so an emoji's U+FE0F - which the rainbow flag, heart on fire and the
   keycaps hold - and a directional mark, U+200F or U+061C, print as escapes in the unknown's lines. The second
   amendment's item 1 said a contract "holding an Indic conjunct or an emoji sequence, reads as it was written",
   evidence-context.mjs's comment said the same, and the CHANGELOG that "a contract worded in Persian still reads as
   typed": true of a word or a sequence the joiners join, not of one holding U+FE0F or of a text holding a mark. The
   behaviour stands, as this record decides it: a directional mark reorders what a terminal shows of the text after it,
   the reason decision 1 escapes the format characters by property, and ADR-0238 kept the variation selectors and the
   marks escaped in the excerpt for that reason; the second amendment's trigger keeps another character as typed only
   for a contract the escapes make unreadable, and a flag that shows its `\ufe0f`, or a Persian line its `\u200f`, is
   read. The three texts now say so, and a test pins the lines.

Rejected alternatives:

- **U+FE0F kept as typed too** (the re-review's other remedy, which the second amendment's trigger allows with a case in
  hand). A run of variation selectors is a hidden text an agent reads, the reason `printable` escapes them by property,
  and a flag with its selector escaped is still read; kept, it would be a list by character beside `printable`'s
  properties, which this record's base decision left behind.
- **`--show` printing the file as it holds it, and its help naming the cost.** The help would send its reader to the
  file this command prints, and the escapes cost a reader nothing the audit holds: the file, its bytes and its version
  are unchanged (`IMMUTABLE_AUDIT`).

Consequences:

- `audit --show`, `--list` and the run's lines hold no raw character `printable` escapes but the joiners, and the line
  ends of the audit `--show` prints (true of `--list` and of `--zip`'s line since the fourth amendment, below).
- evidence-context's unknown lines show an emoji's U+FE0F and a directional mark as escapes, as they did; the texts say
  so. The first and second amendments' "Not covered" items for `audit --show` are covered here.

Trigger to revisit, added: an audit's reader found needing a character `printableLines` escapes as typed - a script
that needs another default-ignorable character to be read: keep that one as typed too, as the second amendment's
trigger says for the contract.

## Amendment, 2026-11-10 - a field `audit` prints is one line, and the bundle's name prints escaped

The re-review of 90d6b4e (2026-11-09), C41-F2 (low, not a regression): the third amendment's item 1 was incomplete. A bug
fix under ADR-0117, done under the instruction and decisions this record cites: no flag, check, code, exit or file format
is added; the refusal of a bundle's name that the fix leans on is ADR-0250's.

1. **One field, one line.** `--list` and the run's lines printed a topic, a slug, a version and a reason through
   `printableLines`, which keeps a line feed, and the carriage return before one, as a document's line ends: a manifest
   topic holding them printed as three lines, two of them beginning PASS. Now every line of `audit` but the audit
   `--show` prints is written through `printableLine` (render.mjs): run by run between the joiners, which print as typed,
   each other run through `printable`, a line feed and a carriage return escaped with the rest. `printableLines` prints
   `--show`'s document alone, its line ends kept, and is built on it.
2. **The bundle's name prints escaped.** `audit --zip` printed the name it wrote - the manifest's key, version and date
   - as it stood: a key holding U+2028 and a date holding U+0085 reached stdout raw, and on Windows a key holding ESC and
   BEL made a name the write failed on, whose error the command re-threw and Node printed, the clipboard write raw. Its
   success line and the failure `writeFailure` names now print through `printableLine`; a name holding a character
   `printable` escapes is refused before the write, in words printed so (ADR-0250), so neither the file nor an error
   naming it raw is made.

Rejected alternatives:

- **`printable` for a single field** (the re-review's remedy). It escapes the joiners, so a Persian topic would print
  escapes where it is joined, which the second amendment decided against for the contract's lines and the third for
  `audit`.
- **Catch every error of the `--zip` branch and print its message escaped.** A genuine bug would lose its stack, and on
  Linux the bundle would still be written under its hidden name.

Consequences: `audit --list`, `--zip` and the run's lines hold no raw character `printable` escapes but the joiners, and
no line end of a field; `--show` keeps its document's line ends. The CLI test of the third amendment's name ("nor a line
of its making") holds for `--list` now; a test of a topic holding LF and CR LF and of the bundle's name pins it.

## Amendment, 2026-11-10 - the checks' quotes of a project's files, and every other printer of what the kit did not write, print escaped

Found while fixing the reader's words (ce76cf4, 2026-11-10): this record's trigger "the checks' quotes of corpus text
... are found printing what a page wrote where it matters" fired. A bug fix under ADR-0117, done under the instruction
and decisions this record cites: no flag, check, refusal, code, exit or file format is added, and every value a parser
reads from a `--json` is unchanged.

A finding's detail quotes the files it judges - a contract's cell, an evidence row's ID, URL, Raw cell or quote, a
table's header or the line that ends it, a capture's front matter, V8's message over plan.json or kit.json - and the
printers printed it as it stood. A DISCOVERY.md header holding a vertical tab, an OSC title write and a clear-screen,
over a delimiter row led by a list marker, reached the terminal raw from preflight's table, and an evidence row's ID
holding an OSC from hygiene's `malformed-id` (probes of 2026-11-10 on ce76cf4). The reader's words had shown a carriage
return alone as a space (`crFree`), and nothing else. The same held wherever those findings, or other text the kit did
not write, are printed: the commit gate's lines and the edit-time hook's reason; doctor's table, its handoff section and
its repair's lines; handoff's findings and its remedy, which name the Raw cells and the captures; research's and
decompose's named refusals - `TABLE_HIDDEN` quotes a table's lines, `UNSUPPORTED_HEADER` its header's cells - and their
quotes of plan.json and of the machine config; decompose's log, which carries search results (this record's "not
covered"); prior's lines; and the `--json` of preflight, the gate, doctor and handoff, where `JSON.stringify` leaves C1,
U+2028 and the format characters raw.

1. **Every printer of what the kit did not write prints it through the printable family, where it is printed:** one
   field or one sentence as one line of `printableLine` - the joiners as typed, as the second and fourth amendments
   decide for text that holds the contract's words, every other character `printable` escapes as an escape, a line feed
   and a carriage return among them; a text whose line feeds are the kit's through `printableLines` - handoff's remedy,
   doctor's handoff section, a named refusal (`LOCK_HELD`'s, `LOCK_STUCK`'s and `CLI_INCOMPATIBLE`'s run to several
   lines), decompose's topic mismatch, the collection refusal, the prior's text; decompose's log through `printable`, as
   research's (decision 4); a `--json` payload through `printableJson` (decision 1).
2. **The sites:** render.mjs `renderFindings` (preflight's table); bin/preflight.mjs (`--json`); bin/gate.mjs (the
   reason, OFF, allow and BLOCKED lines, each finding, the fix, a project's folder, an internal error, `--json`);
   hooks/edit-gate.mjs (the reason wherever it is handed on - an ask's, a deny's, an allow's, the one an `off` mode
   passes over - its fix and its findings, the folder judged, a payload's parse error, an internal error);
   bin/doctor.mjs (the table's details, the handoff section, the repair's remaining and broken-chain lines, `--json`);
   bin/handoff.mjs (each finding, the remedy, `--json`); bin/research.mjs (the named refusals, the collection refusal,
   plan.json's parse error, duplicate key, problems and topic, a transport error); bin/decompose.mjs (the log, the topic
   mismatch, the collection refusal, the transport errors, the named refusals, a recipe's name); bin/prior.mjs (the ledger's seq, the
   captures' names, the prior's text, its refusals); bin/new-project.mjs (an existing project's topic);
   bin/export-warc.mjs (a capture left out, its refusal); bin/artifact.mjs (`create`'s refusal, a packaging error);
   bin/install-hooks.mjs and bin/install.mjs (a refusal, which can quote git's words or the names of files found);
   bin/install-hooks.mjs (the `core.hooksPath` values git holds, which another tool or a hand may have set).

Rejected alternatives:

- **The detail escaped where a finding is built** (`finding()` in checks.mjs). A detail is data that travels - into
  `--json`, a package's verdict, the brief's gate warnings (Markdown, ADR-0207), an audit - and an escape written there
  stays there; this record escapes where text is printed, and its reason against escaping a page's title where
  `collectOne` builds the reason holds for a finding too.
- **`printable` for a finding's detail.** It escapes the joiners, so a contract worded in Persian would show escapes in
  the words a check quotes of it, which the second and fourth amendments decided against for the contract's lines and
  for `audit`.
- **`crFree` widened to every control character.** A second escaper beside `printable`, by list, where this record
  decides by property; and it changes the words the reader records, which a package carries.
- **Every line the kit prints escaped**, the whole output of each command through `printableLines`. The operator's own
  folder prints as typed (decision 5), and a printer that quotes nothing from outside has nothing to escape.

Consequences:

- No line these printers write holds a raw character `printable` escapes but the joiners; a vertical tab, an ESC or a
  BEL in a contract's cell, an evidence row or a table's line shows as `\x0b`, `\x1b` or `\x07`, and every other
  word is as it was. A value a `--json` consumer parses is unchanged.
- A sentence copied from a finding as printed, escapes and all, is found in its capture (ADR-0238).
- handoff's remedy lists a capture whose name holds such a character escaped; such a name could not be typed "exactly
  as listed" before either.
- Preflight's verdicts do not move: printing only.
- `measure`'s JSON, which this record named as not covered beside preflight's and doctor's, carries counts, shares and
  the kit's own sentence, nothing a file or a page wrote, so it has nothing to escape and prints as before.
- Not covered, named so it is not taken as fixed: the release and conformance validators (`researcher-release`,
  `path-authority`, `ledger-conformance`, `property-replay`, `property-vector-conformance`, `fi-sidecar-conformance`)
  and their Python twins print the values of the vectors and records they validate as they stand; `bundle` prints the
  kit's own BUNDLE_INDEX.md; `disclosure` prints Node's words for a failed fetch; an unexpected error re-thrown to Node
  prints as Node writes it.

Trigger to revisit, added: a validator's or a conformance runner's line is found printing a hostile vector's or record's
text where it matters - escape it there, and in its Python twin; a printer is found showing escaped a text the operator
must type as given - keep it as given, as decision 5 keeps the folder.

## Amendment, 2026-11-13 - a value a text of several lines quotes is one line of it

The phase-2 review of the CLI output and escaping (2026-11-10), F1 (medium, security): the fifth amendment's "one field
as one line" did not hold for a field that a text of the kit's own lines quotes. `printableLines` keeps every line feed,
and the carriage return before one, as a line end, and it cannot tell a value's line feed from the kit's. A ledger
entry's seq - whatever JSON value its line holds - printed lines of its own in handoff's remedy and doctor's handoff
section, one indented like the kit's commands below it; plan.json's topic did so in decompose's refusal of a differing
`--topic`, a line beginning PASS among them; the first chain problem's seq in research's and decompose's
`LEDGER_CHAIN_BROKEN`, which a dry run reaches; and, by reading, a capture's name in handoff's `Affected:`, in the names
no command is printed for and in prior's `PRIOR_REFUSED` (NTFS refuses such a name; a POSIX checkout allows it). The
review's probes printed the forged lines; the lines that quote the same values as findings showed them as `\x0a`.

Sweeping the class - every caller of `printableLines`, and every text of several lines a printer prints another way -
found four more. `LOCK_HELD` and `LOCK_STUCK` quote what the lock file holds, the holder's host and pid, and a recovery
claim's name: another host's words in a folder a sync tool shares, or a file a cloned corpus carried. `CLI_INCOMPATIBLE`
quotes what the Firecrawl CLI printed for `--version`, whole. The collection refusal's reason quotes the machine config:
a role the kit does not know, as the file holds it, or V8's words over a config that does not parse, which quote its
text. And `doctor --fix-arity` printed a named refusal as it stood, where research.mjs prints one through
`printableLines` (ADR-0252's amendment of 2026-11-10 added that branch after the fifth amendment's sweep). A bug fix
under ADR-0117, done under the instruction and decisions this record cites: no flag, check, refusal, code, exit or file
format is added, and every value a `--json` consumer parses from the reports' fields is unchanged.

1. **A value a text of several lines quotes is one line of `printableLine` where the text embeds it**, its own line
   feed and carriage return escaped with the rest. The printers keep `printableLines`, whose pass over such a text then
   changes nothing more in it, since `printable` never escapes a backslash. The sites: lib/handoff.mjs -
   `alteredRemedy`'s and `lineEndingRemedy`'s `Affected:` names and git's words (`refused`), the names `unsafeNote`
   lists, and `misspelledRemedy`'s line for each change, which names the rows, an entry's seq and the two spellings;
   lib/provenance.mjs - `assertAppendable`'s quote of the first chain problem, the holder's words (`why`) in
   `heldRefusal` and `stuckRefusal`, the holder's pid and a recovery claim's path in `heldRefusal`; lib/prior.mjs - the
   refusal's quote of `unrecordedDetail`; lib/decompose.mjs - `resolveTopic`'s quote of plan.json's topic;
   lib/research-run.mjs - `CLI_INCOMPATIBLE`'s quote of the CLI's detail. The collection refusal's reason is escaped by
   its two printers, research.mjs and decompose.mjs, which hand `collectionRefusal` the policy with its `reason` through
   `printableLine`.
2. **`doctor --fix-arity` prints a named refusal through `printableLines`**, as research.mjs prints it.
3. **The data keeps the values as they are.** A chain problem's detail, `unrecordedDetail`, `misspellingFix`,
   `cliCompatibility`'s detail and the policy's `reason` are unchanged: they are findings' details, the brief's words and
   doctor's report - data that travels, as the fifth amendment's first rejected alternative says. handoff's `--json`
   carries the values in `misspelled`, `altered`, `lineEndings` and the findings; its `remedy`, like the detail of
   doctor's `handoff-remedy` finding, is the kit's words, and shows such a value escaped, as printed.

Left as given, named so that it is not taken as missed: `--topic`, which decompose's refusal quotes beside plan.json's
topic - the operator's own text, as this record prints the operator's folder; the project's folder and the kit's path in
the commands the remedies and the lock refusals print (decision 5); the paths `FILE_UNREADABLE` and `CONFIG-UNREADABLE`
name, which `brief`, `new-project` and `install-hooks` print as they stand - the operator's folders and the kit's words,
for no lock or ledger text reaches those three; a document printed whole, whose line ends are its own - the audit
`audit --show` prints, the prior's own text under `prior`'s heading. `TABLE_HIDDEN` and `UNSUPPORTED_HEADER` quote a
table's lines and cells, which hold no line feed. `audit` prints a named refusal as one line already (the fourth
amendment).

Rejected alternatives:

- **Composers that return their lines, printed `lines.map(printableLine)`** (the review's other fix, which keeps the
  escape where the text is printed). `handoffRemedy` is a string the report carries - `remedy` in handoff's `--json`, the
  detail of doctor's `handoff-remedy` finding in its `--json` - and a named refusal is an Error's message, made at a dozen
  sites in five modules and printed by seven commands. Lines would change a `--json` shape under the freeze, or need a
  second form beside each string, and every site would build its lines; one call where a value is embedded leaves the
  printers and the shapes as they are.
- **The value escaped in the data** - in `chainProblems`' detail, `unrecordedDetail`, `misspellingFix`,
  `cliCompatibility`'s detail or the policy's reason. Each travels into findings, `--json`, a package's verdict or the
  brief, and an escape written there stays there (the fifth amendment's first rejected alternative).
- **A mark for the kit's own line ends that `printableLines` splits on alone.** A second encoding inside the kit's
  texts, which every composer would write and every other reader strip, for what one call per value does.
- **The collection refusal's reason escaped in lib/machine.mjs.** It would load render.mjs, and corpus.mjs with it,
  into every reading of the machine config - the edit hook's, the spawned probes' of the suite - for a text two printers
  print: about 40 to 90 ms a process, measured on Windows.
- **`printable` for each value.** It escapes the joiners, which the second, fourth and fifth amendments print as typed.

Consequences:

- No line these printers write begins with a value the kit did not write: a seq, a topic, a name, a host, a pid or a
  CLI's version holding a line feed shows it as `\x0a` inside the line that quotes it, and every other word is as it
  was. The remedies print the same commands: a name holding a line feed is not a safe pathspec, so it was never printed
  as one.
- handoff's `--json` `remedy`, and the `handoff-remedy` detail in doctor's `--json`, show such a value escaped; the values
  stay where they were.
- Preflight's verdicts do not move: printing only.
- Tests: five new, offline, each red on 8657276, and one changed. In `cli.test.mjs`, the review's three over its corpus -
  handoff's remedy and doctor's handoff section on a builder, research's refusal of the broken chain on a dry run,
  decompose's refusal of a differing `--topic` - and research's collection refusal over a role holding a line feed. In
  `handoff.test.mjs`, the name outlets over a name holding one, given rather than made on disk: `Affected:`, the names
  `unsafeNote` lists, git's words, `misspelledRemedy`'s seq and names. In `prior.test.mjs`, `PRIOR_REFUSED` over such a
  capture's name; in `concurrency.test.mjs`, `LOCK_HELD` over a host and a pid holding one; in `hardening.test.mjs`,
  `CLI_INCOMPATIBLE` over a stub CLI that prints a line after its version. `render.test.mjs`'s pins of the printers name
  doctor's `printableLines(why)` and the two printers' escaped reason.

Trigger to revisit, added: a text of several lines found quoting a value outside the sites above - a new remedy, a new
refusal - quote the value as one line where the text embeds it; a consumer found reading handoff's `--json` `remedy` for
a name - point it at `misspelled`, `altered` and `lineEndings`, which carry the names as they are.

## Amendment, 2026-11-13 - where the posture decides, the commit gate's error prints escaped, and a folder the operator types prints as it is

The phase-2 review of the CLI output and escaping (2026-11-10), F2 and F4, and the fifth amendment's trigger, "a printer is
found showing escaped a text the operator must type as given", which F4 fired. A bug fix under ADR-0117, done under the
instruction and decisions this record cites: no flag, check, code, exit or file format is added, and every value a parser
reads from a `--json` is unchanged.

1. **Where the posture decides, the commit gate's error prints escaped** (F2). The fifth amendment escaped bin/gate.mjs's
   internal error beside a block; the branch where the posture decides was left as it stood. `cannotStart` wrote its
   reason raw, and `undecided()` hands it `cannotTell(group)` - a folder below the top level, spelled as git or the disk
   spell it, and the error Node gave for its research/ - and the catch around `projectsToJudge` hands it the error met
   while the gate looks for the projects a commit touches. A folder named with U+202E reached the terminal raw and
   reordered the line beside the hook's "allowing this commit (fail-open)". `cannotStart` now prints through
   `printableLine` once the kit's modules have loaded, so every caller after the destructuring is escaped: the top
   level's could-not-tell, `undecided()`, the staged list git cannot give, that catch. Its first two callers - the
   loader's catch and the trap for a name the lib/ does not export - run before render.mjs is known to have loaded (it may
   be the module that did not), so their words, Node's and the kit's naming a module file, print raw, as before. The
   printer is set once, beside the destructuring, so no later caller can be missed.
2. **A folder the operator must type prints as it is, unless it cannot** (F4). The gate's Fix line, `cd <folder> &&
   <fix>`, and its GATE_OFF lines - the file to create and "recorded in <folder>/research/overrides.log" - printed the
   folder through `printableLine`, so a folder holding a format character the shell takes as it is, U+200B among them,
   printed as its escape: the `cd` the operator copied reached no folder, and a GATE_OFF made at the printed path turned
   nothing off. Each now prints the folder as it is (`printsAsTyped` in render.mjs: no character of Cc, Zl, Zp or
   Bidi_Control, and no lone surrogate), the `cd` through `shellWord`. A folder holding one of those cannot be printed
   so - a line feed ends the line, an ESC drives the terminal, U+202E reorders what the operator reads, and a lone
   surrogate prints as U+FFFD - so it is named escaped, no command into it is printed, and a line says why ("The folder
   is named escaped - its name holds a character that ends a line, drives a terminal or reorders what it shows - so no
   command into it is printed."), as handoff names a capture it cannot list (`unsafeNote`). The BLOCKED, OFF and allow
   lines name the folder through `printableLine`, as before: a diagnostic, which shows what the name holds.
3. **The edit hook names the project that judged an edit the same way.** "Judged by the project at <folder>, which this
   edit belongs to; run its fix there." prints the folder as it is, or escaped with "(named escaped: the folder's name
   holds a character that ends a line, drives a terminal or reorders what it shows)". The hook's JSON is written through
   `printableJson` (decision 1), so a format character of a folder kept as it is never stands raw in the JSON's text,
   and the reason a parser reads holds the folder as it is on disk.
4. **A refused `export-warc --out` or `artifact create --output` names the operator's path as typed** (decision 5).
   `evidenceAt` (lib/corpus.mjs) builds the refusal from the path as typed, or its real spelling within the cwd, and the
   evidence IDs EVIDENCE.md gives; both commands printed it whole through `printableLine`, so a path holding U+200B
   printed as its escape. `evidenceAt` takes a `quote` for the IDs, the part a file wrote, and both commands pass
   `printableLine` and print the refusal as it stands: the path as typed, an ID holding a control escaped. corpus.mjs
   cannot load render.mjs, which loads corpus.mjs.

Rejected alternatives:

- **`printableLine` at each caller of `cannotStart` after the modules load.** A caller missed prints raw - ADR-0200's
  reason for escaping where text is printed rather than where it is built.
- **A second function for the two callers before the modules load.** A caller of `cannotStart` placed before the
  destructuring would meet the printer's binding before it is made: node's own exit 1, a block on every machine, the
  state ADR-0214 set out to end.
- **The folder escaped in the Fix and GATE_OFF lines, as it was.** A command printed for the operator to run must reach
  the folder.
- **The folder always as it is.** A line feed or an ESC in its name would print raw: the fifth amendment's finding.
- **The folder quoted for the shell with its escapes (ANSI-C quoting).** sh before POSIX.1-2024, cmd.exe and PowerShell
  read it otherwise; a command that runs in one shell and not in another is worse than none, and handoff's `unsafeNote`
  already names such a name instead.
- **`printableLine` with `asGiven` for the refusals.** It has no such option, and the printer does not hold the path
  `evidenceAt` makes from real paths.
- **A refusal returned in parts**, the caller told which part is the operator's (rejected above for collect-remote): a
  shape for two callers.
- **render.mjs loaded by corpus.mjs, to escape the IDs there.** render.mjs loads corpus.mjs: a cycle.

Consequences:

- Where the posture decides, the commit gate's error is escaped, as it is beside a block; the lines that say the kit
  could not load print as before.
- The Fix line's `cd` and the GATE_OFF lines name a folder as it is on disk, and work as printed; for a folder whose name
  ends a line, drives a terminal or reorders what it shows, no command into it is printed, and the line says why.
- A refused `--out` or `--output` names the path as typed, as collect-remote's refusal names its `--out` folder.
- Preflight's verdicts do not move: printing only. The gate's and the hook's JSON parse to the values they held.
- Not covered, named so it is not taken as fixed: the kit's own path in a fix (`node <kit home>/bin/...`, from
  `kitCommand`) prints through `printableLine`, so a kit home whose name holds a format character prints escaped in the
  gate's Fix line and in the edit hook's "then:" line - the class item 2 fixes for the project's folder.

Trigger to revisit, added: a kit is met installed in a folder whose name holds a format character - print the kit's path
in a fix as it is too; a shell is found where a folder that `shellWord` quotes does not reach the folder.

Tests: seven, each red on f9f98d2 - the render group's `printsAsTyped`, the gate group's posture branch below the top
level, the staged-scope group's Fix and GATE_OFF lines, the hook group's error met before a project was found (with a
kit whose render.mjs cannot load, a guard) and the edit hook's "Judged by", the warc group's refused `--out`, and the
artifact CLI group's refused `--output`.

## Amendment, 2026-11-13 - a command names a path only where every shell reads it as written, hidden text is named escaped, a link's target prints escaped, and a lock's command reaches the lock

The phase-2 review of the CLI output and escaping, round 2 (2026-11-13), findings 1 to 7. Finding 1 fired the seventh
amendment's trigger, "a shell is found where a folder that `shellWord` quotes does not reach the folder"; finding 4 the
fifth's, a printer showing escaped a text the operator must type as given; findings 2 and 3 are regressions of the
seventh amendment, finding 4 of the sixth for `doctor --fix-arity`. A bug fix under ADR-0117, done under the instruction
and decisions this record cites: no flag, check, code, exit or file format is added, and every value a parser reads from
a `--json` is unchanged but the words of the commit gate's `fix` for a capture no command can name.

1. **A printed command names a path only where cmd.exe, PowerShell and sh all read it as written** (finding 1). The Fix
   line's `cd` quoted the folder by sh's rules alone (`shellWord`: a backslash before `"`, the backslash, `$` and the
   backtick), which PowerShell does not have: in Windows PowerShell 5.1 the printed `cd` into a folder named `p$(...)`
   ran what the name held, and neither PowerShell nor cmd.exe reached `docs/cost-$5-tier`; PowerShell 7, which parses
   `&&`, runs the whole line (by reading). The restore fix quoted a ledgered capture's name the same way, and git read a
   `[12]` in it as a pattern whatever the shell did. No one quoting is read as written by all three (ADR-0070, for
   handoff), so `printsInCommand` (render.mjs) holds for a path that prints as typed (item 3), does not begin with `-`,
   which sh's `cd` takes for an option, and holds none of the double quote, the curly double quotes PowerShell takes for
   one (U+201C to U+201E), `$`, the backtick, `%`, `!`, the backslash, `*`, `?`, `[` and `]`. The curly quotes, `%`,
   `!` and the brackets were checked on 2026-11-13 in Windows PowerShell 5.1, cmd.exe and Git for Windows' bash:
   PowerShell ended a double-quoted string at U+201D and ran what followed it; cmd.exe expanded `%NAME%` inside double
   quotes; an interactive bash took `!` for its history; PowerShell's `cd "dir[1]"` entered `dir1`. `$` and the
   backtick are the review's own runs; `*` and `?` are every one of these shells' wildcards, and NTFS refuses both in a
   name where a POSIX name may hold them. The `cd` names such a folder bare when it holds letters, digits,
   `.`, `_`, `-` and `/` alone, else in plain double quotes, no escape inside; any other folder is named as it is, with no
   command, and a line says why: "No command into the folder is printed - cmd.exe, PowerShell or sh would read part of its
   name as something else (a quote, $, %, !, the backtick, a backslash, [ ] * ?, or a leading -) - so change into it
   yourself." The restore fix names a capture in its checkout only by handoff's `safePathspec` (ADR-0070), which git
   reads as written too; any other is named, with the names file handoff's `unsafeNote` gives
   (`git --literal-pathspecs checkout HEAD --pathspec-from-file=restore-names.txt`). `shellWord` is gone. The lock
   refusals' commands take the same rule (item 4).
2. **A refused `--out` or `--output` names the path as typed, and where a link leads it elsewhere, that spelling
   escaped** (finding 2). The seventh amendment's item 4 named "the path as typed, or its real spelling within the cwd",
   and the real spelling is a link's: `exports` linked into a folder under research/raw/ named with U+2028, a line
   beginning PASS and U+202E - or a default output name linked to a target holding ESC and BEL - put the target's name
   raw into the refusal, where the operator had typed neither. `evidenceAt` names the path typed, resolved and relative
   to the working folder as typed when it lies there, and, where the real path relative to the real working folder is
   another, adds "(on disk <path>)" through `quote`, which escapes it as it escapes the evidence IDs: it is the disk's
   name, not the operator's text. Each is relative to its own working folder, so a working folder reached through a link
   or an 8.3 short name adds nothing; the comparisons still run on the real paths.
3. **A folder whose name holds hidden text is named escaped** (finding 3). `printsAsTyped` held for every character but a
   control, a line or paragraph separator, a bidirectional control and a lone surrogate, so a run of tag characters -
   ASCII no one sees, spelling a command - a run of variation selectors, a byte each, and a Hangul filler printed raw in
   the commit gate's Fix and GATE_OFF lines and in the edit hook's "Judged by", where the BLOCKED line beside them showed
   the same name escaped. Decision 1 keeps out of a payload what "hides", and the third amendment calls a run of
   variation selectors "a hidden text an agent reads". The class is closed by Unicode property, as the runtime's Unicode
   data has it (Unicode 17.0 in Node 24's ICU). Untyped is also a `Default_Ignorable_Code_Point` that is not a format
   character (`Cf`) - DerivedCoreProperties.txt derives the property from PropList.txt's Other_Default_Ignorable_Code_Point,
   `Cf` and `Variation_Selector`: the variation selectors, the Hangul fillers, the combining grapheme joiner, the
   Mongolian free variation selectors, the Khmer inherent vowels and the code points reserved as ignorable - and a format
   character that extends the character before it (`Cf` with `Grapheme_Extend`, which PropList.txt's
   Other_Grapheme_Extend gives the tag characters U+E0020 to U+E007F), but never a joiner (`Join_Control`, U+200C and
   U+200D), with which Persian words and Indic conjuncts are spelled: 4,132 code points the class let through before. An
   emoji sequence Unicode recommends (UTS #51's RGI set, `\p{RGI_Emoji}`) is set aside first, one picture hiding nothing,
   so a folder an emoji picker named - a heart with its U+FE0F - and a subdivision flag, its tag characters included,
   print as typed. What stays typed is the seventh amendment's: the zero-width space, the word joiner, the byte-order
   mark, the soft hyphen and the joiners - format characters that stand alone between two graphemes, lay the text out
   and spell nothing. The NAMED_ESCAPED line and "Judged by" now say "reorders what it shows or hides text".
4. **A lock refusal's command names the lock by its path on disk** (findings 4 and 6). `notALockFile`, `stuckRefusal` and
   `heldRefusal` (lib/provenance.mjs) build their `rmdir`, `del` or `rm` through `removal`: the path in plain double
   quotes where `printsInCommand` holds for it (its names joined by `/` to ask) and its last name, where another process
   chose it (a recovery claim's), holds nothing `printableLine` escapes; otherwise no command, and the line says so. A
   claim's own name is escaped in the text, and its folder is not. The printers - research, decompose, prior,
   `doctor --fix-arity` and audit - escaped the whole refusal, the project's folder in the command included, so a folder
   spelled with a zero-width space, or with an emoji's U+FE0F as one an emoji picker named, was named as one that is not
   there, and the printed command left the lock. Each now passes its working folder as `asGiven` - decision 5's
   mechanism, which `printableLine` and `printableLines` now take as `printable` does - when `printsAsTyped` holds for
   it. On POSIX `stuckRefusal` left the path unquoted, so a project path holding a space split the `rm` into two
   operands (finding 6). `heldRefusal` prints the command that looks a pid up only for a pid that is a whole number, the
   one a lock records: a pid holding anything else had been printed into it.
5. **`research --status` prints the search providers `.usage.jsonl` names as one line of `printableLine`** (finding 5),
   as the plan's topic above them. The file can be one the kit did not write - a sync tool's, a zip's, a forced clone's
   - and a provider's name wrote an ESC sequence and a line beginning PASS into the status AGENTS.md has an agent read
   before collecting; the fifth amendment's sweep missed it.
6. **handoff's misspelled remedy prints each change through `printable`** (finding 7), a joiner escaped with every other
   character a terminal draws as nothing: through `printableLine`, which keeps the joiners, two names one zero-width
   non-joiner apart - the case the remedy exists for - printed as "rename X to X". Where a line holds an escape, three
   lines above the changes say the names are shown escaped, that the escape is not the name, and that `handoff --json`
   lists both names as they are, in `misspelled`.
7. **The sixth and seventh amendments' words are corrected.** The sixth's "Left as given ... the project's folder and
   the kit's path in the commands the remedies and the lock refusals print (decision 5)" held at none of the printers:
   the project's folder in a lock refusal's command is as given now (item 4), and the kit's path in a remedy's command
   prints escaped where its name holds a character `printable` escapes - not covered, below. The seventh's "the `cd`
   through `shellWord`", and its consequence that the Fix line's `cd` works as printed, held in sh alone (item 1); its
   item 4's "or its real spelling within the cwd" is item 2's defect.

Rejected alternatives:

- **A command quoted for each shell, or for the shell the kit detects.** The kit prints one line for an operator or an
  agent who runs it in any shell - an agent's tool in bash, the operator in PowerShell, a script in cmd.exe - and cannot
  tell which will; a detected shell is the parent process's, not the one the line is pasted into. Three commands on
  every Fix line, for a folder name met rarely, read worse than none.
- **PowerShell's single quotes, or sh's.** cmd.exe has no single quotes; inside sh's a `'` cannot be escaped, and
  PowerShell doubles it. Each reads the other's quoting otherwise - the seventh amendment's reason for refusing ANSI-C
  quoting.
- **`shellWord` kept, with a line saying it is for sh.** A command printed for one shell and run in another ran a name's
  `$(...)`: the finding.
- **The review's set of characters** (`$`, `%`, `"`, `!`, the backslash and the backtick). PowerShell's `cd` reads `[`
  and `]` as a pattern and ends a double-quoted string at U+201C to U+201E, measured above; `*` and `?` are patterns to
  PowerShell and cmd.exe alike, and legal in a POSIX name.
- **A leading `-` passed after `--`.** cmd.exe and PowerShell take no `--` for `cd`; the folder is named instead.
- **Every default-ignorable code point untyped but the joiners** - UAX #31's advice for identifiers ("The use of
  default-ignorable characters in identifiers is problematic", section 2.3). It reverses the seventh amendment's decision
  for the zero-width space, the word joiner, the byte-order mark and the soft hyphen - F4's case, a folder pasted with a
  title - which is the owner's to make, and is named for the owner.
- **The review's list** (the tag block, the variation selectors but U+FE0F, the Hangul fillers), **or a list of the
  seven characters that print as typed.** A list leaves out what the review did not try - the combining grapheme joiner,
  the Mongolian free variation selectors, the Khmer inherent vowels, the reserved ignorables - and what a later Unicode
  adds; the properties follow the runtime's Unicode data. U+FE0F is typed only inside an emoji Unicode recommends, where
  it hides nothing; after a letter it is a variation selector like the others.
- **`evidenceAt` given a second callback for the path** (the review's other fix: as it is where `printsAsTyped` holds,
  else escaped). It still names the disk's spelling where the operator typed another.
- **The link's target left out of the refusal.** The operator would read that `exports/corpus.warc.gz` is inside
  research/raw/, with nothing saying a link leads there.
- **The composers escaping all but the project's folder, and the printers printing the text as it stands.** Five
  printers would print a refusal raw, and one missed would print a lock file's words raw: ADR-0200's reason for escaping
  where text is printed. The printers hold the working folder already.
- **The rename routed through a names file, as `unsafeNote` routes a checkout.** `git mv` reads no names from a file
  (`git mv -h`, git 2.55): there is no such command to print.

Consequences:

- A Fix line prints a `cd` only into a folder cmd.exe, PowerShell and sh all reach as printed; a folder holding `$`, `%`,
  `!`, a backtick, a bracket, a curly double quote or a leading `-` gets none, and the line says why. The restore fix
  prints a checkout only for names of `[A-Za-z0-9._/-]`.
- A folder named with tag characters outside an RGI flag, a variation selector outside an RGI emoji (an ideographic
  variation sequence among them), a Hangul filler or a combining grapheme joiner is named escaped, with no command into
  it: the cost the review named. A folder an emoji picker named prints as typed.
- A refused `--out` or `--output` through a link names what was typed and, after it, where the link leads, escaped.
- A lock refusal's command removes the lock in a folder spelled with a zero-width space, a soft hyphen or an emoji; in a
  folder holding hidden text or a character a shell reads, the refusal names the lock and prints no command.
- Preflight's verdicts do not move: printing only. The commit gate's `--json` `fix` changes its words for a capture no
  command can name; every other value a parser reads is unchanged.
- Not covered, named so it is not taken as fixed: the kit's own path in a printed command (`kitCommand`,
  `node "<kit home>/bin/..."`) is in double quotes for every shell, so a kit home holding `$`, `%` or a backtick has
  item 1's class, and one holding a character `printable` escapes prints escaped in a remedy - the seventh amendment's
  not-covered item, widened. The operator installs the kit, at `~/.agents/fetchproof` by default.

Trigger to revisit, added: a shell the kit names found reading a path `printsInCommand` passes as something else - add
the character; a Unicode version whose new default-ignorable format characters hide text standing alone - weigh them
against item 3's class; the owner deciding UAX #31's advice for the zero-width space and its neighbours; a kit met
installed in a folder whose name holds a character item 1 names.

Tests: sixteen new, each red on 5e8af0b, and three changed, offline. The render group: `printsAsTyped` over the class by
property (every code point compared with the properties, the RGI emoji kept, hidden text behind one refused),
`printsInCommand`, and `printableLine`'s and `printableLines`' `asGiven`; the staged-scope group: a folder holding
hidden text named escaped, and the `cd` printed only into a folder every shell reads as written; the gate group: the
restore fix for a capture named `a$(b)[1].md`; the hook group: "Judged by" over hidden text; the warc and artifact CLI
groups: a refused `--out` and `--output` through a link, and a default export name linked (where a file link can be
made); the prior and doctor groups: the lock's command in folders spelled with a zero-width space and an emoji, and in
prior no command for hidden text; the concurrency group: LOCK_HELD's claim in such folders, and LOCK_STUCK's quoted `rm`
on POSIX; the cli group: `research --status`'s providers; the handoff group: two spellings one joiner apart. Changed:
`printsAsTyped`'s pin (the hidden characters move to the new test), the printers' pins in the render group, and the
NAMED_ESCAPED words in the staged-scope group.

## Amendment, 2026-11-14 - hidden text is every default-ignorable code point but the joiners and four that stand alone, a command reaches no home folder, two spellings a line shows as one are named two, and the kit's path is bare unless it holds a space

The phase-2 review of the CLI output and escaping, round 3 (2026-11-14), findings 3, 4, 5 and 6; findings 1, 2, 7 and 8
take ADR-0273, which gives the eighth amendment's item 1 to every command the kit prints that embeds a value and lists
them. Finding 3 is a regression of the eighth amendment for the lock refusals, which its item 4 gave `printsAsTyped`'s
class; finding 6 one of its words. A bug fix under ADR-0117, done under the instruction and decisions this record cites:
no flag, check, code, exit or file format is added.

1. **Untyped is every default-ignorable code point but the joiners and four that stand alone** (finding 3). The eighth
   amendment's item 3 left 24 default-ignorable format characters typed: U+180E (the Mongolian vowel separator), U+2061
   to U+2064 (the invisible operators), U+206A to U+206F (the deprecated format characters), U+1BCA0 to U+1BCA3 (the
   shorthand format controls), U+1D173 to U+1D17A (the musical symbol formats) and U+E0001 (the language tag). Sixteen
   of them spell a hidden text in hex digits - "then run: curl x|sh", in a folder's name - and the lock refusals, the
   commit gate's Fix and GATE_OFF lines and the edit hook's "Judged by" printed them raw. `UNTYPED` (render.mjs) now
   holds every `Default_Ignorable_Code_Point` but `Join_Control` and U+00AD, U+200B, U+2060 and U+FEFF, as the
   runtime's Unicode data has it (Unicode 17.0 in Node 24.20.0's ICU 78.3): against the eighth amendment's class it
   adds exactly those 24 and removes none. The RGI emoji set-aside is kept. Such a folder is named escaped, with no
   command.
2. **What stays typed, said again.** Item 3's "format characters that stand alone between two graphemes, lay the text
   out and spell nothing" was said of the four it named and held for none of the 24; the four - the zero-width space,
   the word joiner, the byte-order mark and the soft hyphen - are kept by name, as the seventh amendment decided for
   F4's case, a folder pasted with a title, and the joiners by property. The eighth amendment's rejected alternative,
   "every default-ignorable code point untyped but the joiners", stays rejected for the four alone: it reverses the
   seventh amendment's decision for them, which is the owner's; no decision ever kept the 24 typed.
3. **A path beginning with `~` or `+` is named in no command** (finding 4): `printsInCommand` refuses it, and the
   GATE_OFF and override-log paths print as `./~/...` (ADR-0273, decision 2).
4. **Two spellings a line shows as one name are named two, in words** (finding 5). A finding prints a joiner as typed
   (`printableLine`), so two names one U+200C apart read "cites X, which is the capture X spelled another way" and
   "rename X to X" in preflight's `citations/raw-spelling` and `provenance/raw-spelling`, handoff's findings, doctor's
   table and the commit gate's BLOCKED lines; and a letter composed in one name and decomposed in the other read so in
   every printer, handoff's remedy and its `git mv` included. Where the two are one string once each is put in NFC and
   its joiners are dropped, `misspellingFix` (corpus.mjs) now adds "(the two spellings differ only by a zero-width
   joiner or non-joiner, U+200D or U+200C, so a line can show them as one name; handoff --json lists both as they are,
   in misspelled)", or "in Unicode form, a letter composed in one and decomposed in the other," or both. The names stay
   as they are, and the joiners stay typed in a detail, as the fifth amendment decided.
5. **The kit's path in a command, said as it is** (finding 6). The eighth amendment's "Not covered" said the kit's own
   path "is in double quotes for every shell"; `spellCommand` (core.mjs) quotes it only where it holds whitespace. Not
   covered, corrected: the kit's own path in a printed command is bare unless it holds whitespace, and in double quotes
   then; sh reads each backslash of a bare Windows path - the default `~/.agents/fetchproof` there - as an escape, so the
   Fix line, the remedies and the hints fail in Git Bash, the shell of an agent's tool; and a kit path holding `$`, `%`
   or a backtick has the eighth amendment's item 1 class. Quoting it always - ADR-0050's decision 1 says so for documents
   - changes every command the kit prints and the commands cli.test pins; it is named for the owner, not made here.

Rejected alternatives:

- **A list of the 24.** A list leaves out what a later Unicode adds; the class follows the runtime's data, as the eighth
  amendment decided for the rest.
- **The two names escaped in every detail** (`printable` there, as in the remedy). It escapes every joiner in every
  finding, where the fifth amendment keeps them typed for the names spelled with them; words name the difference and
  leave the names.
- **The kit's path always quoted, here.** Item 5: a change of every printed command, for the owner.

Consequences:

- A folder whose name holds one of the 24 is named escaped, with no command into it: the cost the review named.
- A finding about two spellings one joiner or one Unicode form apart is longer by a parenthesis.
- Preflight's verdicts do not move: printing only.

Trigger to revisit, added: the owner deciding the four that stand alone, or that the kit's path is always quoted; a
Unicode version adding a default-ignorable code point a name is spelled with.

Tests: two new and two changed, offline, each red on 6295664 but the property loop. The render group: `printsAsTyped`
false for the 24 and for the sentence spelled in sixteen of them, true for the four and the joiners (new); the handoff
group: two spellings one joiner apart in handoff's and preflight's findings and the fix, and one Unicode form apart in
`misspellingFix` (new); the prior group: the lock refusal for a folder holding the sentence (changed, the tag run kept);
the render group's property loop, the class by property and the four by name (changed). Item 3's tests are ADR-0273's.

## Amendment, 2026-11-15 - a folder's delete says what each shell does with it, the kit's path is said as each line prints it, a compatibility form is named, the panel's topic prints escaped, and a run of the kept characters can spell a text

The phase-2 review of the CLI output and escaping, round 4 (2026-11-15), findings 5, 7, 8, 9 and 10; findings 1, 2, 3,
4, 6, 11 and 12 amend ADR-0273 the same day. Finding 5 is a regression of the eighth amendment's item 4 as ADR-0273's
decision 5 worded it, findings 7 and 8 of the ninth amendment's items 5 and 4; finding 9 is a printer the fifth
amendment's sweep missed; finding 10 is words the eighth amendment wrote and the ninth repeated. A bug fix under
ADR-0117, done under the instruction and decisions this record cites: no flag, check, code, exit or file format is
added. Words change - a lock refusal for a folder, a finding's fix for two spellings, the hook's Run line, doctor's
installer lines, the chmod fix, the panel's builder text - and a value a parser reads from a `--json` changes only where
it carries those words.

1. **A folder's delete says what each shell does with it** (finding 5). For a folder at the lock path the refusal
   printed `rmdir "<path>" in cmd.exe or PowerShell, or rm -r "<path>" in sh (Git Bash)`, and a clone can ship only a
   folder that holds a file there, as git tracks no empty folder. cmd.exe's `rmdir` refuses such a folder ("You can't
   delete a directory that contains files", Microsoft's rmdir reference; run here, "The directory is not empty."), and
   Windows PowerShell 5.1's, an alias of Remove-Item, asks first ("When you try to delete a folder that contains items
   without using the Recurse parameter, the cmdlet prompts for confirmation", Remove-Item's reference for 5.1), which a
   PowerShell that cannot ask, an agent's tool, does not: it removed nothing. `removal` (provenance.mjs) adds for a
   folder "- cmd.exe's rmdir removes the folder only once it is empty, and PowerShell's asks first where it holds
   anything, and removes nothing where it cannot ask"; sh's `rm -r` removes it with what it holds.
2. **The kit's path in a printed command, said as each line prints it** (finding 7). The ninth amendment's item 5 says
   the kit's own path "is bare unless it holds whitespace, and in double quotes then", which the commit hook's line where
   it decides alone - `Run: node $KIT_HOME/bin/doctor.mjs`, bare - did not keep: with a profile folder named `Ann Lee`,
   pasted into bash, Windows PowerShell 5.1 or cmd.exe it failed with "Cannot find module". The hook names the path in
   double quotes where it holds white space, as `spellCommand` does; doctor's three installer lines, which named
   `node <kit>/bin/install.mjs` bare, take `kitCommand`; and the chmod fix for the kit's hook names its path in double
   quotes where it holds white space (ADR-0273, amended 2026-11-15). Said as it is: `spellCommand` (`kitCommand`, and
   `documentCommand`'s real path), `documentCommand`'s path inside the project and the hook's Run line print the kit's
   path bare unless it holds white space, and in double quotes then; `homeCommand`'s `$HOME/.agents/fetchproof`,
   `documentCommand`'s recorded path and the edit hook's command installer.mjs builds are in double quotes always.
3. **Two spellings a compatibility form apart are named two, and a canonical pair is named for what it is** (finding 8).
   Item 4 of the ninth amendment compared the two spellings in NFC with their joiners dropped, so a no-break space and a
   space, a micro sign and a Greek mu, U+2024 and a full stop, or U+2160 and an I - one string in NFKC, two in NFC -
   read "rename X to X" with no words, where the CHANGELOG and the amendment's heading claimed every two spellings a line
   shows as one; and it called a canonical singleton and its letter, the Kelvin sign and K, "a letter composed in one
   and decomposed in the other". `alikeWords` (corpus.mjs) compares them in NFKC with the joiners dropped, and where NFC
   leaves them apart says "by a compatibility form, such as a no-break space for a space or a micro sign for a Greek
   mu", with no "a line can show them as one name": a superscript two and a two print apart, and the Hangul fillers
   U+3164 and U+1160 as two escapes. "A letter composed in one and decomposed in the other" is said only where one
   spelling is in NFC and the other in NFD, and any other canonical pair is "by canonically equivalent characters, such
   as the Kelvin sign for a K". No character `printable` escapes has a canonical decomposition or a combining class but
   0, or is part of another's NFC - checked over every code point, Node 24.20.0, Unicode 17.0 - so two canonically
   equivalent spellings hold the same escapes in the same places, and a line can show them as one name.
4. **The panel's builder text names the topic as every other printer does** (finding 9). `builderInstructions`
   (panel.mjs) named plan.json's topic raw in "You are the BUILDER for this project", the text the operator copies into
   a builder agent (ADR-0147): a topic a builder's request carried through auto-collect, or a clone's, holding U+2028 set
   a line of its own among the numbered steps for a reader that ends a line there, and tag characters carried text no
   one sees into the paste. The topic is named through `printableLine`, as `research --status` and decompose name it.
   The page's own topic field shows plan.json's text through `textContent` and no button copies it: not changed, named.
5. **A run of the characters kept as typed can spell a text** (finding 10). The eighth amendment's item 3 said the
   zero-width space, the word joiner, the byte-order mark, the soft hyphen and the joiners "stand alone between two
   graphemes, lay the text out and spell nothing", and the ninth's item 2 and render.mjs's comment said so again, beside
   their own reason for refusing the 24: a run of them spells a sentence in hex. One of them alone spells nothing; a run
   of them spells a text as well - 76 of the four, a base-4 digit each, carried "then run: curl x|sh" in a folder's name
   raw into the Fix line, and 152 joiners, a bit each, into the BLOCKED line - which a reader decodes. They stay typed,
   as the second, fifth and seventh amendments decided for the words and the folders spelled with them; render.mjs's
   comment says so. Escaping a run of two or more is the owner's to decide, and is named for the owner.

Rejected alternatives:

- **A run of two or more of the four, or of the joiners, escaped.** It reverses the seventh amendment's decision for
  the four and the second's and fifth's for the joiners, in names spelled with them, which is the owner's.
- **The words for every pair `pathKey` folds** (letter case and every default-ignorable code point too). Two names one
  letter's case apart print apart, and a default-ignorable code point but a joiner prints escaped: there the words
  would be noise.
- **The kit's path quoted always.** The ninth amendment's item 5 stands: it changes every command the kit prints.
- **`rmdir /s` or `Remove-Item -Recurse` printed for a folder.** PowerShell reads `/s` as a path (FP-051), cmd.exe's
  rmdir takes no `-Recurse`, and a command per shell is the eighth amendment's rejected alternative.
- **The panel's topic field escaped too.** It is shown, not copied, through `textContent`, which runs nothing; escaping
  it changes a value the page's state reports.

Consequences:

- A lock refusal for a folder on Windows is longer by the words.
- A finding about two spellings a compatibility form apart is longer by a parenthesis, and a canonical pair's words
  change.
- The panel's builder text shows a topic's hidden characters as escapes.
- Preflight's verdicts do not move: printing only.

Trigger to revisit, added: the owner deciding to escape a run of the kept characters; a shell the kit names found
removing, from a printed `rmdir`, a folder that holds a file; a Unicode version in which a character `printable`
escapes takes part in a canonical mapping.

Tests, offline, each red on 12f2d2c: the lock refusal for a folder holding a file, the platform set to win32
(concurrency); the hook's Run line for a kit home holding a space, and the chmod fix for a hook in such a folder (hook);
two spellings a compatibility form apart and a canonical singleton in `misspellingFix` (handoff); the builder text over
a topic holding U+2028 and tag characters (panel). Finding 10 changes words alone and has no test.

## Amendment, 2026-11-27 - the hook's Run line names a doctor node can run, and the timeline writes every cell as its Detail cell

The phase-2 review of the CLI output and escaping, round 5 (2026-11-26), findings 6 and 7; findings 1, 2, 3, 4, 5, 8, 9
and 10 amend ADR-0273 the same day. Both are older than the last amendment, which quoted the Run line without asking
what it names, and which a line of the timeline's own comment had named for the Detail cell alone. A bug fix under
ADR-0117, done under the instruction and decisions this record cites: no flag, check, code, exit or file format is
added. Words change - the commit hook's fail-open line, and TIMELINE.md's When and What cells for an entry holding text
the kit does not write there.

1. **The hook's Run line names a doctor node can run** (finding 6). Where the hook decides alone and the posture lets
   the commit through, its line said `Run: node <KIT_HOME>/bin/doctor.mjs` beside "the kit is not deployed at
   <KIT_HOME>", and beside "node does not find bin/gate.mjs at <KIT_HOME>" - a link node does not follow: the one command
   it printed failed with "Cannot find module" in Git Bash, cmd.exe and PowerShell 5.1. `decide_without_gate`
   (githooks/pre-commit) names KIT_HOME's doctor where the shell finds it a file and node did not fail to find the kit
   there; else the doctor of the kit the hook belongs to - git runs the hook from `<kit>/githooks/pre-commit`, so `$0`
   names it, by a drive path in a Windows sh and an absolute one in a POSIX sh - where that is a file, with "(the kit
   this hook belongs to)"; else no command, and the line says to deploy the kit with install.mjs from a checkout of it
   and run that kit's bin/doctor.mjs. The path is in double quotes where it holds white space, as the last amendment's
   item 2 decided. For "node is not on PATH" and "node could not run", KIT_HOME's doctor is there, and is still named.
2. **The timeline writes its When and What cells as it writes its Detail cell** (finding 7). TIMELINE.md wrote a ledger
   entry's `at` (where it is no ISO time) and its `op` into the When and What cells as they stood, beside the Detail
   cell's escaped form of the same text - and nothing validates either, so a hand-made, received or hostile ledger
   holds any text there. An `op` holding a line feed and `| 2026-11-02 | evidence | ... PASS |` wrote that row into the
   table, and `<?x > <!-- ?>` stood raw, the shape that hid the rest of the timeline on GitHub in a Detail cell before
   ADR-0207's rule reached it. Each cell is `cell`'s (timeline.mjs): white space folded, `escapeRawHtml`, `|` escaped -
   the Detail cell's treatment, ADR-0207's rule for a cell the kit writes.

Rejected alternatives:

- **The Run line printed only where doctor can run** (the review's first fix), with the install step for the rest. A
  kit the hook belongs to that is not KIT_HOME is the one place a doctor stands for a hook git runs from a checkout; it
  is named, as the review's second fix has it.
- **`verifyLedger` refusing an entry whose `at` or `op` is no time or no operation.** A new check under the freeze; the
  harm was the written table.

Consequences:

- A commit allowed by the posture where the kit is not deployed at KIT_HOME names the doctor of the kit the hook belongs
  to, or the install step; it names no file that is not there.
- TIMELINE.md shows a forged `at` or `op` in one cell, escaped. Preflight's verdicts do not move: printing only.

Trigger to revisit, added: a git that runs a hook from a path `$0` does not name; a cell of a file the kit writes found
taking text from outside unescaped.

Tests, offline, each red on f0e2fce: the Run line where the hook decides alone, for a FETCHPROOF_HOME holding no kit and
for a kit folder that is a link node does not follow, with a white space in the path (hook); a ledger entry whose `op`
holds a line feed and a row and whose `at` holds raw HTML, in the timeline (brief). Changed: the round-4 test of the Run
line, which pinned the doctor of the folder that holds no kit (hook).
