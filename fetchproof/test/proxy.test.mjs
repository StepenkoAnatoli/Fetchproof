// A configured proxy carries every request the kit makes itself.
//
// Node's built-in fetch ignores HTTPS_PROXY unless it is told at startup (NODE_USE_ENV_PROXY=1,
// from 22.21 and 24.0) or, from 24.14 and 25.4, switched on in place with
// http.setGlobalProxyFromEnv() (docs/decisions/2026-09-27-node-support, E-02, E-03). dd7569d
// told the keyless transport's fetch child. Found 2026-09-27: three other paths still went
// around the proxy. They were the SerpAPI child, and the commands that call GitHub in their
// own process: collect-remote, disclosure and the MCP server. Behind a network that allows
// traffic only through a proxy, each failed with an error that named no proxy.
//
// The live tests run a stand-in proxy on loopback, in its own process (the SerpAPI search
// blocks this one in spawnSync), and read back what reached it. It forwards nothing. A tunnel
// to anywhere but loopback is refused, so no request leaves the machine.

import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import { EventEmitter } from 'node:events';
import { test, describe, assert, tempDir, fs, path, KIT_ROOT } from './harness.mjs';
import * as serpapi from '../lib/serpapi.mjs';
import * as searxng from '../lib/searxng.mjs';
import * as witness from '../lib/witness.mjs';
import * as firecrawl from '../lib/firecrawl.mjs';
import httpKeyless from '../lib/http-transport.mjs';
import browser, { renderGuarded } from '../lib/browser-transport.mjs';
import { nodeHonoursEnvProxy, envProxyPlan, envProxyChoice, honourEnvProxy, fetchEnv, PROXY_VARIABLES } from '../lib/runtime.mjs';
import * as runtime from '../lib/runtime.mjs';

describe('proxy');

// ---------------------------------------------------------------- the stand-in proxy

const PROXY_SOURCE = `
import http from 'node:http';
import fs from 'node:fs';

const cfg = JSON.parse(process.argv[2]);
const seen = [];
const record = (entry) => { seen.push(entry); fs.writeFileSync(cfg.recordFile, JSON.stringify(seen)); };

// A plain-http request: absolute-form when a client sends it to a proxy, origin-form when it
// arrives inside a tunnel this server opened. Answered here either way, never forwarded.
const server = http.createServer((req, res) => {
  record({ kind: 'request', url: req.url, host: req.headers.host ?? '' });
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(cfg.body ?? '{}');
});

// A tunnel. To loopback it is served by this same server; anywhere else it is refused. With
// cfg.refuse set ('407 Proxy Authentication Required'), every tunnel is refused with that status.
server.on('connect', (req, socket, head) => {
  record({ kind: 'connect', authority: req.url });
  if (cfg.refuse) { socket.end('HTTP/1.1 ' + cfg.refuse + '\\r\\n\\r\\n'); return; }
  if (/^(127\\.0\\.0\\.1|localhost):/.test(req.url)) {
    socket.write('HTTP/1.1 200 Connection Established\\r\\n\\r\\n');
    if (head && head.length) socket.unshift(head);
    server.emit('connection', socket);
    return;
  }
  socket.end('HTTP/1.1 403 Forbidden\\r\\n\\r\\n');
});

server.listen(0, '127.0.0.1', () => process.stdout.write('PORT ' + server.address().port + '\\n'));
`;

/** `standInProxy({ body })` -> `{ url, seen(), close() }`. `seen()` is what reached it. */
async function standInProxy(config = {}) {
  const dir = tempDir('fp-proxy-standin-');
  const serverFile = path.join(dir, 'proxy.mjs');
  const recordFile = path.join(dir, 'seen.json');
  fs.writeFileSync(serverFile, PROXY_SOURCE);
  const proc = spawn(process.execPath, [serverFile, JSON.stringify({ ...config, recordFile })], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const port = await new Promise((resolve, reject) => {
    let buffered = '';
    const timer = setTimeout(() => reject(new Error('the stand-in proxy never reported a port')), 15_000);
    proc.stdout.on('data', (chunk) => {
      buffered += chunk;
      const match = buffered.match(/PORT (\d+)/);
      if (match) { clearTimeout(timer); resolve(Number(match[1])); }
    });
    proc.on('error', (err) => { clearTimeout(timer); reject(err); });
    proc.on('exit', (code) => { clearTimeout(timer); reject(new Error(`the stand-in proxy exited early (${code})`)); });
  });
  return {
    url: `http://127.0.0.1:${port}`,
    seen: () => {
      try { return JSON.parse(fs.readFileSync(recordFile, 'utf8')); } catch { return []; }
    },
    close: () => { proc.kill(); },
  };
}

// This host's Node. Where it cannot use a proxy at all (22.0-22.20, 23), the SerpAPI test
// asserts that nothing reached the proxy: the limitation doctor warns about, observed. The
// command tests do not spawn there - the command's requests would go straight to GitHub, off
// this machine, from an offline suite - and assert the plan the command would follow instead.
const CAPABLE = nodeHonoursEnvProxy(process.versions.node);
const PROXIED = { HTTPS_PROXY: 'http://127.0.0.1:1' };
const onlyWarns = () => assert.equal(envProxyPlan({ env: PROXIED, execArgv: [] }), 'unsupported',
  `node ${process.versions.node} was judged unable to use a proxy, and yet it would try`);

// Nothing inherited from the machine running the suite: its own proxy settings and NO_PROXY
// would decide the outcome instead of the ones under test.
const hostEnv = (root) => ({
  PATH: process.env.PATH,
  SystemRoot: process.env.SystemRoot,
  HOME: root,
  USERPROFILE: root,
  FETCHPROOF_CONFIG: path.join(root, 'absent.json'),
});

const KEY = ['5', '1', 'd', 'a'].join('') + 'c'.repeat(60);
const PAYLOAD = { search_metadata: { id: 'via-proxy' }, organic_results: [{ position: 1, title: 'A', link: 'https://a.example/1', snippet: 'a' }] };
const GITHUB = 'api.github.com:443';

// ---------------------------------------------------------------- the SerpAPI child

// A loopback port with nothing listening, so an answer can only have come from the proxy.
// Asked of the OS rather than chosen: the first version used port 9, which fetch refuses
// outright ("bad port" - it is on the Fetch standard's blocked list), and read as a bypass.
async function closedPort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test('LIVE: a SerpAPI search goes through the configured proxy', async () => {
  const proxy = await standInProxy({ body: JSON.stringify(PAYLOAD) });
  try {
    const root = tempDir('fp-proxy-serp-');
    const target = `127.0.0.1:${await closedPort()}`;
    const r = serpapi.search('through the proxy', {
      key: KEY, endpoint: `http://${target}/search`, timeout: 15_000,
      env: { ...hostEnv(root), HTTP_PROXY: proxy.url, HTTPS_PROXY: proxy.url },
    });
    const reached = proxy.seen().filter((e) => `${e.url ?? ''} ${e.host ?? ''} ${e.authority ?? ''}`.includes(target));
    if (!CAPABLE) {
      assert.equal(reached.length, 0, `node ${process.versions.node} has no proxy support, yet the proxy saw the search`);
      return;
    }
    assert.ok(reached.length > 0, `the search went around the proxy: ${r.error}`);
    assert.equal(r.ok, true, `the search did not come back through the proxy: ${r.error}`);
    assert.equal(r.results[0].url, 'https://a.example/1');
  } finally {
    proxy.close();
  }
});

// ---------------------------------------------------------------- the commands that call GitHub

function runBin(script, args, env, cwd) {
  return spawnSync(process.execPath, [path.join(KIT_ROOT, 'bin', script), ...args], {
    cwd, env, encoding: 'utf8', timeout: 45_000, windowsHide: true,
  });
}

async function throughProxy(run) {
  const proxy = await standInProxy();
  try {
    const root = tempDir('fp-proxy-bin-');
    const out = await run({ env: { ...hostEnv(root), HTTPS_PROXY: proxy.url }, root });
    return { seen: proxy.seen(), out };
  } finally {
    proxy.close();
  }
}

const tunnelled = (seen) => seen.some((e) => e.kind === 'connect' && e.authority === GITHUB);

test('LIVE: disclosure sends its requests through the configured proxy', async () => {
  if (!CAPABLE) { onlyWarns(); return; }
  const { seen, out } = await throughProxy(({ env, root }) =>
    runBin('disclosure.mjs', ['--repository', 'octo/repo', '--run', '1'], env, root));
  assert.ok(tunnelled(seen), `disclosure went around the proxy (exit ${out.status}): ${out.stderr}`);
  assert.equal(out.status, 3, `the proxy refused every probe, so nothing was measured - not a clean exit 0:\n${out.stdout}`);
});

test('LIVE: collect-remote sends its requests through the configured proxy', async () => {
  if (!CAPABLE) { onlyWarns(); return; }
  const { seen, out } = await throughProxy(({ env, root }) =>
    runBin('collect-remote.mjs', ['--repository', 'octo/repo', '--topic', 'proxy check', '--no-wait'],
      { ...env, FETCHPROOF_GITHUB_TOKEN: 'placeholder-not-a-token' }, root));
  assert.ok(tunnelled(seen), `collect-remote went around the proxy (exit ${out.status}): ${out.stderr}`);
  assert.equal(out.status, 3, 'a refused tunnel is "could not reach GitHub", exit 3');
});

// The MCP server is spoken to on its standard streams, which is also what a restart to turn the
// proxy on has to preserve: the client keeps talking to the same pipes.
async function mcpExchange(env, cwd, requests, lastId) {
  const child = spawn(process.execPath, [path.join(KIT_ROOT, 'bin', 'mcp-server.mjs')], {
    cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  let out = '';
  let err = '';
  child.stderr.on('data', (chunk) => { err += chunk; });
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  const responses = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error(`no answer to request ${lastId}. stderr:\n${err}`)); }, 40_000);
    child.stdout.on('data', (chunk) => {
      out += chunk;
      const parsed = out.split('\n').filter(Boolean).map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);
      if (parsed.some((m) => m.id === lastId)) { clearTimeout(timer); resolve(parsed); }
    });
    exited.then((code) => { clearTimeout(timer); reject(new Error(`the server exited (${code}) before answering. stderr:\n${err}`)); });
    for (const request of requests) child.stdin.write(`${JSON.stringify(request)}\n`);
  });
  child.stdin.end();
  return { responses, stderr: err, code: await exited };
}

test('LIVE: the MCP server sends its requests through the configured proxy, on the same streams', async () => {
  if (!CAPABLE) { onlyWarns(); return; }
  const { seen, out } = await throughProxy(({ env, root }) => mcpExchange(
    { ...env, FETCHPROOF_GITHUB_TOKEN: 'placeholder-not-a-token' }, root,
    [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'proxy-test', version: '0' } } },
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'fetch_corpus', arguments: { repository: 'octo/repo', workflow_run_id: 1 } } },
    ],
    2,
  ));
  const answer = out.responses.find((m) => m.id === 2);
  assert.ok(answer?.result, `no tools/call result: ${JSON.stringify(out.responses)}`);
  assert.equal(answer.result.isError, true, 'GitHub was unreachable through the refusing proxy');
  assert.equal(out.code, 0, `the server did not stop cleanly when its input closed: ${out.stderr}`);
  assert.ok(tunnelled(seen), `the MCP server went around the proxy: ${JSON.stringify(answer.result.content)}`);
});

// ---------------------------------------------------------------- every such command, by construction

// A command that fetches in its own process is one that imports a module whose functions default
// to the global fetch - directly, or through another module that does. Each must turn the
// proxy on before its first request; a new command that forgets is named here.
test('every command that calls the network in its own process turns the proxy on first', () => {
  const lib = path.join(KIT_ROOT, 'lib');
  const read = (file) => fs.readFileSync(file, 'utf8');
  const direct = fs.readdirSync(lib).filter((f) => f.endsWith('.mjs') && /=\s*globalThis\.fetch\b/.test(read(path.join(lib, f))));
  assert.ok(direct.includes('dispatch.mjs') && direct.includes('disclosure.mjs'), `the scan found ${direct.join(', ')}`);
  const importsAny = (source, names) => names.some((n) => source.includes(`/${n}'`));
  const via = fs.readdirSync(lib).filter((f) => f.endsWith('.mjs') && !direct.includes(f) && importsAny(read(path.join(lib, f)), direct));
  const fetchers = [...direct, ...via];

  const bin = path.join(KIT_ROOT, 'bin');
  const commands = fs.readdirSync(bin).filter((f) => f.endsWith('.mjs') && importsAny(read(path.join(bin, f)), fetchers));
  assert.deepEqual(commands.sort(), ['collect-remote.mjs', 'disclosure.mjs', 'mcp-server.mjs'], 'the set of commands this test protects moved');
  for (const command of commands) {
    assert.match(read(path.join(bin, command)), /await honourEnvProxy\(/, `${command} fetches in its own process and never turns the proxy on`);
  }
});

// ---------------------------------------------------------------- the plan, per Node (E-02, E-03)

const planFor = (env, { version = '22.22.2', setGlobal = null, execArgv = [] } = {}) =>
  envProxyPlan({ env, version, setGlobal, execArgv });
const SWITCH = () => () => {};

test('no proxy configured: nothing changes', () => {
  assert.equal(planFor({}), 'none');
  assert.equal(planFor({ NO_PROXY: '*' }, { setGlobal: SWITCH }), 'none', 'NO_PROXY alone configures no proxy');
});

test('a Node that can turn the proxy on in place does; one with only the startup flag starts again with it', () => {
  for (const key of PROXY_VARIABLES) {
    assert.equal(planFor({ [key]: 'http://p:1' }, { version: '24.21.0', setGlobal: SWITCH }), 'set', key);
    assert.equal(planFor({ [key]: 'http://p:1' }, { version: '22.21.0' }), 'reexec', key);
  }
  assert.equal(planFor(PROXIED, { version: '24.13.0' }), 'reexec', '24.0-24.13 have the flag and not setGlobalProxyFromEnv');
  assert.equal(planFor(PROXIED, { version: '22.20.0' }), 'unsupported', 'no flag before 22.21');
  assert.equal(planFor(PROXIED, { version: '23.11.1' }), 'unsupported', '23 never had it');
});

test('a choice made at startup is never overruled, even a choice of 0', () => {
  assert.equal(planFor({ ...PROXIED, NODE_USE_ENV_PROXY: '0' }, { setGlobal: SWITCH }), 'none');
  assert.equal(planFor({ ...PROXIED, NODE_USE_ENV_PROXY: '1' }), 'none', 'the restart sets it, so a restart cannot loop');
  assert.equal(planFor(PROXIED, { execArgv: ['--use-env-proxy'] }), 'none');
  assert.equal(planFor({ ...PROXIED, NODE_OPTIONS: '--max-old-space-size=4096 --no-use-env-proxy' }, { setGlobal: SWITCH }), 'none');
});

test('the startup proxy choice distinguishes disabled values and respects flag precedence', () => {
  const choice = (env, execArgv = []) => envProxyChoice({ env, execArgv });
  assert.equal(choice({}), null);
  assert.equal(choice({ NODE_USE_ENV_PROXY: '1' }), true);
  for (const value of ['0', 'true', 'yes', '', 'garbage']) {
    const env = { ...PROXIED, NODE_USE_ENV_PROXY: value };
    assert.equal(choice(env), false);
    assert.equal(planFor(env, { setGlobal: SWITCH }), 'none', 'an explicit value must never be overruled');
    assert.equal(fetchEnv(env), env, 'the child environment keeps the operator choice');
    assert.equal(choice(env, ['--use-env-proxy']), true, 'the flag outranks the variable');
  }
  assert.equal(choice({ NODE_USE_ENV_PROXY: '1', NODE_OPTIONS: '--no-use-env-proxy' }), false);
  assert.equal(choice({ NODE_OPTIONS: '--no-use-env-proxy' }, ['--use-env-proxy']), true);
  assert.equal(choice({ NODE_OPTIONS: '--use-env-proxy' }, ['--no-use-env-proxy']), false);
  assert.equal(choice({}, ['--use-env-proxy', '--no-use-env-proxy']), false);
  assert.equal(choice({}, ['--no-use-env-proxy', '--use-env-proxy']), true);
});

test('set: the proxy is turned on once, with the environment, and nothing restarts', async () => {
  const calls = [];
  const got = await honourEnvProxy({
    env: PROXIED, version: '24.21.0', execArgv: [],
    setGlobal: (env) => { calls.push(env); return () => {}; },
    spawn: () => assert.fail('turning the proxy on in place must not restart the command'),
  });
  assert.equal(got, 'set');
  assert.deepEqual(calls, [PROXIED]);
});

test('reexec: the command starts again with the flag, on the same streams, and leaves with its exit code', () => {
  let seen = null;
  const exits = [];
  const child = Object.assign(new EventEmitter(), { killed: [], kill(signal) { this.killed.push(signal); } });
  const signals = new EventEmitter();
  // Never resolves, so it is not awaited: this process's work is now the child's.
  honourEnvProxy({
    env: { ...PROXIED, PATH: '/bin' }, version: '22.22.2', setGlobal: null,
    execPath: '/opt/node', execArgv: ['--no-warnings'], argv: ['/opt/node', '/kit/bin/collect-remote.mjs', '--topic', 'x'],
    spawn: (file, args, opts) => { seen = { file, args, opts }; return child; },
    exit: (code) => exits.push(code), signals,
  });
  assert.ok(seen, 'the command never started again');
  assert.equal(seen.file, '/opt/node');
  // The restart silences exactly one warning: Node 22's "EnvHttpProxyAgent is experimental",
  // printed on every run of a command the operator reads. Every other warning still shows.
  assert.deepEqual(seen.args, ['--disable-warning=UNDICI-EHPA', '--no-warnings', '/kit/bin/collect-remote.mjs', '--topic', 'x']);
  assert.equal(seen.opts.env.NODE_USE_ENV_PROXY, '1');
  assert.equal(seen.opts.env.HTTPS_PROXY, PROXIED.HTTPS_PROXY);
  assert.equal(seen.opts.env.PATH, '/bin', 'the rest of the environment must still reach the command');
  assert.equal(seen.opts.stdio, 'inherit', 'an MCP client talks to the restarted server on these same streams');
  signals.emit('SIGTERM');
  assert.deepEqual(child.killed, ['SIGTERM'], 'a stop meant for the command must reach it');
  child.emit('exit', 4, null);
  assert.deepEqual(exits, [4]);
});

test('unsupported: the command says its requests go direct, and names the version to move to', async () => {
  const written = [];
  const got = await honourEnvProxy({
    env: { https_proxy: 'http://p:1' }, version: '22.20.0', setGlobal: null, execArgv: [],
    spawn: () => assert.fail('no restart can help this Node'),
    stderr: { write: (text) => written.push(text) },
  });
  assert.equal(got, 'unsupported');
  const text = written.join('');
  assert.match(text, /https_proxy/);
  assert.match(text, /22\.20\.0/);
  // The floor doctor holds a Node to, not the proxy switch's: 22.21.0 to 22.22.0 honour the proxy and fail
  // doctor (the phase-2 review of the transports, round 2, 2026-11-14, F12).
  assert.match(text, /Install Node 22\.22\.1 or newer on the 22 line, Node 24\.13\.1 or newer on the 24 line, or Node 26, from nodejs\.org\./, `the operator is not told which version fixes it: ${text}`);
});

test('none: with no proxy, nothing is turned on and nothing restarts', async () => {
  const got = await honourEnvProxy({
    env: {}, setGlobal: () => assert.fail('turned on with no proxy'), spawn: () => assert.fail('restarted with no proxy'),
  });
  assert.equal(got, 'none');
});

test('the SerpAPI child is started with the flag, from the environment its caller named', () => {
  let seen = null;
  const answer = { status: 0, stdout: JSON.stringify({ ok: true, payload: { organic_results: [] } }), stderr: '' };
  serpapi.runJob({ kind: 'serpapi-search' }, { spawn: (file, args, opts) => { seen = opts; return answer; }, env: { ...PROXIED, PATH: '/bin' } });
  assert.equal(seen?.env?.NODE_USE_ENV_PROXY, '1');
  assert.equal(seen.env.PATH, '/bin');
  const handed = [];
  const job = (payload, opts) => { handed.push(opts.env); return { ok: true, payload: {} }; };
  serpapi.search('q', { key: KEY, env: PROXIED, job });
  serpapi.account({ key: KEY, env: PROXIED, job });
  assert.deepEqual(handed, [PROXIED, PROXIED], 'search() and account() must hand their environment to the child');
});

// ---------------------------------------------------------------- a proxy value Node cannot use
//
// Found 2026-09-27: with the flag on, a scheme-less value such as HTTPS_PROXY=proxy.example:8080
// (a form curl accepts) makes Node's fetch throw at startup - "Invalid URL protocol", an
// uncaught exception from inside Node, not a fetch error. Without the flag, the same value was
// ignored and requests went direct. So turning the proxy on for such a value turned a working
// machine into a crashing one. The value is left alone, and the operator is told.

const MALFORMED = ['proxy.example:8080', 'not a url', 'http://', 'socks5://127.0.0.1:1080',
  'http://proxy.example:8080/path', 'http://proxy.example:8080?x=1', 'http://proxy.example:8080#fragment'];

test('a proxy value Node cannot use is not turned on: the flag stays off, and the plan says why', () => {
  for (const value of MALFORMED) {
    const env = { HTTPS_PROXY: value, PATH: '/bin' };
    assert.equal(fetchEnv(env).NODE_USE_ENV_PROXY, undefined, `${value}: the child would crash on its first request`);
    assert.equal(planFor(env, { version: '24.21.0', setGlobal: SWITCH }), 'invalid', value);
    assert.equal(planFor(env, { version: '22.22.2' }), 'invalid', value);
  }
  assert.equal(planFor({ HTTPS_PROXY: 'http://ok.example:8080', HTTP_PROXY: 'proxy.example:8080' }), 'invalid',
    'one unusable variable is enough: Node builds every configured proxy when the flag is on');
  assert.equal(fetchEnv({ HTTPS_PROXY: 'https://ok.example:8443' }).NODE_USE_ENV_PROXY, '1', 'an https proxy URL is usable');
  assert.equal(fetchEnv({ HTTPS_PROXY: 'http://ok.example:8080/' }).NODE_USE_ENV_PROXY, '1', 'a root slash is a usable origin');
});

test('invalid: the command names the variable, says requests go direct, and shows the form Node needs', async () => {
  const written = [];
  const got = await honourEnvProxy({
    env: { https_proxy: 'proxy.example:8080' }, version: '24.21.0', execArgv: [],
    setGlobal: () => assert.fail('turned on a proxy Node cannot parse'), spawn: () => assert.fail('restarted into a crash'),
    stderr: { write: (text) => written.push(text) },
  });
  assert.equal(got, 'invalid');
  const text = written.join('');
  assert.match(text, /https_proxy/);
  assert.match(text, /direct/);
  assert.match(text, /http:\/\/proxy\.example:8080/, 'the operator is not shown the spelling that works');
});

test('LIVE: an unusable proxy value does not break a search that would have gone direct', async () => {
  // The stand-in answers plain requests itself, so it can play the vendor: reached directly,
  // it returns the payload. The malformed proxy value must leave that path working.
  const vendor = await standInProxy({ body: JSON.stringify(PAYLOAD) });
  try {
    const root = tempDir('fp-proxy-bad-');
    for (const value of ['proxy.example:8080', 'http://proxy.example:8080/path',
      'http://proxy.example:8080?x=1', 'http://proxy.example:8080#fragment']) {
      const r = serpapi.search('direct despite a bad proxy value', {
        key: KEY, endpoint: `${vendor.url}/search`, timeout: 15_000,
        env: { ...hostEnv(root), HTTP_PROXY: value, HTTPS_PROXY: value },
      });
      assert.equal(r.ok, true, `the search broke on a proxy value it should have left alone: ${String(r.error).slice(0, 300)}`);
      assert.equal(r.results[0].url, 'https://a.example/1');
    }
  } finally {
    vendor.close();
  }
});

// ---------------------------------------------------------------- the proxy each request goes through
//
// Independent audit 2026-11-04, U02 (and its remaining unknown 7), and the review of #441, its F02
// check: the browser route took the first set of HTTPS_PROXY, https_proxy, HTTP_PROXY, http_proxy
// for every request, where Node's fetch - the keyless route - reads the lower-case name first and
// picks the proxy per scheme. With HTTPS_PROXY=" " beside https_proxy=http://proxy:8080 the guard
// went direct while the keyless route used the proxy, and doctor named HTTPS_PROXY as the one in
// use. `proxyFor` is now the one reading, undici's, for both routes and for doctor (ADR-0213).

test('the proxy a request goes through is read as Node\'s fetch reads it: lower case first, and per scheme', () => {
  const via = (protocol, env) => runtime.proxyFor(protocol, env)?.name ?? null;
  assert.deepEqual(runtime.proxyFor('https:', { HTTPS_PROXY: ' ', https_proxy: 'http://proxy.example:8080' }),
    { name: 'https_proxy', value: 'http://proxy.example:8080' }, 'the upper-case name was read first');
  assert.equal(via('https:', { HTTPS_PROXY: 'http://a.example:1', https_proxy: 'http://b.example:2' }), 'https_proxy');
  assert.equal(via('http:', { HTTP_PROXY: 'http://a.example:1', http_proxy: 'http://b.example:2' }), 'http_proxy');
  // Per scheme: an https request takes the http pair when the https pair is empty; HTTPS_PROXY
  // never carries an http:// request.
  assert.equal(via('https:', { HTTPS_PROXY: 'http://a.example:1' }), 'HTTPS_PROXY');
  assert.equal(via('http:', { HTTPS_PROXY: 'http://a.example:1' }), null, 'HTTPS_PROXY alone carried an http:// request');
  assert.equal(via('https:', { HTTP_PROXY: 'http://c.example:3' }), 'HTTP_PROXY');
  assert.equal(via('http:', { HTTP_PROXY: 'http://c.example:3' }), 'HTTP_PROXY');
  const split = { HTTPS_PROXY: 'http://a.example:1', HTTP_PROXY: 'http://c.example:3' };
  assert.equal(via('https:', split), 'HTTPS_PROXY');
  assert.equal(via('http:', split), 'HTTP_PROXY', 'an http:// request went to the https proxy');
  // undici reads `https_proxy ?? HTTPS_PROXY`: a lower-case name set to nothing hides the
  // upper-case one, so the https pair is empty and the http pair is next.
  assert.equal(via('https:', { https_proxy: '', HTTPS_PROXY: 'http://a.example:1' }), null);
  assert.equal(via('https:', { https_proxy: '', HTTPS_PROXY: 'http://a.example:1', http_proxy: 'http://c.example:3' }), 'http_proxy');
  assert.equal(via('https:', {}), null);
  assert.equal(via('http:', { NO_PROXY: '*' }), null, 'NO_PROXY names no proxy');
  // The order the refusal states (browser-guard.mjs).
  assert.deepEqual(runtime.PROXY_ORDER['https:'], ['https_proxy', 'HTTPS_PROXY', 'http_proxy', 'HTTP_PROXY']);
  assert.deepEqual(runtime.PROXY_ORDER['http:'], ['http_proxy', 'HTTP_PROXY']);
});

// Windows keeps one variable whatever the case of its name, and its process.env finds it by any
// spelling, so a lookup of https_proxy there reads HTTPS_PROXY. A message names what the operator
// wrote, not the spelling the kit looked it up by.
test('a proxy variable is named as the environment spells it, also where names are case-blind', () => {
  const caseBlind = (stored) => new Proxy(stored, {
    get: (target, key) => (typeof key === 'string' ? target[Object.keys(target).find((k) => k.toLowerCase() === key.toLowerCase())] : target[key]),
  });
  const env = caseBlind({ HTTPS_PROXY: 'http://a.example:1', Http_Proxy: 'proxy.example:8080' });
  assert.equal(runtime.proxyFor('https:', env).name, 'HTTPS_PROXY', 'looked up as https_proxy, written HTTPS_PROXY');
  assert.equal(runtime.proxyFor('http:', env).name, 'Http_Proxy');
  assert.equal(runtime.unusableProxy(env), 'Http_Proxy', 'the unusable value was named by the spelling the kit looked up');
  assert.equal(runtime.proxyVariable(env), 'HTTPS_PROXY');
  assert.equal(runtime.proxyFor('https:', { https_proxy: 'http://b.example:2', HTTPS_PROXY: 'http://a.example:1' }).name, 'https_proxy',
    'where the two spellings are two variables, each is its own');
});

// The reading above is undici's, which Node's fetch runs under the startup flag the kit starts its
// fetching children with (`fetchEnv`). Measured here on the Node running the suite, so a Node that
// changes its rule is named by this test rather than by a render that went to another proxy than
// the keyless fetch. Two stand-ins answer every request themselves; each target is a closed
// loopback port, so a request that goes direct is refused by this machine and reaches neither.
// Windows keeps one of two spellings in a child's environment, so the cases with both run elsewhere.
test('LIVE: a fetching child sends each request to the proxy proxyFor names for it', async () => {
  if (!CAPABLE) { onlyWarns(); return; }
  const [a, b] = [await standInProxy(), await standInProxy()];
  try {
    const root = tempDir('fp-proxy-per-target-');
    const cases = [
      ['HTTPS_PROXY alone', { HTTPS_PROXY: a.url }],
      ['HTTP_PROXY alone', { HTTP_PROXY: b.url }],
      ['one of each', { HTTPS_PROXY: a.url, HTTP_PROXY: b.url }],
      ...(process.platform === 'win32' ? [] : [
        ['both spellings', { HTTPS_PROXY: b.url, https_proxy: a.url, HTTP_PROXY: a.url, http_proxy: b.url }],
        ['a lower-case name set to nothing', { https_proxy: '', HTTPS_PROXY: a.url, http_proxy: b.url }],
      ]),
    ];
    for (const [label, vars] of cases) {
      const ports = { 'https:': await closedPort(), 'http:': await closedPort() };
      while (ports['http:'] === ports['https:']) ports['http:'] = await closedPort();
      const urls = [`http://127.0.0.1:${ports['http:']}/plain`, `https://127.0.0.1:${ports['https:']}/tls`];
      const script = `(async () => { for (const u of ${JSON.stringify(urls)}) { try { await fetch(u, { signal: AbortSignal.timeout(10000) }); } catch {} } })();`;
      // Only what reached a stand-in during this case counts: a port can be handed out again.
      const before = new Map([[a, a.seen().length], [b, b.seen().length]]);
      const run = spawnSync(process.execPath, ['--disable-warning=UNDICI-EHPA', '-e', script], {
        env: fetchEnv({ ...hostEnv(root), ...vars }), encoding: 'utf8', timeout: 30_000, windowsHide: true,
      });
      assert.equal(run.status, 0, `${label}: the fetching child failed: ${run.stderr}`);
      const reached = (proxy, port) => proxy.seen().slice(before.get(proxy))
        .some((e) => `${e.authority ?? ''} ${e.host ?? ''}`.includes(`127.0.0.1:${port}`));
      const got = (protocol) => (reached(a, ports[protocol]) ? 'A' : reached(b, ports[protocol]) ? 'B' : 'direct');
      const named = (protocol) => ({ [a.url]: 'A', [b.url]: 'B' })[runtime.proxyFor(protocol, vars)?.value] ?? 'direct';
      assert.deepEqual({ https: got('https:'), http: got('http:') }, { https: named('https:'), http: named('http:') },
        `${label}: Node's fetch and proxyFor chose differently`);
    }
  } finally {
    a.close();
    b.close();
  }
});

// ---------------------------------------------------------------- a proxy value Node refuses, and its password

const CR = String.fromCharCode(13);
const LF = String.fromCharCode(10);
// A fake password, not shaped like any key.
const FAKE_PASSWORD = 'plain-fake-pass';

// The phase-2 review of the transports, round 2 (2026-11-14), F1 and F2: the check that leaves an
// unusable proxy value off (ADR-0047, decision 5) parsed it with WHATWG's URL, which drops a carriage
// return or a line feed, and never decoded the credential. So the kit turned Node's proxy switch on
// for a value Node then refused: `node:http` quoted it whole - password and all - and the keyless
// child died with that as the fetch's error (a CRLF env file, PowerShell's Get-Content -Raw, a pasted
// value); a raw % in the user name or password ended every keyless fetch in "URI malformed". Doctor
// said pass to both. Now each is a value Node cannot use: named, left off, and the cause said.
test('a proxy value holding a line end, or a % that begins no escape, is left off, and the command says why without the password', async () => {
  const at = `fpuser:${FAKE_PASSWORD}@proxy.corp:3128`;
  const lineEnd = /carriage return or a line feed/;
  const percent = /% that begins no percent-escape/;
  // The fourth member: a fetching child's Node reads the value - the https pair, whose line end its fetch reads past
  // (the phase-2 review of the transports, round 3, 2026-11-15, F8) - so `fetchEnv` turns the switch on for it, and a
  // command's own proxy setup still refuses it.
  for (const [name, value, why, fetchReads = false] of [
    ['HTTP_PROXY', `http://${at}${CR}`, lineEnd],
    ['HTTP_PROXY', `http://${at}${LF}`, lineEnd],
    ['http_proxy', `http://${at}${CR}${LF}`, lineEnd],
    ['HTTP_PROXY', `http://fpuser:${FAKE_PASSWORD}@proxy.co${CR}rp:3128`, lineEnd],
    ['HTTPS_PROXY', `http://${at}${CR}${LF}`, lineEnd, true],
    ['HTTPS_PROXY', 'http://fpuser:50%off@proxy.corp:3128', percent],
    ['HTTP_PROXY', 'http://a%zz@proxy.corp:3128', percent],
  ]) {
    const env = { [name]: value };
    const label = JSON.stringify(value);
    assert.equal(runtime.unusableProxy(env), name, `${label}: Node refuses it, and the kit took it for a proxy`);
    assert.equal(fetchEnv(env).NODE_USE_ENV_PROXY, fetchReads ? '1' : undefined,
      fetchReads ? `${label}: a value Node's fetch uses was left off` : `${label}: the switch was turned on for a value Node refuses`);
    assert.equal(planFor(env, { version: '24.21.0', setGlobal: SWITCH }), 'invalid', label);
    const written = [];
    const got = await honourEnvProxy({
      env, version: '24.21.0', execArgv: [],
      setGlobal: () => assert.fail(`${label}: turned on a proxy Node refuses`), spawn: () => assert.fail(`${label}: restarted into a crash`),
      stderr: { write: (text) => written.push(text) },
    });
    assert.equal(got, 'invalid', label);
    const said = written.join('');
    // A line end alone in the https pair is left off by the command's own setup, which is not said to be Node's on every
    // Node (round 4, 2026-11-26, F6: the next test).
    assert.ok(said.startsWith(fetchReads ? `${name} holds a carriage return or a line feed, which a command leaves off when it sets up its own proxy (`
      : `${name} is not a proxy URL Node can use (`), `${label}: ${said}`);
    assert.match(said, why, `${label}: the cause is not named: ${said}`);
    assert.ok(!said.includes(FAKE_PASSWORD), `${label}: the command printed the password`);
  }
  // Written as Node reads it, the same credential is a proxy like any other.
  assert.equal(fetchEnv({ HTTPS_PROXY: 'http://fpuser:50%25off@proxy.corp:3128' }).NODE_USE_ENV_PROXY, '1');
  assert.equal(runtime.unusableProxy({ HTTPS_PROXY: 'http://fpuser:50%25off@proxy.corp:3128' }), null);
});

// The phase-2 review of the transports, round 4 (2026-11-26): F6, a regression of round 3's fix - a command's line said Node
// refuses a line end in HTTPS_PROXY, which on 22 and 24.0 to 24.13 is the kit's choice, the restart under the switch
// reading past it; F5 - a SOCKS proxy was "not a proxy URL Node can use", which Node's fetch is from 24.14.1 on the 24 line
// and on 26; F9's class - a line end beside another cause was named alone, and only a second run named the other.
test('a command\'s line for a proxy it leaves off says who leaves it off, names a SOCKS proxy as the kit\'s choice, and every step', async () => {
  const at = `fpuser:${FAKE_PASSWORD}@proxy.corp:3128`;
  const lineFor = async (env, version, setGlobal) => {
    const written = [];
    const got = await honourEnvProxy({ env, version, execArgv: [], setGlobal: setGlobal ?? null, spawn: () => assert.fail('restarted into a value the kit leaves off'),
      stderr: { write: (text) => written.push(text) } });
    assert.equal(got, 'invalid', JSON.stringify(env));
    const said = written.join('');
    assert.ok(!said.includes(FAKE_PASSWORD), `the command printed the password: ${said}`);
    return said;
  };
  const removeLineEnd = (name) => `emove the carriage return or line feed from ${name} - a file with Windows line endings, or a pasted line, leaves one`;
  for (const [version, setGlobal] of [['22.22.2', null], ['24.13.1', null], ['24.21.0', SWITCH]]) {
    assert.equal(await lineFor({ HTTPS_PROXY: `http://${at}${CR}` }, version, setGlobal),
      'HTTPS_PROXY holds a carriage return or a line feed, which a command leaves off when it sets up its own proxy (Node refuses it there from 24.14 '
      + `on the 24 line, and on 26), so requests go direct. R${removeLineEnd('HTTPS_PROXY')}.${LF}`, version);
  }
  // In the http pair Node's own reader refuses a line end (`node:http`'s, under the switch), and the line says so, as before.
  assert.ok((await lineFor({ HTTP_PROXY: `http://${at}${CR}` }, '22.22.2')).startsWith('HTTP_PROXY is not a proxy URL Node can use (it holds a carriage return'));
  for (const value of ['socks5://127.0.0.1:1080', `socks5://${at}`, 'socks4://127.0.0.1:1080']) {
    assert.equal(await lineFor({ HTTPS_PROXY: value }, '24.21.0', SWITCH),
      'HTTPS_PROXY names a SOCKS proxy, which the kit leaves off (Node\'s fetch reads a socks5:// one from 24.14.1 on the 24 line and on 26, and calls '
      + `that support experimental), so requests go direct. Name an http:// or https:// proxy in HTTPS_PROXY if the network has one - the kit sends its requests through no other kind.${LF}`, value);
  }
  // A line end beside another cause: the fix names every step, so one run gives them all. In the https pair the why is
  // the cause Node's fetch reads past the line end; in the http pair Node's reader refuses the line end too.
  for (const version of ['22.22.2', '24.21.0']) {
    const setGlobal = version === '24.21.0' ? SWITCH : null;
    assert.equal(await lineFor({ HTTPS_PROXY: `proxy.corp:3128${CR}` }, version, setGlobal),
      'HTTPS_PROXY is not a proxy URL Node can use (it takes an http:// or https:// URL), so requests go direct. Write HTTPS_PROXY as '
      + `http://proxy.corp:3128, and r${removeLineEnd('HTTPS_PROXY')}.${LF}`, version);
    assert.equal(await lineFor({ HTTP_PROXY: `proxy.corp:3128${CR}` }, version, setGlobal),
      'HTTP_PROXY is not a proxy URL Node can use (it takes an http:// or https:// URL, and it holds a carriage return or a line feed, which Node refuses in a '
      + `proxy URL), so requests go direct. Write HTTP_PROXY as http://proxy.corp:3128, and r${removeLineEnd('HTTP_PROXY')}.${LF}`, version);
  }
  assert.equal(await lineFor({ https_proxy: `http://fpuser:50%off@proxy.corp:3128${CR}${LF}` }, '24.21.0', SWITCH),
    'https_proxy is not a proxy URL Node can use (its user name or password holds a % that begins no percent-escape, which Node cannot decode), so requests '
    + `go direct. Write each % in the user name or password of https_proxy as %25, and r${removeLineEnd('https_proxy')}.${LF}`);
  // A SOCKS proxy stays off for the fetching children too, and the plan is the same on every Node.
  assert.equal(fetchEnv({ HTTPS_PROXY: 'socks5://127.0.0.1:1080' }).NODE_USE_ENV_PROXY, undefined);
  assert.equal(planFor({ HTTPS_PROXY: 'socks5://127.0.0.1:1080' }, { version: '24.21.0', setGlobal: SWITCH }), 'invalid');
});

// The same review, F1, end to end on the keyless route: a CR after a credentialed HTTP_PROXY, and the
// fetch's error - which the collector writes into the ledger and the timeline copies - held Node's
// stack with the password in it. The kit now leaves the switch off for that value, and where the
// operator turned it on themselves the child's death is one line of its stderr, the password out.
test('LIVE: a keyless fetch behind a proxy value Node refuses fails in one line that holds no password', async () => {
  const port = await closedPort();
  const value = `http://fpuser:${FAKE_PASSWORD}@127.0.0.1:${port}${CR}`;
  for (const [label, chosen] of [['the kit chooses', {}], ['the operator turned the switch on', { NODE_USE_ENV_PROXY: '1' }]]) {
    const env = { ...hostEnv(tempDir('fp-proxy-cr-')), HTTP_PROXY: value, ...chosen };
    const page = httpKeyless.scrape(`http://127.0.0.1:${port}/page`, { env, timeout: 30_000 });
    assert.equal(page.ok, false, label);
    assert.ok(!JSON.stringify(page).includes(FAKE_PASSWORD), `${label}: the password reached the fetch's answer: ${page.error}`);
    assert.ok(![CR, LF].some((end) => page.error.includes(end)), `${label}: the error is not one line: ${JSON.stringify(page.error)}`);
  }
});

// The phase-2 review of the transports, round 3 (2026-11-15), F8: ca9b960 left off an HTTPS_PROXY that holds a carriage
// return or a line feed, as it leaves off an HTTP_PROXY that does, on a premise true of the http pair alone - Node's fetch
// reads the https pair through WHATWG's URL parser, which drops the line end, and `node:http`, which the keyless child
// loads, reads only the http pair. The keyless route went direct around a proxy that worked; on a network that lets
// traffic out only through it, every fetch failed. Its https request reaches the proxy now, and nothing holds the password.
test('LIVE: a keyless fetch goes through an HTTPS_PROXY that holds a line end, as Node\'s fetch reads it', async () => {
  if (!CAPABLE) { onlyWarns(); return; }
  const proxy = await standInProxy();
  try {
    for (const end of [CR, LF, `${CR}${LF}`]) {
      const port = await closedPort();
      const before = proxy.seen().length;
      const env = { ...hostEnv(tempDir('fp-proxy-https-cr-')), HTTPS_PROXY: `${proxy.url.replace('//', `//fpuser:${FAKE_PASSWORD}@`)}${end}` };
      const page = httpKeyless.scrape(`https://127.0.0.1:${port}/page`, { env, timeout: 30_000 });
      const label = JSON.stringify(end);
      assert.ok(proxy.seen().slice(before).some((e) => e.kind === 'connect' && e.authority === `127.0.0.1:${port}`),
        `${label}: the https request went around the proxy: ${page.error}`);
      assert.ok(!JSON.stringify(page).includes(FAKE_PASSWORD), `${label}: the password reached the fetch's answer: ${page.error}`);
    }
  } finally {
    proxy.close();
  }
});

// The phase-2 review of the transports, round 4 (2026-11-26), F10: a proxy that refuses the kit's tunnel - a wrong
// password's 407, a blocked destination's 403, a dead upstream's 502 - was recorded as "fetch failed (Request was
// cancelled.)" on every fetch child: Node's fetch puts the proxy's answer two causes down, and one was read. The error
// names the proxy's answer now, and still holds no password.
test('LIVE: a keyless fetch through a proxy that refuses its tunnel names the proxy\'s answer, without the password', async () => {
  if (!CAPABLE) { onlyWarns(); return; }
  const proxy = await standInProxy({ refuse: '407 Proxy Authentication Required' });
  try {
    const port = await closedPort();
    const env = { ...hostEnv(tempDir('fp-proxy-refuses-')), HTTPS_PROXY: proxy.url.replace('//', `//fpuser:${FAKE_PASSWORD}@`) };
    const page = httpKeyless.scrape(`https://127.0.0.1:${port}/page`, { env, timeout: 30_000 });
    assert.ok(proxy.seen().some((e) => e.kind === 'connect' && e.authority === `127.0.0.1:${port}`), `the https request went around the proxy: ${page.error}`);
    assert.equal(page.ok, false);
    assert.ok(String(page.error).includes('Proxy response (407)'), `the proxy's refusal is not named: ${page.error}`);
    assert.ok(!JSON.stringify(page).includes(FAKE_PASSWORD), `the password reached the fetch's answer: ${page.error}`);
  } finally {
    proxy.close();
  }
});

// The same review, F1, as a class: Node, a child, the browser or the Firecrawl CLI can quote a secret
// of the environment it was given, and what it says becomes the kit's recorded text - a ledger entry's
// error, the timeline, research/witnesses.jsonl, a line of output. The one rule is applied where those
// words are read (`withoutSecrets`): each fetch child's reader, the guard child's, the browser's and the
// CLI's. Pinned here over every field each route answers.
test('what a fetch child, the browser or the Firecrawl CLI says is recorded without its environment\'s secrets, in every field', () => {
  const proxy = `http://fpuser:${FAKE_PASSWORD}@proxy.corp:3128`;
  const env = { PATH: process.env.PATH ?? '', HTTP_PROXY: `${proxy}${CR}`, HTTPS_PROXY: proxy };
  const nodeSaid = ['node:internal/http:206', '    throw new ERR_PROXY_INVALID_CONFIG(`Invalid proxy URL: ${proxyUrl}`);', '    ^', '',
    `Error [ERR_PROXY_INVALID_CONFIG]: Invalid proxy URL: ${proxy}${CR}`, '    at parseProxyUrl (node:internal/http:206:11)', '',
    'Node.js v24.20.0', ''].join(LF);
  const died = () => ({ status: 1, signal: null, stdout: '', stderr: nodeSaid });
  const answered = (answer) => () => ({ status: 0, signal: null, stdout: JSON.stringify(answer), stderr: '' });
  const failed = answered({ ok: false, error: `fetch failed (connect ECONNREFUSED through ${proxy})` });
  // A server's own reason, which the keyless route quotes beside the status.
  const refused = answered({ ok: false, error: 'HTTP 407', statusCode: 407, contentType: 'text/plain', body: `proxy credentials fpuser:${FAKE_PASSWORD} refused` });
  const results = [];
  for (const spawn of [died, failed, refused]) {
    results.push(['keyless scrape', httpKeyless.scrape('https://x.invalid/page', { env, spawn })]);
    results.push(['keyless search', httpKeyless.search('request limits', { env, spawn })]);
    results.push(['keyless map', httpKeyless.map('https://x.invalid/', { env, spawn })]);
  }
  for (const spawn of [died, failed]) {
    results.push(['SerpAPI child', serpapi.runJob({ kind: 'serpapi-search' }, { env, spawn })]);
    results.push(['SearXNG child', searxng.runJob({ kind: 'search' }, { env, spawn })]);
    results.push(['Wayback lookup child', witness.runJob({ url: 'https://x.invalid/page' }, { env, spawn })]);
  }
  const guard = (answer) => renderGuarded('/opt/chrome', [], { url: 'https://x.invalid/page', env, nodePath: '/opt/node', spawn: () => ({ status: 0, signal: null, stdout: '', stderr: '', ...answer }) });
  results.push(['guard child, dead', guard({ status: 1, stderr: nodeSaid })]);
  results.push(['guard child, unparseable', guard({ stdout: 'not a report', stderr: nodeSaid })]);
  results.push(['guard child, its own error', guard({ stdout: JSON.stringify({ status: null, errorCode: 'SPAWN', errorMessage: `spawn failed behind ${proxy}` }) })]);
  results.push(['the browser', browser.scrape('https://x.invalid/page', { browserPath: '/opt/chrome', env,
    render: () => ({ status: 1, signal: null, stdout: '', stderr: `[1:1:ERROR:proxy_config.cc(9)] bad proxy ${proxy}`, refused: [] }) })]);
  const bin = path.join(tempDir('fp-fc-secret-'), process.platform === 'win32' ? 'firecrawl.exe' : 'firecrawl');
  fs.writeFileSync(bin, '');
  fs.chmodSync(bin, 0o755);
  const cli = (answer) => (argv, opts) => firecrawl.exec(argv, { ...opts, env: { ...env, PATH: path.dirname(bin) }, spawn: () => ({ signal: null, stdout: '', stderr: '', ...answer }) });
  results.push(['the Firecrawl CLI, failed', firecrawl.scrape('https://x.invalid/page', { execFn: cli({ status: 1, stderr: `Error: the proxy ${proxy} refused` }) })]);
  results.push(['the Firecrawl CLI, stopped', firecrawl.scrape('https://x.invalid/page', { execFn: cli({ status: null, signal: 'SIGTERM', error: Object.assign(new Error('spawnSync firecrawl ETIMEDOUT'), { code: 'ETIMEDOUT' }), stderr: `Scraping through ${proxy}` }) })]);
  results.push(['the Firecrawl CLI, no payload', firecrawl.scrape('https://x.invalid/page', { execFn: cli({ status: 0, stdout: `proxy ${proxy} said no` }), env })]);
  results.push(['the Firecrawl CLI, a failed scrape', firecrawl.scrape('https://x.invalid/page', { execFn: cli({ status: 0, stdout: JSON.stringify({ success: false, error: `blocked at ${proxy}` }) }), env })]);
  for (const [who, result] of results) {
    assert.notEqual(result.ok, true, who);
    // The guard child's answer is spawnSync's shape, its error an Error, whose message no JSON holds.
    const said = result.error?.message ?? result.error;
    assert.ok(!JSON.stringify(result).includes(FAKE_PASSWORD) && !String(said).includes(FAKE_PASSWORD), `${who}: a field holds the password: ${JSON.stringify({ ...result, said })}`);
    assert.ok(typeof said === 'string' && said && ![CR, LF].some((end) => said.includes(end)), `${who}: not one line: ${JSON.stringify(said)}`);
  }
});

// The phase-2 review of the transports, round 3 (2026-11-15), F1, as a class: a credential that is a user name alone was
// shown whole - the SearXNG module's own refusals and status masked a password only - and `withoutSecrets` read a user with
// an empty password, `token:@`, as no secret. Pinned over the shapes the kit is given: a user name alone, a user name with
// an empty password, a password alone, and a token as the user beside a password, from the environment and the config.
test('a URL credential of any shape, a user name alone among them, is in no field the kit records', () => {
  const token = 'plain-fake-searx-user';
  const refused = () => ({ ok: false, statusCode: 403, error: 'searxng returned HTTP 403' });
  for (const userinfo of [token, `${token}:`, `:${token}`, `${token}:x-basic`]) {
    const instance = `http://${userinfo}@searx.local:8888/`;
    const env = { PATH: process.env.PATH ?? '', SEARXNG_URL: instance, HTTP_PROXY: `http://${userinfo}@proxy.corp:3128` };
    const results = [
      ['SearXNG, a 403 from the environment\'s instance', searxng.search('q', { env, config: null, job: refused })],
      ['SearXNG, a 403 from the config\'s instance', searxng.search('q', { env: { PATH: env.PATH }, config: { searxngUrl: instance }, job: refused })],
      ['SearXNG, a scheme it does not fetch', searxng.search('q', { env: { SEARXNG_URL: `htp://${userinfo}@searx.local` }, config: null, job: () => assert.fail('sent') })],
      ['SearXNG, no scheme at all', searxng.search('q', { env: { SEARXNG_URL: `${userinfo}@searx.local:8888` }, config: null, job: () => assert.fail('sent') })],
      ['SearXNG status, from the environment', searxng.status({ env })],
      ['SearXNG status, from the config', searxng.status({ env: {}, config: { searxngUrl: instance } })],
      ['the request URL\'s refusal', (() => { try { searxng.requestUrl(`htp://${userinfo}@searx.local`, 'q'); return {}; } catch (err) { return { error: err.message }; } })()],
      ['a URL in another program\'s words', { error: runtime.withoutSecrets(`GET ${instance}search refused, and ${env.HTTP_PROXY} too`, env) }],
    ];
    // A program that quotes the secret outside a URL: the user name is the secret where there is no password.
    if (!userinfo.includes(':') || userinfo.endsWith(':') || userinfo.startsWith(':')) {
      results.push(['the SearXNG child, dead', searxng.runJob({ kind: 'searxng-search' }, { env, spawn: () => ({ status: 1, signal: null, stdout: '', stderr: `Error: the instance refused ${token}` }) })]);
      results.push(['a fetch child, dead', httpKeyless.scrape('https://x.invalid/page', { env, spawn: () => ({ status: 1, signal: null, stdout: '', stderr: `Error: the proxy refused ${token}` }) })]);
    }
    for (const [who, result] of results) {
      assert.ok(!JSON.stringify(result).includes(token), `${JSON.stringify(userinfo)}, ${who}: a field holds the credential: ${JSON.stringify(result)}`);
    }
  }
});
