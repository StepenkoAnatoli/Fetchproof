# ADR-0218 — A command's JSON carries the network's and a package's text redacted and as JSON's own escapes, its lines escape every field the network wrote, and the operator's own folder prints as typed

- **Date:** 2026-11-08
- **Status:** accepted
- **Area:** `fetchproof/lib/render.mjs` (`printable`'s `asGiven`; the new `printableJson` and
  `cleanStrings`), `fetchproof/bin/collect-remote.mjs` (`--json`, `die`, the run, status and retry
  lines), `fetchproof/lib/mcp.mjs` (`ok`, `text`, `shown`, the run-state texts, `fetch_corpus`'s
  folder refusal, the stdio loop's writer), `fetchproof/bin/artifact.mjs` (`validate --json`),
  `fetchproof/bin/research.mjs` (the run's log lines, the stopped line, the vendor meter)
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
