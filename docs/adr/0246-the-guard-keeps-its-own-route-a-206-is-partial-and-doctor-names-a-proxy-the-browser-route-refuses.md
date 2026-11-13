# ADR-0246 — The guard keeps its own route under Node's proxy switch, a 206 is graded partial, doctor names a proxy the browser route refuses, and a stopped Firecrawl CLI names its deadline

- **Date:** 2026-11-09
- **Status:** accepted
- **Area:** `fetchproof/lib/browser-guard.mjs` (`startGuard`'s own agent and its forwarding's failures;
  `upstreamRefusal`), `fetchproof/lib/browser-transport.mjs` (`renderGuarded` names a guard child that
  ended without a report; `documentStatusFromNetLog`'s `contentRange`; `scrape`'s grade of a 206),
  `fetchproof/lib/http-transport.mjs` (`partialContentReason`; the fetch child's `contentRange`),
  `fetchproof/lib/doctor.mjs` (the `proxy` finding), `fetchproof/lib/firecrawl.mjs` (`exec`'s
  `stoppedRun`)
- **Prompted by:** the fresh-eyes review of the transport fixes, 2026-11-09 (the commits that fixed the
  independent audits' transport findings, read at `5d41af3`): F1 (medium), F2, F3 and F5 (low), each
  reproduced again at `5d41af3` before it was fixed; and a finding of fixing F1, below. F4 of the same
  review is ADR-0230's amendment of the same day.
- **Extends:** ADR-0213 (amended the same day: the route the guard picks for each request is now the
  one it takes), ADR-0118 (the guard), ADR-0216 (`partial` for a body not known to be whole), ADR-0137
  (the document's status read from Chromium's net log), and the deadline words of FP-053's fix
  (`noAnswerWithin`). ADR-0198's consequence "`doctor` does not report this; the first render does" no
  longer holds: decision 5.
- **Freeze (ADR-0117):** decisions 1 to 4 and 6 are bug fixes: a crash, a route Node chose a second
  time, an error that named the wrong process, a part of a page graded whole, a failure that read
  "exited null". No command, flag, configuration key, check name or file format is added; `GUARD_EXIT`
  passes between two functions of one module and is recorded nowhere. Decision 5 is the doctor line
  ADR-0198 called "a new check under the freeze": the freeze is lifted for that one item by the owner's
  instruction of 2026-11-06 to do every fix the reviews found (the brief
  `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of
  2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record each lift).

## Context

**F1: Node's own proxy switch.** With `NODE_USE_ENV_PROXY=1` or `--use-env-proxy` - the remedy doctor's
`proxy` finding gives, and the flag `fetchEnv` starts the keyless child with - Node builds its global
http agent from the environment (`getGlobalAgent(proxyEnv, Agent)`, read in the Node 24.20.0 binary). The
transport hands the guard child the operator's environment as it is, and the guard forwarded each plain
request with `http.request` and no agent, so on that one. The guard had already chosen the request's
route (ADR-0213), and Node chose again:

- a request the guard addressed to the http upstream - `host` the proxy, `path` the absolute URL, `Host:`
  the page's - was taken for one to proxy once more, and `validateRequestAuthority` threw
  `ERR_INVALID_ARG_VALUE` ("The property 'Host in options.headers' must match the request authority"),
  synchronously, inside the server's `async` handler: an unhandled rejection, the child exited 1 with an
  empty stdout, and `scrape` said "the browser exited null";
- a request the guard sent direct to the address it judged, for a host NO_PROXY names by a name, threw the
  same way (Node matches NO_PROXY against the address, not the name); for one NO_PROXY names by a CIDR
  range it went to the proxy, as Node's NO_PROXY reads no CIDR range (its source: "we don't implement it
  for now").

Reproduced at `5d41af3` with loopback stand-ins and a stand-in browser that writes its requests on a raw
socket, as Chromium does: through the guard child, and end to end through `scrape`, under
`NODE_USE_ENV_PROXY=1` and under `NODE_OPTIONS=--use-env-proxy`. The review found it on base `74b9885`
too: it is older than the transport fixes. https:// pages were not affected: a CONNECT goes on
`net.connect`.

**A finding of fixing F1.** An origin that answers a status below 100 (`HTTP/1.1 099`), which Node's
parser reads, made the guard's `res.writeHead(answer.statusCode, ...)` throw `RangeError
[ERR_HTTP_INVALID_STATUS_CODE]` - from a callback, an uncaught exception. Reproduced at `5d41af3`: the
guard child died, and with it every other request of the page. One plain-http image or script on a page
could end its render.

Twice now a guard child has died with an empty report, here and on three CI legs on 2026-10-02 (a CONNECT
reset with no listener), and each time the transport read the empty output as `{}` - a render with no
exit - and said "the browser exited null": neither the process that failed nor why.

**F2: 206 Partial Content.** The keyless child takes `response.ok`, true for any 2xx, and nothing read the
status or `Content-Range`. A server that answers a request asking for no range with `206` and a
`Content-Range` for a third of the page - a cache or CDN that breaks the rule, or a hostile server - had
that third kept as the page, graded `full` (reproduced at `5d41af3`: 98,235 of 294,887 characters,
HTML; a text body alike). The browser route keeps any 2xx its net log names, a 206 too (found by reading;
no Chromium was run).

**F3: doctor and the browser route's refusal.** With the browser transport chosen and
`HTTPS_PROXY=https://...`, doctor's `proxy` finding passed - Node's fetch can use an https:// proxy - and
`transport: browser` passed, so doctor said READY; the guard refuses every render at its start, as
ADR-0198 decided, because it speaks only plain HTTP to its proxy. ADR-0213's decision 5 says "the
browser route now reads what the finding names"; it reads it, and refuses it, and nothing in doctor
said so. Reproduced at `5d41af3` with a scratch home and config.

**F5: a Firecrawl CLI stopped at its deadline.** `exec` passes `timeout: 120_000` to spawnSync and never
read `result.error`, so a CLI stopped at its deadline - spawnSync's ETIMEDOUT, status null - came back
from `scrape`, `search` and `map` as "firecrawl exited null", or as whatever it had printed; so did a CLI
that could not be started, or was killed. It is the shape FP-053 and its follow-up fixed for the fetch
children, which say "no answer within Ns", here on the one paid route, where the request the CLI had sent
may have run, and been charged, regardless. Reproduced at `5d41af3` with spawnSync's own answers fed
through `exec` (no CLI ran).

## Decision

1. **The guard forwards a plain request on an agent of its own.** `startGuard` makes one
   `new http.Agent({ keepAlive: true, timeout: 5000 })` - the options Node's global agent has, without the
   environment's proxy - passes it with both the upstream's and the direct request's options, and
   destroys it in `close`. The route the guard picked is the route the request takes, whatever Node's
   switch says; connections are reused as they were on the global agent. A CONNECT is unchanged.
2. **A forwarding that fails is that request's 502, never the guard's end.** One `fail` answers an error
   from the upstream or the origin (as before), a synchronous throw of `http.request` (a call Node refuses
   as it is made), and a throw of `writeHead` (an answer Node will not pass on, as a status below 100):
   the request is recorded as `error <code>`, and the browser is answered `502` with `<host>: <code>`, or
   its connection ended once headers had gone. The guard carries the page's other requests.
3. **A guard child that ends without a report is named.** `renderGuarded` reads an empty stdout as the
   child's end, not as a render: "the guard child - the process that runs the browser through the guard
   proxy - exited 1 without a report, so the page was not rendered: <the line of its stderr that says
   why>" (or "was killed by <signal>"). The line is Node's `TypeError [CODE]: ...` line, else its last line
   but the version banner, bounded, a URL's credential taken out. `scrape` passes it on as it is
   (`GUARD_EXIT`), not as "the browser could not start" or "exited null".
4. **A 206 Partial Content is graded partial, its range named.** `partialContentReason(status,
   contentRange)` in `http-transport.mjs`: '' unless the status is 206; '' when `Content-Range` holds every
   byte of a known total (`bytes 0-(N-1)/N`); else "the server answered 206 Partial Content (Content-Range:
   bytes 0-103659/310980) - the body is part of the page, not known to be the whole", or "with no
   Content-Range", or "with a Content-Range that does not parse" - a range is quoted only as RFC 9110
   writes one, so a server's own text never reaches the grade. The keyless child reports `contentRange`,
   `scrape` and its verbatim path add the reason; the browser route reads the document's Content-Range from
   the same net-log headers as its status and grades the page, or a text body, the same way.
5. **Doctor's `proxy` finding warns of a proxy the browser route refuses.** When the transport chosen in
   `FETCHPROOF_TRANSPORT` or the machine config is `browser`, doctor asks the guard's own reading,
   `upstreamRefusal(env)` - every upstream the child would read (`proxyFor`), read as `startGuard` reads
   them, NO_PROXY from the same environment - and warns in the refusal's own words: "the browser transport
   (FETCHPROOF_TRANSPORT) refuses every render behind this proxy: the configured proxy
   https://proxy.corp:8443 is not a plain-HTTP proxy, ... It was read from HTTPS_PROXY, ...", with the fix
   "name the proxy's http:// address in that variable if it has one, or collect with another transport".
   Node's own line above it stands. Under `NO_PROXY=*` the guard reads no proxy, and nothing is said.
6. **A Firecrawl CLI that ends without an exit status is named.** `exec` reads spawnSync's answer:
   stopped at its deadline, "the Firecrawl CLI gave no answer within 120s - the request was abandoned; a
   retry may succeed." in the fetch children's words; never started, "the Firecrawl CLI could not be run:
   <spawnSync's message>"; killed, "the Firecrawl CLI was stopped by <signal>.". A stopped call that spends
   credits - `scrape`, `search`, `map` - adds "Stopping the CLI does not recall a request it had sent:
   Firecrawl may still have run the scrape and charged its credits, so a retry may pay for it twice.", and
   a stopped call quotes the last line the CLI had printed. A CLI that exited with words of its own is read
   by them, as before: the credit and rate-limit readers still see them.

## Rejected alternatives

- **Take Node's switch out of the guard child's environment** (`renderGuarded` deleting
  `NODE_USE_ENV_PROXY` and `--use-env-proxy`). The switch arrives in more than one way - the variable,
  `NODE_OPTIONS`, which carries the operator's other options and would have to be rewritten, the command
  line - and a guard whose route depends on what reached its environment is one change away from the
  same crash. An agent of the guard's own decides its requests whatever the environment holds.
- **Refuse a render under the switch, naming it.** The switch is doctor's own remedy for the proxy
  finding and the flag the keyless route runs under; a refusal would fail every browser render on the
  configuration doctor recommends, while the guard already reads the same variables itself.
- **`agent: false` on each request** (the review's other smallest fix). A new connection for every plain
  request, where the guard has reused them on Node's keep-alive global agent: a change beyond the fix.
- **Let Node's agent route plain requests, and drop the guard's own choice for them.** The guard pins a
  direct request to the address it judged (ADR-0114, ADR-0118) and reads NO_PROXY more widely than Node
  (#314); Node's agent decides again, and only under the switch - the double reading ADR-0213 removed.
- **A try/catch around `http.request` only** (the review's smallest fix). Taken, and widened to
  `writeHead`: the status below 100 threw there, from a callback.
- **Name a dead guard child by the errors already met** (`ERR_INVALID_ARG_VALUE` read as "Node's proxy
  switch"). It names only the causes known today; the line Node printed is quoted instead, whatever the
  cause.
- **Keep "the browser exited null" now that the crash is fixed.** The words hid a dead guard child twice;
  the next one would read the same.
- **Refuse a 206 as a failed fetch** (the review's other remedy). ADR-0216's reason for not refusing a page
  sent compressed holds: a server that answers every request 206 would have its page refused on every
  run, a failure the collector does not remember as standing (ADR-0174) and so asks for again, and never
  kept on the route, while the bytes are the page's as sent, and `partial` is the grade for a body not
  known to be whole: warned about when a CLOSED unknown rests on it alone, failed under the strict policy.
  ADR-0082 refuses a body the kit cut itself, at its own limit, which every fetch would cut again; a 206 is
  a server's choice, which another fetch or route may not meet.
- **Grade every 206 partial, whatever its range.** A 206 whose range holds every byte of a known total is
  the page; `partial` there would be false.
- **Read a Content-Range on a 200 too.** RFC 9110 (14.4) gives it no meaning outside 206 and 416.
- **Ask again for the whole page** (a second request, `Cache-Control: no-cache`). A request more for every
  such page, to a cache that may answer the same; the grade says what came.
- **Quote whatever Content-Range came.** A server's own text in the grade, and so in the ledger; only a
  byte range as RFC 9110 writes one is quoted.
- **Fail doctor, not warn.** Every other case where the `proxy` finding says the kit's requests will not
  go as configured is a warning - a value Node cannot use, the switch set to 0, a Node too old - and a
  collector may still collect with `--transport` for a run. The warning is the line that was missing.
- **A finding of its own (`browser-proxy`).** A new check name, where the `proxy` finding already says
  what each route does with the variables (ADR-0213, decision 5).
- **Doctor reading the proxy variables itself.** A second reading of what the guard reads, free to
  disagree with it; `upstreamRefusal` runs the guard's own.
- **Warn whatever the transport.** The keyless and Firecrawl routes reach an https:// proxy - Node's fetch
  uses it, the CLI has its own handling - so on those machines the line would be noise. A per-run
  `--transport browser` is not seen: doctor reads the configured route, as its `transport` finding does.
- **Retry a stopped paid call, or remember it as a standing failure.** A retry may pay twice; a deadline
  says nothing about the page, and ADR-0174 keeps only answers that will not change. The run that asks
  again is the operator's, and the words now say what it may cost.
- **Say "may have been charged" for every call.** `--status` and `--version` spend nothing; the clause
  is for `scrape`, `search` and `map`.

## Consequences

- Under `NODE_USE_ENV_PROXY=1` or `--use-env-proxy`, the browser route renders as without them: a plain
  request reaches the proxy the guard picked, once, and one NO_PROXY sends direct goes direct, a CIDR
  entry included. The guard's sockets end with the guard.
- A plain-http resource that throws on the guard's forwarding path is that resource's 502 and the page
  renders; when it is the page, the net log names a 502, and `scrape` fails it as an HTTP 502.
- A guard child that dies is named, with its stderr's line, in the ledger's `error` for that page.
- A 206 is kept, graded `partial`, on the keyless and browser routes; a CLOSED unknown resting on such
  captures alone is warned about (failed under the strict policy). Firecrawl's handling of a 206 is the
  vendor's, and unchanged. Captures already collected keep their grade.
- On a machine whose configured transport is `browser`, behind an https:// or SOCKS proxy, doctor adds a
  warning; its verdict does not change.
- A stopped Firecrawl call's failure is recorded in those words; it is not a standing failure, so a later
  run asks again, as before. A CLI's own "Insufficient credits" or rate-limit text, when it is the last
  line quoted, still reaches `creditsExhausted` and `rateLimitWaitMs`.
- Not checked: Node versions other than 24.20.0 for decision 1 (the agent option it rests on is older than
  the switch); a real Chromium for the browser half of decision 4; the Firecrawl CLI itself, and whether
  Firecrawl charges a request whose client went away.

## Trigger to revisit

- Node gives `http.request` a proxy setting an explicit agent does not override: check that the guard's
  requests stay off it.
- A real Chromium is seen to render, or to refuse, a 206 document: confirm the browser half of decision 4
  against its net log.
- The guard speaks TLS to an `https:` proxy (ADR-0198's first trigger): decision 5 stops warning for
  `https:`.
- Firecrawl documents whether a request whose client went away is charged: say so instead of "may".
