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

## Amendment, 2026-11-14 - every child's words by one rule, a 206 held to its bytes, a stopped status is not "logged out", and the guard tries each address

The phase-2 review of the transports, round 2 (2026-11-14, read at `83db928`), found three of these
decisions narrower than the class they belong to, and two of them wrong as built - F9 and F10 are
regressions of `83db928` - each checked again at `6295664` before it was fixed. The class rules are
ADR-0274's; this section records what changed here.

1. **Decision 3's line is every child's rule** (F1). The guard child's rule - one line of its stderr,
   bounded, a URL's credential out - is `stderrReason` in `runtime.mjs` now, read after `withoutSecrets`,
   which also takes out every secret value of the child's environment, and the four fetch children's
   `runJob` answer a child that printed nothing by it (`childEnded`). A credential is taken out up to the
   last `@` before the host: decision 3's pattern stopped at the first, and a password holding an `@` kept
   its tail (ADR-0274, rule 2).
2. **Decision 4's whole range is shown by the bytes** (F7). A 206 whose range is `bytes 0-(N-1)/N` is the
   page only when the route read N bytes; the range alone had decided, and a server that contradicted
   itself - 3,957 bytes under `bytes 0-11872/11873` - was graded full. `partialContentReason` moved to
   `runtime.mjs`, where `firecrawl.mjs` grades a vendor's 206 with it (F17): the consequence "Firecrawl's
   handling of a 206 is the vendor's" no longer holds (ADR-0274, rule 1).
3. **Decision 6 stops only a CLI with no exit status** (F9, a regression of `83db928`). spawnSync reports
   ETIMEDOUT beside status 0 when the CLI printed its whole answer and exited and something it started
   still held its pipes past the deadline; `stoppedRun` read the error first, so a scrape that had
   succeeded, and been charged, was recorded as no answer and bought again by the next run. A run with an
   exit status is read by its status and its output, as decision 6 says of a CLI that exited.
4. **Decision 6's words on the `.cmd` shim route** (F13). An npm install on Windows is `firecrawl.cmd`, run
   as `cmd.exe /d /s /c firecrawl.cmd ...`, and spawnSync's deadline ends cmd.exe alone: the CLI's node
   process ran on, finished the paid call, and was charged. On that route the words say so: "On Windows the
   CLI runs under cmd.exe, and the deadline ended cmd.exe, not the CLI: it may still be running, and may
   still finish the scrape and be charged its credits, so a retry may pay for it twice." The direct route's
   words stand. The behaviour is unchanged.
5. **A Firecrawl status check that was stopped is not "not authenticated"** (F4). `firecrawl --status` waits
   on two API calls with no timeout of their own (the published CLI 1.25.3, read by the review), so an API
   that accepts and stalls stops it at the deadline; `status()` said `authenticated: false` and
   `probeFirecrawl` kept nothing else, so doctor told a logged-in collector "not authenticated" with
   `firecrawl login`, and a run with no transport chosen labelled the CLI `firecrawl-cli-anonymous` -
   every page it then scraped on its stored key, and paid for, stamped so in the ledger, which a strict
   policy refuses. `exec` marks a run that gave no exit status `stopped`, `status()` and the probe carry it
   with its words, doctor's `firecrawl-auth` finding names it ("the CLI did not say whether it is logged
   in: <words>", fix `firecrawl --status`), and automatic selection refuses before anything is spent,
   `FIRECRAWL_STATUS_UNKNOWN`: "the Firecrawl CLI did not say whether it is logged in: ... Run
   `firecrawl --status` to see why, or choose a route with --transport or FETCHPROOF_TRANSPORT." A route the
   operator names is not asked. On a builder, which does not collect, the transport line is information.
   The refusal is new: the freeze is lifted for it by the owner's instruction of 2026-11-06
   (`fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and decisions of 2026-11-08
   (`fetchproof-audit-rest-owner-decisions.md`, D4).
6. **The guard tries each address a name resolved to** (F6). `judge` pinned a direct connection to the
   first address it judged; `localhost` answers ::1 before 127.0.0.1, and a page served on 127.0.0.1 alone
   was a 502 through the guard, plain request and tunnel, while the keyless route, on Node's connect,
   which tries each address, collected it. `judge` now returns every address it judged, and the plain
   request and the CONNECT connect through a lookup that answers that list and nothing else
   (`pinnedTo`), with `autoSelectFamily`, so Node's connect tries them in turn as it tries a resolver's
   answer (Node 24.20.0's `net.js`) and never resolves the name again.
7. **WebRTC is kept to the proxy** (F5). `--proxy-server` covers HTTP(S) and WebSocket; with no WebRTC policy
   Chromium gathers ICE candidates over UDP to any address a page names, around the guard. `browserArgs`
   adds `--force-webrtc-ip-handling-policy=disable_non_proxied_udp`: UDP only through a proxy that carries
   it, which the guard does not, and TCP candidates through the proxy, as a CONNECT the guard judges
   (Chromium's WebRtcIPHandling policy and port allocator, as the review's verifier read them on
   2026-11-14). Not run on a real Chromium.

Decision 5's remedy is ADR-0213's amendment of the same day (F10).

Rejected:

- **For a stopped status: label the CLI anonymous and warn.** The label is what the ledger records for
  every page, and the pages were paid for on the CLI's key; a warning above them does not change it.
- **Label it authenticated.** Nothing said it was; a logged-out CLI would be recorded as the metered route.
- **Ask `--status` again.** Another 120 s against the same stalled API, before every run.
- **For F9: keep the stop's words, and parse the output too.** A page the CLI returned and exited 0 on is its
  answer; words saying it gave none would contradict the capture beside them.
- **For F13: run the shim's target with `process.execPath`, so the deadline reaches the CLI** (the review's
  behaviour fix). The kit would read npm's shim to find the CLI's entry; a shim another tool or another
  npm writes may not read the same, and an entry guessed wrong is a CLI that does not run.
- **End the CLI's process tree at the deadline** (`taskkill /T`). spawnSync gives no process id until it
  returns, when cmd.exe is already gone; an `exec` that is not synchronous is a change to every caller.
- **For F6: connect to the first IPv4 address.** It reorders the resolver's answer, and an origin on ::1
  alone would fail instead.
- **Resolve the name again at connect.** The address connected to would no longer be the one judged
  (ADR-0114, ADR-0118): a rebinding resolver could point it inward after the judgement.
- **For F5: turn WebRTC off.** Not looked for: the policy flag is the one Chromium's source names for keeping
  WebRTC to a proxy (the verifier's reading), and a page that uses WebRTC still renders under it.

## Amendment, 2026-11-15 - the WebRTC switch Chrome and Edge read, and a CLI that printed its whole answer

The phase-2 review of the transports, round 3 (2026-11-15, read at `ca9b960`), found point 7 of the amendment of
2026-11-14 wrong as built (F7, a regression of `ca9b960`) and decision 6 narrower than its own reason (F10), each
checked again at `ca9b960` before it was fixed.

1. **Point 7's switch is not the one Chrome and Edge read** (F7). `--force-webrtc-ip-handling-policy` is read by
   content_shell (content/shell/browser/shell.cc) and by chrome-headless-shell
   (headless/lib/browser/headless_web_contents_impl.cc); Chrome 154.0.8037.98 and Edge 154.0.4258.62 do not
   hold its name - a scan of chrome.dll and msedge.dll and of every program file beside them, in ASCII and
   UTF-16, by the review and its verifier - and so ignored it, and a page's STUN still went to any address it
   named, around the guard. Chrome's own switch is `--webrtc-ip-handling-policy` (`kWebRtcIPHandlingPolicy`,
   chrome/common/chrome_switches.h), which ChromeCommandLinePrefStore turns into the `webrtc.ip_handling_policy`
   preference the renderer is given (chrome/browser/renderer_preferences_util.cc); its name is in both binaries. `browserArgs`
   passes both switches with `disable_non_proxied_udp`: each build reads the one it knows and ignores the other.
   Point 7's words, the index row and the map row said the escape was closed; they are corrected. Not run on a
   real browser: a WebRTC render announces itself on the LAN, and the review's live test - a loopback page
   opening an RTCPeerConnection to a STUN listener on a loopback UDP port, which must receive nothing - is the
   check still to run.
2. **Decision 6 keeps a CLI that printed its whole answer** (F10). A CLI that printed a complete scrape payload
   and its receipt and then kept a handle open past the deadline - a wrapper, a later CLI, a child it left
   running - was stopped, and `exec` kept nothing a run with no exit status had printed: `scrape` failed "gave no
   answer within 120s", the ledger recorded a failure, and the next run bought the page again (the published
   1.25.3 returns after printing; the review ran a stand-in behind a real `.cmd` shim). A stopped `scrape`,
   `search` or `map` whose stdout is one JSON object or array, whole, is the CLI's answer, read as one; a stdout
   that is not - cut short, a banner, nothing - keeps the stop's words, and a stopped `--status` is the stop, as
   the amendment of 2026-11-14 says (point 5).

Rejected:

- **For F7: pass Chrome's switch alone.** A `FETCHPROOF_BROWSER` naming a chrome-headless-shell build reads only
  the other (the review's verifier); the switch a build does not know costs nothing.
- **For F7: the `WebRtcIPHandling` enterprise policy instead of a switch.** A policy is the machine's own
  configuration, read from outside the render's throwaway profile, and would reach the operator's own browser.
- **For F10: take the first JSON value in stdout, as `parsePayload` does for a CLI that exited.** A run stopped
  while it printed leaves a value that does not close, and an inner object that does - a `metadata` block - would
  be read as the payload; a stopped run is judged by its output alone, so the whole of it must be the answer.
- **For F10: keep a stopped `--status` that printed something.** Its output is lines, not JSON, and a stopped
  status did not say whether the CLI is logged in.

Consequences:

- A Chrome or Edge render keeps WebRTC to the proxy as point 7 meant: UDP only through a proxy that carries it,
  which the guard does not, and TCP through the guard, judged.
- A stopped paid call that printed its whole answer is a capture or a set of results, as any answered call is,
  and not a failure the next run pays for again.
- Not covered: a Chromium build that reads neither switch; a stopped CLI that printed something after its JSON on
  stdout, which keeps the stop's words.

Trigger to revisit:

- Chrome or Edge renames or drops `--webrtc-ip-handling-policy`: a strings scan of the new build is the check.
- The review's live STUN test is run on a real browser: its result is recorded here.

## Amendment, 2026-12-25 - a status check that failed does not say the CLI is logged out

Fable's review, 2026-12-24, F-129. Point 5 of the amendment of 2026-11-14 covered a `firecrawl --status` that was stopped. One
that ran and failed was still read as "not authenticated": the run went on as anonymous, on the stored key of a CLI that was
logged in, and stamped its pages so.

A check that failed is now an unknown state too, unless its own words say "not authenticated". It gives the exit and the line
that says why. An unknown state spends nothing: a run that would choose the CLI by itself refuses, as before, and so does one
told to search through it (`--search-transport firecrawl-cli`), which had searched as anonymous.

A CLI that exits 0 and says neither phrase is anonymous as before. The CLI prints that for a self-hosted API without a key
(its source, 1.25.3, read 2026-12-25), and its logged-out answer exits 0 with "Not authenticated".

Rejected: **asking a second command.** `--status` is the one that answers without a charge. The freeze (ADR-0117) is lifted for
the search side's refusal by the owner's decision of 2026-12-24 (`fetchproof-audit-rest-owner-decisions.md`).

## Amendment, 2026-12-27 - a GET that a closed connection left unanswered goes out once more

The phase-2 review of the pages, the skills and the tests (2026-12-27) saw one such 502 and did not look into it. An origin closes a
connection it kept alive once it has been idle for long enough, and a request the guard sends on it at that moment is answered by
nobody. The guard gave the browser a 502, and the page was rendered without that script or image: 30 of 800 requests that were spaced
by the idle time of a `node:http` origin. Connected itself, Chromium asks again where a used connection gave no answer
(`ShouldResendRequest` in its `net/http/http_network_transaction.cc`, read 2026-12-27).

A GET or a HEAD without a body goes out once more, where the connection had been used before and gave no answer. It goes on a
connection of its own, to the address that was judged. No other request does, as the origin may have acted on it before it closed, and a
second failure is the 502 as before. A bug fix under ADR-0117.
