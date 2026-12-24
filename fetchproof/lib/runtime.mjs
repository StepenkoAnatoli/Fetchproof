// What this host must provide before a command can do its job.
//
// The README promises Node 22.22.1+ or 24.13.1+, Git, and Python 3.11+. A promise in a README is
// not a check: entrypoints began executing and the missing prerequisite surfaced as a syntax
// error, a missing built-in, or a subprocess failure three layers down - none of which
// says "your Node is too old".
//
// Deliberately NOT a single gate that demands everything. Python is needed by the
// cross-language conformance runners and by nothing else, and a command that only reads
// the corpus has no business refusing to run because a language it never calls is absent.
// Each entrypoint asks for what it actually uses.

import http from 'node:http';
import { spawn as spawnChild, spawnSync } from 'node:child_process';

/**
 * Node 22 is the floor a command refuses to start below - each command that calls
 * `requireRuntime`, and selftest (`checkNode`): the kit uses `structuredClone` on arrays and
 * modern ESM only. Doctor holds a Node to the higher floor the READMEs state (`nodeLine`).
 */
export const REQUIRED_NODE_MAJOR = 22;
/**
 * The Node the READMEs state the kit needs (ADR-0159): 22.22.1 or newer on the 22 line, or
 * 24.13.1 or newer. Doctor fails a Node below it and names it in these words (ADR-0230). It
 * read "24+", and 24.0.0 to 24.13.0 lose windows-1252 as 22.13.0 to 22.22.0 do (the phase-2
 * review of the transports, round 3, 2026-11-15, F2; `nodeDecodesWindows1252`).
 */
const STATED_NODE_FLOOR = 'Node 22.22.1+ or 24.13.1+';
/**
 * What to install to meet that floor, in the words of every Node finding that names one: doctor's
 * for a Node below it and for one that cannot use a proxy, `checkNode`'s for a Node a command
 * refuses, and `honourEnvProxy`'s line. `checkNode` had said "install Node 22+", which takes in the
 * builds doctor fails since ADR-0230 (the fresh-eyes review of the transport fixes, 2026-11-09, F4),
 * and the proxy advice "Node 22.21 or later", the same builds (the phase-2 review of the
 * transports, round 2, 2026-11-14, F12). It names no LTS phase: a phase changes on the release
 * schedule's dates, and "Node 24 (Active LTS)" was false from 2026-10-20, when 24 entered
 * maintenance; 26 has been the Active LTS since 2026-10-28 (nodejs/Release, schedule.json, read
 * 2026-11-14; the same review, F11). "Node 24" took in 24.0.0 to 24.13.0, which lose windows-1252
 * (the phase-2 review of the transports, round 3, 2026-11-15, F2).
 */
export const INSTALL_STATED_FLOOR = 'install Node 22.22.1 or newer on the 22 line, Node 24.13.1 or newer on the 24 line, or Node 26, from nodejs.org';
/**
 * The oldest Python the conformance runners are promised to work on, and the one CI pins
 * (ADR-0078). Measured 2026-09-28: all three runners agree with Node on 3.10 through 3.13;
 * 3.11 is the oldest of those still maintained. README and CI must name this same number.
 */
export const REQUIRED_PYTHON = { major: 3, minor: 11 };
const PYTHON_FLOOR = `${REQUIRED_PYTHON.major}.${REQUIRED_PYTHON.minor}`;

/** `{ ok, detail }` - ok when this Node is new enough to run the kit at all. */
export function checkNode(version = process.versions.node) {
  const major = Number(String(version).split('.')[0]);
  if (!Number.isFinite(major)) return { ok: false, detail: `could not read a Node version from ${JSON.stringify(version)}` };
  return major >= REQUIRED_NODE_MAJOR
    ? { ok: true, detail: `node ${version}` }
    : { ok: false, detail: `node ${version}; this kit needs ${REQUIRED_NODE_MAJOR} or newer`, fix: `${INSTALL_STATED_FLOOR}, then reopen the terminal` };
}

function nodeParts(version) {
  const [major, minor, patch] = String(version).split('.').map(Number);
  return { major, minor: Number.isFinite(minor) ? minor : 0, patch: Number.isFinite(patch) ? patch : 0 };
}

/**
 * Whether this Node's TextDecoder reads `windows-1252` as windows-1252. From 22.13.0 up to
 * and including 22.22.0 it read it as Latin-1 (nodejs/node#60888, a regression that shipped
 * after the line went LTS; fixed by nodejs/node#60893 and backported), so bytes 0x80-0x9F -
 * the euro sign, the curly quotes, the dashes - came back as C1 control characters, and a
 * page captured on such a build lost them with no warning (ADR-0159). Measured 2026-10-11:
 * 22.12.0 right; 22.13.0, 22.21.0 and 22.22.0 wrong; 22.22.1, 22.22.3, 22.23.0, 22.23.3 and
 * 24.21.0 right. The 20 line regressed the same way at 20.18.3 and is below the floor anyway.
 *
 * The other lines carry it too, which the one 24 build measured did not show, and doctor
 * passed 24.0.0 to 24.13.0 (the phase-2 review of the transports, round 3, 2026-11-15, F2).
 * Node's changelogs: the Latin-1 fast path (nodejs/node#55275) shipped in 23.4.0 and 22.13.0,
 * so every 24 and 25 began with it; the windows-1252 decoder (nodejs/node#60893) shipped in
 * 25.4.0, 24.13.1 and 22.22.1. Its lib/internal/encoding.js holds the fast path at v23.4.0,
 * v23.11.1, v24.0.0, v24.6.0, v24.13.0, v25.0.0 and v25.3.0, and not at v23.3.0, v24.13.1 or
 * v25.4.0 (read 2026-11-15). So: wrong on 23.4.0 and later, 24.0.0 to 24.13.0, 25.0 to 25.3.
 */
export function nodeDecodesWindows1252(version = process.versions.node) {
  const { major, minor, patch } = nodeParts(version);
  if (major === 22) return minor < 13 || minor > 22 || (minor === 22 && patch >= 1);
  if (major === 23) return minor < 4;
  if (major === 24) return minor > 13 || (minor === 13 && patch >= 1);
  if (major === 25) return minor >= 4;
  return true;
}

/**
 * Whether this Node is older than the floor the READMEs state (`STATED_NODE_FLOOR`): below 22,
 * or a 22 before 22.22.1. 23 is not below it, though the README's words skip it: an odd line is
 * ADR-0046's to report, as short-lived (ADR-0230). A 24 before 24.13.1 is below it as well, and
 * `nodeLine` fails it first, for the windows-1252 defect every such build carries.
 */
function belowStatedFloor(version) {
  const { major, minor, patch } = nodeParts(version);
  if (major !== 22) return major < 22;
  return minor < 22 || (minor === 22 && patch < 1);
}

/**
 * Whether this Node's built-in fetch can route through HTTPS_PROXY via NODE_USE_ENV_PROXY,
 * which `fetchEnv` gives a fetching child and `honourEnvProxy` gives a command. The flag exists from 22.21.0 on the 22 line
 * and from 24.0.0 on the 24 line, and 23 never had it (docs/decisions/2026-09-27-node-support,
 * E-02, E-04). Below that the flag is ignored and the fetch goes around the proxy: measured
 * on 22.20.0, an HTTP 403 that named no proxy.
 */
export function nodeHonoursEnvProxy(version = process.versions.node) {
  const { major, minor } = nodeParts(version);
  if (major === 22) return minor >= 21;
  return major >= 24;
}

// ---------------------------------------------------------------- a configured proxy
//
// Node's built-in fetch ignores HTTPS_PROXY unless told to use it, and it is told at startup
// (NODE_USE_ENV_PROXY=1 or --use-env-proxy, E-02) or, from 24.14 and 25.4, in place with
// http.setGlobalProxyFromEnv() (E-03). Every request the kit makes on Node's fetch goes
// through here: a child that fetches is started with `fetchEnv`, and a command that fetches
// in its own process calls `honourEnvProxy` before its first request.

/** The variables Node's proxy support reads, both cases (E-03). */
export const PROXY_VARIABLES = Object.freeze(['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']);

/**
 * `name` as `env` spells it. Windows keeps one variable whatever the case of its name, and its
 * process.env finds it by any spelling, so `env.https_proxy` there reads HTTPS_PROXY: a message
 * names the variable the operator wrote, not the spelling the kit looked it up by.
 */
function spelledAs(env, name) {
  const keys = Object.keys(env);
  return keys.find((key) => key === name) ?? keys.find((key) => key.toLowerCase() === name.toLowerCase()) ?? name;
}

/**
 * Whether any proxy variable is set in `env`: the first one found, or null. Not the proxy a
 * request goes through - `proxyFor` is that.
 */
export function proxyVariable(env = process.env) {
  const name = PROXY_VARIABLES.find((key) => env[key]);
  return name ? spelledAs(env, name) : null;
}

/** The order Node's fetch reads the proxy variables in, for each kind of request (`proxyFor`). */
export const PROXY_ORDER = Object.freeze({
  'https:': Object.freeze(['https_proxy', 'HTTPS_PROXY', 'http_proxy', 'HTTP_PROXY']),
  'http:': Object.freeze(['http_proxy', 'HTTP_PROXY']),
});

/**
 * The proxy Node's fetch sends a request for `protocol` ('https:' or 'http:', a URL's protocol)
 * through: `{ name, value }`, the name spelled as `env` holds it, or null when the request goes
 * direct. Read as undici's EnvHttpProxyAgent reads the environment, which is how every child the
 * kit starts to fetch reads it (`fetchEnv` starts them with NODE_USE_ENV_PROXY=1):
 *  - the lower-case name first, and one that is set hides its upper-case twin even when it is
 *    empty (`process.env.https_proxy ?? process.env.HTTPS_PROXY`);
 *  - an https request takes the https pair, and the http pair when the https pair is empty;
 *  - any other request takes the http pair alone: HTTPS_PROXY never carries an http:// request.
 * Read 2026-11-08 in the undici 7.29.0 that Node 24.20.0 bundles, and measured on that Node with
 * two loopback stand-in proxies: HTTPS_PROXY alone carried the https request and the http one
 * went direct; HTTP_PROXY alone carried both; with both set, each carried its own (ADR-0213).
 *
 * The browser route's guard picks the upstream for each request with this: it had taken the first
 * set of HTTPS_PROXY, https_proxy, HTTP_PROXY, http_proxy for every request, so with
 * `HTTPS_PROXY=" "` beside `https_proxy=http://proxy:8080` it went direct while the keyless route
 * used the proxy (independent audit 2026-11-04, U02; the review of #441, its F02 check).
 * `http.setGlobalProxyFromEnv`, which a command uses in its own process on Node 24.14+ and 25.4+
 * (`honourEnvProxy`), skips an empty lower-case value instead: the two readings differ only where
 * the two spellings are two variables - not on Windows - and only for a lower-case name set to
 * nothing.
 */
export function proxyFor(protocol, env = process.env) {
  const pair = (lower, upper) => {
    const name = env[lower] === undefined || env[lower] === null ? upper : lower;
    return env[name] ? { name: spelledAs(env, name), value: String(env[name]) } : null;
  };
  const http = pair('http_proxy', 'HTTP_PROXY');
  return protocol === 'https:' ? (pair('https_proxy', 'HTTPS_PROXY') ?? http) : http;
}

const LINE_ENDS = [String.fromCharCode(13), String.fromCharCode(10)];

/**
 * Why Node cannot use `value` as a proxy - 'shape', 'line-end' or 'percent' - or '' when it can. Under the
 * startup flag Node builds every configured proxy before the first request, with two readers: undici's
 * EnvHttpProxyAgent, for fetch, and the global agent `node:http` builds from the environment when it is
 * loaded (Node 24.20.0's own source). A value either refuses throws inside Node, and the child dies before it
 * fetches anything:
 *  - 'shape': not an http:// or https:// origin - Undici's parseOrigin refuses a path, a query or a fragment;
 *  - 'line-end': a carriage return or a line feed anywhere in it. WHATWG's URL parser drops both, so the URL
 *    passed, and `node:http`'s reader refuses the value as written, quoting it whole - the password with it - in
 *    an error the keyless child printed and the ledger recorded (the phase-2 review of the transports, round 2,
 *    2026-11-14, F1: a CRLF env file, PowerShell's `Get-Content -Raw`, a pasted value). That reader reads the http
 *    pair alone: in the https pair a fetching child reads past one (`unusableForFetch`, round 3, 2026-11-15, F8);
 *  - 'percent': a `%` in the user name or the password that does not begin a percent-escape. Both readers decode
 *    them, and "URI malformed" ended every keyless fetch while doctor said pass (the same review, F2);
 *  - 'socks': a SOCKS proxy, which the kit leaves off by its own choice (`SOCKS`); a value of another shape it is
 *    otherwise.
 */
function proxyProblem(value) {
  const text = String(value);
  if (LINE_ENDS.some((end) => text.includes(end))) return 'line-end';
  return problemPastLineEnds(text);
}

/**
 * A SOCKS proxy URL's scheme. Node's fetch reads a `socks5:` or `socks:` one from Node 24.14.1 on the 24 line, and on 26:
 * the undici those builds bundle sends such a request through its Socks5ProxyAgent, and prints "SOCKS5 proxy support is
 * experimental and subject to change" (deps/undici/src/lib/dispatcher/proxy-agent.js and socks5-proxy-agent.js at
 * v24.14.1, v24.15.0, v24.20.0 and v26.0.0, and at none of v24.14.0, v24.13.1 or v22.22.1, which have no SOCKS branch;
 * Node's own documentation names http:// and https:// proxy URLs only, doc/api/http.md "Proxy URL Format", v24.20.0 and
 * v26.0.0; read 2026-11-26). The kit leaves every SOCKS value off - turning one on would be a capability the
 * freeze keeps out (ADR-0117) - and says so: the words had said Node cannot use it, and told the operator to write an
 * http:// address the network may not have (the phase-2 review of the transports, round 4, 2026-11-26, F5; ADR-0213,
 * amended).
 */
const SOCKS = /^socks(?:4a?|5h?)?:$/;

/** Why Node cannot use `text`, a value with no line end in it - 'socks', 'shape' or 'percent' - or '' (`proxyProblem`). */
function problemPastLineEnds(text) {
  let url;
  try { url = new URL(text); } catch { return 'shape'; }
  if (SOCKS.test(url.protocol)) return 'socks';
  if (!(url.protocol === 'http:' || url.protocol === 'https:') || !url.hostname || url.pathname !== '/' || url.search || url.hash) return 'shape';
  try { decodeURIComponent(url.username); decodeURIComponent(url.password); } catch { return 'percent'; }
  return '';
}

/** `value` as WHATWG's URL parser reads it: every carriage return and line feed in it dropped. */
const withoutLineEnds = (value) => LINE_ENDS.reduce((text, end) => text.split(end).join(''), String(value));

const usableProxyUrl = (value) => proxyProblem(value) === '';

/** Each cause in words, and its remedy for the variable `name` holding `value`. */
const PROXY_CAUSES = {
  'line-end': { why: 'it holds a carriage return or a line feed, which Node refuses in a proxy URL',
    fix: (name) => `remove the carriage return or line feed from ${name} - a file with Windows line endings, or a pasted line, leaves one` },
  percent: { why: 'its user name or password holds a % that begins no percent-escape, which Node cannot decode',
    fix: (name) => `write each % in the user name or password of ${name} as %25` },
  shape: { why: 'it takes an http:// or https:// URL', fix: (name, value) => `write ${name} as ${proxySpelling(withoutLineEnds(value))}` },
  socks: { why: 'Node\'s fetch reads a socks5:// one from 24.14.1 on the 24 line and on 26, and calls that support experimental',
    fix: (name) => `name an http:// or https:// proxy in ${name} if the network has one - the kit sends its requests through no other kind` },
};

/**
 * What is wrong with the proxy value of the variable `name`, when Node cannot use it, and what to do, in words:
 * `{ why, fix, problem, problems }`, or null when Node can use it. `problem` is the first cause, as `proxyProblem` names
 * it; `problems` every cause, the one that stays once a line end is gone first. For doctor's warnings and the commands'
 * line; neither echoes the value, which can hold a password (ADR-0047). The http:// spelling is the remedy only for a
 * value that is not an origin: the others are an http:// URL already (the phase-2 review of the transports, round 2,
 * 2026-11-14, F10).
 *
 * Every cause is named, so one run gives every step: a line end beside another cause - `proxy.corp:3128` and a CR - had
 * named the line end alone, and with it removed the value was still left off, and only the next run named the http://
 * spelling (the same review, round 4, 2026-11-26, F9). `pastLineEnds`: the value as a reader that drops a line end reads
 * it - a fetching child reading the https pair (`unusableForFetch`) - whose why is the other cause alone; the fix still
 * removes the line end, which a command's own proxy setup refuses.
 */
export function proxyRemedy(value, name, { pastLineEnds = false } = {}) {
  const text = String(value);
  const problem = proxyProblem(text);
  if (!problem) return null;
  const rest = problemPastLineEnds(withoutLineEnds(text));
  const lineEnd = problem === 'line-end' ? ['line-end'] : [];
  const problems = [...(rest ? [rest] : []), ...lineEnd];
  const why = pastLineEnds ? (rest ? [rest] : []) : problems;
  if (!why.length) return null;
  return {
    problem,
    problems,
    why: why.map((cause) => PROXY_CAUSES[cause].why).join(', and '),
    fix: problems.map((cause) => PROXY_CAUSES[cause].fix(name, text)).join(', and '),
  };
}

/**
 * The proxy variable whose value Node cannot use, or the kit leaves off (a SOCKS proxy, `SOCKS`),
 * or null. Only the values Node reads count: when both spellings are set, the lowercase one wins
 * (E-03).
 *
 * Found 2026-09-27: with the flag on, Node builds every configured proxy up front, and one it
 * cannot parse throws "Invalid URL protocol" from inside Node - an uncaught exception, not a
 * fetch error, even for a request the other proxy would carry. HTTPS_PROXY=proxy.example:8080
 * is enough, and curl accepts that form. Without the flag the value is ignored and requests
 * go direct, so for such a value the flag stays off.
 *
 * An empty lower-case value is passed over here, as `http.setGlobalProxyFromEnv` passes it over
 * and builds the one beside it; undici, reading the environment under the startup flag, takes it
 * and builds nothing (`proxyFor`). So every value either reading builds is judged.
 */
export function unusableProxy(env = process.env) {
  for (const [lower, upper] of [['https_proxy', 'HTTPS_PROXY'], ['http_proxy', 'HTTP_PROXY']]) {
    const name = env[lower] ? lower : env[upper] ? upper : null;
    if (name && !usableProxyUrl(env[name])) return spelledAs(env, name);
  }
  return null;
}

/**
 * The proxy variable whose value a child the kit starts to fetch cannot use, or null: `fetchEnv`'s judge. Such a child
 * reads the https pair through undici's EnvHttpProxyAgent alone, which parses it with WHATWG's URL parser, and that
 * drops a carriage return or a line feed; the global agent `node:http` builds when the child loads it (this module
 * imports it) reads the http pair alone, as written, and refuses one there - as `unusableProxy` does for all four. Read
 * so for all four, an HTTPS_PROXY ending in a carriage return (a CRLF env file, PowerShell's `Get-Content -Raw`) that
 * Node's fetch used was left off, and the keyless route went direct around a proxy that worked (the phase-2 review of
 * the transports, round 3, 2026-11-15, F8). `node:https`, which reads the https pair as written, no such child loads; a
 * command that fetches in its own process is judged by `unusableProxy` (`envProxyPlan`).
 */
export function unusableForFetch(env = process.env) {
  for (const [lower, upper] of [['https_proxy', 'HTTPS_PROXY'], ['http_proxy', 'HTTP_PROXY']]) {
    const name = env[lower] ? lower : env[upper] ? upper : null;
    if (!name) continue;
    const read = upper === 'HTTPS_PROXY' ? withoutLineEnds(env[name]) : env[name];
    if (!usableProxyUrl(read)) return spelledAs(env, name);
  }
  return null;
}

/**
 * The spelling Node would accept, for a message. A bare host:port gains http://, as curl reads
 * it; anything else gets a template. Never echoes a value that could hold a password.
 */
export function proxySpelling(value) {
  const bare = String(value ?? '').trim().replace(/\/$/, '');
  return /^[\w.-]+:\d+$/.test(bare) ? `http://${bare}` : 'http://host:port';
}

const MiB = 1024 * 1024;

/**
 * The largest page a transport keeps (ADR-0082). A body past it is refused by name, never
 * kept cut short: a truncated HTML document is not the page, and its hash proves nothing.
 */
export const MAX_PAGE_BYTES = 16 * MiB;

/**
 * The most any vendor child may print. spawnSync's default is 1 MiB, so a page a little
 * over that failed with "spawnSync ... ENOBUFS" - and a Firecrawl scrape that large was paid
 * for and lost. JSON escaping can grow a body up to sixfold, so this leaves the page
 * limit room while still bounding what the parent holds.
 */
export const CHILD_OUTPUT_LIMIT = 8 * MAX_PAGE_BYTES;

/**
 * The charset a Content-Type declares, lower-cased and unquoted - '' when it declares none.
 * `text/html; charset="ISO-8859-1"` and `text/html;CHARSET=iso-8859-1` both read iso-8859-1.
 */
export function charsetOf(contentType) {
  const match = /;\s*charset\s*=\s*("([^"]*)"|'([^']*)'|([^;\s]*))/i.exec(String(contentType ?? ''));
  // A stray quote (`charset="utf-8`, unbalanced) is not part of the label (2026-10-03).
  return (match ? (match[2] ?? match[3] ?? match[4]) : '').replace(/^["']+|["']+$/g, '').trim().toLowerCase();
}

/**
 * The decoder for a body: `{ decoder, charset, fallback }`, where `charset` is the encoding
 * actually used and `fallback` is '' or a sentence saying why the text is not known to be
 * the body as the server meant it.
 *
 * Found 2026-10-03 (output-reliability audit, G7): every body was decoded as UTF-8 whatever
 * Content-Type said, so a `charset=windows-1252` page holding byte 0x80 came back with
 * U+FFFD where the euro sign was - silently, and the capture's hash then proved a page the
 * server never sent. The rules, in this order (the later ones from the review of that fix,
 * the same day):
 *  - a byte-order mark outranks the header: a UTF-8 or UTF-16 BOM is the file saying what
 *    it is, and a server that mislabels a BOM'd file is common; the decoder drops the mark.
 *  - a label TextDecoder does not know (it knows the WHATWG labels - windows-1252,
 *    iso-8859-1, shift_jis, ... - on a Node built with full ICU, as Node 22+ is) means the
 *    body is read as UTF-8, the only honest choice left; that is a named fallback when a byte
 *    outside ASCII is present, and an exact reading when none is.
 *  - a UTF-8 label, or none, reads as UTF-8, as it always did; bytes that are not valid UTF-8
 *    under it are a named fallback, because a page that names its charset only in a <meta>
 *    tag arrives exactly so, and U+FFFD where its euro sign was is not the page.
 *  - a UTF-16 label over a body with no NUL byte is not believed: UTF-16 text of any page
 *    holds one for every ASCII character, and an 8-bit body read as UTF-16 is CJK garbage
 *    from end to end. Such a body is read as UTF-8 - exact when it is valid UTF-8, a named
 *    fallback when it is not.
 *  - a legacy label over bytes that form valid UTF-8 is read as UTF-8: a server default of
 *    iso-8859-1 in front of files written as UTF-8 is the common misconfiguration, and bytes
 *    outside ASCII that form valid UTF-8 are almost never intended as Latin-1 text. The
 *    declared charset decides only bytes that are not valid UTF-8, which is the legacy page
 *    the declaration exists for.
 */
/** Any byte outside ASCII - the only bodies whose charset changes what they say. */
function hasHighByte(bytes) {
  for (let i = 0; i < bytes.length; i += 1) if (bytes[i] >= 0x80) return true;
  return false;
}

/** Any NUL byte - which UTF-16 text of a page cannot avoid, and 8-bit text never holds. */
function hasNul(bytes) {
  for (let i = 0; i < bytes.length; i += 1) if (bytes[i] === 0) return true;
  return false;
}

function validUtf8(bytes) {
  try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); return true; } catch { return false; }
}

const utf8Reading = (fallback = '') => ({ decoder: new TextDecoder('utf-8'), charset: 'utf-8', fallback });

/** Any byte from 0x80 to 0x9F: where windows-1252 has the euro sign, the curly quotes and the dashes, and Latin-1 controls. */
function hasC1Byte(bytes) {
  for (let i = 0; i < bytes.length; i += 1) if (bytes[i] >= 0x80 && bytes[i] <= 0x9F) return true;
  return false;
}

/**
 * `version` is the Node whose TextDecoder decodes (`nodeDecodesWindows1252`, the rule doctor's `nodeLine` reads): on a
 * build that reads windows-1252 as Latin-1, a body the windows-1252 decoder reads that holds a byte from 0x80 to 0x9F is
 * a named fallback, so the keyless capture is graded partial. Doctor failed such a build, and nothing else asked: the
 * keyless route kept a windows-1252 page with control characters where its euro signs and dashes stood, graded full,
 * under auto-collect too, which runs no doctor (the phase-2 review of the transports, round 4, 2026-11-26, F2; ADR-0159,
 * amended). The bytes are still decoded by Node's decoder: no table of the kit's own (ADR-0159's rejected alternative).
 */
export function decoderFor(contentType, bytes, who = 'the body', version = process.versions.node) {
  const b = bytes ?? [];
  // The mark outranks the label, as a browser reads it; bytes after it that are not UTF-8 are named as the UTF-8
  // branch names them. They had been read as U+FFFD with no fallback, graded full - a windows-1252 page carrying a
  // stray mark (the phase-2 review of the transports, round 2, 2026-11-14, F16).
  if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) {
    return utf8Reading(validUtf8(b) ? ''
      : `${who} begins with a UTF-8 byte-order mark but holds bytes that are not valid UTF-8 - decoded as UTF-8, so those read as U+FFFD`);
  }
  if (b[0] === 0xFF && b[1] === 0xFE) return { decoder: new TextDecoder('utf-16le'), charset: 'utf-16le', fallback: '' };
  if (b[0] === 0xFE && b[1] === 0xFF) return { decoder: new TextDecoder('utf-16be'), charset: 'utf-16be', fallback: '' };
  const declared = charsetOf(contentType);
  let decoder;
  try {
    decoder = new TextDecoder(declared || 'utf-8');
  } catch {
    return utf8Reading(hasHighByte(b)
      ? `${who} declares charset "${declared}", which TextDecoder does not know - decoded as UTF-8, so bytes outside ASCII may read as U+FFFD`
      : '');
  }
  if (decoder.encoding === 'utf-8') {
    return utf8Reading(hasHighByte(b) && !validUtf8(b)
      ? `${who} ${declared ? `declares charset "${declared}"` : 'declares no charset'} but holds bytes that are not valid UTF-8 - decoded as UTF-8, so those read as U+FFFD`
      : '');
  }
  if (decoder.encoding.startsWith('utf-16') && !hasNul(b)) {
    return utf8Reading(hasHighByte(b) && !validUtf8(b)
      ? `${who} declares charset "${declared}" but holds no NUL byte, which UTF-16 text of a page cannot avoid - decoded as UTF-8, so bytes outside ASCII may read as U+FFFD`
      : '');
  }
  if (hasHighByte(b) && validUtf8(b)) return utf8Reading();
  if (decoder.encoding === 'windows-1252' && hasC1Byte(b) && !nodeDecodesWindows1252(version)) {
    const read = declared === 'windows-1252' ? '' : ', read as windows-1252,';
    return { decoder, charset: decoder.encoding, fallback: `${who} declares charset "${declared}"${read} and node ${version} decodes windows-1252 as Latin-1 `
      + '(nodejs/node#60888) - its bytes 0x80 to 0x9F, where the euro sign, the curly quotes and the dashes stand, read as control characters' };
  }
  return { decoder, charset: decoder.encoding, fallback: '' };
}

/**
 * A response body as text, with how it was read: `{ text, charset, fallback }` (see
 * `decoderFor`). Refused once it passes MAX_PAGE_BYTES (ADR-0082): declared too large by
 * Content-Length, or found so while reading - a chunked answer declares nothing. Every
 * transport child reads through this; `response.text()` held any body whole. `who` names
 * the body in the refusal and in the fallback.
 */
export async function boundedBody(response, who) {
  const bytes = await boundedBytes(response, who);
  const { decoder, charset, fallback } = decoderFor(response.headers.get('content-type'), bytes, who);
  // `bytes`: how many arrived, after fetch's own decoding - what a 206's range is held to (`partialContentReason`) when
  // the body came with no content coding; a coded one has no count the range's bytes can be held to (`transitReasons`).
  return { text: decoder.decode(bytes), charset, fallback, bytes: bytes.length };
}

async function boundedBytes(response, who) {
  const tooLarge = () => new Error(`${who} is larger than ${MAX_PAGE_BYTES / MiB} MiB - not read (ADR-0082)`);
  if (Number(response.headers.get('content-length')) > MAX_PAGE_BYTES) {
    await response.body?.cancel();
    throw tooLarge();
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_PAGE_BYTES) throw tooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** A byte range as RFC 9110 (14.4) writes it in Content-Range: first-last/total, the total `*` when unknown. */
const BYTE_RANGE = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i;

/**
 * Why a body the server answered `206 Partial Content` is not known to be the page, or '' when the status is not 206,
 * or the body is shown to be every byte of the page: a Content-Range of a known total from its first byte to its last
 * AND `bodyBytes`, the bytes the route read, that total (the fresh-eyes review of the transport fixes, 2026-11-09, F2;
 * ADR-0246). The range alone had decided: `bytes 0-11872/11873` over 3,957 bytes was graded full (the phase-2 review of
 * the transports, round 2, 2026-11-14, F7). `contentRange` null is a route that does not report the header - the
 * Firecrawl CLI's payload carries the status alone (the same review, F17). No route asks for a range, and `response.ok`
 * is true for any 2xx. A range is named only as RFC 9110 writes one, so a server's own text never reaches the grade.
 * One rule for every route: the keyless child counts the bytes it read, the browser route the bytes Chromium's net log
 * says it read, and the Firecrawl route has no count. The count is of the bytes as they arrived, the side a range counts
 * (RFC 9110, 14.4): for a body sent with a content coding the browser route counts them before its decoder, and the
 * keyless route, which reads them after fetch decoded them, gives none (the phase-2 review of the transports, round 3,
 * 2026-11-15, F4). Here, not in http-transport.mjs, so firecrawl.mjs shares it with no import cycle.
 */
export function partialContentReason(statusCode, contentRange, bodyBytes = null) {
  if (Number(statusCode) !== 206) return '';
  const said = (named) => `the server answered 206 Partial Content${named} - the body is part of the page, not known to be the whole`;
  if (contentRange === null) return said(' (its Content-Range is not reported)');
  const range = String(contentRange ?? '').trim();
  const bytes = BYTE_RANGE.exec(range);
  if (bytes && Number(bytes[1]) === 0 && bytes[3] !== '*' && Number(bytes[2]) + 1 === Number(bytes[3])) {
    if (Number.isFinite(bodyBytes) && bodyBytes === Number(bytes[3])) return '';
    return said(Number.isFinite(bodyBytes) ? ` (Content-Range: ${range}, but ${bodyBytes} bytes arrived)` : ` (Content-Range: ${range}, and the bytes that arrived were not counted)`);
  }
  return said(bytes ? ` (Content-Range: ${range})` : range ? ' with a Content-Range that does not parse' : ' with no Content-Range');
}

/**
 * A response body read as UTF-8, whatever Content-Type says, for a caller that parses the
 * body rather than keeps it: the JSON answers of SerpAPI, SearXNG and the Wayback Machine,
 * which RFC 8259 makes UTF-8. The G7 change had this read through `decoderFor` for a day,
 * so a legacy label on a JSON answer changed how it was parsed; the review of that fix
 * (2026-10-03) returned it to the reading its callers had always had. A caller whose body
 * becomes a capture reads `boundedBody` and records the fallback (the keyless child does).
 */
export async function boundedText(response, who) {
  return new TextDecoder().decode(await boundedBytes(response, who));
}

/** A sentence naming a child's output overflow, or null when that is not what happened. */
export function outputOverflow(result, who) {
  if (result?.error?.code !== 'ENOBUFS') return null;
  return `${who} printed more than ${CHILD_OUTPUT_LIMIT / MiB} MiB - the answer was abandoned rather than kept in part (ADR-0082)`;
}

/**
 * The environment for a child process that fetches: `env`, plus the one flag that makes the
 * child's built-in fetch use a configured proxy. A Node that predates the flag ignores it,
 * so setting it costs nothing there.
 *
 * Found 2026-09-26 in a cloud container, Node 22.22.2: a GitHub API page that curl fetched
 * through the proxy came back HTTP 403, GitHub's unauthenticated rate limit, because going
 * around the proxy lost the authentication the proxy adds. On a network that allows traffic
 * only through the proxy, the same bypass fails earlier, at the connection. Either way the
 * error names no proxy. An operator who set NODE_USE_ENV_PROXY themselves - even to 0 -
 * decided, and is not overruled. A value the child's Node would refuse leaves the flag off,
 * judged as that child reads it (`unusableForFetch`).
 */
export function fetchEnv(env = process.env) {
  if (env.NODE_USE_ENV_PROXY !== undefined) return env;
  if (!proxyVariable(env) || unusableForFetch(env)) return env;
  return { ...env, NODE_USE_ENV_PROXY: '1' };
}

export const INTERNAL_REDIRECTS_VARIABLE = 'FETCHPROOF_ALLOW_INTERNAL_REDIRECTS';

/**
 * The operator's internal-network posture, read once for both transports (#290):
 * `{ value, problem }`. Exactly `1` lifts the check (ADR-0110, ADR-0118), exactly `0` is the
 * explicit refusal (ADR-0155), unset leaves the choice to the URL asked for (`undefined`).
 * Anything else is `false` with a named problem - the restrictive reading ADR-0121 gives a
 * posture value that cannot be read as typed. `=false`, `=no`, `=off` and `= 0` had all read
 * as unset, which fetches an internal URL the plan names: the operator closed the network
 * and it stayed open, and nothing said so.
 */
export function internalRedirectsSetting(env = process.env) {
  const raw = env[INTERNAL_REDIRECTS_VARIABLE];
  if (raw === undefined) return { value: undefined, problem: null };
  if (raw === '1' || raw === '0') return { value: raw === '1', problem: null };
  return {
    value: false,
    problem: `${INTERNAL_REDIRECTS_VARIABLE}=${JSON.stringify(String(raw).slice(0, 40))} is not a value the kit reads (1 or 0) - resolved to 0 (refuse) until it is fixed`,
  };
}

// Whoever started this process chose at startup: the variable (even set to 0) or the flag,
// on the command line or in NODE_OPTIONS. The flag wins over the variable (E-02). Either
// way the choice is theirs. Our own restart sets the variable, so it cannot loop.
function proxyChosen(env, execArgv) {
  return envProxyChoice({ env, execArgv }) !== null;
}

/** The operator's startup choice: true/false when set, null when unspecified. */
export function envProxyChoice({ env = process.env, execArgv = process.execArgv } = {}) {
  const flag = /(^|\s)--(no-)?use-env-proxy(?=\s|=|$)/g;
  // NODE_OPTIONS is read first; command-line flags override it. The final flag wins.
  const selected = [...`${env.NODE_OPTIONS ?? ''} ${execArgv.join(' ')}`.matchAll(flag)].at(-1);
  if (selected) return !selected[2];
  return env.NODE_USE_ENV_PROXY === undefined ? null : env.NODE_USE_ENV_PROXY === '1';
}

/**
 * How THIS process's own fetch reaches a configured proxy:
 *   'none'         no proxy, or the choice was made at startup
 *   'invalid'      a proxy value Node cannot use: turning it on would crash every fetch, so
 *                  requests go direct, as they did before (unusableProxy) - or a SOCKS proxy,
 *                  which the kit leaves off by choice (`SOCKS`)
 *   'set'          Node 24.14+ and 25.4+: http.setGlobalProxyFromEnv() turns it on in place (E-03)
 *   'reexec'       Node 22.21+ and 24.0-24.13: only the startup flag exists, so the command
 *                  starts again with it
 *   'unsupported'  older: nothing can; the command says so, and so does doctor
 */
export function envProxyPlan({
  env = process.env,
  version = process.versions.node,
  execArgv = process.execArgv,
  setGlobal = http.setGlobalProxyFromEnv,
} = {}) {
  if (!proxyVariable(env) || proxyChosen(env, execArgv)) return 'none';
  if (unusableProxy(env)) return 'invalid';
  if (typeof setGlobal === 'function') return 'set';
  return nodeHonoursEnvProxy(version) ? 'reexec' : 'unsupported';
}

/**
 * Make this process's own fetch use a configured proxy. Called by every command that fetches
 * in its own process, before its first request: collect-remote, disclosure, mcp-server.
 *
 * Resolves with the plan it followed. For 'reexec' it never resolves: the command runs again
 * as a child with the flag, on the same standard streams (an MCP client keeps talking to the
 * same pipes), and this process forwards stop signals and leaves with the child's exit code.
 */
export function honourEnvProxy({
  env = process.env,
  version = process.versions.node,
  execArgv = process.execArgv,
  argv = process.argv,
  execPath = process.execPath,
  setGlobal = http.setGlobalProxyFromEnv,
  spawn = spawnChild,
  exit = (code) => process.exit(code),
  stderr = process.stderr,
  signals = process,
} = {}) {
  const plan = envProxyPlan({ env, version, execArgv, setGlobal });
  if (plan === 'set') setGlobal(env);
  if (plan === 'invalid') {
    const name = unusableProxy(env);
    const { fix, problems } = proxyRemedy(env[name], name);
    const Fix = `${fix[0].toUpperCase()}${fix.slice(1)}`;
    // In the https pair a line end is the command's to leave off: Node's own setup refuses it from 24.14 on the 24 line
    // and on 26, while on 22 and 24.0 to 24.13 the restart under the switch would read past it - "Node refuses" was
    // untrue there (the phase-2 review of the transports, round 4, 2026-11-26, F6). So there the why is the cause past
    // the line end, as doctor gives it, the fix still every step (F9), and a line end alone is said to be the command's.
    // A SOCKS proxy is left off by the kit's choice (F5).
    const why = proxyRemedy(env[name], name, { pastLineEnds: /^https_proxy$/i.test(name) })?.why;
    stderr.write(!why
      ? `${name} holds a carriage return or a line feed, which a command leaves off when it sets up its own proxy (Node refuses it there from 24.14 on the 24 line, and on 26), so requests go direct. ${Fix}.\n`
      : problems.includes('socks')
        ? `${name} names a SOCKS proxy, which the kit leaves off (${why}), so requests go direct. ${Fix}.\n`
        : `${name} is not a proxy URL Node can use (${why}), so requests go direct. ${Fix}.\n`);
  }
  if (plan === 'unsupported') {
    stderr.write(`${proxyVariable(env)} is set, but node ${version} cannot send its requests through a proxy, `
      + `so they go direct. ${INSTALL_STATED_FLOOR[0].toUpperCase()}${INSTALL_STATED_FLOOR.slice(1)}.\n`);
  }
  if (plan !== 'reexec') return Promise.resolve(plan);

  return new Promise(() => {
    // Node 22 prints "EnvHttpProxyAgent is experimental" on every run once the flag is on.
    // True, and noise on every command the operator reads; only that code is silenced.
    const child = spawn(execPath, ['--disable-warning=UNDICI-EHPA', ...execArgv, ...argv.slice(1)], {
      stdio: 'inherit',
      env: { ...env, NODE_USE_ENV_PROXY: '1' },
      windowsHide: true,
    });
    for (const signal of ['SIGINT', 'SIGTERM']) signals.on(signal, () => child.kill(signal));
    child.on('error', (error) => {
      stderr.write(`could not start again with the proxy turned on: ${error.message}\n`);
      exit(3);
    });
    child.on('exit', (code) => exit(code ?? 1));
  });
}

/**
 * The Node line as doctor reports it: `pass`, `warn` or `fail`, with the reason.
 * Below the floor the READMEs state (`STATED_NODE_FLOOR`) it fails: a build that loses
 * windows-1252 - 22.13.0 to 22.22.0, 24.0.0 to 24.13.0, and on the odd lines 23.4.0 on and 25.0
 * to 25.3 - for the defect it carries (ADR-0159), any other for being below that floor, which
 * it names (ADR-0230). `checkNode`'s major 22 is the lower floor a command refuses to start
 * below. An odd line below 27 is never LTS and ends six months after it starts (E-01) - 23 and
 * 25 are already end-of-life. From 27 every line goes LTS, so the rule stops there.
 */
export function nodeLine(version = process.versions.node) {
  const { major } = nodeParts(version);
  if (!Number.isFinite(major)) return { level: 'fail', detail: `could not read a Node version from ${JSON.stringify(version)}`, fix: '' };
  // The floor the READMEs state, not "22 or newer": a reader who installed 22.0 on those words
  // would be failed by the next run of doctor (ADR-0230).
  if (major < REQUIRED_NODE_MAJOR) {
    return { level: 'fail', detail: `node ${version} is below the floor this kit states, ${STATED_NODE_FLOOR}`, fix: INSTALL_STATED_FLOOR };
  }
  // A Node that cannot keep a euro sign is not one the kit can collect on, on any line (ADR-0159).
  if (!nodeDecodesWindows1252(version)) {
    return {
      level: 'fail',
      detail: `node ${version} decodes windows-1252 pages as Latin-1 (nodejs/node#60888): a page's euro signs, curly quotes and dashes would be captured as control characters, with no warning`,
      fix: INSTALL_STATED_FLOOR,
    };
  }
  // Below the floor the READMEs state, a 22 that keeps its euro signs fails as well: CI runs the
  // suite on the newest 22 only. The line had failed a 22 only for the defect above, so doctor
  // said READY on 22.0.0 to 22.12.0 - 22.0 and 22.1 among them, which lack `zlib.crc32`, so that
  // every ZIP read would throw there until the reader carried a table (the review of #442,
  // finding 1; ADR-0200, ADR-0230).
  if (belowStatedFloor(version)) {
    return {
      level: 'fail',
      detail: `node ${version} is below the floor this kit states, ${STATED_NODE_FLOOR}: CI tests the newest 22.x, not this build`,
      fix: INSTALL_STATED_FLOOR,
    };
  }
  if (major % 2 === 1 && major < 27) {
    return {
      level: 'warn',
      detail: `node ${version} is an odd-numbered line: never LTS, and end-of-life six months after release`,
      fix: 'move to Node 24.13.1 or newer on the 24 line, or Node 26',
    };
  }
  return { level: 'pass', detail: `node ${version}`, fix: '' };
}

/** `{ ok, detail }` - ok when git is on PATH and answers. Only for commands that use it. */
export function checkGit({ run = spawnSync } = {}) {
  const probe = run('git', ['--version'], { encoding: 'utf8', timeout: 20_000, windowsHide: true });
  if (probe.error || probe.status !== 0) {
    return { ok: false, detail: 'git is not on PATH, or did not answer --version', fix: 'install Git from git-scm.com, then reopen the terminal' };
  }
  return { ok: true, detail: String(probe.stdout).trim() };
}

/**
 * `{ ok, detail, exe }` - ok when a python new enough for the conformance runners answers;
 * `exe` names it (`python3` or `python`), so a caller can run the one this chose.
 */
export function checkPython({ run = spawnSync } = {}) {
  // Keeps looking after an old interpreter. `python` is an ALIAS on most hosts, and on a
  // great many it still points at 2.7 or an old 3.x while `python3` is the real one - the
  // single most common layout on Linux and older macOS.
  //
  // The first version of this returned failure the moment it found an old `python`, so a
  // host with python 2.7 AND python3 3.12 was rejected for having no usable Python while
  // a usable Python sat one name away. The old interpreter is remembered only so the
  // message can say what was actually found, rather than the less useful "no python".
  let rejected = null;
  for (const exe of ['python3', 'python']) {
    const probe = run(exe, ['--version'], { encoding: 'utf8', timeout: 20_000, windowsHide: true });
    if (probe.error || probe.status !== 0) continue;
    const text = `${probe.stdout ?? ''}${probe.stderr ?? ''}`.trim();   // 3.x prints to stdout, 2.x to stderr
    const match = text.match(/(\d+)\.(\d+)(?:\.(\d+))?/);
    // No version in the output is not a usable interpreter: it was accepted ("proceeding")
    // until 2026-09-28, so a stub or wrapper that exits 0 failed later, in the conformance
    // tests, far from the cause (Arena break test 13). It is remembered like an old one.
    if (!match) {
      rejected ??= {
        ok: false,
        detail: `${exe} --version printed ${JSON.stringify(text.slice(0, 80))}, which is not a version`,
        fix: `check what \`${exe}\` on PATH is, or install Python ${PYTHON_FLOOR}+ from python.org`,
      };
      continue;
    }
    const [major, minor] = [Number(match[1]), Number(match[2])];
    if (major > REQUIRED_PYTHON.major || (major === REQUIRED_PYTHON.major && minor >= REQUIRED_PYTHON.minor)) {
      return { ok: true, exe, detail: `${exe} ${match[0]}` };
    }
    rejected ??= {
      ok: false,
      detail: `${exe} ${match[0]}; the conformance runners need ${REQUIRED_PYTHON.major}.${REQUIRED_PYTHON.minor}+`,
      fix: `install Python ${PYTHON_FLOOR}+ from python.org, then reopen the terminal`,
    };
  }
  return rejected ?? {
    ok: false,
    detail: 'no python on PATH',
    fix: `install Python ${PYTHON_FLOOR}+ from python.org; only the cross-language conformance runners need it`,
  };
}

/**
 * Ask for what this command uses, and stop with a named error if the host cannot provide
 * it. Returns the resolved report so a caller can print it.
 *
 * Exit code 3 is distinct on purpose: a prerequisite failure is not a product failure and
 * a script should be able to tell them apart without reading prose. `run` is the tests' seam, as
 * `checkGit`'s and `checkPython`'s is.
 */
export function requireRuntime({ node = true, git = false, python = false, run = spawnSync,
  exit = (code) => process.exit(code), write = (text) => process.stderr.write(text) } = {}) {
  const checks = [];
  if (node) checks.push(['node', checkNode()]);
  if (git) checks.push(['git', checkGit({ run })]);
  if (python) checks.push(['python', checkPython({ run })]);

  const failed = checks.filter(([, result]) => !result.ok);
  if (failed.length) {
    write(`this host cannot run that command:\n${failed.map(([name, r]) => `  ${name}: ${r.detail}\n    ${r.fix ?? ''}`).join('\n')}\n`);
    exit(3);
  }
  return Object.fromEntries(checks.map(([name, result]) => [name, result.detail]));
}

/**
 * What falling back onto a fetch provider's own search costs, in words (2026-09-30).
 *
 * The fallback line said "this spends fetch credits" whatever the fetch side was, including
 * the keyless and browser transports, which have no meter. Only those two are named free: a
 * fetch provider the kit does not know may be metered, so it keeps the warning.
 */
export const FREE_FETCH_TRANSPORTS = Object.freeze(['http-keyless', 'browser']);
export function fallbackCost(name) {
  return FREE_FETCH_TRANSPORTS.includes(name) ? `free on ${name}, which has no meter` : 'this spends fetch credits';
}

/** The search providers that charge nothing for a search (ADR-0300). One the kit does not know may, so it is counted. */
export const FREE_SEARCH_PROVIDERS = Object.freeze(['http-keyless', 'searxng']);

/**
 * By this variable auto-collect tells the child it starts that it reads a count of searches in the report. A panel left running
 * while the kit under it was updated does not set it: its child sends the report that panel knows, where one with a field more
 * would be refused whole, and the request failed for it (ADR-0300).
 */
export const ACCOUNTS_SEARCHES = 'FETCHPROOF_ACCOUNTS_SEARCHES';

/**
 * Send the collection accounting on auto-collect's private channel (ADR-0149), when it is open:
 * resolves null once sent, or the error. Waits for the callback and the channel's closure before
 * the caller's explicit exit. The parent still requires actual receipt and validation; this
 * callback is not its acknowledgment. `searches` are those asked of a provider that may charge for one.
 */
export function sendAccounting({ spent, stoppedOn = '', searches }) {
  if (typeof process.send !== 'function') return Promise.resolve(null);
  const report = { type: 'fetchproof-accounting', spent, stoppedOn, ...(process.env[ACCOUNTS_SEARCHES] === '1' ? { searches } : {}) };
  return new Promise((resolve) => {
    if (!process.connected) { resolve(new Error('IPC channel is closed')); return; }
    let callbackRan = false;
    let error = null;
    const disconnected = () => resolve(error ?? (callbackRan ? null : new Error('IPC channel closed before the accounting send callback')));
    process.once('disconnect', disconnected);
    const closeChannel = () => {
      if (!process.connected) {
        process.removeListener('disconnect', disconnected);
        disconnected();
        return;
      }
      try { process.disconnect(); } catch (err) {
        process.removeListener('disconnect', disconnected);
        resolve(error ?? err);
      }
    };
    try {
      process.send(report, (err) => {
        callbackRan = true;
        error = err ?? null;
        closeChannel();
      });
    } catch (err) {
      error = err;
      closeChannel();
    }
  });
}

/** A URL cut to its host, so a query string - a key - and a password never ride along. */
const hostOnly = (text) => String(text).replace(/https?:\/\/[^\s)'"]+/g, (u) => { try { return new URL(u).host; } catch { return 'a URL'; } });

/**
 * A failed fetch in words: Node's `fetch failed` plus the reason it keeps on `err.cause` -
 * `getaddrinfo ENOTFOUND host`, `ECONNREFUSED`, `redirect count exceeded` (found 2026-09-30:
 * an offline machine, a mistyped host and a refused port all read "fetch failed"). A URL is
 * cut to its host wherever it appears, in the cause OR in the failure's own message, so a
 * query string - a key - never rides along.
 *
 * The message was returned verbatim until 2026-10-01, on the reasoning that the URL worth
 * cutting was the one in the cause. Node throws some fetch refusals with NO cause and the
 * whole URL in the message - `Request cannot be constructed from a URL that includes
 * credentials: http://user:pass@host/?api_key=...`, `Failed to parse URL from ...` - so a
 * signed or credential-bearing URL in a plan was printed to the terminal and written into
 * `research/raw/.fetches.jsonl` as that entry's error: nine copies of one token, in the one
 * directory `doctor`'s secret scan excludes by design (found 2026-10-01, break-test).
 *
 * The reason is every level of the cause chain, outermost first, a few deep: a proxy that refuses the kit's tunnel -
 * a 407 for a wrong password, a 403, a 502 - is undici's RequestAbortedError "Proxy response (407) !== 200 when HTTP
 * Tunneling" under fetch's own "Request was cancelled.", and one level read every such failure, on every fetch child,
 * as "fetch failed (Request was cancelled.)", naming no proxy and no status (the phase-2 review of the transports,
 * round 4, 2026-11-26, F10; undici's proxy-agent.js and fetch's makeAppropriateNetworkError, which keeps the error as
 * its cause, in the undici of Node v22.22.1, v24.20.0 and v26.0.0, read 2026-11-26).
 */
export function fetchFailure(err) {
  const message = String(err?.message ?? err);
  const said = [];
  let cause = err?.cause;
  for (let depth = 0; cause && depth < FAILURE_CAUSE_DEPTH; depth += 1, cause = cause.cause) {
    const first = Array.isArray(cause.errors) ? cause.errors[0] : null;
    const words = String(cause.message || cause.code || first?.message || first?.code || '').trim();
    if (words && !said.includes(words) && !message.includes(words)) said.push(words);
  }
  if (!said.length) return hostOnly(message);
  // A level's closing full stop gives way to the colon that joins it to the next.
  return `${hostOnly(message)} (${hostOnly(said.map((words, i) => (i < said.length - 1 ? words.replace(/\.$/, '') : words)).join(': '))})`;
}

/** How deep `fetchFailure` reads a cause chain: undici puts a proxy's refusal two levels down. */
const FAILURE_CAUSE_DEPTH = 4;

// ---------------------------------------------------------------- another program's words, recorded
//
// What a child process, a vendor CLI, a browser or a server says becomes the kit's own text - a ledger entry's
// `error`, the timeline, research/witnesses.jsonl, a line of output - at the boundary where the kit reads it. That
// boundary is where a secret is taken out, by one rule: Node quotes a proxy value it refuses whole, password and
// all, and the keyless child's stderr was recorded raw (the phase-2 review of the transports, round 2, 2026-11-14,
// F1). Each route's reader of another program's words calls `withoutSecrets` with the environment it gave that
// program; a page's own bytes, the capture, are never rewritten.

/** A variable whose name says it holds a secret: a key, a token, a password. */
const SECRET_NAME = /(?:^|_)(?:API_?KEY|KEY|TOKEN|SECRET|PASSWORD|PASSWD|PASS|CREDENTIALS?|AUTH)(?:_|$)/i;
/** Shorter than this, a value is not replaced on its own, as `serpapi.redact` refuses a short key: replacing two
 * characters everywhere hides more than it protects. A credential inside a URL is taken out at any length. */
const SECRET_MIN = 8;

/**
 * The credential a URL-shaped value carries, as written and decoded: the user and password, and the password - or,
 * where there is none, the user name, which is then the secret: a token sent as the Basic user, `token:` as much as
 * `token` (the phase-2 review of the transports, round 3, 2026-11-15, F1).
 */
function credentialsIn(value) {
  const text = String(value);
  const authority = text.replace(/^[a-z][a-z\d+.-]*:\/\//i, '').split(/[/?#]/)[0];
  const at = authority.lastIndexOf('@');
  if (at <= 0) return [];
  const userinfo = authority.slice(0, at);
  const colon = userinfo.indexOf(':');
  const decode = (part) => { try { return decodeURIComponent(part); } catch { return part; } };
  const secret = colon === -1 ? userinfo : userinfo.slice(colon + 1) || userinfo.slice(0, colon);
  return [userinfo, decode(userinfo), secret, decode(secret)];
}

/**
 * Every secret value `env` holds, longest first: a proxy variable's credential, a credential in any value that is a
 * URL, and the value of a variable whose name says it is a secret (`SECRET_NAME`). Each at least SECRET_MIN long.
 * A value carrying a credential is a secret whole as well, as written: Node quotes a proxy value it cannot parse as
 * it stands, and a password holding a `/` or a space is no URL credential the rule above can find in it.
 */
function secretsIn(env) {
  const found = new Set();
  for (const [name, raw] of Object.entries(env ?? {})) {
    if (typeof raw !== 'string' || !raw) continue;
    const proxy = PROXY_VARIABLES.some((v) => v.toLowerCase() === name.toLowerCase());
    if ((proxy || raw.includes('://')) && raw.includes('@')) {
      found.add(raw);
      found.add(raw.trim());
      for (const part of credentialsIn(raw.trim())) found.add(part);
    }
    if (SECRET_NAME.test(name)) found.add(raw.trim());
  }
  return [...found].filter((part) => part.length >= SECRET_MIN).sort((a, b) => b.length - a.length);
}

/**
 * `text` with the secrets of `env` taken out: a URL's credential removed - `//user:password@host` reads `//host`, up to
 * the last `@` before the host - and then every secret value the environment holds (`secretsIn`) replaced by
 * `<redacted>`, wherever it stands. For another program's words, never for a page's bytes.
 */
export function withoutSecrets(text, env = process.env) {
  let out = String(text ?? '').replace(/\/\/[^\s/?#]*@/g, '//');
  for (const secret of secretsIn(env)) out = out.split(secret).join('<redacted>');
  return out;
}

/**
 * The line of a dead Node process's stderr that says why it ended: Node's `TypeError [CODE]: ...` line, else its last
 * line but the version banner and the braces of a printed error - '' when it printed nothing. One line of at most 300
 * characters, read after `withoutSecrets`: the guard child's rule (ADR-0246), now every fetch child's.
 */
export function stderrReason(stderr, env = process.env) {
  const lines = withoutSecrets(stderr, env).split(String.fromCharCode(13)).join('\n').split('\n').map((line) => line.trim()).filter(Boolean);
  const named = lines.find((line) => /^\[?[\w$.]*(?:Error|Exception|Rejection)\b[^:]*:/.test(line))
    ?? lines.filter((line) => !/^Node\.js v\d/.test(line) && !/^[{}]$/.test(line)).at(-1) ?? '';
  return named.slice(0, 300);
}

/**
 * A fetch child that printed no answer, in words: `who` - "the keyless fetch child" - how it ended, and why
 * (`stderrReason`). Its whole stderr had been the fetch's error: a Node stack of twenty lines, the proxy URL Node
 * refused quoted in it with its password (the phase-2 review of the transports, round 2, 2026-11-14, F1).
 */
export function childEnded(result, who, env = process.env) {
  const how = result?.signal ? `was killed by ${result.signal}` : `exited ${result?.status}`;
  const why = stderrReason(result?.stderr, env);
  return `${who} ${how} without an answer${why ? `: ${why}` : ''}`;
}

/**
 * A request given up on when its budget of `ms` ran out, in the words every fetch child writes
 * (`fetchFailureWithin`) and the keyless parent writes for its own wait.
 */
export function noAnswerWithin(ms) {
  return `no answer within ${ms / 1000}s - the request was abandoned; a retry may succeed`;
}

/**
 * A fetch child's failure in words, its own budget known: `signal` is the child's
 * `AbortSignal.timeout(budget)`. When it has aborted, the request was given up on at that
 * budget - before an answer, or while the body was still arriving - and that is what is said,
 * whatever fetch threw; otherwise `fetchFailure(err)`.
 *
 * Fetch throws the signal's own words, "The operation was aborted due to timeout", which name no
 * budget, and the keyless child passed them on (independent audit 2026-11-04, FP-053 (E-10));
 * so did the SerpAPI, SearXNG and Wayback children, found while fixing it. The signal is asked,
 * not the error, so the words do not hang on how fetch wraps an abort.
 */
export function fetchFailureWithin(err, { signal, budget }) {
  return signal?.aborted ? noAnswerWithin(budget) : fetchFailure(err);
}
