# ADR-0213 — The browser route picks each request's proxy as Node's fetch does

- **Date:** 2026-11-08
- **Status:** accepted
- **Area:** `fetchproof/lib/runtime.mjs` (the new `proxyFor` and `PROXY_ORDER`; `proxyVariable`
  and `unusableProxy` name a variable as the environment spells it), `fetchproof/lib/browser-guard.mjs`
  (`startGuard`'s `proxies`, `readUpstreams`, the order in `readUpstream`'s refusal, the child),
  `fetchproof/lib/doctor.mjs` (the `proxy` finding)
- **Prompted by:** the independent audit of `532c696` (Codex, 2026-11-04), open question U02 (section
  6.3) and remaining unknown 7; the review of #441 (2026-11-06), its F02 check ("The two routes read
  the variables differently")
- **Extends:** ADR-0118 (a configured proxy is the guard's upstream), ADR-0198 (the upstream must be
  plain HTTP, and is refused before anything is launched) and ADR-0047 (every request the kit makes
  uses a configured proxy). Supersedes in part ADR-0198's reading of the variables: the first set of
  `HTTPS_PROXY`, `https_proxy`, `HTTP_PROXY`, `http_proxy`, for every request.
- **Freeze (ADR-0117):** a bug fix: the two routes read one configuration two ways, and doctor
  described a third. No new command, flag, configuration key, check name or format; the refusal is
  ADR-0198's, applied to each upstream the guard now reads. Read as new behaviour, the refusal of an
  http upstream beside a plain-HTTP https one is lifted for this one item by the owner's instruction
  of 2026-11-06 to apply the audits' fixes and improvements (the brief
  `fetchproof-audit-rest-brief-2026-11-06.md`, "The owner's words") and the owner's decisions of
  2026-11-08 (`fetchproof-audit-rest-owner-decisions.md`, D4: keep the freeze, record the lift per
  item). Unrelated work stays frozen.

## Context

ADR-0118 made a configured proxy the guard's upstream, and the guard child read it as the first set
of `HTTPS_PROXY`, `https_proxy`, `HTTP_PROXY`, `http_proxy`, for every request it carried. The
keyless route is Node's fetch, which the kit starts with `NODE_USE_ENV_PROXY=1` (`fetchEnv`,
ADR-0047); under that flag Node builds undici's `EnvHttpProxyAgent` from the environment, and that
agent reads another rule:

- the lower-case name first - `https_proxy ?? HTTPS_PROXY`, `http_proxy ?? HTTP_PROXY` - so a
  lower-case name that is set hides its upper-case twin, even when it is empty. Node's HTTP reference
  says the same for its own agent ("If both are set, `https_proxy` takes precedence"; E-03 of
  `docs/decisions/2026-09-27-node-support`);
- per request: an https request takes the https pair, and the http pair when the https pair is
  empty; any other request takes the http pair alone.

Read on 2026-11-08 in the undici 7.29.0 that Node 24.20.0 bundles (its source, embedded in the
`node` binary), and measured on that Node with two loopback stand-in proxies and a closed loopback
port for each target: `HTTPS_PROXY` alone carried the https request and the http one went direct;
`HTTP_PROXY` alone carried both; with both set, each carried its own.

So the routes disagreed. Reproduced on 8cb1f37 with the guard's reading and doctor's `proxy` finding:

- `HTTPS_PROXY=" "` beside `https_proxy=http://proxy:8080`: the guard read the space, found no host
  in it, and went direct, around the proxy; the keyless route used the proxy; doctor said `pass`,
  "HTTPS_PROXY is set, and node ... sends the kit's requests through it";
- `HTTPS_PROXY=http://a:1` beside `https_proxy=http://b:2`: the guard used a, the keyless route b;
- `HTTPS_PROXY` alone: the guard sent http:// requests to it, which Node sends direct;
- `HTTPS_PROXY=a` with `HTTP_PROXY=c`: the guard sent http:// requests to a, Node to c.

Windows keeps one variable whatever the case of its name, so the precedence cases arise on Linux and
macOS only; the per-scheme ones arise everywhere. On Windows `process.env` also finds a variable by
any spelling, so a lookup of `https_proxy` there reads `HTTPS_PROXY`, and doctor's warning for a
value Node cannot use named `https_proxy` where the operator had written `HTTPS_PROXY`.

Node itself has a second reading. `http.setGlobalProxyFromEnv`, which `honourEnvProxy` calls for
collect-remote, disclosure and the MCP server on Node 24.14+ and 25.4+, takes
`env.https_proxy || env.HTTPS_PROXY`: an empty lower-case value is skipped there. The two differ only
for a lower-case name set to nothing beside a set upper-case one.

## Decision

1. **One reading of the proxy a request goes through: `proxyFor(protocol, env)` in `runtime.mjs`,
   undici's.** The lower-case name first, and one that is set hides its upper-case twin even when it
   is empty; an `https:` request takes the https pair, then the http pair; any other takes the http
   pair alone. It returns `{ name, value }` - the name as the environment spells it - or null for
   direct. `PROXY_ORDER` states the order for each kind of request.
2. **The guard has an upstream for each kind of request.** The child reads `proxyFor('https:')` and
   `proxyFor('http:')` from its environment and hands them to `startGuard` as `proxies`. A plain
   request goes to the upstream for its URL's scheme; a CONNECT goes to the one for https: Chromium
   opens a CONNECT for an https:// page and for a WebSocket, and a CONNECT does not say which, so it
   is read as the common case. With no http upstream - `HTTPS_PROXY` alone - a plain request goes
   direct, judged and pinned as with no upstream (ADR-0110, ADR-0114), as the keyless route's does.
   Each upstream carries its own credential. NO_PROXY is read and applied as before (#314).
3. **Every upstream is read, and refused, before the guard listens** (ADR-0198, decision 2): an http
   upstream the guard cannot speak to (`https:`, SOCKS) refuses the render even beside a plain-HTTP
   https one, and its requests are never sent direct instead (decision 3). A variable read for both
   kinds is read once. Under `NO_PROXY=*` neither is read (decision 4).
4. **The refusal states the order for its kind:** "It was read from HTTPS_PROXY, the first of
   https_proxy, HTTPS_PROXY, http_proxy, HTTP_PROXY that is set: the order Node's fetch reads them in
   for an https request", and for http "the first of http_proxy, HTTP_PROXY". It replaces ADR-0198's
   amended sentence, which gave one order for every request. `startGuard`'s `upstream` stays as one
   value for every request, with no variable named; `upstreamFrom` is gone.
5. **Doctor's `proxy` finding names what Node reads for each kind of request:** one variable for
   both; the https one alone, saying that http:// requests go direct; or one for each. Its other
   branches are unchanged, and the browser route now reads what the finding names.
6. **A variable is named as the environment spells it** - by `proxyFor`, `proxyVariable` and
   `unusableProxy` - so on Windows a message names `HTTPS_PROXY` when that is what the operator
   wrote.

## Not changed, and why

- **`unusableProxy` still passes over an empty lower-case value**, as `http.setGlobalProxyFromEnv`
  does before building the upper-case one, where undici under the flag takes the empty one and builds
  nothing: it judges every value either of Node's readings builds, so a value that would crash a
  fetch is still never turned on (ADR-0047).
- **`fetchEnv` and `envProxyPlan` still ask `proxyVariable` whether any proxy is set:** the flag
  costs nothing where no request ends up proxied.
- **How a value is read is not this decision's.** A value with no readable host is still no proxy for
  its kind (ADR-0198, consequences), and a bare host:port is still `http://` to the guard where Node
  cannot use it (ADR-0198, decision 1; ADR-0047): which variable is read is now the same on both
  routes, and what it holds is read as before.
- **`ALL_PROXY`**, which curl reads and Node does not, is read by neither route.
- **The keyless child's guarded lookup** still exempts the hosts of all four variables
  (`proxyHosts` in `http-transport.mjs`, ADR-0114), a superset of the proxies Node uses.

## Rejected alternatives

- **Keep the first set of the four for every request, and document the difference** (the second
  remedy the review of #441 offered). The routes would still disagree on one configuration, and the
  case the audit names - a value Node never reads hiding the one it does - sends the browser route
  around the operator's proxy, which ADR-0198 decision 3 refuses. A document does not route a request.
- **Let `HTTPS_PROXY` carry http:// requests when no http proxy is set** (the old behaviour for that
  configuration, and more requests through a proxy). Node does not, nor does curl: a page would be
  collected on one route and fail on the other, the class of defect #314 closed for NO_PROXY, and
  doctor would have two rules to describe. An operator who wants http:// requests proxied sets
  `HTTP_PROXY`, and doctor now says so.
- **Skip an empty lower-case value, as `http.setGlobalProxyFromEnv` and curl do.** The keyless route
  runs under the startup flag, undici's reading, and the guard is aligned with that route; the guard
  already read NO_PROXY so (`noProxyOf`). Node's two readings differ only for a lower-case name set to
  nothing beside a set upper-case one, on Linux and macOS.
- **Choose a CONNECT's upstream by its port** (80 as http). A port does not name a scheme - https on
  8443, a WebSocket on 443 - and Chromium opens a CONNECT for https above all.
- **Refuse at the first request routed to an upstream the guard cannot speak to.** ADR-0198's
  amendment rejected it for NO_PROXY host lists, and the reason holds here: a page loads from hosts
  and schemes it does not name, so whether a capture was whole would rest on which it happened to use.
- **Give the guard one upstream, chosen by the scheme of the URL asked for.** A page loads resources
  of both schemes, so the other kind would still go to the wrong proxy.

## Consequences

- A configuration that names `HTTPS_PROXY` alone now sends a render's http:// requests direct, as the
  keyless route does. On a network that allows traffic only through the proxy they now fail, where
  they used to go through it; doctor says that http:// requests go direct.
- A render behind a plain-HTTP https proxy, with an http variable the guard cannot speak to, is now
  refused at its start, naming that variable and its order; it used to render, every request sent
  through the first variable set.
- On Linux and macOS, a lower-case `https_proxy` beside `HTTPS_PROXY` is the one used, by both routes.
- On Linux and macOS, with a lower-case name set to nothing beside a set upper-case one, the browser
  and keyless routes go without that pair, while collect-remote, disclosure and the MCP server on
  Node 24.14+ and 25.4+ use the upper-case one. Doctor reports the first reading.
- `test/proxy.test.mjs` measures, on the Node running the suite, that a child started with `fetchEnv`
  sends each request where `proxyFor` says: a Node that changes its rule fails a named test rather
  than sending a render to another proxy than the keyless fetch.

## Trigger to revisit

- A Node or undici release changes `EnvHttpProxyAgent`'s rule, or Node's two readings converge (the
  LIVE test above names the first).
- An operator needs http:// requests sent through the https proxy with no http proxy set, or a
  WebSocket through the http proxy.
- The guard speaks TLS to an `https:` proxy (ADR-0198's first trigger): an `https:` upstream for one
  kind of request then stops refusing the render.

## Amendment, 2026-11-09 - the route the guard picks is the route it takes, and doctor names the one it refuses

The fresh-eyes review of the transport fixes (2026-11-09) found two gaps in this decision as built, its
F1 and F3; ADR-0246 records the fixes and what they set aside.

1. **Node's own proxy switch chose a request's route a second time** (F1). Under `NODE_USE_ENV_PROXY=1`
   or `--use-env-proxy`, Node builds its global http agent from `HTTP_PROXY` and `NO_PROXY`, and the guard
   forwarded each plain request on that agent. A request decision 2 sends to the http upstream threw
   inside the guard and took the child down with the page; one NO_PROXY sends direct went to the proxy,
   or threw. The guard now forwards on an agent of its own, without the environment's proxy, so the
   upstream decision 2 picks is the one the request reaches (ADR-0246, decisions 1 to 3).
2. **Decision 5 named what the browser route reads, and not that the route refuses it** (F3). With the
   browser transport chosen and an https:// or SOCKS proxy, the `proxy` finding passed while the guard
   refused every render (decision 3). The finding now also warns, in the refusal's own words, asked of
   the guard's own reading (`upstreamRefusal`); ADR-0198's consequence that doctor does not report this
   no longer holds (ADR-0246, decision 5).

No decision here is reversed: the reading of the variables, the per-kind upstreams and the refusals stand.

## Amendment, 2026-11-14 - a value Node refuses is read as one, the remedy names its cause and its variable, and the fallback asks the guard

The phase-2 review of the transports, round 2 (2026-11-14, read at `83db928`), F1, F2, F10 (a regression of
`83db928`) and F14, each checked again at `6295664` before it was fixed.

1. **The kit's reading of a proxy value refuses what Node's readers refuse** (F1, F2). Decision 1 reads the
   variables as Node's fetch does, and `usableProxyUrl` - ADR-0047's decision 5, which leaves a value Node
   cannot use off - parsed a value with WHATWG's URL. That parser drops a carriage return and a line feed,
   and never decodes the credential, while under the startup flag both of Node's readers, undici's
   `EnvHttpProxyAgent` and the global agent `node:http` builds when it loads, refuse a value holding CR or
   LF anywhere and decode the user name and password, throwing "URI malformed" on a `%` that begins no
   escape. Such a value passed doctor and turned the switch on, and every keyless fetch died - the first
   quoting the value, password and all, into the ledger (ADR-0274). `proxyProblem` reads a value as those
   readers do - 'line-end', 'percent', or 'shape' for one that is not an origin - and a value with any of
   them is left off, named, the cause said: "HTTP_PROXY is not a proxy URL Node can use (it holds a carriage
   return or a line feed, which Node refuses in a proxy URL), so requests go direct. Remove the carriage
   return or line feed from HTTP_PROXY - a file with Windows line endings, or a pasted line, leaves one."
   Doctor's `proxy` finding warns in the same words (`proxyRemedy`), and the http:// spelling is the remedy
   only for a value that is not an origin.
2. **Doctor's warning for the browser route gives the refusal's own remedy, in its variable** (F10). ADR-0246's
   decision 5 attached "name the proxy's http:// address in that variable if it has one" to every refusal
   the guard reads; the guard also refuses a `%` in the credential that begins no escape - a URIError, which
   Node's readers throw too - and that value was already an http:// address. The remedy is now the cause's:
   for that one, "write each % in the user name or password of HTTPS_PROXY as %25"; for a scheme the guard
   cannot speak to, "name the proxy's http:// address in HTTPS_PROXY if it has one" - the variable named, as
   the guard read it (https first, then http, as decision 2 reads them), not "that variable".
3. **`--fallback` asks the guard before it names the browser** (F14). The fallback for a run whose credits
   ran out was the browser whenever one was found - on Windows, Edge's stock path always is - and behind an
   https:// or SOCKS proxy the guard refuses every render at its start (decision 3), so a run asked to finish
   on a free route failed every page left. The browser is the fallback only when `upstreamRefusal(env)` is
   '', the guard's own reading; otherwise `http-keyless`, which Node's fetch sends through an https:// proxy.
   The review's verifier showed the keyless route collecting through a TLS proxy; Node cannot use a SOCKS
   URL, so behind one the keyless fallback goes direct, as the `proxy` finding already says.

Rejected:

- **Strip a trailing line end from the value.** Node refuses a CR or LF anywhere in it, and one in the host
  was quoted the same way; a value the kit rewrote would no longer be the one the operator set, nor the one
  Node reads.
- **Decode the credential for the operator** (read `50%off` as `50%25off`). The value is the operator's, and
  Node reads it as written; the remedy says what to write.
- **Name the variable as "that variable"** with the table above the fixes. A fix is read on its own, in
  doctor's fixes list and in the commands' line.
- **Fall back to nothing behind a proxy the guard refuses.** The keyless route collects through an https://
  proxy, and the run was asked to finish.
- **Choose the fallback at the moment the credits run out.** The fallback is announced before the run, and
  the operator reads it there; the proxy the guard reads does not change during a run.

## Amendment, 2026-11-15 - a line end is refused where Node refuses it, and the %25 remedy whatever the value's shape

The phase-2 review of the transports, round 3 (2026-11-15, read at `ca9b960`), F8 (a regression of `ca9b960`) and
F11, each checked again at `ca9b960` before it was fixed.

1. **A line end is refused where Node refuses it** (F8). The amendment of 2026-11-14, and ADR-0274's account of
   F1, left off a value holding a carriage return or a line feed in any of the four variables, on the reading of
   `node:http`, which refuses one and quotes the value whole. That reader serves the http pair alone:
   `parseProxyUrl` reads `https_proxy` or `HTTPS_PROXY` for an https agent and `http_proxy` or `HTTP_PROXY` for an
   http one, and throws on a line end (Node 24.20.0's lib/internal/http.js), and `node:http`'s global agent is an
   http one. In a child the kit starts to fetch, the https pair is read by undici's EnvHttpProxyAgent alone, which
   parses it with WHATWG's URL parser and so drops the line end; `node:https`, whose agent would refuse it, no such
   child loads. So an `HTTPS_PROXY` ending in a carriage return - a CRLF env file, `Get-Content -Raw` - was a proxy
   Node's fetch used at `62dda1b` and one the kit left off at `ca9b960`: the keyless route went around a proxy that
   worked, and on a network that lets traffic out only through it every fetch failed; beside a clean `HTTP_PROXY`,
   http:// requests lost the proxy too, `fetchEnv` being one switch for both. `fetchEnv` asks `unusableForFetch`
   now, which reads the https pair past a line end and the http pair as `node:http` reads it. `unusableProxy`
   stays the reading for a command that fetches in its own process (`envProxyPlan`, `honourEnvProxy`), where
   `http.setGlobalProxyFromEnv` refuses a line end in either pair. Doctor reads both: a value the fetching
   children cannot use sends "keyless pages, search requests and remote collection" direct; a line end only the
   second reading refuses is "HTTPS_PROXY holds a carriage return or a line feed - keyless pages and search
   requests are not affected, Node's fetch reading the value without it, but Node refuses it where a command sets
   up its own proxy, so remote collection goes direct". It had said "the kit's requests go direct" of both, which
   the browser route's guard, reading the value as WHATWG does, did not do.
2. **The guard's %25 remedy whatever the value's shape** (F11). With the browser route chosen and
   `HTTPS_PROXY=fpuser:50%off@proxy.corp:3128`, the guard refuses "URI malformed" - it reads a value with no scheme
   as `http://` - and the remedy came from `proxyRemedy`, which reads the value as Node does, as no origin: "write
   HTTPS_PROXY as http://host:port". Written so with the credential kept, the value was refused again, and only
   then was %25 named; written as the template, the credential was gone. For a URIError the remedy is the
   cause's, always - "write each % in the user name or password of HTTPS_PROXY as %25" - and for a value Node
   reads as no origin it adds ", and write HTTPS_PROXY as http://user:password@host:port", the credential's place
   kept. `proxyRemedy` returns the `problem` it found, which doctor reads.

Rejected:

- **For F8: keep the strict reading and say the kit leaves the value off** (the review's other fix). The value
  is one Node's fetch uses; leaving it off is the false red, whatever the words say.
- **For F8: read the http pair past a line end too.** `node:http`, which the keyless child loads (`runtime.mjs`
  imports it), builds its agent under the switch and throws on the value, quoting the password - round 2's F1.
- **For F8: read the value past a line end where `envProxyPlan` restarts the command under the switch** (Node
  22.21 to 24.13, where undici alone reads the https pair). A command's reading would then turn on the Node
  version, where `http.setGlobalProxyFromEnv`, from 24.14 and 25.4, refuses the value; the review judged the
  strict reading right there.

Consequences:

- An `HTTPS_PROXY` holding a line end carries keyless pages, SearXNG and SerpAPI searches and Wayback lookups,
  as at `62dda1b`; remote collection goes direct with its line, as before; doctor warns, naming both.
- Not covered: a raw `%` in a user name with no password - undici decodes the credential only beside a password,
  so Node's fetch would use the value, sending no credential (the review's verifier); `proxyProblem` still refuses
  it, and the request goes direct.
- Not checked: Node's readers other than 24.20.0's (the review's reading of its source and its runs), Linux and
  macOS.

Trigger to revisit:

- A child the kit starts to fetch loads `node:https`: its agent reads the https pair as written and refuses a line
  end, and `unusableForFetch` must read it so.
- Node's http agent reads the https pair, or undici refuses a line end.

## Amendment, 2026-11-26 - a SOCKS proxy is the kit's to leave off, a line end in the https pair is the command's, and every cause is named

The phase-2 review of the transports, round 4 (2026-11-26, read at `9249599`), the transports area's last round: F5
(pre-existing), F6 (a regression of `9249599`, words only) and F9 (pre-existing, words only), each checked again at
`9249599` before it was fixed.

1. **A SOCKS proxy is left off by the kit's choice, and said to be** (F5). Point 3 of the amendment of 2026-11-14
   says "Node cannot use a SOCKS URL", and ADR-0047's decision 5 that Node takes an http: or https: URL. From Node
   24.14.1 on the 24 line, and on 26, Node's fetch can: the undici those builds bundle sends a request for a `socks5:`
   or `socks:` proxy through its Socks5ProxyAgent, and prints "SOCKS5 proxy support is experimental and subject to
   change" (deps/undici/src/lib/dispatcher/proxy-agent.js and socks5-proxy-agent.js at v24.14.1, v24.15.0, v24.20.0
   and v26.0.0; no such branch at v24.14.0, v24.13.1 or v22.22.1; read 2026-11-26), and the review's verifier saw a
   keyless scrape on 24.20.0 go through a loopback SOCKS5 stand-in with the switch on. Node's own documentation names
   http:// and https:// proxy URLs only (doc/api/http.md, "Proxy URL Format", v24.20.0 and v26.0.0). So the words
   were untrue there: doctor said "a value Node cannot use as a proxy (it takes an http:// or https:// URL)" and told
   the operator to write an http:// address the network may not have. The kit keeps the value off and says so:
   `proxyProblem` reads a SOCKS scheme (`socks:`, `socks4:`, `socks4a:`, `socks5:`, `socks5h:`, the set the guard
   reads, ADR-0198) as 'socks', and doctor and a command's line say "HTTPS_PROXY names a SOCKS proxy, which the kit
   leaves off (Node's fetch reads a socks5:// one from 24.14.1 on the 24 line and on 26, and calls that support
   experimental)", the remedy "name an http:// or https:// proxy in HTTPS_PROXY if the network has one - the kit sends
   its requests through no other kind". What the kit does is unchanged: requests go direct, as they did.
2. **A line end in the https pair is said to be the command's to leave off** (F6, a regression of `9249599`). Point 1
   of the amendment of 2026-11-15 gave doctor "Node refuses it where a command sets up its own proxy, so remote
   collection goes direct", and a command's line said "which Node refuses in a proxy URL". Both are untrue in two
   setups. On 22 and on 24.0 to 24.13 there is no `http.setGlobalProxyFromEnv` (absent from lib/http.js at v22.22.1
   and v24.13.1), so a command's own setup is the kit's restart under the switch, whose fetch would read past the line
   end: the refusal is the kit's (`envProxyPlan` asks `unusableProxy` before it picks the restart). And under the
   operator's own switch no command sets up a proxy, and remote collection uses this one. Node refuses the value only
   from 24.14 on the 24 line, and on 26: `setGlobalProxyFromEnv` reads the https pair through `parseProxyUrl`, which
   throws on a carriage return or a line feed (lib/http.js and lib/internal/http.js at v24.14.0, v24.20.0 and
   v26.0.0, read 2026-11-26). Doctor says now "HTTPS_PROXY holds a carriage return or a line feed - keyless pages and
   search requests are not affected, Node's fetch reading the value without it, but a command that sets up its own
   proxy leaves it off (Node refuses it there from 24.14 on the 24 line, and on 26), so remote collection goes
   direct", and under the operator's own switch it passes the proxy as it passes any; a command's line says
   "HTTPS_PROXY holds a carriage return or a line feed, which a command leaves off when it sets up its own proxy (Node
   refuses it there from 24.14 on the 24 line, and on 26), so requests go direct". In the http pair, which
   `node:http`'s agent reads as written under the switch, "which Node refuses in a proxy URL" stays.
3. **Every cause is named, so one run gives every step** (F9). `proxyRemedy` named the first cause it found, and a
   line end is found first: for `proxy.corp:3128` and a carriage return, doctor named the line end and its removal,
   and with it removed the proxy was still left off, the http:// spelling named only by the next run - and since
   `9249599` the fetching children read the https pair past the line end, so the cause named was not the one the
   keyless route is refused for. `proxyRemedy` names every cause now, the one that stays once the line end is gone
   first: "write HTTPS_PROXY as http://proxy.corp:3128, and remove the carriage return or line feed from HTTPS_PROXY -
   ...", and the same beside a raw `%` (`%25`) or a path. In the https pair the why is the cause past the line end, as
   the fetching children read the value (`pastLineEnds`), in doctor's warning and a command's line alike; the fix
   still removes the line end, which a command's own setup refuses.

Rejected:

- **For F5: accept `socks5:` and `socks:` where the bundled undici has the branch** (the review's first smallest fix,
  the browser guard still refusing it). The rejected alternative of 2026-11-15 for F8 - a value Node's fetch uses,
  left off, is the false red whatever the words say - was about a value the kit had sent through, on every supported
  Node, until `ca9b960` stopped it. The kit has left a SOCKS value off since ADR-0047's decision 5 (2026-09-27), and
  Node's fetch reads one on part of the supported Nodes alone, by a feature undici calls experimental and Node's
  documentation does not list: turning it on is a capability, which the freeze keeps out (ADR-0117). The owner's lift
  of 2026-11-06 is for the fixes the reviews found, and the review gave the words as this finding's other fix. If an
  operator needs a SOCKS proxy, it is a decision of its own.
- **For F5: keep "Node cannot use" for socks4:// and socks5h://**, true of them on every Node. The operator reads one
  line for any SOCKS value, and the kit leaves them all off alike.
- **For F6: say only that remote collection goes direct.** On 24.14 and later, an operator who turns the switch on
  themselves meets Node's own refusal; naming where Node refuses says why the line end has to go.
- **For F6: read the value past the line end where the command restarts** (the rejected alternative of 2026-11-15).
  Still a command's reading that turns on the Node version.
- **For F9: name the cause past the line end alone.** The line end must go too: a command's own setup refuses it.

Consequences: no request goes through another proxy, or direct, where it did not; doctor's `proxy` finding and a
command's line name a SOCKS proxy as one the kit leaves off, a line end in the https pair as one a command's own setup
leaves off, and every cause of a value at once; under the operator's own switch doctor passes a line end in the https
pair, remote collection then using the proxy. Not covered: on a network that lets traffic out only through a SOCKS
proxy, keyless pages, searches and remote collection fail, as before, and doctor says why. Not checked: a SOCKS
stand-in (the review's verifier ran one on 24.20.0), Node 22, 24.13 or 26 at run time - their halves rest on the
sources read.

Trigger to revisit:

- Node documents SOCKS proxy URLs, or undici's SOCKS5 support stops being experimental, on every supported line:
  whether the kit sends through one is then a decision to take.
- The kit's floor reaches 24.14 (ADR-0047's trigger): every supported Node then refuses a line end in either pair, and
  the words can say so.
