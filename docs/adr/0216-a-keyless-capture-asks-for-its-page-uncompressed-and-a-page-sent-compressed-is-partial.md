# ADR-0216 — A keyless capture asks for its page uncompressed, and a page sent compressed anyway is graded partial

- **Date:** 2026-11-08
- **Status:** accepted
- **Area:** `fetchproof/lib/http-transport.mjs` (`scrape`'s job, the fetch child's request headers and
  its answer's `contentEncoding`, `compressedReason`)
- **Prompted by:** the independent audit of 2026-11-04, FP-015 (E-1), reproduced on 2026-11-08 at
  `ff2218f` with a loopback stub
- **Extends:** ADR-0082 (a page past the size limit is refused; the limit counts what fetch decoded),
  ADR-0105 (`scrape` refuses what it cannot keep a faithful copy of; this grade sits beside that
  refusal), and the charset-fallback grade of the output-reliability audit's G7 (2026-10-03): a body
  not known to be the page is `partial`, whatever its length
- **Freeze (ADR-0117):** a bug fix - a grade that called half a page whole - with one new reason for
  an existing grade and one request header; no command, flag, configuration key, file format or
  check is added. Read either way, the freeze is lifted for this item by the owner's instruction of
  2026-11-06 to do every fix the audits found (the brief `fetchproof-audit-rest-brief-2026-11-06.md`,
  "The owner's words") and the owner's decisions of 2026-11-08
  (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per item).

## Context

The keyless child reads its page with Node's built-in fetch and reads the body fetch hands it to its
end (`boundedBody`); the parent grades it by what arrived - its length, what extraction dropped, a
charset fallback. Nothing asked whether a compressed body arrived whole.

What Node's fetch does, read from the undici 7.29.0 that Node 24.20.0 bundles (its source, in the
binary) and measured on loopback on 2026-11-08:

- It decodes gzip and deflate with `flush` and `finishFlush` set to `Z_SYNC_FLUSH`, and br with
  `BROTLI_OPERATION_FLUSH` (its comment: lenient, as browsers are, and as cURL flushes), so a stream
  cut short decodes as far as it goes and ends without an error. A strict `zlib.gunzipSync` of the
  same half throws "unexpected end of file": only the stream's own trailer says it was cut, and fetch
  does not read it as a check.
- So a server that sends the first half of a gzip page as a whole HTTP message, its Content-Length
  matching what is sent, gives a 200 that `scrape` graded `full`: 40,896 of 82,889 characters of a
  text page, and an HTML page of 14,460 characters titled "Varied" (the audit's stub: 6,455 of
  30,233). A br half alike. A body cut short in transit is refused, compressed or not - short of
  its Content-Length, or chunked with no last chunk: "terminated (other side closed)" - so the gap
  is a compressed stream cut inside a whole message: a truncated pre-compressed file, a truncated
  cached object.
- The decoders are chosen from the response's `Content-Encoding` alone (and the method, a body-less
  status, a redirect fetch follows itself). No option of fetch's turns them off, and the raw bytes of
  a coding it knows are never handed out; a coding it does not know (`compress`) is not decoded at
  all and is handed out as received.
- Fetch sends `accept-encoding: gzip, deflate` (and `br, gzip, deflate` over https) only when the
  request names none: a request's own `accept-encoding: identity` is sent as written. The response
  keeps its `Content-Encoding` header after decoding, so the child can see that a page came
  compressed.
- The 16 MiB bound (ADR-0082) counts the decoded bytes: a 17 MiB page sent as a 17,359-byte gzip
  stream was refused while it was read.

`completeness` is an evidence-quality claim: the ledger records it and `capture-completeness` warns
when a CLOSED unknown rests on partial captures alone, failing under the strict policy. A page cut
in half was a full, verified capture.

## Decision

1. **A keyless scrape asks for its page uncompressed.** Its job carries `uncompressed: true`, and the
   fetch child then sends `Accept-Encoding: identity`, so what is kept is guarded by the HTTP framing
   alone, which refuses a body cut short by its length or its chunks. The child's answer carries the
   response's `Content-Encoding` as `contentEncoding`, whatever the job.
2. **A page sent compressed anyway is kept, graded `partial`.** When the answer names a content
   coding other than `identity` (any case, any list), the capture is `partial` and the reason names
   the coding: `the server sent the page compressed (Content-Encoding: gzip) although none was asked
   for, and a compressed body cut short reads without an error - it is not known to be the whole
   page`. It stands beside the extractor's own reasons and a charset fallback's, HTML or verbatim. A
   failed answer is its failure, as before.
3. **`search` and `map` ask as fetch does**, and read what comes, as before: they keep no capture.

## Rejected alternatives

- **Decompress the raw bytes strictly, so that a missing trailer throws** (the audit's second
  remedy). It would keep compression on the wire and tell a cut stream from a whole one, which an
  identity request cannot do for a server that ignores it. But Node's fetch never hands out the raw
  bytes of a coding it knows and has no option to stop decoding. Getting them needs a second HTTP
  client in the child - `node:http` and `node:https`, whose proxy reading (ADR-0047), redirects,
  timeouts and framing errors would have to be kept in step with fetch's on every Node the kit
  supports - or a dispatcher of undici's own, whose classes Node does not ship as a module (neither
  `undici` nor `node:undici` imports) and the kit takes no dependency for. A rewrite of the one
  process that fetches, for one grade, in a frozen kit.
- **Send identity and refuse a page sent compressed anyway** - "refuse a compressed answer": the
  audit's first remedy as written, and the remedy this fix was first planned with. A server that
  keeps a page compressed and sends those bytes whatever is asked would have every page refused,
  whole or cut, and on every run: of the kit's own refusals the collector remembers only the size
  and binary ones as standing (`standingFailure`, ADR-0174), so such a page would be fetched again
  and refused again each time, and the keyless route would never keep it.
  The bytes are the start of the page as sent - nothing in them is false - and the grade that says
  "not known to be whole" exists: `partial` grades how much of the response arrived, as the charset
  fallback's `partial` says a body is not known to be the page. ADR-0082 refuses a body the kit
  itself cut, known to be a fragment; this one is not known to be one.
- **Check the decoded length against the trailer's ISIZE, or the compressed length against
  Content-Length.** Fetch keeps neither the trailer nor the raw bytes, and a cut stream sent as a
  whole message matches its own Content-Length.
- **Ask every keyless job for identity.** The finding is about captures. The keyless search reads
  DuckDuckGo's result page and keeps no capture, and how DuckDuckGo answers an identity request,
  its bot check included, cannot be checked offline; `map` keeps only links.
- **Keep `full` and record the coding beside it.** `capture-completeness` reads the grade, not a
  note: a cut page would still pass as whole.

## Consequences

- A server that honours `Accept-Encoding: identity` - the common case - sends the page as it is,
  and it is graded as before; a cut in transit is refused as before.
- A server that ignores it has its page kept and graded `partial`, whole or not; a CLOSED unknown
  resting on such captures alone is warned about (a failure under the strict policy). For a whole
  page that is a false partial, the price of not being able to tell. The remedy is another source,
  or the page fetched by another transport.
- Pages travel uncompressed: more bytes on the wire and a longer transfer, nearer the child's
  45-second budget on a slow link. The size bound counts decoded bytes, so no page crosses it that
  did not before; Content-Length now declares the decoded size, so an oversized page is refused
  before it is read rather than while.
- A server that holds only a compressed copy might answer an identity request `406 Not
  Acceptable` instead of sending the copy; whether any server the kit meets does so is not known
  (not checked: nothing here reached past loopback). Such a page now fails where it was kept
  before, and a 406 is read as the server's standing answer to the keyless route (ADR-0174), so it
  is not asked again on that route within the refresh window, unless `--force`; another transport
  may still ask.
- A coding fetch does not decode was kept as received - compressed bytes read as text - and graded
  as any other body; it is now `partial` as well, and still kept.
- Captures already collected keep their grade. The Firecrawl and browser routes are unchanged: what
  the vendor does with a page cut on its side is not checked here (it needs a live key), and
  Chromium's decoding is not judged.

## Trigger to revisit

- A run where a site's pages are all partial for this reason and a claim needs one of them: read
  how that server answers, and weigh a strict decoder of the raw bytes again.
- Node's fetch gains a way to hand out the raw bytes, or to decode strictly: decode strictly and
  let compression back on the wire.
- A page whose coding fetch does not decode reaches a corpus: refuse it as not text, as a binary
  body is (ADR-0105).
- A keyless scrape answered `406` (or another refusal) for a page the route used to keep, or for a
  page another transport keeps: check whether the identity request is the cause, and if it is, let
  the scrape ask again as fetch does and grade what comes `partial`, as decision 2 does.
