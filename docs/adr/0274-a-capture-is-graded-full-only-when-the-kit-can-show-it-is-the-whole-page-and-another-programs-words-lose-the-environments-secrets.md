# ADR-0274 — A capture is graded full only when the kit can show its body is the whole page asked for, and another program's words are recorded without the environment's secrets

- **Date:** 2026-11-14
- **Status:** accepted
- **Area:** `fetchproof/lib/runtime.mjs` (`withoutSecrets`, `stderrReason`, `childEnded`; `proxyProblem`
  behind `usableProxyUrl`, `proxyRemedy`; `partialContentReason`, moved here; `boundedBody`'s `bytes`;
  `decoderFor`'s byte-order mark), `fetchproof/lib/http-transport.mjs` (the fetch child's `bodyBytes` and
  `framed`; `unframedReason`, `transitReasons`; the NUL-byte refusal; `runJob` and `refusal`),
  `fetchproof/lib/browser-transport.mjs` (`documentStatusFromNetLog`'s `bytes` and `navigated`; `scrape`'s
  judgement of a page that moved; `shownReasons`, `framingSeen`; the words read from Chromium and the guard
  child), `fetchproof/lib/browser-guard.mjs` (a plain request's `framed` on the guard's record),
  `fetchproof/lib/firecrawl.mjs` (`normalizeScrape`'s 206; the CLI's words in `exec`, `stoppedRun` and
  `scrape`), and the SerpAPI, SearXNG and Wayback children's `runJob`
- **Prompted by:** the phase-2 review of the transports, round 2, 2026-11-14 (read at `83db928`): F1
  (high), F3 (medium), and F7, F8, F15, F16 and F17 (low), each checked again at `6295664` before it was
  fixed. The review's brief asked for two classes closed, not seven instances: secrets never reach
  recorded text, and one rule for when a capture is graded full, said once and obeyed by every route.
  This ADR says both rules. The other findings of the same review are the amendments of 2026-11-14 to
  ADR-0246, ADR-0213 and ADR-0230.
- **Extends:** ADR-0216 (`partial` for a body not known to be whole), ADR-0105 (a binary response is
  refused), ADR-0137 (the document's status from Chromium's net log), ADR-0246 (decision 3, a dead guard
  child's line; decision 4, a 206; both amended the same day), ADR-0047 (decision 5, a proxy value Node
  cannot use is left off), ADR-0128 (git's test for a binary file), ADR-0174 (a refusal of what a page is
  stands).
- **Freeze (ADR-0117):** the grading rule and the words are bug fixes: a part of a page, a cut body, an
  error page and a file that is not text each graded as the whole page, a password written into the
  ledger. Two refusals are new - a body that holds a NUL byte under a text label, and a page that
  navigated itself to an error page - and for those two the freeze is lifted by the owner's instruction
  of 2026-11-06 to do every fix the reviews found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`,
  "The owner's words") and the owner's decisions of 2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`,
  D4: keep the freeze, record each lift). No command, flag, configuration key, check name or file format
  is added; `bodyBytes`, `framed`, `bytes`, `navigated` and a guard record's `framed` pass between the
  kit's own processes and are recorded nowhere.

## Context

**Secrets in recorded text (F1).** `HTTP_PROXY` holding `http://user:<password>@proxy:3128` followed by a
carriage return or a line feed - a CRLF env file, PowerShell's `Get-Content -Raw`, a pasted value. WHATWG's
URL parser drops both characters, so `usableProxyUrl` accepted the value, and `fetchEnv` started the keyless
child under Node's proxy switch. Node refuses any proxy value holding CR or LF: `node:http` builds its
global agent when it is loaded, and its reader throws `ERR_PROXY_INVALID_CONFIG` quoting the value whole,
password and all (Node 24.20.0's own source, read from the binary). `runJob` returned that stderr as the
fetch's error; the collector wrote it to `research/raw/.fetches.jsonl` - hash-chained, never edited,
committed - the timeline copies it, and `research --witness` wrote it to `research/witnesses.jsonl`. The
SerpAPI, SearXNG and Wayback children returned raw stderr the same way; only the guard child's death was
read by a rule (ADR-0246, decision 3). Reproduced at `6295664` with a fake password: the keyless fetch's
error was 19 lines of Node's stack with the password in it, and doctor said the proxy was fine; the
review's verifier had followed it into the ledger through the real `research` command.

**What a capture is graded (F3, F7, F8, F15, F16, F17).** ADR-0216 grades `partial` a body not known to be
whole; the routes had each decided "whole" by one sign, and the review found five ways a page the kit
could not show to be whole, or to be the page, was graded `full`:

- **a 206 whose range claims the whole page** (F7): `Content-Range: bytes 0-11872/11873` over 3,957 bytes,
  graded full on the keyless route and on real Chrome 154, because the range alone decided (ADR-0246,
  decision 4);
- **a body framed by the connection's close** (F8): no Content-Length, no chunked coding, the server closing
  mid-body. RFC 9112 (6.3, rule 8) reads such a body as everything received before the close, so a crash
  or a proxy's timeout is no error to fetch; the keyless route kept half a page as full, and through the
  guard it reached Chromium framed afresh, a whole chunked answer;
- **a page that navigated itself** (F3): a meta refresh or a script sent the browser from the page asked
  for, which answered 200, to another that answered 404. Chromium logs the navigation as a main-frame
  request of its own; `documentStatusFromNetLog` picked the document by its first URL, so the 404 page was
  kept as a full capture of the page asked for, status 200, and the collector's 400-and-over rule never saw
  it. Confirmed on real Chrome 154 through the kit's own path by the review's verifier, whose saved net
  logs this fix was read against;
- **bytes that are not text under a single-byte label** (F15): a PDF, or random bytes with NULs, served as
  `text/plain; charset=ISO-8859-1` - an old Apache default for a file of unknown type. A single-byte decoder
  takes every byte, so the keyless route kept it, full; ADR-0105 judged binary by Content-Type alone. The
  browser route refuses it: Chrome sniffs it as a download;
- **a byte-order mark before bytes that are not UTF-8** (F16): the mark outranks the label, and the bytes
  after it decoded to U+FFFD with no fallback named, graded full;
- **a 206 the vendor reports** (F17): the Firecrawl CLI's payload carries `metadata.statusCode`, which the
  kit already judges by the 400-and-over rule, but a 206 was graded by length alone, full, while the
  other routes grade the same answer partial.

## Decision

**Rule 1 - a capture is graded full only when the kit can show its body is the whole page asked for.**
That is: the body arrived whole by its own framing, from the response to the page the kit asked for, as
text. What a route cannot show, it grades `partial` and names; what it can show is not the page - an error
page, a body that is not text - it refuses. Each route obeys the rule with what it can see:

1. **A 206 is whole only when its bytes are the whole range.** `partialContentReason(statusCode,
   contentRange, bodyBytes)`, in `runtime.mjs`, is '' for a 206 only when `Content-Range` is
   `bytes 0-(N-1)/N` and `bodyBytes` is N: "(Content-Range: bytes 0-11872/11873, but 3957 bytes arrived)"
   otherwise, or "(... and the bytes that arrived were not counted)". The keyless child counts the bytes it
   read (`boundedBody`'s `bytes`); the browser route sums the `byte_count` of the document's
   URL_REQUEST_JOB_FILTERED_BYTES_READ events in the net log, which Chrome 154 writes in its default capture
   mode (141 to 4,584 bytes in the verifier's saved logs of 2026-11-14), a log that names no such event
   counting none; the Firecrawl route has no Content-Range at all - "(its Content-Range is not reported)" -
   so a vendor's 206 is partial. Here, not in `http-transport.mjs`, so `firecrawl.mjs` shares it without an
   import cycle.
2. **A body is whole by a declared length.** The keyless child reports `framed`: a Content-Length, a chunked
   Transfer-Encoding, or a 204 or 304, which have no body. A body that was not framed is partial: "the
   server declared no length and ended the body by closing the connection, as a cut does - it is not known
   to be the whole page" (`unframedReason`). Node's fetch speaks HTTP/1.1 here - undici 7.29.0, in Node
   24.20.0, offers HTTP/2 only when asked (`allowH2` false by default, read in its source) - so the
   headers are the framing. On the browser route the guard records `framed` for each plain-http answer it
   carries, as the origin framed it, and the transport reads it for the document and for where the page
   moved (`framingSeen`); an https:// answer travels in a tunnel the guard does not read, and is graded as
   before.
3. **A page that moved by itself is judged by where it went.** `documentStatusFromNetLog` keeps, beside the
   document, `navigated`: the last main-frame request that began after the document's and answered, read
   as the document is. The document's own answer is judged first - a page that answered 404 is gone
   wherever its script then went. Then where it went: an answer outside 2xx is a failed fetch, "the page
   navigated itself to other.example after it loaded (a script or a meta refresh), and that page answered
   HTTP 404 - the server said: ... - an error page is not evidence", worded so that it does not begin with
   "HTTP 404", which the collector and the gate read as the page asked for being gone (`standingFailure`);
   a body cut in transit is refused as the document's is. A 2xx destination is kept, filed under the URL
   asked for, graded partial: "..., so the capture may be that page, not the one asked for". Its Content-
   Type decides what the body is, its range and bytes and framing are graded. A navigation to the page's
   own URL - a reload - is the page: judged, not graded partial.
4. **A body that holds a NUL byte is not text.** Before its kind decides, the keyless route refuses a body
   with a NUL character in its first 8,000 as decoded - which a UTF-16 reading, whose NUL bytes are its code
   units, does not leave - git's test, and the kit's own for a file (`looksBinary`, ADR-0128): "the
   response is labelled text/plain and holds NUL bytes, which is not text - the keyless transport cannot
   keep a faithful copy of it. ..." (or "unlabelled"). It is ADR-0105's refusal in ADR-0105's words, so
   `fetch-failure.mjs` reads it as the standing refusal it is (ADR-0174) without a change.
5. **A byte-order mark is believed, and what follows it is judged.** `decoderFor` still reads a UTF-8 mark
   as UTF-8, as a browser does, and names the bytes after it that are not UTF-8: "the page begins with a
   UTF-8 byte-order mark but holds bytes that are not valid UTF-8 - decoded as UTF-8, so those read as
   U+FFFD", graded partial as the UTF-8 branch's fallback is.

**Rule 2 - another program's words are recorded without the environment's secrets.** What a fetch child,
Node, Chromium, the guard child, the Firecrawl CLI or a server's own reason says becomes the kit's recorded
text - a ledger entry's `error`, the timeline, `research/witnesses.jsonl`, a line of output - at the place
the kit reads it, and there it passes one rule, `withoutSecrets(text, env)`, with the environment that
program was given:

1. a URL's credential is removed, up to the last `@` before the host (`//user:pass@host` reads `//host`), as
   ADR-0246's decision 3 removed it, now wherever it stands;
2. then every secret value `env` holds is replaced by `<redacted>`, longest first: the whole value of a
   proxy variable, or of any variable holding a URL, that carries a credential - as written and trimmed,
   since Node quotes a value it refuses as it stands, and a password with a `/` or a space in it is no URL
   credential the first part finds - its user and password, its password, and each decoded; and the value
   of a variable whose name says it is a secret (KEY, API_KEY, TOKEN, SECRET, PASSWORD, PASSWD, PASS,
   CREDENTIAL, AUTH, as a word of the name). A value shorter than 8 characters is not replaced on its own,
   as `serpapi.redact` refuses a short key; a credential inside a URL is taken out at any length.
3. A child that printed no answer is one line: Node's `TypeError [CODE]: ...` line, else its last line but
   the version banner, at most 300 characters (`stderrReason`), the guard child's rule, said once
   (`childEnded`: "the keyless fetch child exited 1 without an answer: <line>").

It is applied where each program's words are read: the four fetch children's `runJob` (a spawn error, a
dead child, an answer's `error`), the keyless refusal's server reason, `renderGuarded` (a spawn error, a
dead or unparseable guard child, the child's own error message), the browser's stderr line and the server
reason read from its dump, the Firecrawl CLI's stderr in `exec`, the line `stoppedRun` quotes, and
`scrape`'s quotes of what the CLI printed. A page's own bytes - a capture, its source - are never rewritten.

And the proxy value that started F1 is refused at its reading (ADR-0047, decision 5): `proxyProblem` finds a
value Node's readers refuse - a CR or LF anywhere in it, or a `%` in its user name or password that begins
no percent-escape, which undici's EnvHttpProxyAgent and `node:http` both decode and throw "URI malformed" on
(the same review, F2) - as well as one that is not an origin. Such a value is left off, named, and the cause
said (`proxyRemedy`, ADR-0213's amendment of 2026-11-14).

## Rejected alternatives

- **Take the destination of a navigation as the document** (the review's first smallest fix for F3): its
  status, range and URL in place of the page's. The dump may be either document - a navigation that had not
  committed when the dump was taken, one to a 204, a download - and a capture filed under the destination
  would claim a page the kit cannot show it holds. The destination's answer is judged, its error refused,
  and a page kept is graded partial under the URL asked for.
- **Refuse every page that navigated itself.** A meta refresh to the page's canonical address is common,
  and the page it lands on is evidence; partial says what is not known.
- **Ignore a reload's answer, or grade it partial.** A reload is the page asked for again; its answer is the
  page's, judged as the document's.
- **Count the browser's bytes from the DOM, or from the guard.** The DOM is not the body; the guard sees no
  https:// body. Chromium counts the bytes it read for the document itself.
- **Hold a 206 to its range alone, as before.** A server that contradicts itself is the case; the bytes say
  what came.
- **Refuse a body framed by its connection's close.** HTTP/1.0 servers frame every body so, and ADR-0216's
  reason for not refusing a compressed page holds: the bytes are the page's as sent, and `partial` is the
  grade for a body not known to be whole.
- **Read an https:// page's framing from the net log's response headers.** HTTP/2 and HTTP/3 frame a body by
  its stream, not by a length, so a missing Content-Length there is no cut; grading those pages partial
  would be false on most of the web.
- **Refuse only known binary signatures (`%PDF`).** Random bytes, and every format not on the list, would
  pass; git's test is the kit's own already.
- **Look for a NUL byte in the whole body.** A stray NUL deep in a long text page would refuse the page; the
  first 8,000 is git's window and ADR-0128's.
- **Decode the bytes after a byte-order mark by the declared label.** The mark is the file saying what it is,
  and a browser reads it so; the fallback names what the reading lost.
- **Refuse a 206 the vendor reports.** The same reason as ADR-0246 had for not refusing one on the other
  routes: graded partial, as they grade it.
- **Redact where the words are written** - the ledger's writer, the timeline, the witness file, each output.
  There are more destinations than readers, the timeline copies text written already, and a new one would
  have to remember; the place another program's words enter is one per program.
- **Redact the proxy variables alone.** A key-named variable reaches a child's words as well - a vendor CLI
  quoting the key it was refused with - and the rule is about the environment the program was given.
- **Redact every value of the environment.** Paths, user names and host names would be hidden in every
  error, and a failure could no longer be read.
- **Replace a value of any length.** Two letters replaced everywhere hide more than they protect.
- **Mask a secret in part (`p****d`).** It still says how long the secret is and how it begins.
- **Drop a dead child's stderr.** "Exited 1" with no cause is the failure ADR-0246's decision 3 fixed for the
  guard child; one bounded line, the secrets out, is the rule for every child now.
- **Refuse a proxy value with a CR or LF only at its end, by trimming it.** Node refuses one anywhere in the
  value, and a value with a CR in its host was quoted the same way.

## Consequences

- Captures graded `partial` where they were `full`: a 206 whose bytes are not its whole range, on every
  route; a keyless body framed by a close; a page the browser saw move to another; a keyless body under a
  BOM with bytes that are not UTF-8; a vendor 206. A CLOSED unknown resting on such captures alone is
  warned about, failed under the strict policy. Captures already collected keep their grade.
- Refused where they were kept: a keyless body that holds a NUL byte, as a standing refusal, so the page is
  not fetched again for the refresh window; a page that navigated itself to an error page, or to a body cut
  in transit - not a standing refusal, so a later run asks again.
- A proxy value with a line end or a raw `%` in its credential is left off: the kit's requests go direct,
  doctor warns, naming the cause, and `collect-remote`, `disclosure` and `mcp-server` say so instead of
  dying at their start. Nothing the kit records or prints holds the environment's secrets from another
  program's words.
- Not covered: a secret the environment does not hold - a key the Firecrawl CLI keeps in its own config, a
  SerpAPI key from the machine config, which the SerpAPI child redacts itself (`serpapi.redact`); and Node's
  own refusal at the start of a kit command when the operator turned Node's proxy switch on themselves with
  such a value - Node quotes it to the terminal before any kit code runs, and that startup choice is the
  operator's (ADR-0047).
- A main-frame request the page did not navigate to - a prerender, a popup - reads as a navigation: graded
  partial, and refused when it failed. Neither was seen; both are conservative.
- Not checked: a real Chromium run (the browser halves were read against the verifier's saved Chrome 154 net
  logs of 2026-11-14, and against stand-in logs in the tests), Node other than 24.20.0, a close-framed body
  over TLS, a real Firecrawl 206.

## Trigger to revisit

- A Chromium release stops writing URL_REQUEST_JOB_FILTERED_BYTES_READ in the default capture mode: every
  whole-range 206 on the browser route then reads "not counted".
- Node's fetch offers HTTP/2 by default: a body with no Content-Length is then no cut, and rule 1's second
  point must read the protocol first.
- A prerender or a popup is seen to fail a render: tell a navigation from the request the page did not make
  as the page.
- A secret is seen in recorded text that rule 2 did not take out: the rule, not the place, is widened.

## Amendment, 2026-11-15 - a credential of any shape, each route graded by its own evidence, and a refusal remembered for the routes it is about

The phase-2 review of the transports, round 3 (2026-11-15, read at `ca9b960`), found both rules applied short of
their class: F1 (medium), a credential the kit did not see as one; F3 and F4 (regressions of `ca9b960`), F5, F6
and F9, captures graded or refusals remembered by evidence that was not the route's own. Each was checked again
at `ca9b960` before it was fixed. The same review's F10 is ADR-0246's amendment of this day, F7 is too, F8's
premise is corrected in ADR-0213's and F11 is there, and F2 is ADR-0230's and ADR-0159's.

1. **A credential of any shape is a credential** (rule 2; F1). SearXNG's `shownInstance` hid a password only, so
   an instance URL whose credential is a user name alone - a token given as the user, `http://<token>@searx.local/`
   - was printed whole in the 403 refusal ("enable json in search.formats"), and decompose writes that refusal
   into the committed `research/MAP.md` (its `scrubError` keeps a first line of 160 characters, and takes out only
   runs of 32 or more token characters). `shownInstance` now shows any userinfo as `***@` - a user name alone, a
   user with an empty password, a password alone - whether the URL parses or not, with a scheme or without, as
   rule 2's first part reads a URL's credential. Rule 2's second part takes the user name as the secret where the
   password is empty (`token:@`): it had held the user name with its colon, which a program quoting the user name
   alone does not print. The pin over every recorded field covers these shapes, and the map.
2. **The bytes a range is held to are counted on the side the range counts** (rule 1, point 1; F4, a regression of
   `ca9b960`). A range counts the bytes of the representation as sent, its content coding applied (RFC 9110, 8.4
   and 14.4), and point 1 counted the decoded body: Chromium logs URL_REQUEST_JOB_FILTERED_BYTES_READ after its
   decoder, and the keyless child counts what fetch handed it decoded. A gzip 206 holding all 218 bytes of
   `bytes 0-217/218` read "but 5259 bytes arrived", partial, on real Chrome 154. The browser route sums the job's
   URL_REQUEST_JOB_BYTES_READ when it logged any - the bytes as read, which Chromium logs only when a decoder is in
   the stream (`GatherRawReadStats`, net/url_request/url_request_job.cc) - and the filtered count otherwise, where
   the two are one. The keyless route, which cannot count the coded bytes, quotes no count for a body sent with a
   content coding: "... and the bytes that arrived were not counted"; it is partial for its coding already
   (ADR-0216).
3. **A page that moved itself to a file is refused by the move** (rule 1, point 3; F3, a regression of `ca9b960`).
   Point 3 let the destination's Content-Type say what the body is, so a page that answered 200 text/html and then
   sent the browser to a file - a meta refresh to an attachment, a script to an octet-stream - was refused in
   ADR-0105's words, which `fetch-failure.mjs` reads as a standing refusal of the page, on every route, for 30
   days; on real Chrome 154 the dump was the whole page asked for, the download never shown. The refusal names the
   move now - "the page navigated itself to files.example after it loaded (a script or a meta refresh), and that
   page answered with application/zip, which is not text - nothing is kept" - in words the collector does not
   remember, so another route, or a later run, asks again. A page asked for that is a file keeps ADR-0105's words.
4. **The browser route reads the text it kept** (rule 1, point 4; F6). Chromium does not sniff a response labelled
   text/html, and point 4's NUL test reached the keyless route alone: on real Chrome 154, 8 KB of random bytes
   served as `text/html; charset=windows-1252` were kept as 7,339 characters of control codes, graded full, and a
   UTF-8 byte-order mark before windows-1252 bytes as text with a U+FFFD for each accented letter, full, where the
   keyless route refuses the first and names the second's fallback. The HTML parser drops a NUL from a page's text
   and keeps every other control code (the HTML standard, 13.2.6.4.7 and 13.2.3.5), so this route's evidence is a
   binary data byte of WHATWG MIME Sniffing (its section 3: 0x00 to 0x08, 0x0B, 0x0E to 0x1A, 0x1C to 0x1F) in the
   first 8,000 characters of the kept text and its title, and a U+FFFD anywhere in them. Either grades the capture
   partial, named: "the text the browser rendered holds control codes no text holds (binary data bytes, as WHATWG
   MIME Sniffing names them) - the body may be a file served as text, not a page", and "... holds U+FFFD, which a
   decoder writes for bytes it could not read - the page may not have been decoded in the charset it was written
   in". A text response the browser showed is read the same way.
5. **On the Firecrawl route, where the page ended** (rule 1; F9). The payload's `metadata.url` is where Firecrawl's
   engine landed - after a server redirect, or a navigation the page made itself - beside `metadata.sourceURL`,
   the URL asked for (Firecrawl's scrapeURL: `url: engineResult.url`; github.com/firecrawl/firecrawl, main, read
   2026-11-15), and nothing read it: a page that moved itself on to a 404 page, its status still the page asked
   for's, was kept as the page asked for, graded full. A capture whose `metadata.url` is an http(s) URL other than
   the one it is filed under, fragments aside, is graded partial: "Firecrawl reports the page ended at
   https://other.example/404, so the capture may be that page, not the one asked for" - its origin and path, not a
   query a redirect may fill. It is filed under `sourceURL` still (ADR-0193).
6. **A refusal is remembered for the routes it is about** (ADR-0174; F5). The not-text refusal's own words send the
   operator to `--transport firecrawl-cli`, "which converts documents such as PDFs to text", and the collector then
   answered that route "refused ... not fetched again for 30 days": only `--force`, which asks again for every page
   of a plan, reached the page. `standingFailure` takes the route about to fetch, which `recentlyGone` passes, and a
   not-text refusal another route recorded does not stand for `firecrawl-cli` or `firecrawl-cli-anonymous`. It
   stands for the keyless and browser routes, which cannot keep such a body; a size refusal, and a 404 or 410,
   stand for every route, as before (ADR-0174, amended the same day).

Rejected:

- **For F6: refuse, in ADR-0105's words, a dump that holds a control code** (the review's smallest fix). One stray
  control code in a page's text - a vertical tab pasted from a word processor - would refuse the page, as a
  standing refusal, on every route that cannot convert it, for 30 days; the keyless route, reading the same page's
  bytes, keeps it unless it holds a NUL. This route cannot see the bytes to tell a file from a page with a stray
  code, and partial, named, is what it can show.
- **For F6: ask the guard for the body's bytes.** The guard sees no https:// body, which is most of the web.
- **For F3: keep the dump, judged by the document's own type and graded partial** (the review's other fix). For an
  inline PDF the dump is the viewer's empty shell, which `ca9b960` rightly refuses, and the net log does not say
  whether the navigation committed.
- **For F4: count the coded bytes on the keyless route.** Node's fetch has no option to leave a body coded
  (ADR-0216); a second request, or a socket of the kit's own, is a change beyond the fix, and the coding is named
  already.
- **For F5: drop "Fetch it with --transport firecrawl-cli" from the refusal** (the review's other fix). The advice
  is right; the memory was wider than the refusal.
- **For F9: file the capture under `metadata.url`, as the keyless route files a redirect.** The payload does not
  tell a redirect from a page's own move, ADR-0193 keeps the URL asked for, and a capture filed under an address
  the kit never asked for would change every such Firecrawl capture.
- **For F9: name only the host** (the review's words). A redirect from `/docs` to `/docs/` would read "ended at
  example.com", the host asked for.

Consequences:

- Graded partial where they were full: a browser capture whose kept text holds a binary data byte in its first
  8,000 characters, or a U+FFFD - a page with one stray control code, or one that holds U+FFFD as text, among
  them; a Firecrawl capture whose engine landed at another URL - a server redirect among them, `/docs` to `/docs/`
  or http to https, which the other routes file under the final URL and grade full. Graded full where it was
  partial: a compressed 206 whose coded bytes are its whole range, on the browser route.
- Refused and not remembered: a page that moved itself to a file of a binary type, on the browser route.
- No longer remembered for a Firecrawl route: a not-text refusal another route recorded. The ledger keeps the
  refusal, and the keyless and browser routes still honour it.
- Captures already collected keep their grade, and no recorded refusal changes. Preflight's verdicts do not move:
  the gate reads a recorded 404 or 410 alone (`goneStatus`).
- Not covered: a body Chromium decoded with a shared dictionary, for which it logs no URL_REQUEST_JOB_BYTES_READ,
  so its decoded count is held to the range as before; a coded 206 on the keyless route, which is "not counted",
  never full; C1 control codes (U+0080 to U+009F), which windows-1252 maps to letters and Latin-1 to controls, are
  not read as binary; what hosted Firecrawl (fire-engine, which is closed source) puts in `metadata.url`.
- Not checked: a real Chromium for points 2 to 4 - the review's Chrome 154 runs are the evidence, and the tests
  stand in its net log and dump; a real Firecrawl payload after a redirect.

Trigger to revisit:

- Chromium logs URL_REQUEST_JOB_BYTES_READ for every body, or stops logging it for a decoded one: point 2 reads
  the filtered count again for a coded body.
- A real page's capture is seen graded partial for a stray control code or a U+FFFD it holds as text: read the
  bytes the guard sees for a plain-http page, or weigh the share of such characters.
- Firecrawl documents `metadata.url` for its hosted engine, or reports the redirect chain: grade a server redirect
  there as the other routes do.

## Amendment, 2026-11-26 - an instance URL shown as it is used, an export Firecrawl rewrites is no move, a NUL the browser skips is not remembered for it, a reload into a file is that file, and a page that moved to a download is the page

The phase-2 review of the transports, round 4 (2026-11-26, read at `9249599`), the transports area's last round: F1,
F3 and F7 (F3 and F7 regressions of `9249599`), F4 and F8, each checked again at `9249599` before it was fixed. The
same review's F2 is ADR-0159's amendment of this day; F5, F6 and F9 are ADR-0213's; F10, and F5's premise, are
ADR-0047's; and F4 corrects ADR-0174's amendment of 2026-11-15 as well as this ADR's.

1. **An instance URL is shown as the request uses it** (rule 2; F1, pre-existing). Point 1 of the amendment of
   2026-11-15 hid an instance URL's userinfo, and left a key written in its query: with
   `SEARXNG_URL=https://searx.example/?auth=<key>` - a gateway that takes its key as a query parameter - the 403
   refusal printed the key, and decompose writes that refusal into the committed `research/MAP.md`, whose
   `scrubError` blanks a few names and runs of 32 or more token characters only. The request never carried it:
   `requestUrl` builds the endpoint on the path, with `q` and `format` alone. `shownInstance` cuts the query and the
   fragment now, parsed or not, so the URL shown is the one the 403 came from; and the 403 refusal of an instance URL
   that holds either adds "The query and fragment written in the instance URL are not sent - the request carries q
   and format only.", since json being off is then not the only cause the refusal can have.
2. **A URL Firecrawl rewrites before any engine runs is not graded as a page that ended elsewhere** (rule 1; point 5
   of the amendment of 2026-11-15; F3, a regression of `9249599`). Firecrawl's scrapeURL takes `rewriteUrl(url)` as
   the URL every engine asks for - a Google Docs or Slides document to its `/export?format=html`, a Sheets
   spreadsheet to `/gviz/tq?tqx=out:html`, a Drive file to `uc?export=download&id=`, each by its id, http:// or
   https://, and a published (`/d/e/`) document, presentation or sheet not at all; "fake redirects", its comment
   calls them (github.com/firecrawl/firecrawl, main, as the review's verifier copied it on 2026-11-15:
   `apps/api/src/scraper/scrapeURL/lib/rewriteUrl.ts` and its test, and `scrapeURL/index.ts`) - and the engine
   reports the URL it fetched as `metadata.url`. So every capture of such a link was graded partial, "Firecrawl
   reports the page ended at https://docs.google.com/document/d/<id>/export, so the capture may be that page", and a
   plan that names the export URL is rewritten again, so no plan escaped it. A URL filed that Firecrawl rewrites so is not judged by where it
   landed (`rewrittenByFirecrawl`, read on the URL asked for, not on `metadata.url`, which Google may send on). And a
   landing whose origin and path are the URL asked for's, its query another, is named "the URL asked for with another
   query": its origin and path alone had named the URL asked for as where the page ended.
3. **A text/html page the keyless route refused for a NUL is not remembered for the browser route** (point 6 of the
   amendment of 2026-11-15; F4, pre-existing). Point 6 says the not-text refusal "stands for the keyless and browser
   routes, which cannot keep such a body". For the keyless refusal of a body labelled text/html that holds a NUL -
   rule 1, point 4 - the browser can: Chromium does not sniff a response labelled text/html
   (net/base/mime_sniffer.cc, Chromium main, read 2026-11-26), and its HTML parser skips a NUL in a page's text, as
   point 4 of that amendment says (the review's verifier read Blink's input_stream_preprocessor.h and
   html_tokenizer.h); graded through the `9249599` browser `scrape`, such a page was full. So one stray NUL - a CMS
   or database artefact - kept the browser route from the page for 30 days. `fetch-failure.mjs` gives that refusal an
   entry of its own, about neither the browser route nor the Firecrawl routes (`NUL_UNDER_HTML`). Under any other
   label the refusal stands for the browser route as before: Chromium sniffs text/plain and a body with no type, and
   a NUL makes either application/octet-stream (the same file, `ShouldSniffMimeType` and `LooksLikeBinary`).
4. **A reload into a file is that file** (rule 1, point 3; point 3 of the amendment of 2026-11-15; F7, a regression
   of `9249599`). That point refused a page that moved itself to a file by the move, and took a reload for a move: a
   page that answered an HTML interstitial and reloaded its own URL, which then answered with a PDF, was refused "the
   page reloaded itself after it loaded, and that page answered with application/pdf, which is not text - nothing is
   kept", without the route that converts it, and not remembered - against rule 1, point 3's last sentence (a reload
   is the page) and the point's own (a page asked for that is a file keeps ADR-0105's words). The refusal by the move
   is taken only for a destination at another URL (`movedAway`); a reload into a file keeps ADR-0105's words, "the
   response is application/pdf, which is not text - the browser transport cannot keep a faithful copy of it. Fetch it
   with --transport firecrawl-cli, ...", which stand.
5. **A page that moved itself to a text download is the page asked for** (rule 1, point 3; F8, pre-existing). A
   landing page that answered 200 text/html and sent the browser on - a meta refresh, a script - to a text/csv or
   text/plain answered with `Content-Disposition: attachment` was read by the destination's type: kept as "the
   browser rendered the text/csv response as a document", its title dropped and its body scripts' code kept as text.
   A download never commits - "the recipient should prompt the user to save the response locally, rather than
   process it normally" (RFC 6266, 4.2) - so the dump is the landing page: Chrome 154's saved render of round 3's
   case was titled "Your download will start". Where the document is HTML and the page moved to another URL whose
   answer is a text type with `Content-Disposition: attachment` (`isAttachment`), the dump is judged as the document
   it is, by the extractor, graded partial: "the page navigated itself to data.example after it loaded (a script or a
   meta refresh), and that page answered with a download (text/csv, Content-Disposition: attachment), which the
   browser saves and does not show - the capture is the page asked for, without that file". A move to a binary
   attachment is refused by the move, and a text file the page moved to that is not a download is kept as its text,
   as before.

Rejected:

- **For F1: blank a query parameter by its name** (`auth`, `pass`, `sig`). A key goes under any name, and the request
  sends no part of the query.
- **For F3: compare `metadata.url` with the rewritten URL.** Google may send an export on - to googleusercontent.com,
  or to a sign-in page - so the landing need not be the rewrite (the review's verifier); the URL asked for is the one
  the kit knows.
- **For F3: grade a rewritten URL partial, saying Firecrawl fetched the export.** The export is the document's text,
  fetched so on purpose; every Google document would be a partial capture again, a fail under the strict policy.
- **For F4: drop the NUL refusal on the keyless route.** That route cannot keep a NUL faithfully (rule 1, point 4);
  the memory was wider than the refusal.
- **For F7: the move words for a reload, with the remedy added.** The page asked for is that file: ADR-0105's words
  name it, and their memory saves the keyless and browser routes a fetch they cannot keep.
- **For F8: the same reading for a binary attachment** (the landing page kept, partial). The amendment of 2026-11-15
  rejected it for F3: for an inline PDF the dump is the viewer's empty shell, and the net log does not say whether a
  navigation committed. A text attachment's dump was seen to be the landing page on Chrome 154; a binary one's was
  not, and its refusal stands.
- **For F8: refuse a page that moved to a download.** The page asked for is whole in the dump; partial says what it
  lacks.

Consequences:

- Graded full where they were partial: a Firecrawl capture of a Google Docs, Slides, Sheets or Drive link Firecrawl
  rewrites. Still partial, named as it is: a Firecrawl landing that changed only the query.
- Not remembered for the browser route: the keyless refusal of a text/html body holding a NUL. The ledger keeps it,
  and the keyless route still honours it.
- Refused in ADR-0105's words, and remembered, where it was refused by the move and not: a browser page that reloaded
  itself into a file of a binary type.
- Kept as the page asked for, its title and text the page's, graded partial with the download named, where the text
  file's type had been read: a browser page that moved itself to a text attachment.
- Not covered: a private Google document, whose export Google may answer with a sign-in page - graded by its length,
  as before `9249599`, the rewrite read as no move; a text file the page moved to with no Content-Disposition that
  Chrome saves all the same, read as the file rendered as a document, partial, as before; an attachment of a type the
  extractor reads as HTML, partial with the move words; a reload that answers an error, worded as a reload, not
  remembered (contrived; seen by the review, not reported).
- Captures already collected keep their grade, and no recorded refusal changes. Preflight's verdicts do not move: the
  gate reads a recorded 404 or 410 alone (`goneStatus`).
- Not checked: a real Chromium for points 3 to 5 - the HTML standard, Chromium's source and the review's saved Chrome
  154 renders are the evidence, and the tests stand in the net log and dump; hosted Firecrawl (fire-engine, closed
  source) for point 2.

Trigger to revisit:

- Firecrawl changes `rewriteUrl`, or rewrites another kind of URL: `rewrittenByFirecrawl` follows it.
- A text/html page with a NUL is seen kept wrong by the browser route: the refusal stands for that route again.
- A dump after a move to a text attachment is seen that is not the landing page.

## Amendment, 2026-12-25 - a block that is not shown to be kept counts as left out

Fable's review, 2026-12-24, F-63. Each block outside the kept part was searched for in it from its start, so a page of many
small blocks took time that grew with the square of its size: 11.6 s for 760 KB of short `<div>`s, about 1.5 hours at the 16
MiB a page may have, in the collecting process, which has no deadline.

A block is now judged by its place in the page, then by its words: one that holds a word the kept part does not is left out
(`leftOut`). The rest are searched for, up to 64 lengths of the page in all. Past that a block counts as left out and the
capture as partial: the rule of this decision, for what cannot be shown to be kept. Each candidate for the declared content
has its words counted once.

The 82 pages this repository keeps with their source, and 18,000 generated ones, give the same capture to the byte. A page
of 16 MiB takes 13 s.

Rejected: **a deadline for the extraction.** It would hang on the speed of the machine, and two runs would grade one page
differently. **The word test alone.** A block whose every word stands somewhere in the kept part may still not stand in it.

The words of point 5 of the last amendment are now "which the browser does not show": nothing is saved any more (ADR-0185,
amended the same day).

## Amendment, 2026-12-26 - the bound holds for text that repeats itself

The bound of the last amendment counted the kept part once for each search, and one that repeats itself takes the product of the
two lengths: 61 s for 1 MB of `a a a ...` beside such a `<main>` (the phase-2 review of the collection, 2026-12-26, F6). The
declared block is cut out where it stands now, and each search is paid from a purse as in ADR-0301, amended the same day. Past
it a block counts as left out, as before. The 81 pages this repository keeps with their source give the same capture to the
byte.
