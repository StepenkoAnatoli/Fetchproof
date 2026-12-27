// lib/browser-guard.mjs - the proxy Chromium renders through, and the child that runs both
// (ADR-0118).
//
// Chromium follows redirects, runs scripts that navigate, and loads images and frames, all
// inside itself, and `--dump-dom` reports only the DOM at the end. Judging the URL asked for
// (ADR-0115) left everything a page does after it loads unseen. So Chromium is pointed at a
// proxy this file runs on a loopback port, with the loopback bypass turned off, and every
// request it makes - a plain request or a CONNECT tunnel - is judged here, by the rule the
// keyless fetch uses (ADR-0110, ADR-0114), before a byte is sent. The connection then goes to
// the address that was judged, so a second answer from a name server has nowhere to go.
//
// The transport's parent half runs Chromium under spawnSync, which blocks the event loop, so a
// proxy in that process would never answer. This file is therefore also a process entry point:
// given one job on stdin, it starts the proxy, runs Chromium through it, and prints one JSON
// line with the DOM, Chromium's exit, and the refusals.

import http from 'node:http';
import net from 'node:net';
import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from './programs.mjs';
import { fileURLToPath } from 'node:url';
import { isInternal, internalAnswer, internalTarget, bareHost } from './http-transport.mjs';
import { proxyFor, PROXY_ORDER, MAX_PAGE_BYTES } from './runtime.mjs';
import { tempBase, removeRetrying } from './core.mjs';

/** The body of a refused request: what Chromium renders in place of the page it was sent to. */
export const REFUSAL_MARKER = 'fetchproof-guard-refused';
const STDERR_LINES = 60;
/** The first lines of the browser's stderr are kept too: a slow start shows there, not in the tail. */
const STDERR_HEAD_LINES = 30;
/**
 * How long a killed browser is waited for before the render is reported without its exit. The
 * parent allows 10 s past the render budget to kill and report (ADR-0119), not to wait on the
 * OS: on the operator's Windows PC (2026-10-21) Chromium printed the whole page, did not exit,
 * and took 15 s to more than 35 s to go after the kill, so the parent gave the child up and
 * the page went with it.
 */
export const KILL_GRACE_MS = 3000;
/**
 * How often a running render is looked at, and the most its folder may hold. A page has the browser store what it likes in
 * its profile: IndexedDB took 1 GiB, all a probe asked for, on Chrome 154 (2026-12-25), where the pages rendered that day
 * left 6 to 11 MB (Fable's review, 2026-12-24, F-64; ADR-0185, amended 2026-12-25).
 */
const WATCH_MS = 1000;
const MAX_RENDER_BYTES = 512 * 1024 * 1024;
/**
 * What headless Chromium logs when the page it was given never became one: an attachment, a type it saves, bytes it takes for a
 * file. Chrome 154 said it 0.1 to 0.2 s after the answer of each, and of no page it showed (2026-12-25). A page's own console
 * line does not end so.
 */
const GIVEN_UP = /\] Page load failed: net::ERR_ABORTED\s*$/;

const normalizeHost = bareHost;

/**
 * The browser's own service hosts - never a page's (ADR-0124).
 *
 * A full Chrome or Chromium in (new) headless mode runs its browser services whatever the
 * flags: rendering a plain local page through the guard, Chromium 141 asked it for the
 * component updater's clock (`clients2.google.com/time`, carrying a key), the default
 * search engine (`www.google.com`, four preconnects), `accounts.google.com`, the Cloud
 * Messaging check-in (`android.clients.google.com`) and its push channel
 * (`mtalk.google.com:5228`) - nine connections per render that no page asked for, all
 * judged external and carried. `--disable-background-networking`, `--disable-sync`,
 * `--disable-component-update`, Playwright's feature disables, a fresh profile with
 * preconnect, sign-in and push switched off in its preferences, and Chromium's own
 * endpoint-override switches were each measured and left most of them (break-test,
 * 2026-10-02). The guard sees every request, so this is where they stop: a request to one
 * of these hosts is dropped, logged `dropped`, and NOT counted as a refusal - a page did
 * not try to go there. The page the operator asked for is exempt by host and port, as it
 * is from every other judgment, so a page on www.google.com still renders.
 */
export const BROWSER_SERVICE_HOSTS = Object.freeze([
  /^clients[0-9]*\.google\.com$/,            // the component updater, its clock, CRX updates
  /^[a-z0-9-]+\.clients\.google\.com$/,      // android.clients.google.com: the GCM check-in
  /^(alt[0-9]*-)?mtalk\.google\.com$/,        // Google Cloud Messaging's push channel
  /^accounts\.google\.com$/,                  // sign-in and account consistency
  /^www\.google\.com$/,                       // the default-search preconnect
  /^(update|safebrowsing|clientservices|optimizationguide-pa|content-autofill)\.googleapis\.com$/,
  /^([a-z0-9-]+\.)*gvt1\.com$/,               // component and update downloads
  /^dl\.google\.com$/,
]);
export const DROP_MARKER = 'fetchproof-guard-dropped';
export function isBrowserService(host) {
  const name = normalizeHost(host);
  return BROWSER_SERVICE_HOSTS.some((pattern) => pattern.test(name));
}

/** `host:port` as a CONNECT names it, with an IPv6 literal in brackets, or null. */
function splitHostPort(target) {
  const m = /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(String(target ?? ''));
  return m ? { host: m[1].replace(/^\[|\]$/g, ''), port: Number(m[2]) } : null;
}

/**
 * The URL a proxy variable's value is read as. A value with `://` is a URL as written. Without it,
 * the scheme is decided by the parser the keyless route uses (runtime.mjs, `usableProxyUrl`): a
 * value it reads as an http, https or SOCKS proxy is one, slashes or not, and anything else is
 * host:port, read as http://. `https:user:s3cret@proxy:8443` had been read as
 * http://https:user:s3cret@... - user "https", password "user:s3cret" - and the CONNECT carrying
 * it went in clear to the TLS port (review of #441, finding 2). `proxy:3128` and
 * `user:pw@proxy:3128`, which WHATWG reads as the schemes `proxy:` and `user:`, are still host:port.
 */
const PROXY_SCHEMES = new Set(['http:', 'https:', 'socks:', 'socks4:', 'socks4a:', 'socks5:', 'socks5h:']);
function upstreamUrl(text) {
  if (text.includes('://')) return new URL(text);
  try {
    const url = new URL(text);
    if (PROXY_SCHEMES.has(url.protocol)) return url;
  } catch { /* not a URL as written: host:port */ }
  return new URL(`http://${text}`);
}

/**
 * The upstream proxy a variable names: its host, port and, when the URL carries one, its
 * credential. Only a plain-HTTP proxy (ADR-0198): the guard writes its requests and CONNECT
 * lines to the upstream in clear, and an https:// proxy had been read as one, so the CONNECT and
 * the URL's credential went in clear to a port that expects TLS (independent audit 2026-11-04,
 * F02). Any other scheme throws, before anything is listened on or sent, and is never replaced by
 * a direct connection; the message names the scheme, host and port, never the credential.
 */
export function parseUpstream(value) {
  if (!value) return null;
  let url;
  try { url = upstreamUrl(String(value)); } catch { return null; }
  if (url.protocol !== 'http:') {
    // A SOCKS URL written without slashes has no host to WHATWG (`socks5:proxy:1080` is a path),
    // and its path may hold the credential: only the scheme is named then.
    const named = url.host ? `${url.protocol}//${url.host}` : `(a ${url.protocol} URL)`;
    throw new Error(`the configured proxy ${named} is not a plain-HTTP proxy, and the browser route speaks only plain HTTP to its proxy: `
      + `its requests, and the credential when the proxy URL carries one, would go in clear to a port that expects ${url.protocol === 'https:' ? 'TLS' : 'another protocol'}. `
      + 'Name the proxy\'s http:// address if it has one; the browser route does not render behind this one (ADR-0198)');
  }
  if (!url.hostname) return null;
  const auth = url.username ? `Basic ${Buffer.from(`${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`, 'utf8').toString('base64')}` : null;
  return { host: normalizeHost(url.hostname), port: Number(url.port) || 80, auth };
}

/**
 * The hosts a configured proxy is not used for, from a NO_PROXY value (#314): `'*'` for
 * everything, else a list of `{ host, port, subnet }`.
 *
 * Read as curl reads it: entries separated by commas or spaces; a name, which also covers its
 * subdomains, with or without a leading `.` or `*.`; an IP address; a CIDR range
 * (`127.0.0.0/8`); any of them with `:port` (an IPv6 address in brackets, then; a bare `::1`
 * is the address). Found 2026-10-11: the keyless route honoured NO_PROXY through Node's
 * env-proxy support and the guard forwarded everything to the upstream, so a loopback or
 * intranet page collected on one route and failed on the other.
 *
 * Node's reading - undici's EnvHttpProxyAgent, which the keyless route's fetch uses - is
 * narrower: a bare name matches only itself, a CIDR range matches nothing, and an unbracketed
 * IPv6 address is split at its last colon as if it carried a port. For those entries this route
 * goes direct where the keyless route still asks the proxy: the wider reading only sends
 * direct what the operator listed.
 */
export function parseNoProxy(value) {
  const entries = [];
  for (const raw of String(value ?? '').split(/[,\s]+/)) {
    const item = raw.trim().toLowerCase();
    if (!item) continue;
    if (item === '*') return '*';
    let host = item;
    let port = 0;
    const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(item);
    if (bracketed) { host = bracketed[1]; port = Number(bracketed[2] ?? 0); }
    else if ((item.match(/:/g) ?? []).length === 1) {
      const at = /^(.+):(\d+)$/.exec(item);
      if (at) { host = at[1]; port = Number(at[2]); }
    }
    const cidr = /^(.+)\/(\d{1,3})$/.exec(host);
    if (cidr && net.isIP(cidr[1])) {
      const family = net.isIP(cidr[1]) === 6 ? 'ipv6' : 'ipv4';
      const subnet = new net.BlockList();
      try { subnet.addSubnet(cidr[1], Number(cidr[2]), family); } catch { continue; }
      entries.push({ host: '', port, subnet });
      continue;
    }
    entries.push({ host: normalizeHost(host.replace(/^\*?\./, '')), port, subnet: null });
  }
  return entries;
}

/** Whether `host:port` is on a parsed NO_PROXY list, and so goes direct rather than to the upstream. */
export function bypassesProxy(list, host, port) {
  if (list === '*') return true;
  if (!Array.isArray(list) || !list.length) return false;
  const name = normalizeHost(host);
  const family = net.isIP(name);
  return list.some((entry) => {
    if (entry.port && entry.port !== Number(port)) return false;
    if (entry.subnet) return family !== 0 && entry.subnet.check(name, family === 6 ? 'ipv6' : 'ipv4');
    return name === entry.host || (family === 0 && name.endsWith(`.${entry.host}`));
  });
}

/** The NO_PROXY value in `env`, read as Node's fetch reads it: the lower-case name first. */
export function noProxyOf(env = process.env) {
  return env.no_proxy ?? env.NO_PROXY ?? '';
}

/**
 * Whether `host` may be connected to, and at which address.
 *
 *   { refused }  why not: an internal address, or a name that resolves to one
 *   { address }  the address to connect to - the one judged, so the connection is pinned to it;
 *                with `addresses`, every address a name resolved to, each judged, to try in turn (`pinnedTo`)
 *   { }          not judged: behind an upstream proxy a name is resolved there, not here
 *
 * `exempt` holds `host:port` of the URL the operator asked for - that one, not every port on
 * its host; `allowInternal` is the operator's own decision for the whole render, and `allowMadeUpAddresses` lets a
 * name through that a proxy tool answered with an address it made up (`internalAnswer`).
 */
export async function judge(host, port, { allowInternal = false, exempt = new Set(), lookup = dns.lookup, upstream = null, allowMadeUpAddresses = false } = {}) {
  const name = normalizeHost(host);
  const skip = allowInternal || exempt.has(`${name}:${port}`);
  if (net.isIP(name)) {
    if (!skip && isInternal(name)) return { refused: `${name} is an internal address` };
    return { address: name };
  }
  // A name is judged by what it resolves to even when it is the host asked for (ADR-0155): the
  // exemption is for the address the operator spelled out, which cannot be rebound, not for a
  // name a resolver can point inward after the page was asked for.
  if (!allowInternal && (name === 'localhost' || name.endsWith('.localhost'))) return { refused: `${name} is this machine` };
  let found;
  try {
    found = await new Promise((resolve, reject) => lookup(name, { all: true }, (err, addresses) => (err ? reject(err) : resolve(addresses))));
  } catch (err) {
    // Direct, a name this machine cannot resolve cannot be connected to either; through a
    // proxy it is the proxy's to resolve, and is not this machine's network (ADR-0110).
    return upstream ? {} : { refused: `${name} could not be resolved (${err.code ?? err.message})` };
  }
  const list = Array.isArray(found) ? found : [{ address: found }];
  const internal = internalAnswer(allowMadeUpAddresses);
  const inside = list.find((a) => internal(a.address));
  if (!allowInternal && inside) return { refused: `${name} resolves to ${inside.address}, an internal address` };
  // Every address the name resolved to, each judged above, in the resolver's order: a connection tries them in turn
  // (`pinnedTo`). The first alone had been connected to - `localhost` answers ::1 before 127.0.0.1, and an origin
  // listening on 127.0.0.1 only was a 502 here while the keyless route, which tries each, collected it (the phase-2
  // review of the transports, round 2, 2026-11-14, F6).
  const addresses = list.map((a) => ({ address: a.address, family: net.isIP(a.address) || a.family }));
  if (upstream) return {};
  return addresses.length > 1 ? { address: addresses[0].address, addresses } : { address: addresses[0]?.address };
}

/**
 * The options that connect to a judged host - `net.connect`'s, and a plain request's - and to nothing else: its one
 * judged address, or, for a name that resolved to several, each of them in turn, through a lookup that answers the
 * judged list. Node's connect then tries them as it tries a resolver's answer, the families alternating
 * (`autoSelectFamily`, Node 24.20.0's net.js), and the name is never resolved again, so the connection stays on
 * what was judged (ADR-0118).
 */
function pinnedTo(verdict, host) {
  const addresses = Array.isArray(verdict.addresses) ? verdict.addresses : [];
  if (addresses.length < 2) return { host: verdict.address };
  return {
    host: normalizeHost(host),
    autoSelectFamily: true,
    lookup: (_name, options, callback) => (options?.all ? callback(null, addresses) : callback(null, addresses[0].address, addresses[0].family)),
  };
}

/**
 * `parseUpstream` for the guard, with what the operator needs to act on a refusal: the variable the
 * value was read from, and the order Node's fetch reads the variables in for that kind of request
 * (`PROXY_ORDER`, ADR-0213), since an operator who has already set HTTP_PROXY to the http://
 * address is not helped by "name the http:// address" (review of #441, 5b); and, when NO_PROXY
 * lists hosts, that a host list does not exempt the render: a page loads from hosts it does not
 * name, and only NO_PROXY=* sends every request direct (5a, ADR-0198's amendment of 2026-11-08).
 * `route` is `{ name, value }`; `protocol` the kind of request it was read for.
 */
function readUpstream({ name = null, value }, protocol, noProxy) {
  try {
    return parseUpstream(value);
  } catch (err) {
    const read = name
      ? ` It was read from ${name}, the first of ${PROXY_ORDER[protocol].join(', ')} that is set: the order Node's fetch reads them in for an ${protocol.slice(0, -1)} request.`
      : '';
    const listed = Array.isArray(noProxy) && noProxy.length
      ? ' NO_PROXY lists hosts, and a host list does not exempt a render: a page loads from hosts it does not name. Only NO_PROXY=* sends every request direct.'
      : '';
    // The sentences added here follow the refusal's own, which ends without a full stop.
    if (read || listed) err.message = `${err.message.endsWith('.') ? err.message : `${err.message}.`}${read}${listed}`;
    throw err;
  }
}

/**
 * The upstream for each kind of request, `{ https, http }`, each parsed (`parseUpstream`) or null,
 * all of them read - and refused - before the guard listens (ADR-0198, decision 2). `proxies`
 * names one per kind, as `proxyFor` reads them from the environment (ADR-0213); `upstream`, a
 * value with no variable named, is one for every request. A route read for both kinds is read once.
 */
function readUpstreams({ upstream, proxies }, noProxy) {
  const every = upstream ? { name: null, value: upstream } : null;
  const routes = proxies ?? { https: every, http: every };
  const https = routes.https ? readUpstream(routes.https, 'https:', noProxy) : null;
  if (!routes.http) return { https, http: null };
  const same = routes.https && routes.https.name === routes.http.name && routes.https.value === routes.http.value;
  return { https, http: same ? https : readUpstream(routes.http, 'http:', noProxy) };
}

/** The upstream for each kind of request in `env`, as the guard child reads them: Node's fetch's reading (ADR-0213). */
function proxiesIn(env) {
  return { https: proxyFor('https:', env), http: proxyFor('http:', env) };
}

/**
 * The refusal a render would start with in `env`, in its own words, or '' when the guard would
 * start one: every upstream the guard child would read, read as `startGuard` reads them, with
 * NO_PROXY from the same environment (ADR-0198, decision 4). Doctor asks it for a machine whose
 * transport is this route: its proxy finding passed an https:// proxy that this refuses before
 * every render (the fresh-eyes review of the transport fixes, 2026-11-09, F3; ADR-0246).
 */
export function upstreamRefusal(env = process.env) {
  const noProxy = parseNoProxy(noProxyOf(env));
  if (noProxy === '*') return '';
  try {
    readUpstreams({ proxies: proxiesIn(env) }, noProxy);
    return '';
  } catch (err) {
    return err.message;
  }
}

/**
 * Start the guard on a loopback port. Returns `{ port, refused, close }`; `refused` grows with
 * every request turned away, as `{ host, why }`. A configured proxy is given either as `proxies`,
 * `{ https, http }` - each `{ name, value }` as `proxyFor` returns it, or null - or as `upstream`,
 * one value for every request; `proxies` wins.
 */
export async function startGuard({ allowInternal = false, allowMadeUpAddresses = false, exempt = [], upstream = null, proxies = null, bypass = '', lookup = dns.lookup, onFirstRequest = null, pageFirst = false } = {}) {
  // A host the environment's NO_PROXY names is connected to directly, judged as it is with no
  // upstream at all; everything else goes to the upstream for its kind of request, as Node's fetch
  // sends it (#314, ADR-0213): a plain request to the one for its URL's scheme, a CONNECT - which
  // Chromium opens for an https:// page and for a WebSocket, and which does not say which - to the
  // one for https. Under NO_PROXY=* nothing does, so no upstream is read, and none is refused
  // (ADR-0198).
  const noProxy = parseNoProxy(bypass);
  const upstreams = noProxy === '*' ? { https: null, http: null } : readUpstreams({ upstream, proxies }, noProxy);
  const upstreamFor = (protocol, host, port) => {
    const configured = protocol === 'https:' ? upstreams.https : upstreams.http;
    return configured && !bypassesProxy(noProxy, host, port) ? configured : null;
  };
  const skip = new Set(exempt.map((entry) => { const at = splitHostPort(entry); return at ? `${normalizeHost(at.host)}:${at.port}` : normalizeHost(entry); }));
  const refused = [];
  // The sockets a CONNECT hands over are not the server's to close: tracked, so `close` can end
  // them, or a tunnel the browser left half-open would keep the child alive past its timeout.
  const tunnels = new Set();
  const outgoing = new Set();
  // And every socket the server accepted: a CONNECT leaves the server's own bookkeeping when it
  // is handed over, so one the browser kept open - a refusal it never closed, one still being
  // judged - kept `close` waiting while a browser the kill had not ended still ran (2026-10-21).
  const accepted = new Set();
  const judgeHost = (host, port, up) => judge(host, port, { allowInternal, allowMadeUpAddresses, exempt: skip, lookup, upstream: up });
  // The browser's own traffic is not the page's, so it is not judged and not a refusal. It is
  // known two ways: by name (ADR-0124), and - with `pageFirst`, the render's rule - by timing
  // (ADR-0125): until the page the operator asked for has been requested, nothing can be the
  // page's. CI's Chrome stable opened a bare preconnect to www.gstatic.com 256 ms into a
  // render, before the page, and that host is also one real pages use, so a list could not
  // settle it; the order can. `dropped` answers with the reason, or null.
  let pageSeen = !pageFirst;
  const dropped = (host, port) => {
    if (skip.has(`${normalizeHost(host)}:${port}`)) { pageSeen = true; return null; }
    if (!pageSeen) return 'before the page asked for was requested';
    return isBrowserService(host) ? "the browser's own service traffic" : null;
  };
  const refusal = (host, why) => { refused.push({ host, why }); return `${REFUSAL_MARKER}: ${host} - ${why}`; };
  // The agent a plain request is forwarded on: the guard's own, with the options Node's global
  // agent has - keep-alive, an idle socket dropped after 5 s - and without the environment's proxy.
  // The guard has chosen each request's route itself (ADR-0213), and under NODE_USE_ENV_PROXY=1 or
  // --use-env-proxy Node builds its global agent from HTTP_PROXY and NO_PROXY, which then chose
  // again: a request addressed to the upstream threw (its Host the page's, its authority the
  // proxy's) and took the child down, and one NO_PROXY sends direct went to the proxy, Node's
  // NO_PROXY reading no CIDR range (the fresh-eyes review of the transport fixes, 2026-11-09, F1;
  // ADR-0246). A CONNECT goes on `net.connect`, which no proxy setting touches.
  const agent = new http.Agent({ keepAlive: true, timeout: 5000 });
  // Every request the guard carried, and whether it was answered: the one place all of a
  // page's loads pass through, so what is still unanswered when the render ends is what the
  // browser was waiting for (found 2026-10-01: three Windows CI runs in a row ran to the
  // deadline, and nothing said on what).
  const seen = [];
  const note = (kind, target) => { const entry = { kind, target, started: Date.now(), ended: null, outcome: null }; seen.push(entry); if (seen.length === 1 && onFirstRequest) onFirstRequest(entry); return entry; };
  const done = (entry, outcome) => { if (entry.ended === null) { entry.ended = Date.now(); entry.outcome = outcome; } };
  const pending = () => seen.filter((e) => e.ended === null).map((e) => ({ kind: e.kind, target: e.target, ms: Date.now() - e.started }));

  const server = http.createServer(async (req, res) => {
    const entry = note('http', String(req.url));
    let target;
    try { target = new URL(req.url); } catch { done(entry, 'refused'); res.writeHead(400); res.end(`${REFUSAL_MARKER}: not a proxy request`); return; }
    if (!/^https?:$/.test(target.protocol)) { done(entry, 'refused'); res.writeHead(400); res.end(`${REFUSAL_MARKER}: ${target.protocol} is not carried`); return; }
    const drop = dropped(target.hostname, Number(target.port) || 80);
    if (drop) { done(entry, 'dropped'); res.writeHead(403, { 'content-type': 'text/plain' }); res.end(`${DROP_MARKER}: ${target.host} - ${drop}`); return; }
    const up = upstreamFor(target.protocol, target.hostname, Number(target.port) || 80);
    const verdict = await judgeHost(target.hostname, Number(target.port) || 80, up);
    if (verdict.refused) { done(entry, 'refused'); res.writeHead(403, { 'content-type': 'text/plain' }); res.end(refusal(target.host, verdict.refused)); return; }
    const headers = { ...req.headers };
    delete headers['proxy-connection'];
    const options = up
      ? { host: up.host, port: up.port, path: req.url, method: req.method, agent, headers: up.auth ? { ...headers, 'proxy-authorization': up.auth } : headers }
      : { ...pinnedTo(verdict, target.hostname), port: Number(target.port) || 80, path: `${target.pathname}${target.search}`, method: req.method, agent, headers: { ...headers, host: target.host } };
    // A forwarding that failed is this request's 502, never the guard's end: an error from the
    // upstream or the origin, a call Node refuses as it is made, an answer Node will not pass on
    // (a status below 100). A throw had ended the child, and with it every request of the page,
    // read as "the browser exited null" (found fixing F1 of the fresh-eyes review of the
    // transport fixes, 2026-11-09; ADR-0246).
    let failed = false;
    const fail = (err) => {
      if (failed) return;
      failed = true;
      done(entry, `error ${err.code ?? err.message}`);
      // After the headers the error text would only be appended to the page's body.
      if (res.headersSent) { res.destroy(); return; }
      res.writeHead(502, { 'content-type': 'text/plain' });
      res.end(`${target.host}: ${err.code ?? err.message}`);
    };
    // An origin can close a connection it kept alive just as a request goes out on it, and nobody answers that request. A browser connected itself
    // asks again; here it was a 502, for 30 of 800 requests spaced by the idle time of a node:http origin (the phase-2 review of the pages, the
    // skills and the tests, 2026-12-27; ADR-0246, amended). So a GET or a HEAD without a body goes out again, on a connection of its own: a new
    // one, so it is asked no third time.
    const asksAlone = /^(?:GET|HEAD)$/.test(req.method) && req.headers['content-length'] === undefined && req.headers['transfer-encoding'] === undefined;
    const forward = (through, again = false) => {
      let sent;
      try {
        sent = http.request({ ...options, agent: through }, (answer) => {
          try { res.writeHead(answer.statusCode, answer.headers); } catch (err) { answer.destroy(); fail(err); return; }
          done(entry, String(answer.statusCode));
          // How the origin said where its body ends: a Content-Length or a chunked coding, or neither - the close of
          // the connection, which a cut reads as too. The browser cannot tell: what is passed on is framed afresh here.
          // A HEAD, a 204 or a 304 has no body to end (the phase-2 review of the transports, round 2, 2026-11-14, F8).
          entry.framed = req.method === 'HEAD' || answer.statusCode === 204 || answer.statusCode === 304
            || answer.headers['content-length'] !== undefined || /\bchunked\b/i.test(String(answer.headers['transfer-encoding'] ?? ''));
          answer.pipe(res);
          // A body the origin cut off is cut off for the browser too (#315): piped, the answer that
          // never completed left the browser's response open, and the browser rendered what had
          // arrived as the page once its deadline ran out. Closed, the browser names the error.
          answer.on('close', () => { if (!answer.complete) res.destroy(); });
        });
      } catch (err) { fail(err); return; }
      outgoing.add(sent);
      // Answered, or ended with the guard (`close`), is over: `ended` says so.
      sent.on('error', (err) => { if (asksAlone && sent.reusedSocket && entry.ended === null) forward(new http.Agent(), true); else fail(err); });
      sent.on('close', () => outgoing.delete(sent));
      if (again) sent.end(); else req.pipe(sent);
    };
    forward(agent);
  });

  server.on('connect', async (req, client, head) => {
    // The socket is the handler's from here, listeners included. A browser resets a CONNECT it
    // has given up on - a dropped preconnect, with the 403's body still unread - and an
    // ECONNRESET on a socket with no listener is an uncaught exception: the guard child died
    // mid-render with an empty report, which the transport read as "the browser exited null"
    // (three CI legs, 2026-10-02; reproduced with a reset after the headers). Every early
    // answer below writes to this socket, so the listener comes first.
    client.on('error', () => client.destroy());
    const entry = note('connect', String(req.url));
    const at = splitHostPort(req.url);
    const fail = (status, body = '') => { client.end(`HTTP/1.1 ${status}\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\n${body}`); };
    if (!at) { done(entry, 'refused'); fail('400 Bad Request'); return; }
    const drop = dropped(at.host, at.port);
    if (drop) { done(entry, 'dropped'); fail('403 Forbidden', `${DROP_MARKER}: ${req.url} - ${drop}`); return; }
    const up = upstreamFor('https:', at.host, at.port);
    const verdict = await judgeHost(at.host, at.port, up);
    if (verdict.refused) { done(entry, 'refused'); fail('403 Forbidden', refusal(req.url, verdict.refused)); return; }
    const tunnel = up
      ? net.connect(up.port, up.host, () => {
        // The upstream's own answer to the CONNECT goes back to Chromium as it is.
        done(entry, 'tunnel');
        tunnel.write(`CONNECT ${req.url} HTTP/1.1\r\nHost: ${req.url}\r\n${up.auth ? `Proxy-Authorization: ${up.auth}\r\n` : ''}\r\n`);
        if (head.length) tunnel.write(head);
        tunnel.pipe(client);
        client.pipe(tunnel);
      })
      : net.connect({ port: at.port, ...pinnedTo(verdict, at.host) }, () => {
        done(entry, 'tunnel');
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) tunnel.write(head);
        tunnel.pipe(client);
        client.pipe(tunnel);
      });
    tunnels.add(client);
    tunnels.add(tunnel);
    tunnel.on('error', (err) => { done(entry, `error ${err.code ?? err.message}`); fail('502 Bad Gateway', `${req.url}: ${err.code ?? err.message}`); });
    tunnel.on('close', () => tunnels.delete(tunnel));
    client.on('error', () => tunnel.destroy());
    client.on('close', () => { tunnels.delete(client); tunnel.destroy(); });
  });

  server.on('connection', (socket) => { accepted.add(socket); socket.on('close', () => accepted.delete(socket)); });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  // A request to a server that never answers would otherwise outlive the browser and keep
  // the child alive past its timeout (found by a probe with a silent server, 2026-10-01).
  const close = () => new Promise((resolve) => {
    for (const socket of tunnels) socket.destroy();
    tunnels.clear();
    for (const request of outgoing) request.destroy();
    outgoing.clear();
    agent.destroy();
    for (const entry of seen) done(entry, 'unanswered');
    for (const socket of accepted) socket.destroy();
    accepted.clear();
    server.closeAllConnections?.();
    server.close(() => resolve());
  });
  return { port: server.address().port, refused, seen, pending, close };
}

/** Chromium's flags that send every request through the guard, and nothing around it. */
export function guardFlags(port) {
  return [`--proxy-server=127.0.0.1:${port}`, '--proxy-bypass-list=<-loopback>'];
}

/** The start of a render's folder's name, in the kit's temp folder (ADR-0185). */
const RENDER_FOLDER_PREFIX = 'fp-render-';

/**
 * A new, empty folder for one render: the browser's profile and its net log go in it, and it
 * goes with the render (ADR-0185). null when none can be made, and nothing is then rendered.
 */
export function makeRenderFolder() {
  try { return fs.mkdtempSync(path.join(tempBase(), RENDER_FOLDER_PREFIX)); } catch { return null; }
}

/** A folder a job may name as its render's: an absolute path whose last part makeRenderFolder would have made. */
function isRenderFolder(dir) {
  return typeof dir === 'string' && path.isAbsolute(dir) && path.basename(dir).startsWith(RENDER_FOLDER_PREFIX);
}

/**
 * The browser's profile, in the render's folder; null when it cannot be made. What a page sends the browser as a file -
 * by a navigation, a click its script makes, a frame - Chromium saved in the user's own Downloads folder, under the name
 * the server gave, whatever profile it ran on (Fable's review, 2026-12-24, F-64). So the profile's preferences refuse every
 * download (3, "Block all downloads" in the DownloadRestrictions policy) and name a folder of the render's for a browser
 * that reads only that (ADR-0185, amended 2026-12-25).
 */
function makeProfile(dir) {
  const profile = path.join(dir, 'profile');
  const downloads = path.join(dir, 'downloads');
  try {
    for (const folder of [path.join(profile, 'Default'), downloads]) fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ download: { default_directory: downloads, prompt_for_download: false }, download_restrictions: 3 }));
    return profile;
  } catch { return null; }
}

/** The bytes in a folder a browser is writing in: what is gone, or held, by the time it is looked at counts as nothing. */
function folderBytes(dir) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return 0; }
  return entries.reduce((sum, entry) => {
    if (entry.isDirectory()) return sum + folderBytes(path.join(dir, entry.name));
    try { return sum + fs.statSync(path.join(dir, entry.name)).size; } catch { return sum; }
  }, 0);
}

/**
 * Run `binary` through a guard that exempts only the `host:port` of `url`: `args` are its flags
 * ending in `--dump-dom <url>`; the guard's flags are inserted before those two. Resolves to Chromium's exit as spawnSync would report
 * it, plus `refused`, `truncated` and `netLog` (ADR-0137). `folder` is the render's folder the
 * transport made (ADR-0185); without one, this render makes its own. `since` is when the launch
 * allowance began, on this process's monotonic clock (`performance.now()`): the guard child's
 * own start, 0 (ADR-0188); without one, the launch. A render is ended before its time, named by its
 * `errorCode`, when its folder passes `maxBytes` (`EFBIG`) and when the page asked for is a file
 * (`EDOWNLOAD`), whose answer is then `download`.
 */
export async function renderThroughGuard({ binary, args, url, timeout = 60_000, allowInternal = false, allowMadeUpAddresses = false, upstream = null, proxies = null, bypass = '', lookup = dns.lookup, folder = null, since = null, maxBytes = MAX_RENDER_BYTES } = {}) {
  const asked = new URL(url);
  // The render's folder (ADR-0185): the browser's profile and its net log - for the origin's
  // HTTP status `--dump-dom` does not report (ADR-0137) - are written there, read once the
  // browser is gone, or as they stand when the kill has not ended it within KILL_GRACE_MS, and
  // removed with the folder on every way out. Without --user-data-dir,
  // Chromium made a HeadlessChrome profile in the temp folder per render and left it there,
  // killed or not (B1, 2026-10-19). The transport makes the folder and removes it again after
  // this child, so a child killed before its finally leaves nothing either. Without a profile of
  // the kit's a page's files would go to the user's own folder: nothing is rendered then.
  const dir = isRenderFolder(folder) ? folder : makeRenderFolder();
  const profile = dir && makeProfile(dir);
  if (!profile) {
    removeRetrying(dir);
    return { status: null, signal: null, stdout: '', stderr: '', errorCode: 'EPROFILE', refused: [], truncated: false,
      errorMessage: `the browser was not started: a profile for it could not be made in the temp folder ${tempBase()}, and on another it would save the files a page sends in your own Downloads folder` };
  }
  const logFile = path.join(dir, 'net-log.json');
  // The host and port asked for are exempt from the literal-address judgment; a name among
  // them is still judged by what it resolves to (ADR-0155).
  const exempt = [`${asked.hostname.replace(/^\[|\]$/g, '').includes(':') ? `[${asked.hostname.replace(/^\[|\]$/g, '')}]` : asked.hostname}:${asked.port || (asked.protocol === 'https:' ? 443 : 80)}`];
  // The render timeout starts at the browser's first request through the guard; the launch
  // is allowed as long again, less what the guard child's own start spent when `since` is
  // given (ADR-0119, ADR-0188): on the CI runners Chromium's process startup took 4 to 43 s
  // before its first request, out of the render budget, and the page was killed before it
  // had been asked for.
  const clock = { timer: null, started: 0, firstRequestAt: null, timedOut: false, kill: () => {} };
  const arm = (ms = timeout) => { clearTimeout(clock.timer); clock.timer = setTimeout(() => { clock.timedOut = true; clock.kill(); }, ms); };
  const guard = await startGuard({ allowInternal, allowMadeUpAddresses, exempt, upstream, proxies, bypass, lookup, pageFirst: true, onFirstRequest: () => { if (clock.firstRequestAt !== null) return; clock.firstRequestAt = Date.now(); arm(); } });
  // False when the render was reported without the browser's exit: the browser still holds
  // the folder, so it is tried once here, and again by the transport (ADR-0188).
  let exitSeen = true;
  try {
    const argv = [...args.slice(0, -2), ...guardFlags(guard.port), `--user-data-dir=${profile}`, `--log-net-log=${logFile}`, ...args.slice(-2)];
    const rendered = await new Promise((resolve) => {
      let child;
      // Its own process group on POSIX, so a timeout kills the helpers Chromium forks too: left
      // alive, they hold its stdout open and the 'close' event never comes.
      const detached = process.platform !== 'win32';
      try {
        child = spawn(binary, argv, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached });
      } catch (err) {
        resolve({ status: null, signal: null, stdout: '', stderr: '', errorCode: err.code ?? 'SPAWN', errorMessage: err.message, refused: guard.refused, truncated: false });
        return;
      }
      const out = [];
      let size = 0;
      let truncated = false;
      const errHead = [];
      const errLines = [];
      let errDropped = 0;
      let settled = false;
      const stderrKept = () => [...errHead, ...(errDropped ? [`... ${errDropped} lines omitted ...`] : []), ...errLines].join('\n');
      let grace = null;
      const kill = () => {
        // The kill is asked for, and its exit is not awaited past KILL_GRACE_MS: the page read
        // so far is reported, as after any kill, without the exit the OS has not delivered.
        // Armed first, so an exit the kill reports at once clears it.
        if (grace === null) grace = setTimeout(() => { exitSeen = false; settle(null, null); }, KILL_GRACE_MS).unref();
        try { if (detached) process.kill(-child.pid, 'SIGKILL'); else child.kill(); } catch { /* already gone */ }
      };
      clock.kill = kill;
      // The launch allowance began with the guard child, not with the browser: the parent counts
      // from the child's spawn, and a boot slowed by load was in none of its times (ADR-0188).
      // Counted on the monotonic clock, as the parent's cutoff is: a step of the wall clock would
      // move the kill.
      arm(Math.max(0, timeout - (Number.isFinite(since) ? Math.max(0, performance.now() - since) : 0)));
      const started = Date.now();
      clock.started = started;
      // What the browser would go on with for nothing: a page that fills the disk, and one that is a file, of which it says
      // that the load was given up (`GIVEN_UP`) and then waits for a page until it is killed. The log holds the answer a few
      // seconds later, while the browser still runs; a 204 or 205 is given up too, and is no file.
      let ended = null;
      let givenUp = false;
      const watch = setInterval(() => {
        if (folderBytes(dir) > maxBytes) {
          ended = { errorCode: 'EFBIG', errorMessage: `the page had the browser store more than ${Math.round(maxBytes / (1024 * 1024))} MiB while it was rendered, so the render was ended - nothing is kept` };
        } else if (givenUp) {
          const download = documentStatusFromNetLog(soFar(readNetLog(logFile)), url);
          if (/^2(?!0[45])/.test(download?.statusCode)) ended = { errorCode: 'EDOWNLOAD', errorMessage: 'the page is a file, which the browser does not show', download };
        }
        if (ended) { clearInterval(watch); kill(); }
      }, WATCH_MS);
      const settle = (status, signal) => {
        if (settled) return;
        settled = true;
        clearInterval(watch);
        clearTimeout(clock.timer);
        clearTimeout(grace);
        const timedOut = clock.timedOut;
        resolve({
          status, signal, stdout: Buffer.concat(out).toString('utf8'), stderr: stderrKept(),
          errorCode: timedOut ? 'ETIMEDOUT' : null, errorMessage: timedOut ? `the browser did not finish within ${timeout}ms` : null, ...ended,
          refused: guard.refused, truncated, requests: guard.seen.length, pending: guard.pending(), elapsedMs: Date.now() - started, startedAt: new Date(started).toISOString(),
          startupMs: clock.firstRequestAt === null ? null : clock.firstRequestAt - started,
          // The whole record as a timeline from the launch: where a slow render's time went. And, for a plain-http
          // answer, how the origin framed its body, which the transport grades by (ADR-0246, amended 2026-11-14).
          seen: guard.seen.map((e) => ({ kind: e.kind, target: e.target, outcome: e.outcome, startedMs: Math.max(0, e.started - started), ms: (e.ended ?? Date.now()) - e.started,
            ...(typeof e.framed === 'boolean' ? { framed: e.framed } : {}) })),
        });
      };
      child.stdout.on('data', (chunk) => {
        if (truncated) return;
        size += chunk.length;
        if (size > MAX_PAGE_BYTES) { truncated = true; out.length = 0; kill(); return; }
        out.push(chunk);
      });
      child.stderr.on('data', (chunk) => {
        for (const line of String(chunk).split('\n')) {
          if (!line) continue;
          if (GIVEN_UP.test(line)) givenUp = true;
          if (errHead.length < STDERR_HEAD_LINES) { errHead.push(line); continue; }
          errLines.push(line);
        }
        if (errLines.length > STDERR_LINES) { errDropped += errLines.length - STDERR_LINES; errLines.splice(0, errLines.length - STDERR_LINES); }
      });
      child.on('error', (err) => {
        if (settled) return;
        settled = true;
        clearInterval(watch);
        clearTimeout(clock.timer);
        clearTimeout(grace);
        resolve({ status: null, signal: null, stdout: '', stderr: stderrKept(), errorCode: err.code ?? 'SPAWN', errorMessage: err.message, refused: guard.refused, truncated });
      });
      // 'close' follows 'exit' once the pipes drain; a helper that outlived the browser would
      // hold them open, so the exit is reported after a short grace either way.
      child.on('close', (status, signal) => settle(status, signal));
      child.on('exit', (status, signal) => { setTimeout(() => settle(status, signal), 1000).unref(); });
    });
    return { ...rendered, netLog: readNetLog(logFile) };
  } finally {
    await guard.close();
    // Tried again while the browser's helpers still hold it; one that will not go is left,
    // and the render's result stands (ADR-0185). A browser not yet gone holds it for longer
    // than the retries: one try, and the time is left to the parent (ADR-0188).
    removeRetrying(dir, exitSeen ? {} : { retries: 0 });
  }
}

/** The net log's text, '' when there is none or it is past MAX_PAGE_BYTES (dropped whole, ADR-0082). */
function readNetLog(file) {
  try { return fs.statSync(file).size > MAX_PAGE_BYTES ? '' : fs.readFileSync(file, 'utf8'); } catch { return ''; }
}

/** A net log still being written, closed after its last whole event: Chromium ends each with a comma and a line end. */
const soFar = (log) => `${log.slice(0, log.lastIndexOf('},\n') + 1)}]}`;

/** A URL as Chromium logs it - canonical, without the fragment it never sends - or '' when it is not one. */
export function canonicalUrl(url) {
  try { const u = new URL(String(url)); u.hash = ''; return u.href; } catch { return ''; }
}

/**
 * The HTTP status and final URL of the page asked for, from Chromium's net log - or null when
 * the log does not say (ADR-0137, output-reliability audit G5, 2026-10-03).
 *
 * `--dump-dom` reports no status, so an origin's own "403 Forbidden" page was rendered like
 * any page, graded full, and the collector's ">= 400 is a failed fetch" rule never fired: it
 * reads a number, and every browser capture carried ''. Chromium reports the status itself,
 * in the net log `--log-net-log` writes: `{ constants, events }`, where an event's `type` and
 * its source's `type` are numbers named only by `constants.logEventTypes` and
 * `constants.logSourceType` - so both are resolved through the log's own constants, never by
 * number. The document is the URL_REQUEST source whose first URL_REQUEST_START_JOB names the
 * URL asked for, a "main frame" one first; each redirect starts a new job on that source with
 * its own URL, so the last job's URL is final, and its last HTTP_TRANSACTION_READ_RESPONSE_HEADERS
 * carries the status line in `params.headers[0]`. A job that read no response leaves no status:
 * a redirect's own 302 is not the page's.
 *
 * `log` is the log's text or its parsed JSON. Text that does not parse - Chromium killed at
 * the timeout leaves the file without its closing `]}` - is no status, never a guess.
 *
 * Beside the status, what the same response says about its body (#315): `contentType`,
 * `retryAfter`, `remaining` (`x-ratelimit-remaining`) and `contentRange` (a 206's part, ADR-0246), from the header lines after the
 * status line ('' when absent), and `netError`
 * - the name of the network error the document's read ended in after those headers (an event
 * on its source carrying `net_error`, named through `constants.netError`), '' when it ended
 * cleanly. ERR_ABORTED is not one: it is the browser stopping a load, which the deadline
 * already grades. And `bytes`: the body bytes Chromium read for the last job, the sum of its
 * URL_REQUEST_JOB_FILTERED_BYTES_READ events' `byte_count` (Chrome 154 writes them in the default
 * capture mode), null when the log's constants name no such event - what a 206's range is held to
 * (the phase-2 review of the transports, round 2, 2026-11-14, F7). A body with a content coding is
 * counted as it arrived, by its URL_REQUEST_JOB_BYTES_READ events, which Chromium logs only when a
 * decoder is in the stream, before it (net/url_request/url_request_job.cc): the filtered count is
 * after decoding, and a range counts the coded bytes (RFC 9110, 14.4 and 8.4), so a gzip 206 holding
 * the whole page read "but 5259 bytes arrived" when all 218 had (the phase-2 review of the
 * transports, round 3, 2026-11-15, F4).
 *
 * `navigated`: a main-frame request that began after the document's and answered - a navigation
 * the page made itself, by a meta refresh or a script, which Chromium logs as a request of its own
 * (Chrome 154, 2026-11-14) - read as the document is (`finalUrl`, `statusCode` and the rest), the
 * last such one; null when there is none. The document had been picked by its first URL alone, so
 * a page that answered 200 and sent the browser to a 404 was kept as a full capture of the page
 * asked for, the 404 page as its body (the same review, F3).
 */
export function documentStatusFromNetLog(log, requested) {
  let parsed = log;
  if (typeof log === 'string') { try { parsed = JSON.parse(log); } catch { return null; } }
  const types = parsed?.constants?.logEventTypes;
  const sources = parsed?.constants?.logSourceType;
  const events = parsed?.events;
  if (!types || !sources || !Array.isArray(events)) return null;
  const URL_REQUEST = sources.URL_REQUEST;
  const START_JOB = types.URL_REQUEST_START_JOB;
  const HEADERS = types.HTTP_TRANSACTION_READ_RESPONSE_HEADERS;
  if (![URL_REQUEST, START_JOB, HEADERS].every(Number.isInteger)) return null;
  const want = canonicalUrl(requested);
  if (!want) return null;
  const errors = parsed.constants.netError && typeof parsed.constants.netError === 'object' ? parsed.constants.netError : {};
  const errorName = (code) => {
    const named = Object.keys(errors).find((key) => errors[key] === code);
    return named ? (named.startsWith('ERR_') ? named : `ERR_${named}`) : `net error ${code}`;
  };
  const aborted = Number.isInteger(errors.ERR_ABORTED) ? errors.ERR_ABORTED : -3;
  const header = (lines, wanted) => {
    const line = lines.slice(1).map(String).find((l) => l.slice(0, l.indexOf(':')).trim().toLowerCase() === wanted);
    return line ? line.slice(line.indexOf(':') + 1).trim() : '';
  };
  // The bytes a job's body brought, when the log names the event that counts them; and, for a coded body, as they came.
  const BYTES = Number.isInteger(types.URL_REQUEST_JOB_FILTERED_BYTES_READ) ? types.URL_REQUEST_JOB_FILTERED_BYTES_READ : null;
  const RAW = Number.isInteger(types.URL_REQUEST_JOB_BYTES_READ) ? types.URL_REQUEST_JOB_BYTES_READ : null;
  const fresh = { statusCode: null, contentType: '', contentDisposition: '', retryAfter: '', remaining: '', contentRange: '', netError: '', bytes: null, raw: null };
  const requests = new Map();   // source id -> { order, first, mainFrame, url, statusCode, contentType, contentDisposition, retryAfter, remaining, contentRange, netError, bytes, raw }
  for (const event of events) {
    if (event?.source?.type !== URL_REQUEST) continue;
    const id = event.source.id;
    const seen = requests.get(id);
    if (event.type === START_JOB && typeof event.params?.url === 'string') {
      if (seen) { Object.assign(seen, fresh, { url: event.params.url }); continue; }
      requests.set(id, { order: requests.size, first: event.params.url, mainFrame: event.params.request_type === 'main frame', url: event.params.url, ...fresh });
    } else if (event.type === HEADERS) {
      const lines = Array.isArray(event.params?.headers) ? event.params.headers : [];
      const status = /^HTTP\/[\d.]+\s+(\d{3})(?:\s|$)/.exec(String(lines[0] ?? ''))?.[1];
      if (seen && status) Object.assign(seen, { statusCode: Number(status), contentType: header(lines, 'content-type'), contentDisposition: header(lines, 'content-disposition'), retryAfter: header(lines, 'retry-after'), remaining: header(lines, 'x-ratelimit-remaining'), contentRange: header(lines, 'content-range'), netError: '', bytes: BYTES === null ? null : 0, raw: null });
    } else if (BYTES !== null && event.type === BYTES) {
      if (seen && seen.statusCode !== null && Number.isInteger(event.params?.byte_count)) seen.bytes += event.params.byte_count;
    } else if (RAW !== null && event.type === RAW) {
      if (seen && seen.statusCode !== null && Number.isInteger(event.params?.byte_count)) seen.raw = (seen.raw ?? 0) + event.params.byte_count;
    } else if (seen && seen.statusCode !== null && !seen.netError) {
      const code = event.params?.net_error;
      if (Number.isInteger(code) && code < 0 && code !== aborted) seen.netError = errorName(code);
    }
  }
  const asked = [...requests.values()].filter((r) => canonicalUrl(r.first) === want);
  const doc = asked.find((r) => r.mainFrame) ?? asked[0];
  if (!doc || doc.statusCode === null) return null;
  const answer = (r) => ({ statusCode: r.statusCode, finalUrl: r.url, contentType: r.contentType, contentDisposition: r.contentDisposition, retryAfter: r.retryAfter, remaining: r.remaining, contentRange: r.contentRange, netError: r.netError, bytes: r.raw ?? r.bytes });
  const later = doc.mainFrame ? [...requests.values()].filter((r) => r.mainFrame && r.order > doc.order && r.statusCode !== null) : [];
  return { ...answer(doc), navigated: later.length ? answer(later.at(-1)) : null };
}

/**
 * Whether a response is a download: `Content-Disposition: attachment` (RFC 6266, 4.2 - "the recipient should prompt the
 * user to save the response locally, rather than process it normally"). A navigation to one never commits, so the
 * document the browser shows - and dumps - stays the page asked for: on Chrome 154 a meta refresh to a text/csv
 * attachment left the dump the landing page, its title "Your download will start" (the phase-2 review of the
 * transports, round 3, its saved render, re-read in round 4, 2026-11-26, F8).
 */
export const isAttachment = (disposition) => /^\s*attachment\s*(?:;|$)/i.test(String(disposition ?? ''));

// ---------------------------------------------------------------- the child half

async function child() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  let job;
  try { job = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (err) {
    process.stdout.write(JSON.stringify({ errorCode: 'BAD_JOB', errorMessage: `unparseable job: ${err.message}` }));
    return;
  }
  try {
    // The URL asked for is held to the rule the keyless child holds its own to: http and https,
    // nothing else, in the same words (ADR-0211, amended 2026-11-09). Only its host was judged,
    // so a `file:`, `data:` or `chrome:` URL - one a browser loads itself, never through the
    // guard - reached the browser's command line after `--dump-dom` under every policy, and
    // `scrape` kept the page as a partial capture (found while fixing the independent
    // audit 2026-11-04, FP-045 and FP-046). Every shipped caller filters ^https?:// first; this
    // is the one process that launches the browser, and it reads its job off a pipe. So it is
    // refused here, before the policy's lookup below and before any launch. A value that begins
    // with "-" is no URL, and this parse refuses it too.
    const first = new URL(job.url);
    if (!/^https?:$/.test(first.protocol)) {
      throw Object.assign(new Error(`a ${first.protocol} URL is not rendered - the browser transport renders only http and https pages`), { code: 'ESCHEME' });
    }
    // ADR-0110: an internal URL the operator asked for is theirs, redirects and all, unless the
    // caller decided otherwise; FETCHPROOF_ALLOW_INTERNAL_REDIRECTS=1 lifts the check.
    const allowInternal = job.allowInternalRedirects === true
      || (job.allowInternalRedirects !== false && await internalTarget(new URL(job.url).hostname) !== null);
    // A caller that said `false` refused this machine's network for the whole render, and a
    // NAME asked for is judged by what it resolves to before any browser is launched
    // (ADR-0155): the guard exempted the host and port asked for by name, so a name pointed
    // inward was rendered as "the page" (found 2026-10-10, audit). A literal address the
    // caller spelled out is the caller's. Nothing is rendered for a refused name.
    if (job.allowInternalRedirects === false) {
      const asked = new URL(job.url);
      const why = net.isIP(asked.hostname.replace(/^\[|\]$/g, '')) ? null : await internalTarget(asked.hostname, { allowMadeUpAddresses: job.allowMadeUpAddresses });
      if (why) {
        process.stdout.write(JSON.stringify({ errorCode: 'EINTERNAL', errorMessage: `refused to render ${asked.host} - ${why}. `
          + 'This render was asked to stay out of this machine\'s network; if you meant that address, fetch it as your own '
          + '(the default policy), or set FETCHPROOF_ALLOW_INTERNAL_REDIRECTS=1.', refused: [{ host: asked.host, why }], allowInternal: false }), () => process.exit(0));
        return;
      }
    }
    // The upstream for each kind of request, read from the environment as Node's fetch reads it
    // (ADR-0213), and NO_PROXY from the same environment (#314). Nothing in the job names one.
    const proxies = proxiesIn(process.env);
    // The launch allowance runs from this process's start - 0 on its monotonic clock - which the
    // parent's clock counts from too (ADR-0188).
    const result = await renderThroughGuard({ ...job, allowInternal, upstream: null, proxies, bypass: noProxyOf(process.env), since: 0 });
    // The decision is reported with the render: the transport judges the final URL the net log
    // names by the same rule, and only this half resolved the URL asked for (ADR-0137).
    process.stdout.write(JSON.stringify({ ...result, allowInternal }), () => process.exit(0));
  } catch (err) {
    process.stdout.write(JSON.stringify({ errorCode: err.code ?? 'GUARD', errorMessage: err.message }), () => process.exit(0));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await child();
}
