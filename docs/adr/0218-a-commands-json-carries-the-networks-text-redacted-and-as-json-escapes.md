# ADR-0218 — A command's JSON carries the network's and a package's text redacted and as JSON's own escapes, its lines escape every field the network wrote, and the operator's own folder prints as typed

- **Date:** 2026-11-08 (amended twice on 2026-11-09, three times on 2026-11-10 and twice on 2026-11-13, below)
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
  `fetchproof/bin/export-warc.mjs` and `fetchproof/bin/artifact.mjs`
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
